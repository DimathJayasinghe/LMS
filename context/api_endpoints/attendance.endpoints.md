# Attendance API Endpoints

This document describes the attendance endpoints in the backend.

## Base URL

```
http://localhost:5000/api/attendance
```

## Cookies

The attendance endpoints require authentication (except for the Zoom webhook). They use the standard `access_token` HTTP-only cookie.

## Roles & recent changes (2026-08-17)

Enum: `SUPER_ADMIN/TEACHER/ADMIN/MARKER/STUDENT`. In the tables below, `ADMIN` = **`SUPER_ADMIN`** and `STAFF` = **`ADMIN`** (front-desk scans at the entrance).

- `AttendanceSource` includes **`QR`** alongside `BARCODE`, `ZOOM_WEBHOOK`, and `MANUAL`.
- **One writer, one row (D-ACCESS-5, #141).** The entrance scan, the Zoom join webhook, the recording watch, manual
  marking and Zoom reconciliation all write through `recordAttendance` (`attendance-writer.service.ts`), under a
  per-student-and-session lock, so a race between a scan and a join settles to one row. Among automatic sources the
  entrance scan (`QR`/`BARCODE`) beats the live join (`ZOOM_WEBHOOK`), which beats a recording watch: a weaker source never
  replaces a stronger one and only refreshes `lastSeenAt` (which never moves backwards). A row staff touched
  (`markedById` set, or source `MANUAL`, which older rows carry without a marker) is locked against every automatic writer. A staff edit changes the status and `markedById` but never
  the original `source`. An automatic write onto a voided row does not reinstate it. Creating a row, replacing a weaker
  source and a staff mark each write one audit row in the same transaction (`ATTENDANCE_RECORDED`,
  `ATTENDANCE_SOURCE_UPGRADED`, `ATTENDANCE_STAFF_MARKED`; each names the student and the session); a refresh writes none. The
  scan keeps its separate per-scan door log `ATTENDANCE_BARCODE` (every scan, repeats included, with the enrollment state and
  warnings; it no longer carries the raw scan code).
- Session, course and student attendance lists leave out voided rows.
- **Staff corrections (D-EXAMS-8).** The owning teacher may mark and void in their own class; the front desk and owner
  may too. Windows count from the session start and are inclusive: teacher `PRESENT`/`LATE`/void within
  `attendance.correctionWindowHours` (72) and `EXCUSED` within `attendance.excuseWindowDays` (14), but past the correction
  window an excuse never rewrites an existing mark; front desk within `attendance.frontDeskWindowHours` (24), `EXCUSED`
  only if `attendance.excuse.frontDeskMay`; owner any time. Only the owner may mark before the scan window opens. A lower
  role never changes a row a higher role decided (owner over teacher over front desk). `attendance.teacherMayMark` turns
  teacher writes off. Because the windows count from the session date, only the owner can move a session that has started
  or has attendance (see `classes.endpoints.md`).
- Entrance scanning is institute-aware for the session (the institute must match the timetable slot),
  but a **code identifies exactly one student across the LMS card (`User.barcode`) and every
  institute card (`StudentBarcode`)** (2026-11-21, audit F-07). One shared resolver
  (`scan-code.service.ts`) serves the scanner and the desk's `GET /users/resolve-barcode`; a code held
  by several students is refused with `409 AMBIGUOUS_CODE`, never guessed, and the desk searches by
  index number or name instead. Codes are compared case-insensitively. Writers of every code kind
  check uniqueness under a lock (see `users.endpoints.md` and `account-setup.endpoints.md`).
- **`TEACHER` can now read attendance for their own courses (2026-07-10)** — `GET /session/:sessionId`
  and `GET /class/:classId` were `SUPER_ADMIN`+`ADMIN` only; added `TEACHER`, scoped via
  `assertCourseAccess` (same ownership gate as session/exam/video mutations).
- **`GET /student/:userId` is role-scoped (2026-11-21, audit F-09).** Owner and front desk read any
  student; a `TEACHER` sees only rows from their own courses; a `STUDENT` only their own history;
  `MARKER` is refused. The route now has a role gate (`FORBIDDEN_ROLE`), the target must be a student,
  and history rows omit the student's email and barcode.
- **Attendance lists name the student by `id`, `name` and `indexNumber` only (2026-12-23, D-IDENTITY-8).** Session and course lists no longer carry the student's email or card code, for any role; the scan and manual-mark answers add only the photo.
- **Zoom reconciliation is available to `SUPER_ADMIN` and the owning `TEACHER` (2026-08-17).**
  A read-only preview compares Zoom's completed-meeting participants with LMS attendance; the
  idempotent apply endpoint inserts only missing, actively enrolled students and writes an audit
  event. Front-desk `ADMIN` remains read-only for online attendance.

## Attendance channels — current state vs. intent (clarified 2026-07-10)

There are three intended ways attendance gets marked; here's exactly what's real today for each,
since the schema anticipates more than the code currently does:

1. **Entrance scan (`POST /scan`).** The request carries an institute and a device source. The
   service resolves the code to one student across both code kinds (an ambiguous code is refused). A
   timetable-generated session can only be scanned at its configured institute. Keyboard-wedge
   input records `BARCODE`; camera input records `QR`.
   - **Frontend (updated 2026-08-13):** the staff `/attendance` scanner (`StaffScanner`) supports
     institute → class → session selection, then check-in by **keyboard-wedge** (a focused field a
     scan-gun types into + Enter) **or camera QR** (`@zxing/browser`), with a live source-labelled roster and a
     **manual mark-by-name** fallback (`GET /users?search` → `POST /manual`). ⚠️ **Camera mode needs
     a secure context** — `getUserMedia` only works over **HTTPS or `localhost`**; on a plain-HTTP
     LAN IP the camera is hidden and staff use the wedge field.
2. **Live Zoom join (`POST /zoom-webhook`).** Fully automatic — Zoom's `meeting.participant_joined`
   webhook fires on join, matched by `classSession.zoomMeetingId`. This is real and working
   (subject to real Zoom credentials being configured — see `live-class.endpoints.md`).
3. **Recorded video watch (`POST /video`).** **Wired (2026-07-12).** `VideoPlayer.tsx` now attaches
   to Bunny's iframe via **Player.js** and fires `POST /attendance/video { classSessionId }` **once**
   the student has actually watched **≥ 30s** (accumulated forward playback only — seeks/scrubs don't
   count; `lib/watch.ts` `accumulateWatch`), or on `ended` for shorter clips. Best-effort (never
   blocks/erroring over the player). The endpoint writes through the one attendance writer (`source: ZOOM_WEBHOOK`, unchanged, so a row already made by the door scan keeps its stronger source) and is
   now **enrollment-gated**: `markVideoAttendance` runs `assertStudentContentAccess(actor, courseId,
   { requirePaid: false })`, so a student can only mark attendance for a course they're enrolled in
   (previously any student could POST for any session). Payment is already enforced when the stream
   token is issued, so enrollment is the gate here.
4. **Completed-meeting recovery (`GET/POST /session/:sessionId/reconciliation`).** The report uses
   Zoom's past-meeting participants endpoint after a meeting ends. It matches the server-controlled
   `(#indexNumber)` display-name suffix first and email as a fallback, refuses conflicting matches,
   excludes students without an active enrollment in the course, and aggregates reconnect rows.
   The `/attendance` report UI previews before applying. The Zoom Server-to-Server
   OAuth app needs `meeting:read:list_past_participants:admin` (or the equivalent admin meeting-read
   scope), and the account must be Pro or higher.

## Attendance Record Shape

Returned in most endpoints:

```json
{
	"id": "uuid",
	"source": "BARCODE",
	"status": "PRESENT",
	"scannedAt": "2026-05-18T09:32:03.340Z",
	"lastSeenAt": "2026-05-18T09:32:03.340Z",
	"userId": "uuid",
	"classSessionId": "uuid",
	"createdAt": "2026-05-18T09:32:03.340Z",
	"updatedAt": "2026-05-18T09:32:03.340Z",
	"user": {
		"id": "uuid",
		"name": "Student Name",
		"indexNumber": 123
	},
	"classSession": {
		"id": "uuid",
		"title": "Class Title",
		"date": "2026-05-18T09:32:03.340Z",
		"courseId": "uuid"
	}
}
```
*Note: `user` and `classSession` relations are not included in the `/zoom-webhook` and `/video` endpoint responses to optimize performance, but are present in queries and manual entry endpoints.*

## Endpoints Summary

| Method | Path | Auth Roles | Description |
| --- | --- | --- | --- |
| POST | `/scan` | `ADMIN`, `STAFF` | Institute-aware QR/barcode check-in through the one writer; inside the scan window; session chosen or found automatically. |
| POST | `/zoom-webhook` | None | Webhook from Zoom for `participant.joined`. |
| POST | `/manual` | `SUPER_ADMIN`, `ADMIN`, `TEACHER`* | Mark `PRESENT`, `LATE` or `EXCUSED` by hand. |
| POST | `/:id/void` | `SUPER_ADMIN`, `ADMIN`, `TEACHER`* | Undo a row (soft void, reason required). |
| POST | `/video` | `STUDENT` | Log attendance on video playback. |
| GET | `/session/:sessionId/reconciliation` | `SUPER_ADMIN`, `TEACHER`* | Preview Zoom/LMS attendance differences without writing. |
| POST | `/session/:sessionId/reconciliation` | `SUPER_ADMIN`, `TEACHER`* | Idempotently add matched missing rows and audit the action. |
| GET | `/session/:sessionId` | `SUPER_ADMIN`, `ADMIN`, `TEACHER`* | Get all attendance for a specific session. |
| GET | `/class/:classId` | `SUPER_ADMIN`, `ADMIN`, `TEACHER`* | Get paginated attendance for a course. |
| GET | `/student/:userId` | `SUPER_ADMIN`, `ADMIN`, `TEACHER`*, `STUDENT` (own) | Get a student's attendance history (role-scoped). |

## Endpoint Details

### POST `/scan`

Front desk or owner scans a student's code at a physical institute. Rapid scans settle to one row
(the one attendance writer). The code is resolved to one student across the LMS `User.barcode` and every
institute `StudentBarcode` (case-insensitive); several holders is `409 AMBIGUOUS_CODE`. If the session
came from a timetable slot, its configured institute must match.

**Request body**

```json
{
	"barcode": "ABC-12345",
	"classSessionId": "uuid (optional)",
	"instituteId": "uuid",
	"source": "BARCODE",
	"overrideReason": "string (optional, owner only)"
}
```

`barcode` is trimmed printable ASCII, 3–64 characters. `source` accepts `BARCODE` or `QR` and defaults to `BARCODE` for older clients.
`classSessionId` is optional: leave it out for **auto mode** (below). `overrideReason` (3 to 300 characters) is only valid
together with a `classSessionId`; only the owner may send it (anyone else gets `403 SCAN_OVERRIDE_FORBIDDEN`, even inside the window).

**Scan window (D-ACCESS-3, F-43).** A session opens for scanning `attendance.scan.opensBeforeStartMinutes` (default 60) before its
start, a scan after `attendance.scan.lateAfterStartMinutes` (15) past the start is recorded as `LATE`, and the door closes
`attendance.scan.closesAfterEndMinutes` (30) after the end. Both ends are inclusive and a scan exactly at the late mark is still on
time. `ClassSession.date` is the start instant and `durationMinutes` the length, so a class across Colombo midnight needs no
special case. Outside the window the scan is refused with `409 SCAN_WINDOW_CLOSED` and nothing is written; the error `data` carries
`{ position: BEFORE|AFTER, opensAt, closesAt, canOverride }`. The owner may repeat the request with an `overrideReason`: the scan is
then recorded (`LATE` if after the late mark) and one `SCAN_WINDOW_OVERRIDDEN` audit row (student, reason, window) is written in
the same transaction. A forgotten scan is otherwise fixed by a manual mark. The late status is set when the row is created, and also when the door scan replaces a weaker source (an earlier live join cannot mask a
late arrival at the door); a repeat scan never changes the status of a row that is already a door scan.

**Auto mode (D-OPS-3, F-114, F-37 API half).** Without a `classSessionId` the student is resolved first, then the session: one of
the student's own sessions, of a course they are actively enrolled in, scheduled at this institute (the timetable slot's institute),
whose scan window is open now. Exactly one is credited; more than one is `409 SESSION_CHOICE_REQUIRED` with
`data.candidates` (`id`, `title`, `courseName`, `startsAt`, `endsAt`, only the student's own); none is `404 NO_OPEN_SESSION_HERE`
and nothing is written. A session is at the institute when its timetable slot names it, whatever the class type (an online class run from a centre is
offered there). A session with no timetable slot, or a slot with no institute (ad hoc and branch-less online sessions), has no known
branch and is only reachable by choosing it by hand (Wave 2 gives the session its own branch). With the
owner setting `attendance.scan.autoMode` off, a scan with no session is `400 SESSION_REQUIRED`. A student who is not enrolled in a
session the clerk picked by hand is still recorded with the `NOT_ENROLLED` warning.

**Order of checks:** owner-only override, then the structural refusals (institute, code, identity), then the window, then the
session (auto resolution), then the warnings and policies. A refusal at any step writes nothing.

**Success (200)**

```json
{
	"status": "success",
	"data": {
		"...attendanceRecord",
		"context": {
			"enrollmentState": "ENROLLED | NOT_ENROLLED | MODE_MISMATCH",
			"paidThisMonth": true,
			"covered": "PAID | GRACE | UNPAID",
			"month": "2026-11",
			"graceUntil": "2026-11-10",
			"warnings": ["NOT_ENROLLED", "MODE_MISMATCH", "FEE_IN_GRACE", "FEE_UNPAID"],
			"late": false,
			"session": { "id": "uuid", "title": "Mechanics 1", "courseName": "A/L Physics", "courseId": "uuid" },
			"student": { "name": "Nimal Perera", "indexNumber": 42, "profileImage": "https://… | null" }
		},
		"outcome": "CREATED | REPLACED | REFRESHED | VOIDED"
	},
	"message": "Attendance recorded successfully."
}
```

**Enrollment and fee state at the door (F-12, D-ACCESS-3).** The scan warns and records; it does not turn
a business problem into a refusal unless the organization's settings say so. The enrollment that counts is
the student's active `PHYSICAL` enrollment of the session's course (`ENROLLED`); only an active `ONLINE`
one is `MODE_MISMATCH`; none is `NOT_ENROLLED` (no fee state, only the `NOT_ENROLLED` warning). The fee is
checked with `isStudentCovered` on the chosen enrollment: `PAID` (a payment for the current Colombo month),
`GRACE` (not paid, inside `fees.graceDays`) or `UNPAID`. `paidThisMonth` is true only for `PAID`.
`FEE_IN_GRACE` and `FEE_UNPAID` are not raised for a not-enrolled student.

The first scan of a student for a session snapshots `enrollmentStateAtScan`, `paidAtScan` (= `paidThisMonth`)
and `instituteId` on the row; a repeat scan changes only `lastSeenAt`, and `context` is always the current
state. Settings (owner, per organization, default `WARN`): `attendance.scan.notEnrolledPolicy` and
`attendance.scan.unpaidPolicy`. A `BLOCK` policy refuses the scan and writes nothing; the unpaid policy
applies to enrolled students (including online-only ones) whose fee is not covered. `MODE_MISMATCH` is
always a warning.

`outcome` says what happened to the row: `CREATED` (new), `REPLACED` (a weaker source, such as a live join, was
upgraded to the door scan), `REFRESHED` (already there, or a row staff marked; only `lastSeenAt` moved) or `VOIDED` (the row was
voided by staff and a scan does not restore it: the door should say so rather than "recorded"). The "attended without enrollment
or payment" report is later work; the snapshot columns are what it will read.

**Errors**

- 400 validation error
- 400 `INVALID_ROLE_FOR_ATTENDANCE` (user is not a student)
- 402 `SCAN_BLOCKED_UNPAID` (policy `BLOCK`, enrolled but the fee is not covered; nothing is written)
- 403 `STUDENT_DEACTIVATED`
- 403 `SCAN_BLOCKED_NOT_ENROLLED` (policy `BLOCK`, no active enrollment; nothing is written)
- 404 `CLASS_SESSION_NOT_FOUND`
- 404 `INSTITUTE_NOT_FOUND`
- 404 `BARCODE_NOT_FOUND`
- 409 `AMBIGUOUS_CODE` (the code matches more than one student; no attendance is written)
- 409 `CARD_REPORTED_LOST` (the code was retired because the card or phone was reported lost or the code was replaced; staff only, it names nobody: ask the student for ID)
- 409 `LEGACY_CODE_NOT_ACCEPTED` (an older `LMS-<number>` card, refused once the owner sets `attendance.code.acceptLegacyFormat` to false)
- 409 `SESSION_INSTITUTE_MISMATCH`
- 409 `SESSION_CANCELLED` (chosen session is cancelled; automatic mode never picks one)
- 409 `SCAN_WINDOW_CLOSED` (outside the scan window; `data` has the window and `canOverride`)
- 409 `SESSION_CHOICE_REQUIRED` (auto mode, more than one open class; `data.candidates`)
- 404 `NO_OPEN_SESSION_HERE` (auto mode, none open at this institute)
- 400 `SESSION_REQUIRED` (no session sent and `attendance.scan.autoMode` is off)
- 403 `SCAN_OVERRIDE_FORBIDDEN` (`overrideReason` sent by anyone but the owner)

Structural refusals (identity, institute) are decided before any enrollment or fee check.

### POST `/zoom-webhook`

Zoom webhook endpoint for `meeting.participant_joined`. Goes through the one attendance writer, so reconnect storms settle to one row (later joins only refresh `lastSeenAt`) and a row made by the door scan or marked by staff is never replaced. Verified using Zoom's webhook signature headers (`x-zm-request-timestamp`, `x-zm-signature`) and `ZOOM_WEBHOOK_SECRET`.

**Request body**

```json
{
	"event": "meeting.participant_joined",
	"payload": {
		"object": {
			"id": "1234567890",
			"participant": {
				"user_id": "zoom_user_1",
				"user_name": "John Doe",
				"email": "student@example.com",
				"join_time": "2026-05-18T10:00:00Z"
			}
		}
	}
}
```

**Success (200)**

```json
{
	"status": "success",
	"message": "Webhook processed."
}
```
*Note: A verified participant event returns 200 OK even if the student or meeting is not found.*

**Zoom URL validation (endpoint.url_validation)**

Zoom expects a raw response payload with `plainToken` and `encryptedToken` (no standard wrapper). The token must contain 8–64 ASCII letters, digits, underscores or hyphens. Validation requests with either signature header must pass the same signature and timestamp checks as other events. Other events require both headers and a timestamp within five minutes. Requests that are not signature-verified (malformed, unsigned or invalid) are limited to 60 per minute per IP by default (`ZOOM_WEBHOOK_RATE_LIMIT_MAX` changes that); signature-verified events are not counted by this limit, but the global API limiter still applies. Re-run endpoint validation in Zoom staging after deployment and verify a real participant event before production deployment.

### GET `/session/:sessionId/reconciliation`

Fetch a read-only Zoom comparison for an ended live session. `TEACHER` is restricted to the
course they own. A matched participant is syncable only when the user is an active `STUDENT`, has
an active enrollment in the session's course, and does not already have attendance for the session.
Unknown, conflicting, and not-enrolled identities are returned for review and are never inserted.

**Success (200)**

```json
{
  "status": "success",
  "data": {
    "sessionId": "uuid",
    "zoomMeetingId": "123456789",
    "summary": {
      "zoomRows": 4,
      "matchedStudents": 2,
      "alreadyRecorded": 1,
      "missing": 1,
      "unmatched": 1,
      "ignored": 1
    },
    "participants": [],
    "unmatched": []
  }
}
```

### POST `/session/:sessionId/reconciliation`

Re-fetch and apply the current comparison. Requires an `Idempotency-Key` UUID header and no request
body. The database's `(userId, classSessionId)` unique constraint and `createMany(skipDuplicates)`
make concurrent/repeated application safe. Writes `ATTENDANCE_RECONCILED` to the audit trail.

**Errors for both reconciliation endpoints**

- 403 `FORBIDDEN_COURSE` — teacher does not own the course
- 404 `CLASS_SESSION_NOT_FOUND`
- 409 `LIVE_CLASS_NOT_SCHEDULED`
- 409 `ZOOM_ATTENDANCE_NOT_READY` — meeting has not ended or Zoom has not processed it yet
- 429 `ZOOM_RATE_LIMITED`
- 502 `ZOOM_PARTICIPANTS_FAILED`

### POST `/manual`

Mark a student `PRESENT`, `LATE` or `EXCUSED` (default `PRESENT`). Roles, windows and precedence are listed under
"Staff corrections" above. It records the same enrollment and fee snapshot on a new row as the entrance scan does, and is
never refused for it. The row carries `markedById`, so automatic writers can no longer change it. Marking a student who
already has a row changes the status and `markedById` but keeps the original `source`; marking a voided row reinstates it.
A `TEACHER` can only mark a live student enrolled in that course.

**Request body**

```json
{ "userId": "uuid", "classSessionId": "uuid", "status": "LATE", "instituteId": "uuid" }
```

`instituteId` is optional: the branch the desk is marking from. When sent it is checked like a scan's (open branch, and
the branch of the session's timetable slot if it has one). A new row records the sent branch, else the slot's, else none.
A later staff change only fills in an empty branch, from a sent one, and never moves a recorded one. `EXCUSED` records
none. Online joins and recording watches record none.

**Success (200):** `{ "status": "success", "data": { "...attendanceRecord" }, "message": "Attendance manually recorded." }`

**Errors**

- 400 validation error (including `status: "PARTIAL"`), `INVALID_ROLE_FOR_ATTENDANCE` (owner and front desk)
- 403 `FORBIDDEN`, `FORBIDDEN_COURSE`, `TEACHER_MARKING_DISABLED`, `ATTENDANCE_WINDOW_CLOSED`, `ATTENDANCE_DECIDED_BY_HIGHER_ROLE`, `STUDENT_DEACTIVATED`
- 404 `CLASS_SESSION_NOT_FOUND`, `USER_NOT_FOUND`, `INSTITUTE_NOT_FOUND`, `STUDENT_NOT_IN_CLASS` (every bad target, for teachers)
- 409 `SESSION_CANCELLED` (manual mark on a cancelled session; voiding what was recorded stays possible)
- 409 `SESSION_INSTITUTE_MISMATCH` (the session's slot is at another branch)
- 409 `SESSION_NOT_OPEN_YET`

### POST `/:id/void`

Undo an attendance row. The row is kept with `voidedAt`, `voidedById` and `voidReason`, and drops out of every list.
Requires an `Idempotency-Key` UUID.

**Request body:** `{ "reason": "Scanned the wrong child" }` (trimmed, at most 300; minimum is `attendance.voidReasonMinLength`, default 3)

**Success (200):** the record plus `voidedAt`, `voidReason` and `outcome` (`VOIDED`, or `ALREADY_VOIDED`, which keeps the first reason).

**Errors**

- 400 validation error or missing `Idempotency-Key`
- 403 `FORBIDDEN`, `FORBIDDEN_COURSE`, `TEACHER_MARKING_DISABLED`, `ATTENDANCE_WINDOW_CLOSED`, `ATTENDANCE_DECIDED_BY_HIGHER_ROLE`
- 404 `ATTENDANCE_NOT_FOUND`
- 422 `VOID_REASON_TOO_SHORT`

### POST `/video`

Student logs attendance for watching a recorded video.

**Request body**

```json
{
	"classSessionId": "uuid"
}
```

**Success (200)**

```json
{
	"status": "success",
	"data": { "...attendanceRecordWithoutRelations" },
	"message": "Video attendance recorded."
}
```

**Errors**

- 400 validation error
- 401 unauthorized (requires STUDENT role)
- 404 `CLASS_SESSION_NOT_FOUND`

### GET `/session/:sessionId`

Get a list of all attendance records for a specific class session.

> **`TEACHER`-scoped (2026-07-10):** a `TEACHER` may only view sessions belonging to a course they
> own (`assertCourseAccess`, the same ownership gate used by session/exam/video mutations —
> `context/documents/06-progress-tracker.md` Phase S). `SUPER_ADMIN`/`ADMIN` are unrestricted.

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{ "...attendanceRecord" }
	],
	"count": 1
}
```

**Errors**

- 401 unauthorized (requires SUPER_ADMIN, ADMIN, or TEACHER)
- 403 `FORBIDDEN_COURSE` — TEACHER does not own the session's course
- 404 `CLASS_SESSION_NOT_FOUND`

### GET `/class/:classId`

Get paginated attendance history across all sessions in a specific course.

> **`TEACHER`-scoped (2026-07-10):** same `assertCourseAccess` gate as `/session/:sessionId` above
> — a TEACHER only sees courses they own.

**Query Parameters**

- `page` (optional, default: 1)
- `limit` (optional, default: 20, max: 100)

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{ "...attendanceRecord" }
	],
	"count": 1,
	"page": 1,
	"limit": 20
}
```

**Errors**

- 401 unauthorized (requires SUPER_ADMIN, ADMIN, or TEACHER)
- 403 `FORBIDDEN_COURSE` — TEACHER does not own the course
- 404 `CLASS_NOT_FOUND`

### GET `/student/:userId`

Get a student's attendance history, newest first (equal check-in times by id, so pages stay stable). Who sees what:

- `SUPER_ADMIN` and `ADMIN`: any student, including a deactivated one.
- `TEACHER`: only rows from sessions of courses they teach (other courses' rows are omitted, not refused).
- `STUDENT`: only their own history, without rows from archived classes.
- `MARKER`: refused.

The target must be an active-or-deactivated `STUDENT`; a staff id or an unknown id returns `404 USER_NOT_FOUND`, and a deactivated student is `404` for a teacher. Rows from deleted sessions are omitted. Each row carries only `user.id`, `user.name` and `user.indexNumber` for the student (no email or barcode) plus the session summary (`id`, `title`, `date`, `courseId`).

**Query Parameters**

- `page` (optional, default: 1)
- `limit` (optional, default: 20, max: 100)

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{ "...attendanceRecord" }
	],
	"count": 1,
	"page": 1,
	"limit": 20
}
```

**Errors**

- 401 unauthorized
- 403 `FORBIDDEN_ROLE` (a role outside the table above, such as `MARKER`)
- 403 `FORBIDDEN` (student attempting to view another student's history)
- 404 `USER_NOT_FOUND` (unknown id, not a student, or a deactivated student for a teacher)
