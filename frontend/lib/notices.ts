/** Tests for this store live with its outlet, components/custom/Notices.test.tsx. */
import { useSyncExternalStore } from "react";

export interface NoticeAction {
  label: string;
  run: () => void;
}

export interface Notice {
  id: number;
  message: string;
  action?: NoticeAction;
  failed?: boolean;
}

let current: Notice | null = null;
let count = 0;
const listeners = new Set<() => void>();

function publish(next: Notice | null): void {
  current = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Say that something worked. For when the row, button or dialog that did it leaves the screen. */
export function notify(message: string, action?: NoticeAction): void {
  count += 1;
  publish({ id: count, message, action });
}

/** Say that something started from a notice did not work: by then there is no form left to show it in. */
export function notifyFailure(message: string): void {
  count += 1;
  publish({ id: count, message, failed: true });
}

export function dismissNotice(): void {
  publish(null);
}

/** The server never has a message: they are only ever raised by something the person did. */
export function useNotice(): Notice | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
