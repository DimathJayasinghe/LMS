# Plan: long screens

Spec: `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md`, step 5.

## Pull request D: one pager, one back link

- [x] `components/custom/Pager.tsx`: "Previous" and "Next", "page x of y", goes to the top of the list after moving.
- [x] `components/custom/BackLink.tsx`: names where it goes.
- [x] Use them on users, audit, payments, "Who owes", the class student list and every sub-page.

## Pull request E: split the class page

- [x] `/classes/[id]/students`, `/attendance`, `/sessions`, `/videos`; 5-row previews on the class page. A class that is
      on now, or running up to an hour over, stays first.
- [x] Attendance "also checked in" section, closed when the student list has more than one page; `roster.pageSize` default 20.
- [x] Each new page checks the role and shows a load error, never an empty list.

## Pull request F: split the payments page

- [x] `/payments/collect` (today's cash and collecting) and `/payments/bulk-upload` (owner), linked from the header.
      Each checks the role. Collecting stays usable when the cash total or the branches cannot be read.

## Pull request G: attendance

- [x] `/attendance/reports` holds the session report (owner, and teachers for their own classes); `/attendance` is the
      scanner for staff. The chosen class and session stay in the address.
- [x] The report previews the latest five check-ins and links to the class's attendance page, which lists and marks
      everyone. Zoom sync sits above the preview.
- [x] The scanner's check-in list is newest first and stops at 20, with a link to the full list.
- [x] A student's own history pages 20 at a time and says when it could not be loaded.

## Pull request H: admin reports

- [ ] The cards show the top five teachers and top five classes; `/admin/reports/teachers` and
      `/admin/reports/classes` list all of them, 20 a page, keeping the month and filters.
- [ ] Equal totals need a fixed tie-break in both queries, or paging repeats and drops rows.

## Later

- The timetable (upcoming under the week grid).
- Cards on a phone for the student's own payments and "Who owes".
- One empty-state box and one section heading (36 hand-written boxes today).
- A long list of learning modules on the class page.
- A marker is told to "enroll" to see a class's sessions; the line should say their role cannot.
- The collect form lists months as `2026-10`; show month names, as the month filter does.
- `/payments` shows a failed load as an empty list.
