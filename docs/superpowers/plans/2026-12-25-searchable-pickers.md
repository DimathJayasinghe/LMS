# Searchable pickers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Every dropdown that lists records can be searched, from one shared component.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md`, "Step 3 in detail".

**Stack:** Next 16, React 19, `radix-ui` 1.4.3 Popover (already installed), Vitest. No new dependency.

## Global constraints

- Test first. Files about 150 lines at most.
- Targets 44px on touch, search text 16px on touch, no sideways scroll at 390px.
- Select by id, never by name; keep the list's own order.

## Review focus

- A picker inside a dialog: the list scrolls with wheel and touch, Escape closes only the list.
- A required picker left empty: the form does not submit and says why.
- `form.reset()` after adding a timetable slot empties the picker.
- Two classes with the same name: the right id is chosen.
- A value that is not in the list (old link) still shows what is applied.

## Tasks

- [x] 1. Backend: `listAcademicStaff` returns up to 1000 names (test first in `user.service.test.ts`).
- [x] 2. Audit actions: grouped by area, the eleven missing ones added, a test compares them with the server's list.
- [x] 3. `lib/picker.ts` (filtering, grouping, moving the highlight) and `components/custom/Picker.tsx` +
      `PickerList.tsx`, with behaviour tests.
- [x] 4. Audit log and reports use it.
- [x] 5. Who owes, attendance report, scanner, class attendance panel, enrol dialog.
- [x] 6. Exam, video, class and timetable forms; hand-over and classes without a teacher.
- [ ] 7. Browser check at 390px and 1280px, then docs.

Paused 2026-12-25 after a local commit: finish task 7 (last browser check), then push and open the pull request.
