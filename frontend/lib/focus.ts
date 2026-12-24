/** Ref callback: focus an element as it appears, which also scrolls it into view. Defined once, so it runs once per mount. */
export const focusOnMount = (element: HTMLElement | null): void => element?.focus();
