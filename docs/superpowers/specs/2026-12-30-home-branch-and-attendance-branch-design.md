# Home branch and the branch recorded on attendance (Wave 1b Task 13, part 2)

Settled by D-STRUCTURE-2 (doc 19). Closes F-116 and the UI half of F-37. A home branch is only a default, never a
permission boundary.

## Home branch

- `User.homeInstituteId`, nullable, `SetNull`, indexed, migration `user_home_institute`.
- `PATCH /api/users/:id/home-branch` `{ instituteId: uuid | null }`: owner only, audit-logged, actor idempotency.
  Setting a branch needs an active front-desk or owner account (they work the desk; the owner's own row included),
  otherwise `400 HOME_BRANCH_NOT_APPLICABLE`. Clearing (`null`) works on any account, so a role change or a
  deactivation leaves nothing stuck. A branch that is unknown, inactive or of another organization is
  `404 INSTITUTE_NOT_FOUND`. Unknown user `404 USER_NOT_FOUND`. The same value again changes and logs nothing.
- Returned by `/auth/me` and in the owner's user list rows only (not the desk view). Set from a "Home branch" item
  in the Users table. Not part of staff creation.

## One desk branch

The scanner and the cash desk each remembered their own branch on the device, so they could disagree on one desk.
They now share one value, stored per user (a shared desk browser must not stamp one clerk's cash to another's pick):

- **This user's pick on this device, else their home branch, else none.** A branch that is not in the active list is
  ignored (the owner's institute list includes inactive ones).
- "Never picked" and "picked No branch" differ. "No branch" exists only on the cash desk and is remembered there,
  over the home branch. The scanner needs a branch, so it falls back to the home branch instead, and its blank
  placeholder writes nothing.
- The old storage keys are dropped (nothing is hosted yet).

## Attendance marks

- `POST /attendance/manual` takes an optional `instituteId`. When sent it is checked like a scan: unknown or
  inactive `404 INSTITUTE_NOT_FOUND`, a session whose slot is at another branch `409 SESSION_INSTITUTE_MISMATCH`.
  Scan and manual share one assertion. It runs after the teacher's course check.
- Recorded on the row:
  - a new row from a manual mark: the branch sent, else the slot's branch, else none;
  - a staff edit of an existing row: only fills an empty branch, and only from a branch that was sent (so a row from
    an online join or a recording watch does not gain the slot's branch);
  - `EXCUSED`: none, the student was not there.
- The scanner's "Mark by name" sends its branch. The class page (teacher, owner, front desk) does not have one.
- Optional rather than required: doc 19 and the plan ask for the same check, not a required field, and a mark
  without it records the session's own branch, so leaving it out cannot record a wrong one.
- Online joins and recording watches record no branch.

## Sessions at the branch

- Session answers carry `instituteId` (the timetable slot's, until Wave 2 T12 puts it on the session).
- The scanner's session list shows sessions at the chosen branch plus those with no branch, today's first, and
  preselects today's when there is exactly one. "Today" is the organization's time zone.

## Not covered

The class list on the scanner is not filtered by branch (courses have no branch until Wave 2). No branch scoping of
any read or write.
