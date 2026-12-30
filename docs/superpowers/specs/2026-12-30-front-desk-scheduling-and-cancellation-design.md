# Front-desk scheduling limits and cancelling a session (Wave 1b Task 13, part 1)

Plan: `docs/superpowers/plans/2026-11-20-wave-1b-identity-attendance-structure-and-drivers.md`, Task 13.
Owner decision: D-STRUCTURE-2 (scheduling is a teacher and owner job; the desk may only cancel or restore one session).

Task 13 ships in two pull requests. This one covers scheduling and cancellation. The second covers the home branch and
the branch recorded on attendance marks.

## Behaviour

- Creating, editing and deleting timetable slots and class sessions, and generating sessions, is for the owner and the
  owning teacher. The front desk keeps every read.
- `POST /api/classes/:classId/sessions/:sessionId/cancel` (body `{ reason }`, 1 to 300 characters) and `.../restore`
  are for the owner, the front desk and the owning teacher. Both are written to the audit log.
- After a session has ended, only the owner may cancel or restore it, because that rewrites who was absent. Before it
  ends, check-ins already recorded stay and do not block cancelling (the teacher did not arrive).
- Cancelling twice, or restoring a session that is not cancelled, returns the session unchanged and logs nothing.
- A deleted session answers 404.
- New columns, all optional: `ClassSession.cancelledAt`, `cancelReason`, `cancelledById`.

## Every reader of class sessions

| Reader | A cancelled session is |
|---|---|
| Class schedule, one session, upcoming timetable | shown and marked; the reason is sent to staff only |
| Public upcoming list (no sign-in) | left out |
| Door scan (chosen or automatic), manual mark | refused or skipped |
| Live class: schedule and join | refused |
| Zoom join webhook, watching its recording | records no attendance |
| Zoom reconciliation | refused |
| Roster attendance percentage | not counted as a held session |
| Owner console, today's classes | shown and marked, with no attendance counts |
| Learner's next session | skipped |
| Hand-over check for a leaving teacher | not counted as upcoming |
| Timetable generation | unchanged: the row exists, so it is not created again |
| Attendance history, recordings | unchanged |

## Not covered

- The in-app notice to the owning teacher: no existing notification type fits, so it waits for Wave 2 T15.
- The Zoom meeting of a cancelled session is kept, so that restoring works.
- Home branch and the branch on marks (second pull request).
