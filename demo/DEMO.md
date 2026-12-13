# Academic LMS: demo walkthrough

Release **v0.3.0**, recorded on 2026-12-13 against a disposable local stack (nginx, API, worker, Redis, Postgres, offline file storage) with seeded sample data. Thirteen short recordings cover every role. Names, phone numbers and the one-time passwords on screen belong to that throwaway database, which no longer exists.

[Back to the README](../README.md)

![All thirteen recordings at a glance](overview.png)

## What the system does

| Role | Who | What they do in the app |
| --- | --- | --- |
| Owner (`SUPER_ADMIN`) | The institute owner | Watches the day on a read-only console, creates staff, sets fee rules, reads financial reports and the audit log |
| Front desk (`ADMIN`) | The entrance and payment clerk | Scans students in, takes cash, registers walk-ins, chases unpaid fees, counts the cash at day end |
| Teacher (`TEACHER`) | Many, one per course | Runs their own classes, sessions, exams and results; sees who has paid |
| Marker (`MARKER`) | Exam helper | Grades only the exams a teacher assigned to them |
| Student (`STUDENT`) | Enrolled student | Classes, timetable, exams, payment history, attendance QR code |
| Public visitor | Anyone | Browses the catalog and signs up |

Authorization is the role plus the resource: a teacher reaches only their own courses, a marker only assigned exams, a student only their own records, and staff actions on another account check the target as well as the caller.

## The recordings

### 1. Owner: sign-in and console
![Owner console](lms-demo-1-owner-console.gif)

The owner console is read-only. It answers "what needs my attention today": cash taken today, who owes and how much, marking waiting, today's classes with scan counts, and scans that broke a rule (no enrolment, online-only enrolment, no paid month).

### 2. Front desk: entrance scan
![Entrance scan](lms-demo-2-front-desk-scan-and-collect.gif)

The clerk scans a student's barcode or QR code. The result shows the student, the class, whether they are enrolled and whether the month's fee is paid. An unpaid student is flagged in red with a link to collect payment; the clerk can also mark attendance by name for a forgotten card.

### 3. Front desk: the fee grace period
![Grace period](lms-demo-3-clock-grace-ends.gif)

A settable test clock (local development only, refused in production) moves the date. Early in the month a student whose last month is paid shows in yellow "in grace until the 10th"; once the grace days end the same scan turns red. The number of grace days is an owner setting.

### 4. Public site and student sign-up
![Public site and sign-up](lms-demo-4-public-site-and-signup.gif)

Public pages: home, about, courses (with teacher and monthly fee), teachers and contact. A student can create their own account; a minor adds a guardian.

### 5. Owner: users, settings, reports, audit
![Owner admin tour](lms-demo-5-owner-admin-tour.gif)

- **Users:** add a teacher, front-desk or marker account; the app shows a one-time temporary password once, and the person must choose their own at first sign-in. The owner confirms with their own password.
- **Access rules and fees:** grace days, whether grace needs the previous month paid, reminder day and limits, months that can be paid in advance, the end-of-day cash tally.
- **Financial reports:** collected and outstanding by month, by teacher, by class and by payment method, with a twelve-month trend.
- **Audit log:** who did what, when and to whom, for every privileged change.
- **Subjects, institutes (physical branches), notification settings** (in-app and SMS per event).

### 6. Front desk: register a walk-in, who owes
![Register a walk-in and who owes](lms-demo-6-front-desk-register-and-who-owes.gif)

A student who walks in is registered at the desk: they get an index number, an entrance card code and a one-time password on a printable slip. The **who owes** list shows every enrolled student with no paid month, how many months they owe and the amount; the clerk can send fee reminders to the selected students (the owner can export the list as CSV).

### 7. Front desk: take a fee, count the cash
![Collect a fee and count the cash](lms-demo-7-front-desk-collect-and-cash-count.gif)

Cash is recorded against a student, a course and a month, at the branch where it was taken; the student gets a confirmation and a receipt. At the end of the day the clerk counts the drawer: a count lower than the cash taken is flagged "short, needs a look" and keeps the clerk's note.

### 8. Teacher: classes, roster, exams, reports
![Teacher view](lms-demo-8-teacher-classes-exams-reports.gif)

A teacher sees only their own classes. Each class page holds learning-material modules, sessions (in the hall, live stream or both) and recordings, plus a **roster** with enrolment date, how the student joined, this month's fee state (paid or not) and attendance over the last six sessions. Exams, submissions and attendance reports are scoped the same way, and the teacher's financial report covers only their own courses.

### 9. Student: classes, exam, payments, QR code
![Student view](lms-demo-9-student-classes-exam-payments.gif)

The student sees current classes and other classes to explore, a timetable, and exams. Sitting an exam shows a server-checked countdown, saves the chosen answer and allows one submission. Payments show this month's state and the payment history with receipts. The attendance page holds the student's own QR code and entrance code for the front desk.

### 10. Marker: assignment and grading
![Marker assignment and grading](lms-demo-10-marker-assignment-and-grading.gif)

The teacher ticks a marker for an exam. The marker then sees that exam only (not other teachers' exams) and can review its submissions, but has no control for changing who is assigned. Multiple-choice answers are graded automatically; the teacher can edit marks and add feedback.

### 11. Password reset and the account-setup step
![Password reset and account setup](lms-demo-11-password-reset-and-account-setup-gate.gif)

Staff reset a student's password after choosing how they confirmed who the person is (card in person, guardian's phone, owner knows them). The reset signs the student out everywhere and shows a one-time password. At the next sign-in the student must choose a new password, then complete the one-time account-setup step before using the app.

### 12. Student on a phone
![Student on a phone](lms-demo-12-student-on-a-phone.gif)

The same app on a narrow screen: slide-out navigation, large QR code, exam list and payments.

### 13. Enrol an existing student, hand over a class
![Enrol an existing student and hand over a class](lms-demo-13-enrol-existing-student-and-class-handover.gif)

From the collect-payment form the clerk can enrol an existing student in a class (physical or online). When the owner moves a teacher to another role, the app asks who takes over the teacher's classes; sessions, exams and marking move with them, and the old teacher loses access straight away.

## Not in the recordings

These need real providers or a longer running system, so a local run cannot show them yet:

- recorded video playback (Bunny.net) and live classes (Zoom), both gated by enrolment and a paid month
- online card payment (PayHere) and real SMS delivery (Notify.lk); locally, messages go to a log
- creating an exam with an audience, hall marks entry, publishing results
- planned and not built: the `HYBRID` enrolment type (one fee for hall and online) and a bank-transfer slip payment channel

## Run it yourself

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build
```

The local overlay switches storage, SMS and the clock to offline drivers that production refuses to start with. See [local development](../context/documents/16-local-development.md) for the details, and [docs](../context/documents/) for architecture and the delivery plan.
