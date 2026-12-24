# Plan: long screens

Spec: `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md`, step 5.

## Pull request D: one pager, one back link

- [x] `components/custom/Pager.tsx`: "Previous" and "Next", "page x of y", goes to the top of the list after moving.
- [x] `components/custom/BackLink.tsx`: names where it goes.
- [x] Use them on users, audit, payments, "Who owes", the class student list and every sub-page.

## Pull request E: split the long pages

- [ ] Class page: `/classes/[id]/students`, `/attendance`, `/sessions`, `/videos`, with 5-row previews where useful.
      A class that is on now is always on the class page.
- [ ] Payments: `/payments/collect` and `/payments/bulk-upload`.
- [ ] Attendance "also checked in" section; `roster.pageSize` default 20.
- [ ] Each new page checks the role and shows a load error, never an empty list.

## Later

- The `/attendance` report list (no limit), the tables on `/admin/reports`, the timetable (upcoming under the week grid).
- Cards on a phone for the student's own payments and "Who owes".
- One empty-state box and one section heading (36 hand-written boxes today).
