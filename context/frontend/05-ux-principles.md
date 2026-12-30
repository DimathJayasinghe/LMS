# 05 — UX Principles

> Non-negotiable rules for building screens. These are enforced in review — a screen that ignores them is not
> done. They implement the "accessible, responsive, clear" philosophy from the design language (Doc 01).

---

## 1. Accessibility (WCAG 2.1 AA minimum)

- **Keyboard:** every interactive element is reachable and operable by keyboard (Tab/Shift-Tab/Enter/Space/Esc).
  No mouse-only actions. Modals trap focus and close on `Esc`; focus returns to the trigger on close.
- **Focus visible:** never remove focus rings. shadcn primitives ship `focus-visible:ring-ring` — keep it. Custom
  interactive elements must add an equivalent.
- **Semantics:** use the right element — `<button>` for actions, `<a>`/`<Link>` for navigation, `<nav>`, `<main>`,
  `<header>`, `<footer>`, `<ul>/<li>` for lists, one `<h1>` per page then a logical heading order. Don't wrap a
  whole page's content in a single `<h1>` (the current hero does this — fix when touched).
- **Labels:** every input has an associated `<label>` (shadcn `Field`/`FieldLabel` handles this). Icon-only
  buttons need `aria-label`. Decorative icons get `aria-hidden`.
- **Images:** meaningful `alt` on content images; `alt=""` for purely decorative ones (e.g. the grid backdrop).
- **Contrast:** body text meets AA (4.5:1); large text 3:1. The black-on-white base passes easily — watch faint
  overlays (the landing's low-opacity italic quote and `text-muted-foreground` on tinted backgrounds).
- **Announcements:** toasts and async results use a polite live region so screen readers hear them.

## 2. Motion & `prefers-reduced-motion`

- Honor `prefers-reduced-motion: reduce` **everywhere**. When set: disable the animated grid, typing/text
  animations, hover scale, rainbow loop, and any auto-playing motion; keep instant state changes.
- Implement via Tailwind's `motion-reduce:` variants (e.g. `motion-reduce:transform-none
  motion-reduce:transition-none`) or a `useReducedMotion()` guard from `motion` for JS-driven animation.
- No animation blocks interaction or exceeds ~500ms for functional transitions (decorative loops excepted, and
  they must be低-contrast and pausable-by-preference).

## 3. Responsiveness — **mobile-first** (no native app)

**Build mobile-first: style the small screen as the base, then add `sm:`/`md:`/`lg:` for larger.**
Unprefixed classes are the mobile design; prefixed utilities are progressive enhancement. Design and
**test at 375px (mobile), 768px (tablet), 1280px (desktop)** — every screen, not just the marketing site.

- Marketing: single-column stacking on mobile; the pill nav collapses to a hamburger/sheet under `lg`.
- Dashboard shell: sidebar collapses to a hamburger/**drawer** under `lg` (the drawer **slides** in/out —
  `transition-transform`, `motion-reduce:transition-none` — never pops). Consider a bottom nav on mobile.
- Use fluid layout (flex/grid, `max-w-*`, `gap-*`), relative units, and `object-cover` images. **No horizontal
  page scroll** at any width — wide tables scroll inside their own `overflow-x-auto` container. Give that
  container `relative` too: an `sr-only` label is absolutely positioned, so without it the label escapes the
  scroll box and widens the whole page on phones.
- Tap targets ≥ 44×44px on touch. Don't rely on hover for essential info on mobile.
  `app/globals.css` enforces the height for every button, select and text input under `pointer: coarse`, so do not
  add per-screen padding for it. Links styled as buttons still need their own height.
- Long lists of options or records get a search box; keep what the user typed when the list is filtered.
  Use `components/custom/SearchBox.tsx` (`UrlSearchBox` for server pages): Enter applies it, a button clears it, and
  "nothing matched" (`NoMatches`) always offers the way back. Rows that hold unsaved input are hidden, never removed.
- Controls in one filter row share a height and edge (`filterControlClass`); on a phone they sit in equal columns.
  Date and month filters use `DateFilter`, which applies only a complete value.
- A long list must not bury what follows it. A screen holds at most one list that can grow without limit, and it comes
  last. Elsewhere show at most 5 rows and a full-width "View all (n)" (`ViewAll`); the whole list has its own page with a
  `BackLink`, not a tab. Lists show 20 rows a page. A second task (a form) gets its own page, linked from the header.
- A list the API refused, could not give, or answered empty says which of the three it is (`EmptyNote`); a failure is
  never shown as "nothing here".
- Rows of filters or chips wrap onto more lines; they never scroll sideways. Only data tables may scroll, and a
  table with row actions becomes cards on narrow screens instead (see `admin/users/_components/UsersTable.tsx`).
  Restyle the one `<table>` below the container width where that table really fits (payments, roster and audit each
  differ), keep the `role` attributes, and label any value whose column heading disappears.
- A panel that opens away from its button takes focus (`focusOnMount`, which also scrolls to it) and gives focus back
  to the button on close. Key it by the record, so it never keeps the previous record's values.
- A row shows one main action; the rest go behind a "More" menu (`components/ui/dropdown-menu.tsx`), with the
  destructive one last and set apart.
- One way for each thing that repeats: `Pager` moves between the pages of a list (and shows the list's start), `BackLink`
  sits above the title of every sub-page and names where it goes, `NoMatches` answers a search with no result,
  `PageHeader` holds the title and the main action, `ViewAll` leads from a preview to the whole list, `EmptyNote` stands
  where a list would be. Do not write another; extend the shared one.
- A dropdown that lists records (classes, sessions, teachers, subjects, audit actions) is a `Picker`, which can be
  searched. A fixed set of choices (mode, day, status, role, reason) and short lists (branches, months) stay a native
  `<select>`. Give it a `label`, and tie any visible text to it with `<label htmlFor>`; do not wrap it in a `<label>`.
- Give small feedback (press, hover fade, saved message) with motion that respects `prefers-reduced-motion`.
- **Popovers / dropdowns must fit the viewport on mobile.** A fixed-width (`w-80`) anchored popover can run
  off a 375px screen — make it a viewport-inset panel on mobile and only anchor on `sm+`, e.g.
  `fixed inset-x-2 top-16 sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-80` (see `NotificationBell`).
- **Stacking contexts bite on mobile.** A child's `z-index` can't escape its parent's stacking context, and
  ties at equal `z-index` resolve by DOM order. If a menu renders *behind* later content, raise the
  **container's** z-index, not just the panel's (the landing `Nav` sits at `z-[70]` above the `z-50` hero;
  the app `TopBar` header is `z-40` with an explicit `z-50` on its dropdown for iOS Safari
  `sticky`+`backdrop-blur` quirks).
- **Camera/QR on mobile:** request the rear camera with `decodeFromConstraints({ facingMode: 'environment' })`
  (not an undefined deviceId), give `<video>` `autoPlay muted playsInline`, and require a secure context
  (HTTPS/localhost) for `getUserMedia`.

## 4. Every screen ships four states

For any data-driven view, implement all four — not just the happy path:

1. **Loading** — a meaningful skeleton that mirrors the final layout (use `loading.tsx` / `<Suspense>` +
   `Skeleton`). Never a bare "Loading…".
2. **Empty** — a friendly `EmptyState` (icon + one line + a primary action, e.g. "No classes yet → Browse classes").
   Distinct from loading and from error.
3. **Error** — a recoverable message from `ApiError.message` with a retry (`error.tsx` `reset()`, or an inline
   retry). Map known `code`s to helpful copy (`PAYMENT_REQUIRED` → pay CTA; `NOT_ENROLLED` → enroll CTA).
4. **Success/content** — the actual UI.

## 5. Forms

- Use **react-hook-form** (already the pattern on auth pages) with **`mode: 'onBlur'`** validation.
- Validate on the client for instant feedback, **and** map backend validation errors (`data: field[]`, Doc 04 §4)
  onto fields with `setError` — the server is the final authority.
- Show the error message directly under the field, in `text-destructive text-xs`, tied via `aria-describedby`.
  Mark invalid fields with `aria-invalid` (shadcn inputs already style this).
- Disable the submit button while submitting and show a spinner; never allow double-submit. Keep the button width stable.
- Preserve entered values on error. Use correct `type`/`inputMode`/`autoComplete` (`email`, `tel`, `nic` numeric,
  password managers friendly). Reuse the Sri Lankan `phone`/`nic` patterns already defined on the auth pages.
- Destructive actions require a confirm step (shadcn `AlertDialog`), never a bare button.

## 6. Feedback & latency

- Acknowledge every action within ~100ms (optimistic UI, spinner, or disabled state). Success → toast
  (shadcn `sonner`) or inline confirmation; failure → clear error, state preserved.
- Long/blocking operations (PDF upload, video token, exam submit) show explicit progress and cannot be
  double-triggered. Uploads show percentage where the API supports it.
- Navigation uses `<Link>` prefetch so transitions feel instant; pair with `loading.tsx` for perceived speed.

## 7. Consistency & the token discipline

- Style with **design tokens** (Doc 01), never raw colors. Concretely: prefer `bg-background`, `text-foreground`,
  `bg-card`, `text-muted-foreground`, `border-border` over `bg-white`, `text-black`, `text-gray-*`. This keeps
  light/dark correct and the look coherent.
  - *Cleanup backlog (existing landing uses raw colors):* `bg-white`/`text-black`/`bg-gray-50`/`text-gray-*` in
    `home/page.tsx`, `CourseCard.tsx`, `StudentReviews.tsx`, `Nav.tsx`, and the `#` placeholder links. Migrate to
    tokens + `<Link>` when you next touch each file.
- One primary action per view; one `RainbowButton` per view at most (Doc 01 §5).
- Same status → same badge everywhere (Doc 01 §7). Same spacing rhythm and radii across similar components.
- **Ask first only when it cannot be taken back** from the same screen (deleted files, reconciled cash, a
  submitted exam, a sent message, access that stops). Use `ConfirmDialog` (`components/custom/ConfirmDialog.tsx`):
  a question naming the thing, what happens, a verb-and-noun button. Its `onConfirm` must reject on failure, so
  never pass it a function that catches its own error. When the reverse control is on the same screen, do not ask.
  Dialogs that collect a reason or password keep their own form.
- **Success:** `notify()` (`lib/notices.ts`) when the row, button or dialog leaves the screen. Keep the message
  inline when the form stays, and for results that are read or copied. A row that a refresh can remove uses
  `useHeadingWhenRemoved` (`lib/focus.ts`) so focus is not dropped on the page.

## 8. Content & locale

- Currency is **LKR**; format with `Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' })`.
- Times are **Asia/Colombo**. The API stores UTC; render in Colombo local (the timetable is authored in Colombo
  time). Show clear day/time labels (e.g. "Mon · 3:00–5:00 PM").
- Dates: format with `Intl.DateTimeFormat('en-LK', …)`; never show raw ISO strings to users.
- Keep copy plain and encouraging (the brand voice: "Discover your path…"). Avoid jargon; write for students and
  front-desk staff, not engineers.

## 9. Privacy & safety in the UI

- Never render tokens/secrets; session is cookie-based (Doc 04). Don't log PII (NIC, phone) to the console.
- Video/exam content is access-gated server-side; the UI should **guide** (enroll/pay prompts) rather than expose
  content optimistically before the gate passes.
- Respect the content-protection intent: don't add "download" affordances to protected streams; the signed
  embed URL expires (4 hours) and is not IP-bound; the watermark identity is part of the response.
