/** Pure parts of the settable test clock, shared by the service that reads it and the script that sets it. */

/** The offset lives in one organization settings row, outside the settings registry (see clock.service.ts). */
export const CLOCK_OFFSET_KEY = 'dev.clockOffsetMs';

/** A test clock more than ten years from real time is a typo, not a test. */
export const MAX_CLOCK_OFFSET_MS = 10 * 366 * 24 * 60 * 60 * 1000;

export const isUsableClockOffset = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= MAX_CLOCK_OFFSET_MS;
