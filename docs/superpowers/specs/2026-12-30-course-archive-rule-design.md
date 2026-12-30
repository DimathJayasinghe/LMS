# One archive rule for courses, subjects and institutes (Wave 1b Task 14)

Decision: D-STRUCTURE-5 (`context/documents/19-owner-decisions-2026-11-20.md`). Closes F-106 and F-109.

## Intent

`Course.isActive = false` means five different things today. It should mean one: **archived, gone from the student world**,
with enrollments and payments untouched so that un-archiving shows everything again. Students removed before the archive
(rule 1) must be enrolled again.

## Rules

1. **Archiving** (`isActive` true to false) by the owner or the owning teacher is refused while the course has an active
   enrollment: `409 COURSE_HAS_ACTIVE_ENROLLMENTS` with the count (deactivated students are not counted). There is no
   "ended" batch until Wave 2 T16, so today the way through is for the class teacher, owner or front desk to remove the students from the
   class's student list. Guards fire on a change only: editing an already archived course
   never answers 409.
2. **Un-archiving** is allowed to the owner and the owning teacher.
3. **A student** gets nothing from an archived course: not in the class, enrollment, timetable or exam lists or any detail,
   no sessions, modules, recordings, live tokens, stream, new enrolment or exam sitting. The content gate
   (`access.service`, both enrollment queries) carries the rule; queries that read enrollments directly add it themselves.
   Their own
   past results and attendance for the course are hidden with it. Their **payment history and receipts stay visible**.
4. **No sessions are generated** (weekly job, owner or teacher), and the entrance scan does not count the enrollment.
5. **Money:** owed and due figures already ignore archived courses (`outstandingWhere`). Collected revenue keeps counting
   what was paid. No new payment is taken for an archived course: online checkout and the desk answer
   `409 COURSE_ARCHIVED`, and bulk upload already reports it per row. A PayHere notification for a payment started before
   the archive still settles.
6. **Staff** (owner and owning teacher) still read and manage the course, including its detail page. Lists leave archived
   courses out unless `includeInactive=true`, honoured for the owner and for a teacher's own courses only (ignored for other roles). Screens that
   filter past records (reports, exams, submissions, attendance reports) ask for them. The front desk never sees them.
7. **Subjects** cannot be deactivated while they have an active course (`409 SUBJECT_HAS_ACTIVE_COURSES`, count). A course
   cannot be created, moved or un-archived under an inactive subject.
8. **Institutes** cannot be deactivated while an active timetable slot or an exam audience of an active course that has not
   ended refers to them (`409 INSTITUTE_IN_USE`, both counts). A slot cannot be created or moved to an inactive institute, nor a
   physical exam audience set on one.
9. **No races.** Each rule checks and writes in one transaction that locks the parent row, on **both** sides: archive and
   enrol (create and reactivate) lock the course; subject deactivation and course create or un-archive lock the subject;
   institute deactivation, slot create or move and exam audiences lock the institute.

## Approaches

| Approach | Trade-off |
|---|---|
| Filter at the gate and at each student-facing query, plus a guard on the change (chosen) | No schema change, reversible by flipping the field; each query needs its own test |
| Cascade: switch off slots and enrollments when archiving | Un-archive cannot tell what was off before; rejected in the decision |
| Prisma middleware adding the filter everywhere | Hides the rule, and would also hide archived courses from the staff who must manage them |

## Screens

- Class list: archived courses carry an "Archived" badge; owner and teacher get a "Show archived" switch.
- Class edit: the "Active" checkbox keeps its place and says what turning it off does; a refusal shows the server's count.
- Student list: the class teacher, owner and front desk get a "Remove" action per student, with a confirmation. A refused archive links
  to the list ("Open student list").
- After a teacher or owner archives, a notice offers Undo. The shared `notify()` gains an optional action for this.
- Subjects and institutes: a refused deactivation shows the server's message with its counts.

## Existing data

`backend/src/scripts/report-archived-with-enrollments.ts` lists inactive courses that still have active enrollments. Those
students lose access when this ships, which is the decided behaviour. The script is run on a disposable stack before merge,
and **must be run on the real database before release** so the owner knows who is affected.

## Not covered

Ending a batch (`endedOn`, Wave 2 T16), substitute teachers, and linking courses to institutes.
