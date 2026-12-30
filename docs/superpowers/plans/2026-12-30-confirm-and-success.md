# Confirm dialog and success message

**Goal:** irreversible actions ask first, and actions whose control disappears say that they worked.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md`, "Step 4 in detail".

## Interfaces
- `lib/notices.ts`: `notify(message: string): void`, `dismissNotice(): void`, `useNotice(): { id: number; message: string } | null`
- `components/custom/Notices.tsx`: `Notices()`, mounted once in `AppShell`
- `lib/focus.ts`: `focusPageHeading(): void` (`main h1`, else `main`; no scrolling)
- `components/custom/ConfirmDialog.tsx`: `ConfirmDialog({ trigger, title, description, confirmLabel, onConfirm, fallbackError, success?, onDone?, destructive?, open?, onOpenChange? })`
  `onConfirm: () => Promise<T>` rejects on failure and `onDone` receives its result. Order on success: close, message, `onDone`; focus to the heading.

## Review focus
1. A server failure must not close the dialog or announce success (each converted screen has a test).
2. A second press while saving sends nothing.
3. The component unmounts as soon as `onDone` runs: focus still reaches the heading.
4. Exam time expires with the dialog open: one submission only.
5. A very long title must wrap inside the dialog at 390px.

## Tasks (test first, one commit each)
- [x] 1. Message store and outlet, mounted in `AppShell`
- [x] 2. `ConfirmDialog` and heading focus
- [x] 3. Module, material, banner, background and photo removal
- [x] 4. Reconcile, publish results, send reminders
- [x] 5. Drop class and exam submit
- [x] 6. Messages for slot, institute, subject, activate, deactivate and role change; slot buttons say "Disable"
- [ ] 7. UX principles doc, full checks, browser walk at 1280px and 390px with a forced failure
