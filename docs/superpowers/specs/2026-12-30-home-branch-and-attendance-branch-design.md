# Home branch and the branch recorded on attendance (Wave 1b Task 13, part 2)

Settled by D-STRUCTURE-2 (doc 19). Closes F-116 and the UI half of F-37. A home branch is only a default, never a
permission boundary.

## Home branch

- `User.homeInstituteId`, nullable, `SetNull`, migration `user_home_institute`.
- `PATCH /api/users/:id/home-branch` `{ instituteId: uuid | null }`: owner only, audit-logged, actor idempotency.
  Targets: front desk and owner accounts (they work the desk). Other roles `400 HOME_BRANCH_NOT_APPLICABLE`.
  Unknown or inactive branch `404 INSTITUTE_NOT_FOUND`. Same value again changes and logs nothing.
- Returned by `/auth/me` and in the owner's user list rows. Set from a "Home branch" item in the Users table.
  Not part of staff creation.

## One desk branch

The scanner and the cash desk each remembered their own branch on the device, so they could disagree on one desk.
They now share one value: **the branch picked on this device, else the user's home branch, else none.** Picking
"No branch" is remembered and is not overridden by the home branch. A home branch that is no longer active is
ignored. The old cash-desk storage key is dropped (nothing is hosted yet).

## Attendance marks

- `POST /attendance/manual` takes an optional `instituteId`. When sent it is checked like a scan: unknown or
  inactive `404 INSTITUTE_NOT_FOUND`, a session whose slot is at another branch `409 SESSION_INSTITUTE_MISMATCH`.
  Scan and manual share one assertion.
- Recorded on the row: the branch sent, else the slot's branch, else none. A staff edit never overwrites a branch
  already recorded.
- The scanner's "Mark by name" sends its branch. The class page (teacher, owner, front desk) does not have one and
  relies on the session's.
- Optional rather than required (the register said required): a mark without it records the session's own branch,
  so leaving it out cannot record a wrong one.
- Online joins and recording watches record no branch.

## Sessions at the branch

- Session answers carry `instituteId` (the timetable slot's, until Wave 2 T12 puts it on the session).
- The scanner's session list shows sessions at the chosen branch plus those with no branch, today's first, and
  preselects today's when there is exactly one.

## Not covered

The class list on the scanner is not filtered by branch (courses have no branch until Wave 2). No branch scoping of
any read or write.
