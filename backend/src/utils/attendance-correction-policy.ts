import { AttendanceStatus, Role } from '@prisma/client';

/**
 * Who may mark, change or void an attendance row, and for how long (D-EXAMS-8, D-ACCESS-5). Pure: no database, so every role,
 * status and window edge is tested directly. Windows run from the session's start and are inclusive at the end.
 *
 *  - owner (SUPER_ADMIN): anything, any time.
 *  - owning teacher: PRESENT or LATE within `correctionWindowHours`, EXCUSED within `excuseWindowDays`, void within `correctionWindowHours`.
 *  - front desk (ADMIN): PRESENT or LATE within `frontDeskWindowHours`, void within the same window, EXCUSED only if the owner allows it.
 *  - nobody else.
 * A row last decided by a higher role (owner over teacher over front desk) cannot be changed by a lower one: see `mayOverrideDecision`.
 * Before the scan window opens only the owner may mark, so a class that has not started cannot be filled in (or excused) in advance.
 */
export interface CorrectionPolicy {
  correctionWindowHours: number;
  frontDeskWindowHours: number;
  excuseWindowDays: number;
  frontDeskMayExcuse: boolean;
}

export interface PolicyRefusal {
  code: string;
  statusCode: number;
  message: string;
}

/** What a staff mark can set. PARTIAL belongs to the live-join rules (D-ACCESS-6), not to a hand mark. */
export const MARKABLE_STATUSES = [AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.EXCUSED] as const;
export type MarkableStatus = (typeof MARKABLE_STATUSES)[number];

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const rank: Partial<Record<Role, number>> = { [Role.SUPER_ADMIN]: 3, [Role.TEACHER]: 2, [Role.ADMIN]: 1 };

const forbidden = (message: string): PolicyRefusal => ({ code: 'FORBIDDEN', statusCode: 403, message });
const windowClosed = (): PolicyRefusal => ({
  code: 'ATTENDANCE_WINDOW_CLOSED',
  statusCode: 403,
  message: 'The time allowed to change this attendance has passed. Ask the owner.',
});

const within = (sessionStart: Date, now: Date, limitMs: number): boolean => now.getTime() <= sessionStart.getTime() + limitMs;

export const checkMark = (
  role: Role,
  status: MarkableStatus,
  session: { start: Date; scanOpensAt: Date },
  now: Date,
  policy: CorrectionPolicy,
): PolicyRefusal | null => {
  if (role === Role.SUPER_ADMIN) return null;
  if (role !== Role.TEACHER && role !== Role.ADMIN) return forbidden('You do not have permission to mark attendance.');
  if (now.getTime() < session.scanOpensAt.getTime()) {
    return { code: 'SESSION_NOT_OPEN_YET', statusCode: 409, message: 'This class has not opened for attendance yet.' };
  }
  if (role === Role.ADMIN) {
    if (status === AttendanceStatus.EXCUSED && !policy.frontDeskMayExcuse) return forbidden('Only the teacher or the owner can excuse a student.');
    return within(session.start, now, policy.frontDeskWindowHours * HOUR_MS) ? null : windowClosed();
  }
  const limit = status === AttendanceStatus.EXCUSED ? policy.excuseWindowDays * DAY_MS : policy.correctionWindowHours * HOUR_MS;
  return within(session.start, now, limit) ? null : windowClosed();
};

export const checkVoid = (role: Role, sessionStart: Date, now: Date, policy: CorrectionPolicy): PolicyRefusal | null => {
  if (role === Role.SUPER_ADMIN) return null;
  if (role === Role.TEACHER) return within(sessionStart, now, policy.correctionWindowHours * HOUR_MS) ? null : windowClosed();
  if (role === Role.ADMIN) return within(sessionStart, now, policy.frontDeskWindowHours * HOUR_MS) ? null : windowClosed();
  return forbidden('You do not have permission to void attendance.');
};

/**
 * The excuse window is longer than the correction window so that a late illness note works for an absent student. That extra time
 * must not rewrite a record: past the correction window a teacher may only excuse where there is no row (nothing calls this then)
 * or a live row that is already excused. The front desk has one window for every status, so it needs no such rule.
 */
export const checkLateExcuse = (
  role: Role,
  status: MarkableStatus,
  sessionStart: Date,
  now: Date,
  policy: CorrectionPolicy,
  row: { status: AttendanceStatus; voided: boolean },
): PolicyRefusal | null => {
  if (role !== Role.TEACHER || status !== AttendanceStatus.EXCUSED) return null;
  if (within(sessionStart, now, policy.correctionWindowHours * HOUR_MS)) return null;
  return row.voided || row.status !== AttendanceStatus.EXCUSED ? windowClosed() : null;
};

/**
 * The last staff decision on a row (its marker, or whoever voided it) outranks a lower role. An automatic row, or one whose
 * decider is gone, has no staff decision and anyone allowed to correct it may. Equal ranks may override each other.
 */
export const mayOverrideDecision = (actor: Role, decider: Role | null): boolean => decider === null || (rank[actor] ?? 0) >= (rank[decider] ?? 0);
