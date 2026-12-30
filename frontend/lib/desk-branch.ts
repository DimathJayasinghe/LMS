import { useState, useSyncExternalStore } from "react";

/** Kept per user: on a shared desk browser one clerk's pick must not stamp another's cash. */
const key = (userId: string): string => `lms.deskBranch:${userId}`;

/**
 * Which branch the desk is at: this user's pick on this device, else their home branch, else none. A branch that is not in
 * the list any more is ignored. "" is a real choice ("No branch") only where the screen offers it.
 */
export function resolveDeskBranch(pick: string | null, homeId: string | null | undefined, branches: { id: string }[], allowNone: boolean): string {
  const listed = (id: string | null | undefined): id is string => Boolean(id) && branches.some((branch) => branch.id === id);
  if (pick === "" && allowNone) return "";
  if (listed(pick)) return pick;
  return listed(homeId) ? homeId : "";
}

/** `null` when nothing was ever picked. Browser storage can be blocked or full, and the screens work without it. */
export function readDeskBranch(userId: string): string | null {
  try {
    return window.localStorage.getItem(key(userId));
  } catch {
    return null;
  }
}

export function rememberDeskBranch(userId: string, id: string): void {
  try {
    window.localStorage.setItem(key(userId), id);
  } catch {
    // Storage is a convenience only; the pick then lasts for this page.
  }
}

const noSubscription = (): (() => void) => () => {};

/**
 * One desk, one branch: the scanner and the cash desk share it. Storage reads "never picked" on the server and during
 * hydration, so the first paint shows the home branch and then the pick. `allowNone` is for a screen with a "No branch" choice.
 */
export function useDeskBranch(
  userId: string,
  homeId: string | null | undefined,
  branches: { id: string }[],
  allowNone: boolean,
): [branchId: string, choose: (id: string) => void, choseNone: boolean] {
  const stored = useSyncExternalStore(noSubscription, () => readDeskBranch(userId), () => null);
  const [picked, setPicked] = useState<string | null>(null);

  const choose = (id: string): void => {
    if (!id && !allowNone) return;
    rememberDeskBranch(userId, id);
    setPicked(id);
  };
  const pick = picked ?? stored;
  return [resolveDeskBranch(pick, homeId, branches, allowNone), choose, allowNone && pick === ""];
}
