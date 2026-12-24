import { useSyncExternalStore } from "react";

const KEY = "lms.scanner.instituteId";

/**
 * The branch the desk scanned at last, so a clerk does not pick it again after every reload. Browser storage can be missing,
 * full or blocked (private windows), so every access is guarded and the scanner works without it.
 */
export function readLastInstituteId(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberInstituteId(id: string): void {
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage is a convenience only.
  }
}

const noSubscription = (): (() => void) => () => {};

/**
 * The remembered branch as a hydration-safe read: "" on the server and during hydration, the saved id afterwards. Storage is
 * only written by this tab's own picker (which holds the choice in state), so nothing needs to subscribe to changes.
 */
export function useLastInstituteId(): string {
  return useSyncExternalStore(noSubscription, readLastInstituteId, () => "");
}
