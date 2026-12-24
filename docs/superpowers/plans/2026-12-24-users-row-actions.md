# Users row actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Each user row shows one main action and a "More" menu, and reads as a card on a phone.

**Architecture:** A thin menu wrapper over Radix in `components/ui`. Dialogs that the menu opens lose their own trigger
and are mounted only while open, beside the menu, so closing the menu cannot unmount them. One table in the DOM,
restyled by a container query.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, `radix-ui`, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-usability-pass-design.md` (step 1 of the proposed steps).

## Global Constraints
- No change to who is offered which action (`accountActions`, `canResetPassword` stay the only source).
- Phone and desktop are both first class: check 390px (touch), 768px, 1024px and 1280px. No sideways scroll of the
  users list at any of them.
- Targets at least 44px on touch. Motion is CSS and respects `prefers-reduced-motion`. Theme tokens only.

## Review Focus
- A row with nothing to offer (own row, front desk looking at staff): no "More" button at all.
- A dialog closed by keyboard: focus returns to that row's "More" button and the page stays clickable.
- Institute cards opened from the menu: the list still loads.
- Report lost card and Change mobile: the list still refreshes when closed after a change.
- The last row's menu near the bottom of a phone screen stays inside the screen.

---

### Task 1: Menu wrapper and row actions

**Files:**
- Create: `frontend/components/ui/dropdown-menu.tsx`, `frontend/app/(app)/admin/users/_components/UserRowActions.tsx`
- Modify: `AccountChangeDialog.tsx`, `ReportLostDialog.tsx`, `ChangeContactDialog.tsx`, `InstituteCardsDialog.tsx`
- Test: `UsersTable.test.tsx` and the four dialog tests

**Interfaces:**
- Produces: `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem({ destructive })`,
  `DropdownMenuSeparator`.
- Produces: the four dialogs take `onClose: () => void` and `onCloseAutoFocus?: (event: Event) => void` and are open
  whenever mounted. `ResetPasswordDialog` keeps its trigger.

- [ ] Tests: the visible button is "Reset password" (or "Activate"); everything else is a `menuitem` under
  "More actions for {name}"; every "is not offered" check opens the menu or asserts there is no More button; choosing
  each item opens its dialog; closing returns focus to More.
- [ ] Watch them fail, implement, watch them pass.

### Task 2: Rows that read as cards on a phone

**Files:**
- Create: `UserRow.tsx`, `UserCodeCell.tsx`
- Modify: `UsersTable.tsx`, `admin/users/page.tsx` and the other Prev/Next links, `context/frontend/05-ux-principles.md`

**Interfaces:**
- Consumes: `UserRowActions` from Task 1.
- Produces: `UsersTable` keeps its props (`users`, `viewerId`, `viewerRole`).

- [ ] One table with explicit `table`/`row`/`cell` roles; below a 56rem container each row is a card.
- [ ] Empty result offers "Clear filters".
- [ ] Browser: the table wrapper does not scroll sideways at 390px; screenshots at all four widths.
