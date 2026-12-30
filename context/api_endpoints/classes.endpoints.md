
# Classes + Class Sessions API Endpoints

This document describes class (course) and class session endpoints in the backend.

## Base URL

```
http://localhost:5000/api/classes
```

## Auth

All classes endpoints require the `access_token` cookie **except**
`GET /public`, which is deliberately unauthenticated (marketing `/courses`
page, before login). Its select list is public-safe only — no email, phone,
NIC, enrollment counts, or anything else beyond what a prospective student
needs to decide whether to sign up.

## Roles

Enum: `SUPER_ADMIN`, `TEACHER`, `ADMIN`, `MARKER`, `STUDENT`.

- `SUPER_ADMIN` — institution owner; full access.
- `TEACHER` — manages **their own** courses' sessions/exams/videos/timetable.
- `ADMIN` — front-desk staff (attendance, payments, timetable edits, account verification).
- `MARKER` — grades assigned exams.
- `STUDENT` — enrolled learner; content gated on active enrollment (+ paid month for video).

> **Reading older tables below**: where a row says `ADMIN` it now means **`SUPER_ADMIN`**, and `STAFF` now means **`ADMIN`**. Course-content routes (courses, sessions, exams, videos) now also allow the owning **`TEACHER`**; front-desk `ADMIN` reads the timetable and may only cancel or restore a session.

## What changed (2026-07-09)

> **Teacher workspace completed 2026-08-20:** `GET /` returns only the acting TEACHER's courses;
> `GET /:classId` rejects cross-teacher reads; POST always assigns a TEACHER caller as owner; and
> SUPER_ADMIN may select/reassign only a teacher approved through `SubjectTeacher`. Create and update
> require `Idempotency-Key`. The frontend exposes `/classes/new` and `/classes/:classId/edit` only to
> TEACHER/SUPER_ADMIN and derives subject/teacher choices from the assignment endpoints.

> **Secure class artwork completed 2026-08-20:** arbitrary client-supplied image URLs are no longer
> accepted by create/update. The owner or SUPER_ADMIN uses a course-bound presign → public-R2 PUT →
> confirm flow. Confirmation checks stored size/MIME, fully decoded content, and exact dimensions
> before exposing a server-built CDN URL; replacement/removal cleans up tracked keys.

- **Course create/update** now requires `subjectId` and (for SUPER_ADMIN) `teacherId`; a TEACHER creating a course owns it automatically.
- Course responses include server-controlled `bannerUrl` / `backdropUrl` and accessible alt text.
- **Students** only see sessions for courses they are **actively enrolled** in (`403 NOT_ENROLLED` otherwise). Enrollments are created/listed via `enrollments.endpoints.md`.
- Sessions may be **generated from the timetable** (see `timetable.endpoints.md`); `timetableSlotId` links them.

## Response Shapes (Current Implementation)

### Success (controllers)

```json
{
	"status": "success",
	"data": {},
	"message": "..."
}
```

### List success (arrays)

```json
{
	"status": "success",
	"data": [],
	"count": 0
}
```

### Validation error (middleware)

```json
{
	"status": "error",
	"message": "Validation failed",
	"data": [
		{ "field": "name", "message": "Required" }
	]
}
```

### Service error (AppError)

```json
{
	"status": "error",
	"message": "Class not found.",
	"code": "CLASS_NOT_FOUND"
}
```

## Data Shapes

### Class (Course)

```json
{
	"id": "uuid",
	"name": "2025 A/L Theory",
	"year": 2025,
	"description": "...",
	"monthlyFee": "2500.00",
	"isActive": true,
	"subjectId": "uuid",
	"teacherId": "uuid",
	"bannerUrl": "https://.../banner.png",
	"bannerAlt": "Students solving equations",
	"backdropUrl": "https://.../backdrop.png",
	"backdropAlt": "Physics laboratory equipment",
	"createdAt": "2026-05-13T06:00:00.000Z",
	"updatedAt": "2026-05-13T06:00:00.000Z"
}
```

### Class Session

```json
{
	"id": "uuid",
	"title": "Revision Session",
	"description": "...",
	"classType": null,
	"date": "2026-05-13T10:00:00.000Z",
	"durationMinutes": 90,
	"zoomMeetingId": null,
	"liveScheduled": true,
	"hasRecording": false,
	"courseId": "uuid",
	"instituteId": "uuid",
	"deletedAt": null,
	"createdAt": "2026-05-13T06:00:00.000Z",
	"updatedAt": "2026-05-13T06:00:00.000Z"
}
```

`instituteId` is the branch of the session's timetable slot, or `null` when it has no slot or the slot names no branch.

`hasRecording` is `true` when the session has at least one `READY` recording. Every role that may read sessions sees it, including front desk, who cannot open recordings; it carries no count or identifier.

## Endpoints Summary

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| GET | `/public` | None (public) | List active courses, marketing-safe fields only. |
| POST | `/` | ADMIN, STAFF | Create a class (course). |
| GET | `/` | Any authenticated | List classes. |
| GET | `/:classId` | Any authenticated | Get class detail. |
| GET | `/:classId/roster` | Owning TEACHER, ADMIN, SUPER_ADMIN | The class's students with this month's fee state and recent attendance (F-83). |
| PATCH | `/:classId` | ADMIN, STAFF | Update class (including active status). |
| POST | `/:classId/assets/upload-url` | Owning TEACHER, SUPER_ADMIN | Authorize a course-bound image upload. |
| POST | `/:classId/assets/confirm` | Owning TEACHER, SUPER_ADMIN | Decode, verify, and attach uploaded artwork. |
| PATCH | `/:classId/assets/:kind/alt` | Owning TEACHER, SUPER_ADMIN | Edit accessible description without re-uploading. |
| DELETE | `/:classId/assets/:kind` | Owning TEACHER, SUPER_ADMIN | Remove `banner` or `backdrop` and tracked object. |
| POST | `/:classId/sessions` | SUPER_ADMIN, owning TEACHER | Create a class session. |
| GET | `/:classId/sessions` | Any authenticated | List class sessions. |
| GET | `/:classId/sessions/:sessionId` | Any authenticated | Get class session detail. |
| PATCH | `/:classId/sessions/:sessionId` | SUPER_ADMIN, owning TEACHER | Update class session. |
| DELETE | `/:classId/sessions/:sessionId` | SUPER_ADMIN, owning TEACHER | Soft delete class session. |
| POST | `/:classId/sessions/:sessionId/cancel` | SUPER_ADMIN, ADMIN (front desk), owning TEACHER | Cancel one session, with a reason. |
| POST | `/:classId/sessions/:sessionId/restore` | SUPER_ADMIN, ADMIN (front desk), owning TEACHER | Restore a cancelled session, with a reason. |

## Endpoint Details

### GET `/public`

No auth. Query (all optional): `search`, `year`. Always filtered to
`isActive: true` regardless of caller — there is no "see inactive" escape
hatch here, unlike `GET /` for `SUPER_ADMIN`.

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{
			"id": "uuid",
			"name": "2027 A/L Theory",
			"year": 2027,
			"description": "...",
			"monthlyFee": "2500.00",
			"bannerUrl": "https://.../banner.png",
			"bannerAlt": "Students solving equations",
			"backdropUrl": "https://.../backdrop.png",
			"backdropAlt": "Physics laboratory equipment",
			"subject": { "name": "Physics" },
			"teacher": { "name": "Ms. Perera" }
		}
	],
	"count": 1
}
```

### POST `/`

Creates a class (course).

**Request body**

```json
{
	"name": "2025 A/L Theory",
	"year": 2025,
	"description": "...",
	"monthlyFee": 2500,
	"isActive": true,
	"subjectId": "uuid",
	"teacherId": "uuid"
}
```

- `subjectId` — **required**. `teacherId` — required when the caller is `SUPER_ADMIN`; omitted by a `TEACHER` (they own it).
- Image URLs are intentionally rejected as unknown fields. Create the class first, then use the asset flow.

**Success (201)**

```json
{
	"status": "success",
	"data": { "...class" },
	"message": "Class created successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 409 `CLASS_ALREADY_EXISTS` (service error shape)

### GET `/`

List classes. **Archived** classes (`isActive: false`) are left out for everyone; `includeInactive=true` adds them for the
owner, and for a teacher their own. It is ignored for other roles.

**Query params**

- `search`: filters by name or description
- `year`: filters by class year
- `includeInactive`: `true` or `false` (default)

**Success (200)**

```json
{
	"status": "success",
	"data": ["...classes"],
	"count": 2
}
```

**Errors**

- 400 validation error
- 401 auth middleware error

### GET `/:classId`

Get class detail. An archived class opens for the owner and its own teacher; for everyone else it is `404`.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...class" }
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 404 `CLASS_NOT_FOUND` (service error shape)

### GET `/:classId/roster`

The active students of one class, for its teacher, the front desk and the owner. Added in #116 (F-83, D-EXAMS-7).

Check order: role (`SUPER_ADMIN`, `ADMIN`, `TEACHER`; `MARKER` and `STUDENT` get `403 FORBIDDEN`), then the class
(`404 CLASS_NOT_FOUND`), then ownership (`403 FORBIDDEN_COURSE` for a `TEACHER` who does not teach it; `ADMIN` and
`SUPER_ADMIN` pass). The answer is `Cache-Control: no-store`, ordered by name, and has no CSV form and no messaging.

**Query params**

- `page`: 1-based, default 1. The page size is the owner's `roster.pageSize` setting (default 20), not a parameter.
- `search`: a student's name or index number, up to 100 characters. Every word must match; `#12` means index number 12.
  It never matches phone, email, NIC or card code, so a teacher cannot confirm a hidden field by searching for it.

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{
			"enrollmentId": "uuid",
			"studentId": "uuid",
			"name": "Nimal Perera",
			"indexNumber": 1001,
			"classType": "PHYSICAL",
			"enrolledAt": "2026-02-05T05:00:00.000Z",
			"feeState": "PAID",
			"attendedLastN": { "attended": 5, "sessions": 8 }
		}
	],
	"count": 61,
	"page": 1,
	"pageSize": 20
}
```

- `count` is the number of active students in the class (of those matching, with `search`), not of the page.
- Exactly these keys per row and nothing else: never phone, NIC, address, email, amount, method, collector or
  concession. Adding a key is a privacy decision that needs a change to D-EXAMS-7 and D-IDENTITY-8 first.
- `feeState` is `PAID` when the enrollment has a `SUCCESS` payment for the current Asia/Colombo billing month, else
  `NOT_PAID`. It is deliberately not grace-aware, so a teacher sees who actually paid; it can differ from the content
  gate. The key is omitted when the owner turns `roster.showPaidState` off. The `TRIAL` value of D-EXAMS-7 arrives
  with trial months (Wave 2c).
- `attendedLastN.sessions` is the number of sessions the class has already held (not deleted, `date` up to now), at
  most `roster.attendanceWindowSessions` (default 8), counted over the whole class, not per cohort.
  `attended` counts this student's rows in those sessions with status `PRESENT` or `LATE` that are not voided.
- A dropped enrollment (`isActive` false) or a deactivated student is not listed.

**Errors**

- 400 validation error (bad `classId`, `page`)
- 401 auth middleware error
- 403 `FORBIDDEN` (role), 403 `FORBIDDEN_COURSE` (a teacher's colleague's class)
- 404 `CLASS_NOT_FOUND`

### PATCH `/:classId`

Update class details.

**Request body**

```json
{
	"description": "Updated class description",
	"isActive": true
}
```

**Success (200)**

```json
{
	"status": "success",
	"data": { "...class" },
	"message": "Class updated successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `CLASS_NOT_FOUND` (service error shape)
- 409 `CLASS_ALREADY_EXISTS` (service error shape)
- 409 `COURSE_HAS_ACTIVE_ENROLLMENTS` when `isActive: false` and students are still enrolled (the message carries the count; deactivated students are not counted)
- 409 `SUBJECT_INACTIVE` when un-archiving, creating or moving a class under an inactive subject

#### The archive rule (D-STRUCTURE-5)

`isActive: false` means **archived**: gone from the student world. Students get no list entry, detail, session, module,
recording, live token, enrolment, exam sitting or timetable row; no sessions are generated; the door scanner does not
count the enrollment; nothing is owed; online checkout and cash collection answer `409 COURSE_ARCHIVED` (a PayHere
notification for a payment already started still settles). Payment history stays visible. Nothing is changed or deleted,
so `isActive: true` shows everything again; students removed before the archive must be enrolled again. The owner and the
owning teacher may archive and un-archive.

### POST `/:classId/assets/upload-url`

Owning TEACHER or SUPER_ADMIN. Allowed types are `image/jpeg`, `image/png`, and `image/webp`;
SVG is rejected. Maximum size is 8 MB.

```json
{
	"kind": "BANNER",
	"fileName": "physics-banner.png",
	"contentType": "image/png",
	"fileSizeBytes": 245760
}
```

The server ignores the filename for placement and creates a randomized key under the matching
`courses/<classId>/<kind>/` prefix.

```json
{
	"status": "success",
	"data": {
		"uploadUrl": "https://signed-r2-put...",
		"key": "courses/<classId>/banner/<uuid>.png",
		"expiresAt": "2026-08-20T15:15:00.000Z",
		"requiredWidth": 1600,
		"requiredHeight": 600,
		"maxSizeBytes": 8388608
	}
}
```

The browser PUTs the raw file to `uploadUrl` with the same `Content-Type`.

### POST `/:classId/assets/confirm`

Requires `Idempotency-Key`.

```json
{
	"kind": "BANNER",
	"key": "courses/<classId>/banner/<uuid>.png",
	"altText": "Students solving equations"
}
```

The key must match the class and kind. Confirmation rechecks the stored 8 MB limit and MIME,
applies a libvips pixel limit, fully decodes JPG/PNG/WebP content, and requires exact dimensions:

- `BANNER`: 1600×600 pixels (8:3).
- `BACKDROP`: 1920×1080 pixels (16:9).

On success the response contains the updated Class shape. Invalid uploaded objects are deleted
best-effort. Relevant errors: `FORBIDDEN_COURSE`, `FORBIDDEN_KEY`, `UPLOAD_NOT_FOUND`,
`UPLOAD_TOO_LARGE`, `INVALID_IMAGE_TYPE`, `IMAGE_TYPE_MISMATCH`, `INVALID_IMAGE_CONTENT`, and
`INVALID_IMAGE_DIMENSIONS`. A concurrent replacement returns `409 COURSE_ASSET_CHANGED` and the
stale request's newly uploaded object is deleted best-effort.

### PATCH `/:classId/assets/:kind/alt`

`kind` is `banner` or `backdrop`. Requires `Idempotency-Key` and an existing image.

```json
{ "altText": "Students solving equations" }
```

The non-empty description is trimmed and limited to 200 characters. The owning TEACHER or
SUPER_ADMIN can update it without re-uploading the file. Returns the updated Class shape; returns
`409 COURSE_ASSET_NOT_FOUND` if no image exists.
If another request replaces/removes the image between read and write, this endpoint returns
`409 COURSE_ASSET_CHANGED` instead of editing the newer asset.

### DELETE `/:classId/assets/:kind`

`kind` is `banner` or `backdrop`. Requires `Idempotency-Key`. Clears URL/key/alt text and deletes a
tracked public-R2 object best-effort. It also clears legacy external URLs that predate tracked keys.
Repeated removal is safe and returns the current Class shape.
Concurrent change returns `409 COURSE_ASSET_CHANGED` rather than clearing the newer image.

### POST `/:classId/sessions`

Create a class session. Creating, updating, soft-deleting, and scheduling a session require an
`Idempotency-Key` UUID.

**Request body**

```json
{
	"title": "Revision Session",
	"description": "...",
	"classType": "ONLINE",
	"date": "2026-05-13T10:00:00.000Z",
	"durationMinutes": 90
}
```

Clients cannot paste provider links or meeting IDs. For an online session, an owning teacher or
SUPER_ADMIN calls the audited live-class schedule endpoint. Session reads expose `liveScheduled`;
students receive `zoomMeetingId: null`, while authorized operational staff retain the meeting
number only for attendance reconciliation.

**Success (201)**

```json
{
	"status": "success",
	"data": { "...session" },
	"message": "Class session created successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `CLASS_NOT_FOUND` (service error shape)

### GET `/:classId/sessions`

List class sessions. Non-admin users only see non-deleted sessions.

A `TEACHER` caller gets `403 FORBIDDEN_COURSE` if the class isn't one they teach.

**Query params**

- `classType`: filters by class type

**Success (200)**

```json
{
	"status": "success",
	"data": ["...sessions"],
	"count": 2
}
```

**Errors**

- 400 validation error
- 401 auth middleware error

### GET `/:classId/sessions/:sessionId`

Get class session detail.

A `TEACHER` caller gets `403 FORBIDDEN_COURSE` if the class isn't one they teach.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...session" }
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 404 `CLASS_SESSION_NOT_FOUND` (service error shape)

### PATCH `/:classId/sessions/:sessionId`

Update class session details. Requires an `Idempotency-Key` UUID. A null `classType` means in hall + live stream; `ONLINE` means online only and `PHYSICAL` means in hall only. Changing the date or duration does not reschedule an existing Zoom meeting. Moving a timetable-generated session keeps its original occurrence reserved (a deleted marker row), so the next generation run does not add the lesson again. Changing a session with an existing meeting to `PHYSICAL` returns `409 SESSION_HAS_LIVE_CLASS`.

Attendance correction windows count from the date, so once a session has started or has any attendance row only the owner can change `date` or make `durationMinutes` longer (door scanning closes after start plus duration); others get `409 SESSION_DATE_LOCKED` or `409 SESSION_DURATION_LOCKED` (an unchanged date, a shorter duration and other fields are accepted). `durationMinutes` is at most 600. A teacher postponing a lesson after its start time therefore asks the owner. The owner's change is audited as `SESSION_RESCHEDULED`. `409 SESSION_CHANGED` means the session started or was scanned while saving.

**Request body**

```json
{
	"title": "Revision Session Updated",
	"classType": null
}
```

**Success (200)**

```json
{
	"status": "success",
	"data": { "...session" },
	"message": "Class session updated successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `CLASS_SESSION_NOT_FOUND` (service error shape)
- 409 `SESSION_HAS_LIVE_CLASS` when changing an existing live class to hall only (also when a live class was scheduled at the same moment; the change commits only while no meeting exists)
- 409 `SESSION_DATE_TAKEN` when the lesson's timetable slot already has a session on the new date

### POST `/:classId/sessions/:sessionId/cancel` and `/restore`

Body `{ "reason": "..." }` (1 to 300 characters). `Idempotency-Key` header. The response is the session with
`cancelledAt` and `cancelReason` (both `null` after a restore). Each change is written to the audit log
(`SESSION_CANCELLED`, `SESSION_RESTORED`). Cancelling a cancelled session, or restoring one that is not cancelled,
returns it unchanged and logs nothing.

A cancelled session stays in every schedule, marked. It takes no scan, manual mark or live class, is left out of the
public timetable, is not counted as held in roster attendance, and is not created again by generation. Attendance
recorded before the cancellation is kept. Session responses carry `cancelledAt`; `cancelReason` is `null` for students.

**Errors**

- 400 validation error (reason missing or too long)
- 403 `FORBIDDEN_ROLE`, `FORBIDDEN_COURSE` (another teacher's class)
- 404 `CLASS_SESSION_NOT_FOUND` (unknown, deleted, or not of this class)
- 409 `SESSION_ENDED` (the class has ended; only the owner can cancel or restore it)

### DELETE `/:classId/sessions/:sessionId`

Soft deletes a class session.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...session" },
	"message": "Class session deleted successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `CLASS_SESSION_NOT_FOUND` (service error shape)
