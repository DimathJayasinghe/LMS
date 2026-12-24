/**
 * The scan window of a class session (D-ACCESS-3). A session starts at its `date` instant and runs `durationMinutes`.
 * The door opens a set time before the start, a scan after the late mark is recorded as LATE, and the door closes a set
 * time after the end. Everything is an absolute instant, so a class that crosses Colombo midnight needs no special case.
 * Both ends are inclusive: a scan exactly at `opensAt` or exactly at `closesAt` is inside; one millisecond outside is not.
 * A scan exactly at `lateAfter` is still on time.
 */
export interface ScanWindowPolicy {
  opensBeforeStartMinutes: number;
  lateAfterStartMinutes: number;
  closesAfterEndMinutes: number;
}

export interface ScanWindow {
  opensAt: Date;
  lateAfter: Date;
  closesAt: Date;
}

export type ScanWindowPosition = 'BEFORE' | 'OPEN' | 'AFTER';

const MINUTE_MS = 60_000;

export const scanWindowOf = (start: Date, durationMinutes: number, policy: ScanWindowPolicy): ScanWindow => ({
  opensAt: new Date(start.getTime() - policy.opensBeforeStartMinutes * MINUTE_MS),
  lateAfter: new Date(start.getTime() + policy.lateAfterStartMinutes * MINUTE_MS),
  closesAt: new Date(start.getTime() + (durationMinutes + policy.closesAfterEndMinutes) * MINUTE_MS),
});

export const positionInWindow = (window: ScanWindow, now: Date): ScanWindowPosition => {
  if (now.getTime() < window.opensAt.getTime()) return 'BEFORE';
  if (now.getTime() > window.closesAt.getTime()) return 'AFTER';
  return 'OPEN';
};

export const isLateScan = (window: ScanWindow, now: Date): boolean => now.getTime() > window.lateAfter.getTime();
