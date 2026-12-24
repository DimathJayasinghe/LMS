# Usability pass: targets, finding things, and row actions

Status: first step built. The owner said to continue on 2026-12-24, so the steps below are being built in order.

## Intent
The owner asked for a much better interface: UX laws (Fitts's Law first), deliberate button placement, better
dropdowns, and search and filters where lists are long. Users are a tuition institute's owner, front desk, teachers,
markers and students, many of them on phones.

## Measured on 2026-12-24 (seeded demo, owner account, 390px and 1280px)
- Buttons and inputs were 24 to 36px tall; on most staff screens nearly every control was under 40px.
- The class page scrolled sideways by 107px on a phone.
- Access rules and fees: 55 settings over about 9,000px on a phone, no search, names derived from code keys, and one
  setting (hand-over month) offered the wrong choices.
- Users: up to five text actions per row, wrapping over two or three lines.

## Done in step 1
44px minimum height on touch screens, slightly taller desktop controls, no sideways scroll on the class page, settings
search with group links and plain names, Save enabled only after a change.

## Next steps, in order (one pull request each)
1. **Row actions** (built on Users). One visible primary action and a "More" menu (`components/ui/dropdown-menu.tsx`);
   rows read as cards on narrow screens. Other action-heavy lists can reuse it. The dialogs sit beside the menu, so closing
   it cannot unmount them.
2. **Finding records.** Search and filters on exams, submissions, payments, the audit log, the class roster and the
   session attendance panel. Each needs checking first: some lists are paged by the server, so search must be a query
   parameter there, not a filter over the current page.
3. **Long dropdowns.** A searchable picker for class, session and student selects.
4. **Feedback.** A shared confirm dialog for destructive actions and a shared success message. It must also cover what
   step 1 leaves open: after a deactivation the row leaves the list, so focus falls to the page and nothing is announced.

## Step 2 in detail (2026-12-24)

One search box everywhere (`components/custom/SearchBox.tsx`): Enter applies it, a visible button clears it, and it
follows the address. Where the server sends a whole list, the page filters it; where the server pages a list, the API
takes a `search` parameter. A search with no result says so and offers a way back.

- **Exams and the Submissions exam list** (whole lists): search title and class name; the term is in the URL, next to
  the status filter.
- **Grading rows** (whole list): search name and index number, with All / To grade / Graded. Rows are hidden, never
  removed, so typed marks survive. An upload still in progress is not "To grade". A row graded while "To grade" is
  selected stays until the filter is changed.
- **Payments** (paged): search student name and index number, with the month and status filters.
- **Class page** (paged): one "Find a student" box, by name and index number only, that narrows both the student list
  and the attendance panel. Contact details are not searchable: a teacher could otherwise confirm a phone number.
- **Audit log** (paged): search who did it and the description.

Left out on purpose: "Who owes" (its export and reminders act on a month and class, so a search would show fewer people
than a reminder reaches), and the long audit action list (step 3).

## Approaches considered
- Shared parts first, then screen by screen (chosen): each fix lands everywhere and stays consistent.
- Redesign one screen at a time: visible sooner, but repeats the same work and drifts.
- Adopt a full component kit at once: large change, high risk of regressions, no user benefit until it is finished.

## Not doing
No new colours or brand change, no dark mode, no change to what any role may do.

## Step 5 (added 2026-12-25): long lists must not bury what follows

Owner request: a section with many records pushes the next section far down, which is bad on every screen; page it or give it
its own page with a back button; keep the whole product consistent. The owner left the choice of pattern to us.

### Approaches

1. **Page every list in place.** Smallest change. The class page would still stack sessions, attendance, students and
   recordings, so reaching the last one still means a long scroll.
2. **Tabs.** Good for views of one record, but the app has no tabs and many pages with a back link; it would add a second
   way of doing the same thing.
3. **Own page with a back link, short preview on the parent.** **Chosen.** It is the pattern the app already uses.

### Rules (copied into `context/frontend/05-ux-principles.md`)

- A screen has at most one list that can grow without limit, and that list comes last.
- Another such list shows at most 5 rows and "View all (n)", which opens its own page.
- A second task (a form) gets its own page, linked from the header.
- Lists show 20 rows a page. One `Pager` and one `BackLink` component do this everywhere.

### Work

- **Shared pieces:** `Pager` and `BackLink` replace the hand-written copies.
- **Class page:** students, attendance, sessions and recordings get their own pages.
- **Payments:** collecting and bulk upload get their own pages.
- **Attendance:** the checked-in people who are not on the current page of students go in a closed section, so they do not
  repeat in full on every page. The default `roster.pageSize` goes from 100 to 20 (owner decision, doc 19).
