# Account Setup API Endpoints

> Profile completion for students, plus optional per-institute barcode registration. **NIC photos are no longer
> collected** (decision D-IDENTITY-1, 2026-11-20; removed in Wave 1b Task 6): nothing read them, and identity is
> established by the front-desk visit. `User.setupCompleted` is now a **profile-completeness flag computed on write**, and
> it is enforced by the API (`PROFILE_INCOMPLETE`), not only by the browser redirect in `(app)/layout.tsx`.

## Base URL

```
http://localhost:5000/api/users/me
```

## Two identifiers — do not conflate them

| Identifier | Field | Issued by | Scope | Purpose |
|---|---|---|---|---|
| **LMS QR** | `User.barcode` | The LMS itself, **automatically at registration** (decision 2026-07-10), as a random code since 2026-12-23 | Globally unique; the `LMS-<number>` format is closed: no writer issues it any more | Shown as a QR in-app (`/attendance`); scanned at any LMS-operated entrance. |
| **Institute barcode** | `StudentBarcode` | Each physical institute's own pre-existing card system | The database constraint is per institute (`@@unique([instituteId, barcode])`), but the service refuses any value another student already holds, at any institute or as an LMS card (2026-11-21, audit F-07) | A student types in a code an institute *already gave them* on a physical card — this is a plain text field, never a scan/photo, in our UI. |

`User.barcode` is a **random 10-character Crockford base32 code** (`attendance.code.length`, 8 to 16), drawn from the system CSPRNG
when the account is created and checked against every live and retired code in the same transaction (a collision is redrawn,
never returned). The index number is printed beside the QR so a clerk can still find a student by hand. Cards issued before
2026-12-23 carry the sequential `LMS-<indexNumber padded to 6 digits>` code (for example `LMS-000123`); they keep working while
`attendance.code.acceptLegacyFormat` is on (the default) and are replaced lazily when a card is reissued, not by a forced
reprint. The owner switches the setting off once cards have been replaced. A lost card or phone is handled by
`POST /users/:id/report-lost` (see `users.endpoints.md`): it retires the old code for good and signs the student out. Staff can
still set a specific code on `PATCH /api/users/:id/barcode` (a pre-printed card); that retires the previous code too.

## When is a profile complete?

`setupCompleted` is `true` when somebody can be reached on a mobile (the student's own **or** a guardian's) and, for a
minor (under `identity.minorAgeYears`, 18), a guardian with a name, a mobile and a recorded consent exists. The server
recomputes it whenever any of that changes: at registration (self or front desk) and when the student saves their mobile on
`PATCH /users/me/profile`. A student with no birth date on file (older rows) is judged on reachability alone and is listed
for the front desk by the **Missing details** filter, `GET /users?missingDetails=true` (students with no birth date or
nobody to reach, read from the stored data, not from this flag). Existing students were backfilled to `true` when this
shipped, so nobody was locked out. A guardian's details and consent are captured on the signup form (`guardianConsent: true`, which the guardian is expected to give) or by the front desk (`POST /users/students`); a student with no guardian on record cannot become complete by editing their own profile.

## What an incomplete profile blocks

`403 PROFILE_INCOMPLETE` (middleware `requireSetupCompleted`; the flag is read with the session check, so it costs no query):

| Route | Why |
|---|---|
| `POST /enrollments` (as `STUDENT`) | enrolling |
| `POST /class-sessions/:sessionId/live/token` | joining a live class |
| `GET /videos/:id/stream` | playing a recording |
| `POST /submissions` | starting an exam sitting |
| `GET /exams/:id` (as `STUDENT`) | reading an exam: the paper link and the questions are delivered here during the sitting window |

Not gated, on purpose or not yet: the exam list, class material links (`/classes/:id/modules/...`, a follow-up), and the other read-only lists. **The API never blocks payment initiation** (a parent must always be able to pay), finishing an exam upload that
was already started, or any staff role.

> **Known limit:** the frontend `(app)` layout still redirects an incomplete student to `/auth/account-setup` ("Complete your
> profile") before any other screen, including Payments, so a student who is incomplete cannot open the payments page until
> the profile is finished. Exempting `/payments` from that redirect is a follow-up. Also, gating `GET /exams/:id` hides past
> exam detail and results from an incomplete student.

## Endpoints Summary

| Method | Path | Roles | Description |
|--------|------|-------|--------------|
| `GET` | `/institute-barcodes` | `STUDENT` | Lists the caller's own per-institute barcodes. |
| `POST` | `/institute-barcodes` | `STUDENT` | Registers a barcode for one institute. |
| `DELETE` | `/institute-barcodes/:barcodeId` | `STUDENT` | Removes one of the caller's own barcodes. |

A student adds their **first** mobile through `PATCH /api/users/me/profile` (`profile.endpoints.md`); the answer carries the recomputed
`setupCompleted`. Once a number is on file the student cannot change it themselves: the setup page shows it read-only and says to ask the front desk.

`GET /api/institutes` (any authenticated user, auto-filtered to `isActive: true` for non–`SUPER_ADMIN`
— see `institutes.endpoints.md`) is what the frontend's institute picker calls; nothing new was added there.

> **Removed (2026-12-23):** `POST /users/me/nic/upload-url` and `POST /users/me/nic/confirm`. `GET /auth/me` no longer
> returns `nicFrontUploaded` / `nicBackUploaded`. The `nicFrontUrl` / `nicBackUrl` columns stay until the photos are purged
> (below); a later migration drops them. The setting `identity.collectNicPhotos` was not added: with the endpoints gone it
> would switch nothing, and a reviewer view must exist before any photo collection could return.

## Purging the NIC photos collected earlier

`npm run ops:purge-nic-photos` (in the stack: `docker compose exec backend node dist/scripts/purge-nic-photos.js`) is
**report-only** by default: it counts students with photos, lists object keys (first 50, `--list-limit`), counts objects with
no database pointer, and changes nothing. With `--enforce` it refuses to run unless a backup newer than
`--max-backup-age-hours` (default 24) exists under `--backup-dir` (default `/backups`) and the storage key can delete (a probe
on a key that does not exist). Then it deletes every object under `nic/`, clears `nicFrontUrl` / `nicBackUrl` only for students
whose objects are all gone, and writes one `NIC_PHOTOS_PURGED` audit row. It is irreversible: run the report first, and the
enforce run as a separate, owner-approved step. Runbook: `context/documents/12-data-backup-and-recovery.md`.

---

## `GET /institute-barcodes` / `POST /institute-barcodes` / `DELETE /institute-barcodes/:barcodeId`

Self-scoped CRUD over the caller's own `StudentBarcode` rows. Codes are trimmed printable ASCII, 1–50 characters.

**`POST` request** (the value may not be the student's own card code, in any letter case: `409 CODE_UNAVAILABLE`)
```json
{ "instituteId": "uuid", "barcode": "NUG-4821" }
```

**Success (201)** — the created row, with the institute joined:
```json
{
  "status": "success",
  "data": {
    "id": "uuid",
    "barcode": "NUG-4821",
    "instituteId": "uuid",
    "institute": { "id": "uuid", "name": "Nugegoda Center", "code": "NUG", "city": "Nugegoda" },
    "createdAt": "...",
    "updatedAt": "..."
  },
  "message": "Institute barcode registered."
}
```

**Errors**

| Code | Status | Cause |
|---|---|---|
| `INSTITUTE_NOT_FOUND` | 404 | Institute doesn't exist or `isActive: false` |
| `STUDENT_BARCODE_EXISTS` | 409 | Caller already registered a barcode for this institute — remove it first to change it (one barcode per student per institute, `@@unique([userId, instituteId])`) |
| `CODE_UNAVAILABLE` | 409 | That code is already held by another student (as an LMS card or an institute card at **any** institute, compared case-insensitively) or is in the reserved `LMS-<number>` format. The message is generic and never names the holder. Replaces `BARCODE_TAKEN_AT_INSTITUTE` (2026-11-21) |
| `STUDENT_BARCODE_NOT_FOUND` | 404 | `DELETE` on a barcode that doesn't exist or isn't the caller's own (ownership-scoped, not just existence) |

The ownership check was verified end-to-end on the production stack (student B gets 404, not 403,
deleting student A's row — existence is deliberately not confirmed to a non-owner).

---

## Known follow-ups (flagged, not built)

- **Fraud / abnormal-account detection.** Nothing validates identity beyond the front-desk visit and the database-level
  `@unique` on `nic` (no two accounts can share an NIC number; only `SUPER_ADMIN` records one). There is no detection of
  abnormal account-creation patterns (many accounts from one device or address in a short window). Needs real usage data
  before designing.
- **Dropping the photo columns.** After the enforce purge, a contract migration removes `nicFrontUrl` and `nicBackUrl`.
