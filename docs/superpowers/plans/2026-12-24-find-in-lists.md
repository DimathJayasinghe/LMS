# Search on Long Lists Implementation Plan

**Goal:** Anyone can find a record in a long list without scrolling through it, on a phone or a desktop.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md`, "Step 2 in detail".

## Global constraints

- Server pages keep their role rules; no API lets a role see more than it could before.
- Search terms: trimmed, at most 100 characters, the same limit in the input, the URL helper and the API schema.
- Filter rows wrap; nothing scrolls sideways at 390px; touch targets are at least 44px.
- Test first. Files stay near 150 lines.

## Review focus

- Marks typed but not saved survive searching and filtering.
- A search combined with a status filter keeps both.
- "No result" never reads the same as "nothing here yet".
- On the class page, people already checked in do not leak past a search.
- A match beyond the first page is found.

## Pull request A: lists the server sends whole (frontend)

- [x] `lib/search.ts`: `searchTerm(raw)`, `matchesSearch(term, ...values)`, `MAX_SEARCH_LENGTH`.
- [x] `components/custom/SearchBox.tsx` (with `useAddressTerm`) and `UrlSearchBox.tsx`; move Users onto the box.
- [x] `components/custom/NoMatches.tsx`; Users empty state uses it.
- [x] Exams page and Submissions page filter by title and class name.
- [x] `submissions/[examId]/_components/SubmissionList.tsx`: search, chips, hidden rows, pinned "To grade" rows.

## Pull request B: lists the server pages (backend and frontend)

- [x] Shared student matching (`utils/student-search.ts`, name and index number only), payments `search`, roster
  `search`, audit `search`.
- [x] Payments, class page (one box for the student list and attendance) and audit log screens.
- [x] Audit `from`/`to` read as whole days in the organization's zone (`to` used to drop the chosen day).
- [ ] Endpoint docs, backend tests, live run with a small `roster.pageSize`.

## Pull request C: phone layout for those tables

- [x] Payment, class and audit tables become cards on a narrow screen, as Users did: amount and status were cut off.
- [x] Keep the Users header's main button on the first row of actions on a phone.
- [x] Override and refund panels take focus on open (the list is long on a phone) and start fresh for each payment.

Next candidates, measured at 390px and still scrolling sideways: the student's own payments (`StudentPayments`,
219px over) and "Who owes" (`OutstandingTable`, 347px over).
