/** Ref callback: focus an element as it appears, which also scrolls it into view. Defined once, so it runs once per mount. */
export const focusOnMount = (element: HTMLElement | null): void => element?.focus();

/** For after the control that had focus is removed: the page heading stays, and focusing it does not move the view. */
export function focusPageHeading(): void {
  const target = document.querySelector<HTMLElement>("main h1") ?? document.querySelector<HTMLElement>("main");
  if (!target) return;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}
