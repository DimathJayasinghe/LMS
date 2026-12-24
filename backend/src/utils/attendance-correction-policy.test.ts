import { describe, expect, it } from 'vitest';
import { AttendanceStatus, Role } from '@prisma/client';
import { checkMark, checkVoid, mayOverrideDecision, checkLateExcuse, type CorrectionPolicy } from './attendance-correction-policy';

const policy: CorrectionPolicy = { correctionWindowHours: 72, frontDeskWindowHours: 24, excuseWindowDays: 14, frontDeskMayExcuse: false };
const start = new Date('2026-12-24T09:30:00Z');
const session = { start, scanOpensAt: new Date('2026-12-24T08:30:00Z') };
const after = (hours: number, extraMs = 0) => new Date(start.getTime() + hours * 3_600_000 + extraMs);

describe('checkMark', () => {
  it('lets the owner mark anything at any time, even before the door opens and years later', () => {
    for (const status of [AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.EXCUSED] as const) {
      expect(checkMark(Role.SUPER_ADMIN, status, session, new Date('2026-12-01T00:00:00Z'), policy)).toBeNull();
      expect(checkMark(Role.SUPER_ADMIN, status, session, after(24 * 400), policy)).toBeNull();
    }
  });

  it.each([Role.MARKER, Role.STUDENT])('refuses a %s with 403', (role) => {
    expect(checkMark(role, AttendanceStatus.PRESENT, session, start, policy)).toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });

  it.each([Role.TEACHER, Role.ADMIN])('refuses a %s before the door opens with 409 SESSION_NOT_OPEN_YET, and accepts exactly when it opens', (role) => {
    expect(checkMark(role, AttendanceStatus.PRESENT, session, new Date('2026-12-24T08:29:59Z'), policy)).toMatchObject({ code: 'SESSION_NOT_OPEN_YET', statusCode: 409 });
    expect(checkMark(role, AttendanceStatus.PRESENT, session, new Date('2026-12-24T08:30:00Z'), policy)).toBeNull();
  });

  describe('the owning teacher', () => {
    it.each([AttendanceStatus.PRESENT, AttendanceStatus.LATE])('may set %s for 72 hours from the start, inclusive, and not a second longer', (status) => {
      expect(checkMark(Role.TEACHER, status, session, after(72), policy)).toBeNull();
      expect(checkMark(Role.TEACHER, status, session, after(72, 1), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED', statusCode: 403 });
    });

    it('may excuse for 14 days, a longer window than for presence', () => {
      expect(checkMark(Role.TEACHER, AttendanceStatus.EXCUSED, session, after(24 * 14), policy)).toBeNull();
      expect(checkMark(Role.TEACHER, AttendanceStatus.EXCUSED, session, after(24 * 14, 1), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
      expect(checkMark(Role.TEACHER, AttendanceStatus.PRESENT, session, after(24 * 14), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
    });
  });

  describe('the front desk', () => {
    it.each([AttendanceStatus.PRESENT, AttendanceStatus.LATE])('may set %s for 24 hours, inclusive', (status) => {
      expect(checkMark(Role.ADMIN, status, session, after(24), policy)).toBeNull();
      expect(checkMark(Role.ADMIN, status, session, after(24, 1), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
    });

    it('may not excuse unless the owner switches it on, and then only inside the same 24 hours', () => {
      expect(checkMark(Role.ADMIN, AttendanceStatus.EXCUSED, session, after(1), policy)).toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      const allowed = { ...policy, frontDeskMayExcuse: true };
      expect(checkMark(Role.ADMIN, AttendanceStatus.EXCUSED, session, after(1), allowed)).toBeNull();
      expect(checkMark(Role.ADMIN, AttendanceStatus.EXCUSED, session, after(25), allowed)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
    });
  });

  it('follows the owner settings: a wider or narrower window is honoured', () => {
    expect(checkMark(Role.TEACHER, AttendanceStatus.PRESENT, session, after(100), { ...policy, correctionWindowHours: 120 })).toBeNull();
    expect(checkMark(Role.ADMIN, AttendanceStatus.PRESENT, session, after(3), { ...policy, frontDeskWindowHours: 2 })).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
  });
});

describe('checkVoid', () => {
  it('lets the owner void at any time', () => {
    expect(checkVoid(Role.SUPER_ADMIN, start, after(24 * 900), policy)).toBeNull();
  });

  it('lets the owning teacher void for 72 hours and the front desk for 24, inclusive', () => {
    expect(checkVoid(Role.TEACHER, start, after(72), policy)).toBeNull();
    expect(checkVoid(Role.TEACHER, start, after(72, 1), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
    expect(checkVoid(Role.ADMIN, start, after(24), policy)).toBeNull();
    expect(checkVoid(Role.ADMIN, start, after(24, 1), policy)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
  });

  it.each([Role.MARKER, Role.STUDENT])('refuses a %s with 403', (role) => {
    expect(checkVoid(role, start, start, policy)).toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });
});

describe('mayOverrideDecision (owner over teacher over front desk)', () => {
  it.each([
    [Role.SUPER_ADMIN, Role.SUPER_ADMIN, true],
    [Role.SUPER_ADMIN, Role.TEACHER, true],
    [Role.SUPER_ADMIN, Role.ADMIN, true],
    [Role.TEACHER, Role.SUPER_ADMIN, false],
    [Role.TEACHER, Role.TEACHER, true],
    [Role.TEACHER, Role.ADMIN, true],
    [Role.ADMIN, Role.SUPER_ADMIN, false],
    [Role.ADMIN, Role.TEACHER, false],
    [Role.ADMIN, Role.ADMIN, true],
  ])('%s over a decision by %s: %s', (actor, decider, allowed) => {
    expect(mayOverrideDecision(actor, decider)).toBe(allowed);
  });

  it('lets anyone allowed to correct a row nobody decided (an automatic row, or a decider who is gone)', () => {
    for (const role of [Role.SUPER_ADMIN, Role.TEACHER, Role.ADMIN]) expect(mayOverrideDecision(role, null)).toBe(true);
  });

  it('never lets a role outside the staff ranks override a staff decision', () => {
    expect(mayOverrideDecision(Role.MARKER, Role.ADMIN)).toBe(false);
    expect(mayOverrideDecision(Role.STUDENT, Role.TEACHER)).toBe(false);
  });
});

describe('checkLateExcuse: an excuse must not rewrite a record after the correction window', () => {
  const start = new Date('2026-12-24T09:30:00Z');
  const hours = (n: number): Date => new Date(start.getTime() + n * 3_600_000);
  const policy = { correctionWindowHours: 72, frontDeskWindowHours: 24, excuseWindowDays: 14, frontDeskMayExcuse: false };
  const present = { status: AttendanceStatus.PRESENT, voided: false };

  it('allows it up to and including the window edge', () => {
    expect(checkLateExcuse(Role.TEACHER, AttendanceStatus.EXCUSED, start, hours(72), policy, present)).toBeNull();
  });

  it.each([
    { status: AttendanceStatus.PRESENT, voided: false },
    { status: AttendanceStatus.LATE, voided: false },
    { status: AttendanceStatus.PARTIAL, voided: false },
    { status: AttendanceStatus.EXCUSED, voided: true },
  ])('refuses a teacher over $status (voided: $voided) after it', (row) => {
    expect(checkLateExcuse(Role.TEACHER, AttendanceStatus.EXCUSED, start, new Date(hours(72).getTime() + 1), policy, row)).toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
  });

  it('lets an existing live excuse be saved again, and never applies to the owner or the desk', () => {
    expect(checkLateExcuse(Role.TEACHER, AttendanceStatus.EXCUSED, start, hours(100), policy, { status: AttendanceStatus.EXCUSED, voided: false })).toBeNull();
    expect(checkLateExcuse(Role.SUPER_ADMIN, AttendanceStatus.EXCUSED, start, hours(100), policy, present)).toBeNull();
    expect(checkLateExcuse(Role.ADMIN, AttendanceStatus.EXCUSED, start, hours(10), policy, present)).toBeNull();
  });
});
