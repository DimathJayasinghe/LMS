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

## Approaches considered
- Shared parts first, then screen by screen (chosen): each fix lands everywhere and stays consistent.
- Redesign one screen at a time: visible sooner, but repeats the same work and drifts.
- Adopt a full component kit at once: large change, high risk of regressions, no user benefit until it is finished.

## Not doing
No new colours or brand change, no dark mode, no change to what any role may do.
