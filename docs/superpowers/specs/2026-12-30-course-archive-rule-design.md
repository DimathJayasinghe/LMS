# One archive rule for courses, subjects and institutes (Wave 1b Task 14)

Decision: D-STRUCTURE-5 (`context/documents/19-owner-decisions-2026-11-20.md`). Closes F-106 and F-109.

## Intent

`Course.isActive = false` means five different things today. It should mean one: **archived, gone from the student world**,
with enrollments and payments untouched so that un-archiving brings everything back.

## Rules

1. **Archiving** (`isActive` true to false) by the owner or the owning teacher is refused while the course has an active
   enrollment: `409 COURSE_HAS_ACTIVE_ENROLLMENTS` with the count. There is no "ended" batch until Wave 2 T16, so today
   the way through is to cancel the enrollments first. The count and the change happen in one transaction that locks the
   course row, so an enrolment cannot slip in between.
2. **Un-archiving** is allowed to the owner and the owning teacher.
3. **A student** gets nothing from an archived course: not in any list or detail, no sessions, modules, recordings, live
   tokens, stream, new enrolment or exam sitting. The content gate (`access.service`) carries the rule, so every path that
   goes through it follows.
4. **No sessions are generated** (weekly job, owner or teacher), and the entrance scan does not match a student to one.
5. **Money:** owed and due figures already ignore archived courses (one definition, `outstandingWhere`). Collected revenue
   keeps counting what was paid. The desk's collect flow is unchanged: with rule 1 an archived course has no active
   enrollment to collect for.
6. **Staff** (owner and owning teacher) still read and manage the course. Lists leave archived courses out unless
   `includeInactive=true`, honoured for the owner and for a teacher's own courses only. The front desk never sees them.
7. **Subjects** cannot be deactivated while they have an active course (`409 SUBJECT_HAS_ACTIVE_COURSES`, count).
8. **Institutes** cannot be deactivated while an active timetable slot or an exam audience of an active course that has not
   ended refers to them (`409 INSTITUTE_IN_USE`, both counts). A new slot cannot be put at an inactive institute, and a
   course cannot be created or activated under an inactive subject.

## Approaches

| Approach | Trade-off |
|---|---|
| Filter at the gate and at each student-facing query, plus a guard on the change (chosen) | No schema change, reversible by flipping the field; each query needs its own test |
| Cascade: switch off slots and enrollments when archiving | Un-archive cannot tell what was off before; rejected in the decision |
| Prisma middleware adding the filter everywhere | Hides the rule, and would also hide archived courses from the staff who must manage them |

## Screens

- Class list: archived courses carry an "Archived" badge; owner and teacher get a "Show archived" switch.
- Class edit: the "Active" checkbox keeps its place and says what turning it off does; a refusal shows the server's count.
- After a teacher or owner archives, a notice offers Undo (shared `notify()`).
- Subjects and institutes: a refused deactivation shows the server's message with its counts.

## Existing data

`backend/src/scripts/report-archived-with-enrollments.ts` lists inactive courses that still have active enrollments. Those
students lose access when this ships, which is the decided behaviour; the report is run before release so the owner knows.

## Not covered

Ending a batch (`endedOn`, Wave 2 T16), substitute teachers, and linking courses to institutes.
