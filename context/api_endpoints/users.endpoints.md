# Users API Endpoints

This document describes the currently available user management endpoints in the backend.

## Base URL

```
http://localhost:5000/api/users
```

## Auth

All users endpoints require the `access_token` cookie.

## Roles

Enum: `SUPER_ADMIN`, `TEACHER`, `ADMIN`, `MARKER`, `STUDENT`.

- Only `SUPER_ADMIN` changes roles (`PATCH /:id/role`), and only among `TEACHER`, `ADMIN` and `MARKER`: a student is never promoted, staff are never demoted to student, and the owner role is never assigned through the API.
- `SUPER_ADMIN` + `ADMIN` (front-desk) may list users and set barcode. `ADMIN` may set the **status of a student only** (never of staff, never their own); `SUPER_ADMIN` may set the status of any account other than their own, with the owner rules below. One policy decides this (`backend/src/services/account-change-policy.ts`) and runs before any password check or hand-over, so a refused caller learns nothing about the target.

> **Reading older tables below**: `ADMIN` now means **`SUPER_ADMIN`**, `STAFF` now means **`ADMIN`**.

> **Account setup**: `setupCompleted` (bool) is exposed on `/auth/me`; it is a profile-completeness flag the server
> computes (mobile reachable, and a consenting guardian for a minor) and the API enforces (`PROFILE_INCOMPLETE`). NIC photos
> are no longer collected and `/auth/me` no longer carries `nicFrontUploaded`/`nicBackUploaded`. The institute-barcode
> endpoints live under `/api/users/me/...` — see `account-setup.endpoints.md`.
>
> **`User.barcode` (the LMS QR) is now auto-generated at registration** (`LMS-<indexNumber
> padded to 6 digits>`), not left null until an admin assigns one. `PATCH /:id/barcode` below
> still exists for admin override/reassignment (e.g. a lost card) — it just no longer has to be
> the *first* time a student gets a value.

## Response Shapes (Current Implementation)

Current error shapes in use today:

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
		{ "field": "page", "message": "Expected number" }
	]
}
```

### Service error (AppError)

```json
{
	"status": "error",
	"message": "User not found.",
	"code": "USER_NOT_FOUND"
}
```

### Auth middleware error (verifyToken)

```json
{
	"status": "error",
	"message": "Token expired. Please refresh.",
	"data": { "expired": true }
}
```

Beyond an expired token, `verifyToken` reads the account row on every request (primary key lookup): the role comes from the database, and the token must carry the account's current `tokenVersion`. A deactivated account, a role change, a password change or a staff reset therefore applies on the very next request:

```json
{
	"status": "error",
	"code": "SESSION_REVOKED",
	"message": "Your session has ended. Please log in again.",
	"data": { "expired": false }
}
```

`403 PASSWORD_CHANGE_REQUIRED` is returned for every route except `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/refresh` and `PATCH /api/users/me/password` while the account has `mustChangePassword` set (after a staff reset).

## User Object Shape

What a user read returns depends on who asks (decision D-IDENTITY-8). The shape is built in the service
(`user-view.ts`, `user-read.service.ts`), the database is not asked for the fields a role may not see, and every identity
response is `Cache-Control: no-store`.

**SUPER_ADMIN (owner), by id:** the full record, a superset of what the desk sees. Opening another account this way is audited
(`USER_RECORD_VIEWED`). **List rows and the answers to status, role and barcode changes** carry the same record without its
identity data: no `nic`, `address`, `city`, `dateOfBirth` or `guardianConsentAt` (`isMinor` is still sent). A page of the list is
never a way around the audit; open the account for the rest.

```json
{
	"id": "uuid", "indexNumber": 1, "email": "user@example.com", "name": "User Name", "role": "STUDENT",
	"phone": "+94771234567", "nic": "200012345678", "address": "12 Main St", "city": "Colombo", "barcode": "LMS-000001",
	"profileImage": null, "dateOfBirth": "2012-03-14T00:00:00.000Z", "guardianName": "Nimal", "guardianMobile": "+94771110009",
	"guardianConsentAt": null, "isMinor": true, "deletedAt": null, "createdAt": "2026-05-12T06:00:00.000Z"
}
```

**ADMIN (front desk), list and by id:** a recognition-and-phone-a-parent view. A **student** row:

```json
{
	"id": "uuid", "indexNumber": 12, "name": "Kasun Perera", "role": "STUDENT", "profileImage": null,
	"phone": "0771110001", "barcode": "LMS-DEMO-01", "guardianName": "Nimal", "guardianMobile": "+94771110009",
	"isMinor": true, "deletedAt": null, "createdAt": "2026-09-04T00:00:00.000Z"
}
```

A **staff** row (teacher, marker, front desk, owner) is only `id`, `indexNumber`, `name`, `role`, `profileImage`, `deletedAt`,
`createdAt`. The desk never receives email, NIC, date of birth, NIC photos or consent timestamps; `address` and `city` only
for students and only while `identity.adminCanSeeAddress` is on. `isMinor` is `null` when no birth date is on file.

**Anyone, their own record** (`GET /me`): the full own record, no audit row. The owner and the front desk reading their own id on `GET /:id` get the same.
**TEACHER, MARKER, STUDENT** cannot list or open accounts through `GET /` or `GET /:id` (`403 FORBIDDEN`); they read their own record on `GET /me`.

Answers to `PATCH /:id/status`, `/role` and `/barcode` follow the same rule: the owner gets the record without identity data, the
desk the desk view (name, index, role, and a student's phone and code).

## Endpoints Summary

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| GET | `/` | SUPER_ADMIN, ADMIN | List users (paginated, filterable), shaped by the caller's role. |
| GET | `/me` | Any authenticated | Get current user profile. |
| GET | `/:id` | SUPER_ADMIN, ADMIN | Get a user by id, shaped by the caller's role. An owner reading another account in full is audited (`USER_RECORD_VIEWED`). |
| PATCH | `/:id/role` | SUPER_ADMIN | Change a staff member's role, with a reason, the owner's password and a class hand-over. |
| PATCH | `/:id/status` | SUPER_ADMIN; ADMIN for students only | Activate or deactivate a user. |
| GET | `/orphaned-classes` | SUPER_ADMIN | Running classes whose teacher left, grouped by teacher. |
| POST | `/:id/handover` | SUPER_ADMIN | Hand the classes of an account that already left to working teachers. |
| PATCH | `/:id/barcode` | ADMIN, STAFF | Assign a barcode to a user. |
| POST | `/staff` | SUPER_ADMIN | Create a teacher, front-desk or marker account with a one-time temporary password, shown once. |
| POST | `/students` | SUPER_ADMIN, ADMIN | Register a walk-in student at the front desk, with a card and a one-time temporary password, shown once. |
| PATCH | `/:id/contact` | SUPER_ADMIN, ADMIN | Change a student's or guardian's mobile after confirming identity; the old number is notified. |
| PATCH | `/:id/home-branch` | SUPER_ADMIN | Set or clear the branch a desk account starts on. |
| GET | `/:id/institute-cards` | SUPER_ADMIN, ADMIN | A student's institute cards, for the front desk. |
| POST | `/:id/institute-cards/:cardId/retire` | SUPER_ADMIN, ADMIN | Take a lost institute card out of use for good. |
| POST | `/:id/report-lost` | SUPER_ADMIN, ADMIN | A student's card or phone is lost: new random code, old one retired, sessions ended. |
| POST | `/generate-missing-codes` | SUPER_ADMIN | Random codes for students who have none, returned for printing. |
| POST | `/:id/reset-password` | SUPER_ADMIN, ADMIN | Staff-assisted reset: one-time temporary password, shown once. |
| GET | `/resolve-barcode` | ADMIN, STAFF | Resolve a scanned barcode to a student. |
| GET | `/lookup?q=` | SUPER_ADMIN, ADMIN | Find students by name, index number or phone, returning only what the desk needs to pick one. |
| GET | `/academic-staff?role=TEACHER|MARKER` | SUPER_ADMIN; TEACHER for MARKER only | Minimal active staff directory (id/name/role only). |

`GET /academic-staff` intentionally excludes email, phone, NIC, account status metadata, and other
PII. SUPER_ADMIN uses it for subject/course ownership; an owning TEACHER may request only MARKER
rows for exam assignment. It returns up to 1000 names in name order, not paged: it fills searchable dropdowns, so a
shorter list would hide people from the search.

## Endpoint Details

### GET `/`

List users with pagination and filters.

**Query params**

- `page`: integer, default `1`
- `limit`: integer, default `20`, max `100`
- `role`: one of `SUPER_ADMIN`, `ADMIN`, `TEACHER`, `MARKER`, `STUDENT`
- `status`: `active` | `inactive` | `all` (default `active`)
- `missingDetails`: `true` | `false` (default `false`). `true` lists only students with no birth date or nobody to reach (no own mobile and no guardian mobile), read from the stored data. Combines with the other filters.
- `search`: the owner matches name, email, NIC, card code, phone and index number (a match is not audited, and the NIC itself is not returned in the list). The front desk matches name and index number on any account, and phone on students only (typed as `077 111 0001`, `+94 77 111 0001` or part of a number, found under both stored spellings); NIC only on students and only while `identity.adminCanSearchNic` is on. Email and card code are not searchable for the desk. Text with fewer than three digits does not search by phone. At most 100 characters (400 above that).

**Success (200)**

```json
{
	"status": "success",
	"data": ["...users"],
	"count": 42
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)

### GET `/me`

Returns the current authenticated user profile.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" }
}
```

**Errors**

- 401 auth middleware error
- 404 `USER_NOT_FOUND` (service error shape)

### GET `/:id`

Returns the user profile by id.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" }
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `USER_NOT_FOUND` (service error shape)

### GET `/resolve-barcode`

Resolves a scanned/typed barcode to a student, for staff-facing flows (entrance payment
collection today). Roles: `SUPER_ADMIN`, `ADMIN`.

Uses the same resolver as the entrance scanner (`POST /attendance/scan`): the code is looked up
case-insensitively in both the global `User.barcode` and every institute `StudentBarcode`. Exactly one
distinct student is returned, with `instituteId` set only when exactly one of that student's institute
cards matched (otherwise `null`). A code held by more than one student is refused with
`409 AMBIGUOUS_CODE` (never guessed); the front desk finds the student by index number or name instead.
A deactivated or non-student holder is still returned, as before.

**Query params**

- `code`: string, required, 1–50 printable ASCII characters after trimming — the scanned/typed barcode value.

**Success (200)**

```json
{
	"status": "success",
	"data": {
		"user": { "id": "...", "name": "...", "indexNumber": 123 },
		"instituteId": "uuid | null",
		"matchedBarcode": "NUG-00123"
	}
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 404 `BARCODE_NOT_FOUND` — no `StudentBarcode` or `User.barcode` matches the code.
- 409 `AMBIGUOUS_CODE` — the code matches more than one student.
- 409 `CARD_REPORTED_LOST` — the code was retired (card or phone reported lost, or the code replaced). Staff only; it never says who held it.
- 409 `LEGACY_CODE_NOT_ACCEPTED` — an older `LMS-<number>` card while `attendance.code.acceptLegacyFormat` is off.

### GET `/lookup`

Student search for the front-desk screens (collect payment, enrol a student); it returns only what
is needed to pick the right student. Roles: `SUPER_ADMIN`, `ADMIN`; any other role gets `403 FORBIDDEN`.

Searches **active students of the caller's organization** only (staff and deactivated accounts never
appear). A match is any of: name contains the text (case-insensitive); the text is 1–9 digits and
equals the index number (that student is always listed first, even when many phone numbers contain the
same digits); the text looks like a phone number (3+ digits, optional leading `+`, spaces and dashes
ignored) and is contained in the stored phone. The phone is searched but never returned, and is
matched as stored, so a number typed with `+94` does not match one stored as `07…`.

**Query params**

- `q`: string, required, 2–60 characters after trimming.

**Success (200)** — at most 8 rows, ordered by name then index number; `Cache-Control: no-store`.

```json
{
	"status": "success",
	"data": [{ "id": "uuid", "name": "Nimal Perera", "indexNumber": 42, "profileImage": null }],
	"count": 1
}
```

**Errors**

- 400 validation error (`q` missing, shorter than 2 or longer than 60 characters)
- 401 auth middleware error
- 403 forbidden (role guard)

### PATCH `/:id/role`

Changes a staff member's role among `TEACHER`, `ADMIN` (front desk) and `MARKER`. Only SUPER_ADMIN may call this endpoint. The API cannot assign SUPER_ADMIN or STUDENT, and a student account is never a target. A caller cannot change their own role, and the last active owner cannot be demoted. A role change ends every session of the account at once (`tokenVersion` bump plus refresh-token deletion); the next request of an existing session answers `401 SESSION_REVOKED`. A role change to the same role succeeds and changes, ends and records nothing.

**Required header:** `Idempotency-Key: <uuid>` — a fresh v4 UUID per request. Missing or malformed
keys return 400; replaying the same key returns the original stored response, including a stored 4xx, so each attempt needs a new key.

**Request body**

```json
{
	"role": "MARKER",
	"reason": "Moved to marking after the term ended",
	"currentPassword": "<the acting owner's own password>",
	"handover": [{ "courseId": "<uuid>", "toTeacherId": "<uuid>" }],
	"handoverAllTo": "<uuid>",
	"effectiveMonth": "NEXT"
}
```

- `role` is required. `reason` (3 to 300 characters) is required while the owner setting `identity.roleChange.reasonRequired` is on (default on).
- `currentPassword` is the acting owner's own password (step-up, while `identity.stepUp.required` is on and its actions include `ROLE_CHANGE`). Missing is `403 STEP_UP_REQUIRED`; wrong is `403 ACTOR_PASSWORD_INVALID`.
- `handover` or `handoverAllTo` name who takes the classes of a teacher who stops being a teacher: one new teacher per class, or one new teacher for all (an entry in `handover` wins over `handoverAllTo`). Each class is named once. `effectiveMonth` (`NEXT` or `CURRENT`, default from `handover.defaultEffectiveMonth`) is recorded in the audit row until the income share exists.
- Leaving the `TEACHER` role needs every class in the hand-over list (see Hand-over below); leaving `MARKER` needs the marker to have no open marking.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" },
	"message": "User role updated successfully."
}
```

**Errors**

- 400 validation error, including an attempted owner or student role
- 400 `INVALID_HANDOVER_TARGET` (the new teacher is not an active teacher of this organization, or is the leaver), 400 `HANDOVER_COURSE_NOT_OWNED` (a named class is not the leaver's), 400 `REASON_REQUIRED`
- 401 auth middleware error
- 403 forbidden (role guard)
- 403 `FORBIDDEN` for a self change or a caller who is not the owner
- 403 `STEP_UP_REQUIRED`, 403 `ACTOR_PASSWORD_INVALID`
- 409 `LAST_OWNER` when the last active owner would be demoted
- 409 `ROLE_CHANGE_NOT_ALLOWED` (a student account as the target)
- 409 `TEACHER_HAS_CLASSES`, `MARKER_HAS_ALLOCATIONS`, `HANDOVER_SLOT_CONFLICT`: see Hand-over below
- 404 `USER_NOT_FOUND` (service error shape)

### PATCH `/:id/status`

Activates or deactivates a user.

**Required header:** `Idempotency-Key: <uuid>` — a fresh v4 UUID per request. Missing or malformed
keys return 400; replaying the same key returns the original stored response.

> The front desk (`ADMIN`) may change the status of a **student** only: never a teacher, marker, front-desk or owner account. The owner may change any account but their own. Nobody can change their own status; the last active SUPER_ADMIN cannot be deactivated. Deactivation and role changes end every session at once (`tokenVersion` bump plus refresh-token deletion); the next request of an existing session answers `401 SESSION_REVOKED`. A deactivation, reactivation or same-state request that changes nothing succeeds and ends and records nothing.

**Request body**

```json
{
	"isActive": false,
	"reason": "Left the institute",
	"currentPassword": "<the acting owner's own password>",
	"handover": [{ "courseId": "<uuid>", "toTeacherId": "<uuid>" }],
	"handoverAllTo": "<uuid>",
	"effectiveMonth": "NEXT"
}
```

- `reason` is optional on a status change and is recorded in the audit row.
- `currentPassword` is required (step-up) when the owner deactivates a **staff** account (teacher, front desk or marker) while `identity.stepUp.required` is on and its actions include `STAFF_DEACTIVATE`; activating an account and any change to a student's status need no password.
- `handover`, `handoverAllTo` and `effectiveMonth` work as on the role change, and are needed when the account is a teacher with classes in the way (setting `identity.staffDeactivate.requireHandover`, default on).

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" },
	"message": "User activated successfully."
}
```

**Errors**

- 400 validation error, 400 `INVALID_HANDOVER_TARGET`, 400 `HANDOVER_COURSE_NOT_OWNED`
- 401 auth middleware error
- 403 forbidden (role guard)
- 403 `FORBIDDEN` — `ADMIN` acting on any account that is not a student, or the target is the actor
- 403 `STEP_UP_REQUIRED`, 403 `ACTOR_PASSWORD_INVALID`
- 409 `LAST_OWNER` when the last active owner would be deactivated
- 409 `TEACHER_HAS_CLASSES`, `MARKER_HAS_ALLOCATIONS`, `HANDOVER_SLOT_CONFLICT`: see Hand-over below
- 404 `USER_NOT_FOUND` (service error shape)

### Hand-over of a leaving teacher's classes

A teacher cannot be deactivated or moved to another role while a class they run still needs a person. The classes in the way are the active ones, those with a session in the look-ahead window (`identity.handoverLookaheadDays`, default 14, 1 to 60) and those with an exam waiting for results; an ended class with nothing pending stays with its teacher as the record of who taught it. Sessions, exams and marking follow a class to its new teacher on their own. The new teacher is given the subject's teaching scope if they lack it, and the old teacher loses access straight away. The move happens in the same transaction as the account change, so a refusal leaves everything as it was.

Without a complete hand-over the request answers **409** with the structured list in `data`, which the users screen turns into the hand-over list:

```json
{
	"status": "error",
	"code": "TEACHER_HAS_CLASSES",
	"message": "This teacher still has classes. Choose who takes them over.",
	"data": {
		"courses": [
			{ "id": "<uuid>", "name": "Physics", "year": 2026, "subjectName": "Science", "isActive": true, "upcomingSessions": 1, "openExams": 1 }
		],
		"markerAllocations": []
	}
}
```

- `TEACHER_HAS_CLASSES`: classes still need a teacher (`data.courses`).
- `MARKER_HAS_ALLOCATIONS`: a marker with open marking is refused with the exams listed in `data.markerAllocations`; there is no hand-over for marking (release or reassign it first).
- `HANDOVER_SLOT_CONFLICT`: the new teacher already teaches at an overlapping time in the look-ahead window; `data.conflicts` lists each clash (`courseName`, `dayOfWeek`, `startTime`, `clashesWith`). Choose another teacher or split the classes between several.

The audit row (`ROLE_CHANGED`, `USER_DEACTIVATED` or `USER_ACTIVATED`) carries the reason, the before and after role, and, only when classes moved, the list of moves with the effective month.

### GET `/orphaned-classes`

SUPER_ADMIN only (`Cache-Control: no-store`). Running classes whose teacher has left: deactivated before a leaving teacher had to hand over, or moved to another role. The list uses the same definition as the setup panel of the owner console.

**Success (200)**

```json
{
	"status": "success",
	"data": [
		{
			"teacher": { "id": "<uuid>", "name": "Teacher C", "role": "TEACHER", "deactivated": true },
			"courses": [{ "id": "<uuid>", "name": "Orphan C", "year": 2026 }]
		}
	],
	"count": 1
}
```

### POST `/:id/handover`

SUPER_ADMIN only. Hands the classes of an account that already left to working teachers, the one-click fix for classes left behind.

**Required header:** `Idempotency-Key: <uuid>`.

**Request body:** `{ "handoverAllTo": "<uuid>" }` or `{ "handover": [{ "courseId", "toTeacherId" }] }`, with optional `effectiveMonth`. One of the two is required (400 otherwise).

**Success (200)**: `{ "status": "success", "data": { "handedOver": [{ "courseId", "courseName", "toTeacherId" }] }, "message": "Classes handed over." }`. Doing it again, when nothing is left, succeeds and writes nothing more; one audit row `CLASSES_HANDED_OVER` is written when classes moved.

**Errors**: 404 `USER_NOT_FOUND`; 409 `TEACHER_STILL_ACTIVE` (an active teacher's classes move with the deactivation or role change, not here); 400 `INVALID_HANDOVER_TARGET`, `HANDOVER_COURSE_NOT_OWNED`; 409 `HANDOVER_SLOT_CONFLICT`.

### POST `/staff`

Owner-only creation of a `TEACHER`, `ADMIN` (front desk) or `MARKER` account. It replaces the old "register as a student, then promote" route, which left a student record and an LMS card behind; that route still works but is deprecated. Owners are never created here (operator command, doc 10) and students register themselves.

**Required header:** `Idempotency-Key: <uuid>`. A replay of the same key returns the status of the first answer with a placeholder body that does **not** contain the password; the response carries `Cache-Control: no-store`.

**Request body**

```json
{ "name": "Nimal Perera", "email": "nimal@example.com", "phone": "0771234567", "role": "TEACHER", "currentPassword": "the owner's own password" }
```

`phone` is optional (Sri Lankan format). `role` is `TEACHER`, `ADMIN` or `MARKER`; `SUPER_ADMIN` and `STUDENT` are validation errors. `currentPassword` is the owner's own password (step-up) and is required while `identity.stepUp.required` is on and `STAFF_CREATE` is in `identity.stepUp.actions` (both defaults). The email is lowercased. Unknown fields are dropped: the caller cannot choose the password or waive the forced change.

**Success (201)**

```json
{ "status": "success", "data": { "user": { "id": "uuid", "name": "Nimal Perera", "email": "nimal@example.com", "role": "TEACHER", "phone": "0771234567" }, "temporaryPassword": "…", "mustChangePassword": true }, "message": "Staff account created. Give the temporary password to the new user; it is not shown again." }
```

The account is created active with `mustChangePassword = true` and `setupCompleted = true` (no NIC photos or institute cards), so the new user can sign in only to the forced password-change flow until they choose a password. The temporary password has `identity.tempPassword.length` characters (default 10). One audit row (`STAFF_ACCOUNT_CREATED`, metadata `{ role }`) is written in the same transaction as the account; neither the password nor its hash is stored in it.

**Errors**

- 400 validation error, missing `Idempotency-Key`, or `INVALID_STAFF_ROLE`
- 401 auth middleware error
- 403 `FORBIDDEN_ROLE` (route guard), `STEP_UP_REQUIRED` (no `currentPassword`) and `ACTOR_PASSWORD_INVALID` (wrong password; 403, not 401, so the owner's session is not ended)
- 409 `EMAIL_ALREADY_EXISTS`

### POST `/students`

Front-desk registration of a walk-in student, from the paper slip the student or guardian fills in. The student gets an index number, a card (`LMS-` barcode) and a one-time password to print on the registration slip. Students who can use a phone at home still register themselves (`POST /auth/register`); this route exists for the ones who cannot.

**Required header:** `Idempotency-Key: <uuid>`. A replay of the same key returns the status of the first answer with a placeholder body that does **not** contain the password; the response carries `Cache-Control: no-store`.

**Who:** `ADMIN` (front desk) and `SUPER_ADMIN`. Teachers, markers and students get 403.

**Request body** (strict: an unknown key, including `nic`, `password` and `role`, is a 400)

```json
{
	"email": "student@example.com",
	"name": "Nimal Perera",
	"dateOfBirth": "2008-04-12",
	"phone": "077 123 4567",
	"guardianName": "Kamal Perera",
	"guardianMobile": "071 234 5678",
	"guardianConsent": true,
	"address": "12 Temple Road",
	"city": "Kandy",
	"duplicateOverrideReason": "Twin brother, same phone"
}
```

Field rules are the same as `POST /auth/register` (mobile spellings, `+947XXXXXXXX` storage, birth date, guardian rules for a minor). The clerk met the guardian, so `guardianConsent: true` is the front desk's confirmation and the audit row says `guardianConsentSource: FRONT_DESK`. The desk is **not** capped per phone: a family registers together.

**Possible duplicates.** Unless `identity.register.duplicateWarning` is off, the same mobile (the student's or the guardian's, matched in any stored spelling) on an account with a similar name (same name ignoring case and spacing, one name contained in the other, or a small spelling difference) stops the request with 409 `POSSIBLE_DUPLICATE` and `data.matches: [{ id, name, indexNumber }]`. Nothing is created. A sibling with a different name on the same number is not flagged. The clerk checks the match and repeats the request with `duplicateOverrideReason` (3-300 characters); the reason and the matched index numbers go into the audit row.

**Success (201)**

```json
{ "status": "success", "data": { "user": { "id": "uuid", "indexNumber": "…", "name": "Nimal Perera", "email": "student@example.com", "role": "STUDENT", "barcode": "LMS-…", "mustChangePassword": true, "setupCompleted": true }, "temporaryPassword": "…", "mustChangePassword": true }, "message": "Student registered. Give the temporary password to the student; it is not shown again." }
```

The account is created active with `mustChangePassword = true` and `setupCompleted = true`: the student signs in with the printed password and may only change it (403 `PASSWORD_CHANGE_REQUIRED` elsewhere). One audit row (`STUDENT_REGISTERED_BY_STAFF`) is written in the same transaction as the account; neither the password nor its hash is stored in it.

**Errors**

- 400 validation error, missing `Idempotency-Key`, `GUARDIAN_REQUIRED`, `GUARDIAN_CONSENT_REQUIRED`, `INVALID_DATE_OF_BIRTH`
- 401 auth middleware error
- 403 `FORBIDDEN_ROLE`
- 409 `EMAIL_ALREADY_EXISTS`, `POSSIBLE_DUPLICATE`, `CODE_UNAVAILABLE` (the card could not be allocated; retry)

### PATCH `/:id/contact`

`ADMIN` or `SUPER_ADMIN`, target a `STUDENT` (`403 FORBIDDEN` for any other account, `409 ACCOUNT_DEACTIVATED` for a deactivated one). Changes the student's own mobile (`phone`) and/or the guardian's (`guardianMobile`). Numbers decide who hears about fees, results and attendance, so a student cannot swap theirs (see `profile.endpoints.md`); the front desk does it in person or after calling the number on file. Each number is validated as a Sri Lankan mobile and stored as `+947XXXXXXXX`; `null` removes it.

In one transaction, serialized per student, the number is saved and one `CONTACT_CHANGED_BY_STAFF` audit row names who changed which fields and how identity was checked (it holds no phone numbers). After it commits, the **old** number (student's or guardian's) is sent an SMS notice that it was changed (`identity.notifyOldPhoneOnChange`, on by default; a missing old number or a failed notice never undoes the change) and the student's profile-complete flag is recomputed (clearing the only way to reach a family makes the profile incomplete).

**Required header:** `Idempotency-Key: <uuid>`, bound to the caller, the method and the URL.

**Request body** (strict; at least one of `phone`, `guardianMobile`)

```json
{ "phone": "077 222 0002", "guardianMobile": null, "identityCheck": "IN_PERSON_CARD" }
```

`identityCheck`: `IN_PERSON_CARD` | `GUARDIAN_PHONE` | `OWNER_KNOWS`.

**Success (200, `Cache-Control: no-store`)**: `{ "status": "success", "data": { "user": { "id", "name", "indexNumber" }, "changed": ["phone"] } }`. `409 CONTACT_UNCHANGED` when the number is already on file (an older `07x` row matches the same number typed as `+94`).

### PATCH `/:id/home-branch`

`SUPER_ADMIN` only. Sets the branch the scanner and the cash desk start on for a front desk or owner account (the owner's own included). It is a default: nothing is restricted by it. The owner's user list rows and full record, and `GET /auth/me`, carry `homeInstituteId`; the front desk's view of other accounts does not.

**Required header:** `Idempotency-Key: <uuid>`, bound to the caller, the method and the URL.

**Request body**: `{ "instituteId": "uuid" }`, or `{ "instituteId": null }` to clear (the key is required).

**Success (200):** `{ "status": "success", "data": { "id": "uuid", "homeInstituteId": "uuid" }, "message": "Home branch saved." }`. A change writes one `HOME_BRANCH_CHANGED` audit row with the old and new branch ids; saving the same value writes nothing.

**Errors:** 400 validation error, or `HOME_BRANCH_NOT_APPLICABLE` (setting a branch on another role or a deactivated account; clearing works on any account), 403 `FORBIDDEN_ROLE`, 404 `USER_NOT_FOUND`, `INSTITUTE_NOT_FOUND` (unknown, inactive or another organization's).

### GET `/:id/institute-cards`

`ADMIN` or `SUPER_ADMIN`, target a `STUDENT` (`403` for any other account, `404` for an unknown id). The student's institute cards (`StudentBarcode`) with the institute named, so a lost one can be taken out of use. `Cache-Control: no-store` (codes are credentials).

```json
{ "status": "success", "data": [ { "id": "uuid", "barcode": "NUG-4821", "institute": { "id": "uuid", "name": "Nugegoda", "code": "NUG" } } ], "count": 1 }
```

### POST `/:id/institute-cards/:cardId/retire`

`ADMIN` or `SUPER_ADMIN`. Takes one institute card out of use for good: its code goes on the retired list (never issued again to anyone, and a scan answers `409 CARD_REPORTED_LOST` to staff) and the card row is removed. The card is looked up by id **and** student, so another student's card id is `404 STUDENT_BARCODE_NOT_FOUND`; retiring twice is `404` the second time. Serialized with a reissue of the same student. One `INSTITUTE_CARD_RETIRED` audit row names the reason, how identity was confirmed and the institute, never the code. A student can still remove their own card (`DELETE /users/me/institute-barcodes/:id`), which frees the code instead of retiring it.

**Required header:** `Idempotency-Key: <uuid>`, bound to the caller, the method and the URL.

**Request body** (strict, both required): `reason` is one of `LOST_CARD`, `LOST_PHONE`, `STOLEN`, `OTHER` and `identityCheck` one of `IN_PERSON_CARD`, `GUARDIAN_PHONE`, `OWNER_KNOWS`.

**Success (200, no-store):** `{ "status": "success", "data": { "retired": true } }`. `409 CARD_CODE_SHARED` when the card's value is also the student's LMS card code (a retire would leave it alive through that card): use `POST /:id/report-lost` instead.

### POST `/:id/report-lost`

A student's card or phone is lost. `ADMIN` or `SUPER_ADMIN`, target a `STUDENT` (`403 FORBIDDEN` for any other account, `409 ACCOUNT_DEACTIVATED` for a deactivated one). In one transaction: a new random code is drawn (`attendance.code.length`), the old code is retired for good, every session of the student ends (`tokenVersion` bump, refresh tokens deleted), and one `CARD_REPORTED_LOST` audit row records who asked, the reason and how identity was confirmed (never a code). Concurrent reissues of one student are serialized.

**Required header:** `Idempotency-Key: <uuid>`, bound to the caller, the method and the URL (a repeat by the same caller replays the answer; another caller's identical key does not). A replayed answer is `Cache-Control: no-store`, like the original.

**Request body** (strict: staff cannot choose the new code)

```json
{ "reason": "LOST_CARD", "identityCheck": "IN_PERSON_CARD" }
```

`reason`: `LOST_CARD` | `LOST_PHONE` | `STOLEN` | `OTHER`. `identityCheck`: `IN_PERSON_CARD` | `GUARDIAN_PHONE` | `OWNER_KNOWS` (as for a staff-assisted password reset).

**Success (200, `Cache-Control: no-store`)**

```json
{ "status": "success", "data": { "user": { "id": "uuid", "name": "Kasun", "indexNumber": 12 }, "barcode": "7Q2M9XK4TD" }, "message": "Card reissued. The old card no longer works." }
```

The reissue fee is a counter matter; no ledger entry is written. If the student also holds an institute card with the same value as the retired code, that row is removed so the old code cannot stay alive through it.

### POST `/generate-missing-codes`

`SUPER_ADMIN` only; `Idempotency-Key` required and bound to the caller, the method and the URL (the answer holds card codes). Gives every active student who has no card code a random one and returns the list to print (idempotent: a second call finds nobody; serialized by a lock; at most 200 students per call, `remaining: true` means call again).

```json
{ "status": "success", "data": [ { "id": "uuid", "name": "Kasun", "indexNumber": 12, "barcode": "7Q2M9XK4TD" } ], "count": 1, "remaining": false }
```

Writes one `MISSING_CODES_GENERATED` audit row with the count. The answer is `Cache-Control: no-store`. The Users page has an owner dialog ("Generate missing codes") that calls this, lists who got which code and prints one card per page.

### POST `/:id/reset-password`

Staff-assisted password reset for an account holder who forgot the password. Generates a one-time temporary password, forces a change at next sign-in, and ends every session of the target.

**Required header:** `Idempotency-Key: <uuid>`. Missing or malformed keys return 400. A replay of the same key returns `200` with a placeholder body that does **not** contain the password (the secret is never stored or replayed); the response itself carries `Cache-Control: no-store`.

**Who may reset whom:** `ADMIN` (front desk) resets `STUDENT` targets only. `SUPER_ADMIN` resets any other non-self target except another `SUPER_ADMIN` (owner recovery stays an operator command, doc 10). Nobody resets their own account here; use the change-password flow. A deactivated target must be activated first.

**Request body**

```json
{ "identityCheck": "IN_PERSON_CARD", "currentPassword": "actor's own password (staff targets only)" }
```

`identityCheck` is one of `IN_PERSON_CARD`, `GUARDIAN_PHONE`, `OWNER_KNOWS` and is recorded in the audit row (action `PASSWORD_RESET_BY_STAFF`, metadata `{ identityCheck }`, never the password). A staff target (not a student) requires the actor's own `currentPassword` (step-up) while `identity.stepUp.required` is on and `STAFF_PASSWORD_RESET` is in `identity.stepUp.actions`.

**Success (200)**

```json
{ "status": "success", "data": { "temporaryPassword": "…", "mustChangePassword": true }, "message": "Password reset. Give the temporary password to the account holder; it is not shown again." }
```

The temporary password has `identity.tempPassword.length` characters (default 10) from an alphabet without `0 O 1 l I`. The target's `passwordChangedAt` is not touched, so a reset does not start the self-service cooldown, and the forced change is exempt from the cooldown.

**Errors**

- 400 validation error or missing `Idempotency-Key`
- 401 auth middleware error
- 403 `FORBIDDEN_ROLE` (route guard) or `FORBIDDEN` (target not allowed, or self)
- 403 `STEP_UP_REQUIRED` (staff target without `currentPassword`) and `ACTOR_PASSWORD_INVALID` (wrong password; 403, not 401, so the actor's session is not ended)
- 404 `USER_NOT_FOUND`
- 409 `ACCOUNT_DEACTIVATED`
- 409 `TARGET_CHANGED` (the account's role changed while the reset ran; retry)
- 429 `RESET_LIMIT_ACTOR` (`identity.reset.maxPerActorPerDay`, default 40) and `RESET_LIMIT_TARGET` (`identity.reset.maxPerTargetPer24h`, default 3), counted from the audit rows of the last 24 hours

### PATCH `/:id/barcode`

Assigns a specific barcode to a user (a pre-printed card). The code is trimmed printable ASCII, 3–50 characters, never the closed `LMS-<number>` format, never a code that was retired, and never a code the student already holds as an institute card. When it **replaces** an existing code, the previous code is retired for good (scanning it answers `CARD_REPORTED_LOST` to staff) and the account's sessions end; saving the same code again changes nothing. For a lost card or phone use `POST /:id/report-lost`, which draws a new random code.

**Required header:** `Idempotency-Key: <uuid>` — a fresh v4 UUID per request. Missing or malformed
keys return 400. The key is bound to the caller, the method and the URL: the same caller repeating the same request gets the
stored response, and anyone else presenting the same key does not (the answer is shaped by role). The same applies to
`PATCH /:id/status` and `PATCH /:id/role`.

**Request body**

```json
{
	"barcode": "BC-2026-001"
}
```

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" },
	"message": "Barcode assigned successfully."
}
```

**Errors**

- 400 validation error
- 401 auth middleware error
- 403 forbidden (role guard)
- 403 `FORBIDDEN` — actor is `ADMIN` and target is `ADMIN`/`SUPER_ADMIN` (same guard as `/:id/status`)
- 404 `USER_NOT_FOUND` (service error shape)
- 409 `CODE_UNAVAILABLE` — the code is held by another user as an LMS card or an institute card (compared case-insensitively), or is in the reserved `LMS-<number>` format other than the user’s own default card. The message never names the other holder. Re-assigning an existing code is checked against other holders.
