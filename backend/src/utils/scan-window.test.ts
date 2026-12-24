import { describe, expect, it } from 'vitest';
import { isLateScan, positionInWindow, scanWindowOf, type ScanWindowPolicy } from './scan-window';

const policy: ScanWindowPolicy = { opensBeforeStartMinutes: 60, lateAfterStartMinutes: 15, closesAfterEndMinutes: 30 };
// A 15:00 to 16:00 Colombo class: 09:30Z to 10:30Z.
const start = new Date('2026-12-24T09:30:00Z');
const window = scanWindowOf(start, 60, policy);
const at = (iso: string) => new Date(iso);

describe('scanWindowOf', () => {
  it('opens before the start, marks late after the start and closes after the end', () => {
    expect(window.opensAt.toISOString()).toBe('2026-12-24T08:30:00.000Z');
    expect(window.lateAfter.toISOString()).toBe('2026-12-24T09:45:00.000Z');
    expect(window.closesAt.toISOString()).toBe('2026-12-24T11:00:00.000Z');
  });

  it('follows the policy, including a zero margin', () => {
    const tight = scanWindowOf(start, 90, { opensBeforeStartMinutes: 0, lateAfterStartMinutes: 0, closesAfterEndMinutes: 0 });
    expect(tight.opensAt).toEqual(start);
    expect(tight.lateAfter).toEqual(start);
    expect(tight.closesAt.toISOString()).toBe('2026-12-24T11:00:00.000Z');
  });
});

describe('positionInWindow', () => {
  it.each([
    ['one second before it opens', '2026-12-24T08:29:59Z', 'BEFORE'],
    ['exactly when it opens', '2026-12-24T08:30:00Z', 'OPEN'],
    ['at the start', '2026-12-24T09:30:00Z', 'OPEN'],
    ['at the end of the class', '2026-12-24T10:30:00Z', 'OPEN'],
    ['exactly when it closes', '2026-12-24T11:00:00Z', 'OPEN'],
    ['one second after it closes', '2026-12-24T11:00:01Z', 'AFTER'],
    ['one minute after it closes', '2026-12-24T11:01:00Z', 'AFTER'],
  ])('%s is %s', (_label, iso, expected) => {
    expect(positionInWindow(window, at(iso))).toBe(expected);
  });

  it('works for a class that crosses Colombo midnight (23:30 to 00:30 local is 18:00Z to 19:00Z)', () => {
    const late = scanWindowOf(new Date('2026-12-24T18:00:00Z'), 60, policy);
    expect(positionInWindow(late, at('2026-12-24T18:29:00Z'))).toBe('OPEN');
    expect(positionInWindow(late, at('2026-12-24T19:30:00Z'))).toBe('OPEN');
    expect(positionInWindow(late, at('2026-12-24T19:30:01Z'))).toBe('AFTER');
    expect(positionInWindow(late, at('2026-12-24T16:59:59Z'))).toBe('BEFORE');
  });
});

describe('isLateScan', () => {
  it.each([
    ['before the start', '2026-12-24T09:00:00Z', false],
    ['at the start', '2026-12-24T09:30:00Z', false],
    ['exactly at the late mark', '2026-12-24T09:45:00Z', false],
    ['one second after the late mark', '2026-12-24T09:45:01Z', true],
    ['near the end', '2026-12-24T10:20:00Z', true],
  ])('%s is late: %s', (_label, iso, expected) => {
    expect(isLateScan(window, at(iso))).toBe(expected);
  });
});
