import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceSource, AttendanceStatus, Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  classSessionFindUnique: vi.fn(),
  instituteFindUnique: vi.fn(),
  resolveStudent: vi.fn(),
  evaluateScan: vi.fn(),
  getNow: vi.fn(),
  record: vi.fn(),
  read: vi.fn(),
  audit: vi.fn(),
  resolveOpen: vi.fn(),
  autoMode: { value: true },
}));

vi.mock('@/config/database', () => ({
  prisma: {
    classSession: { findUnique: m.classSessionFindUnique },
    institute: { findUnique: m.instituteFindUnique },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ attendance: { findUniqueOrThrow: m.read } }),
  },
}));
vi.mock('@/services/clock.service', () => ({ getNow: m.getNow }));
vi.mock('@/services/scan-code.service', () => ({ resolveStudentByCode: m.resolveStudent }));
vi.mock('@/services/attendance-writer.service', () => ({ recordAttendance: m.record }));
vi.mock('@/services/audit.service', () => ({ logInTransaction: m.audit }));
vi.mock('@/services/scan-session-resolver.service', () => ({ resolveOpenSessionForStudent: m.resolveOpen }));
vi.mock('@/services/scan-context.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/scan-context.service')>()),
  evaluateScan: m.evaluateScan,
}));
vi.mock('@/services/settings.service', () => ({
  createSettingsReader: () => async (key: string) => ({
    'attendance.scan.opensBeforeStartMinutes': 60,
    'attendance.scan.lateAfterStartMinutes': 15,
    'attendance.scan.closesAfterEndMinutes': 30,
    'attendance.scan.autoMode': m.autoMode.value,
  } as Record<string, unknown>)[key],
}));

import { scanBarcode } from './attendance.service';

const START = new Date('2026-12-24T09:30:00Z'); // 15:00 Colombo, one hour long
const OWNER = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const DESK = { userId: 'desk-1', role: Role.ADMIN };
const ctx = { actorId: 'desk-1', actorRole: 'ADMIN' };
const INSTITUTE = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const student = { id: 'student-1', deletedAt: null, role: Role.STUDENT };
const session = { id: SESSION_ID, title: 'Mechanics 1', courseId: 'course-1', date: START, durationMinutes: 60, deletedAt: null, timetableSlot: null, course: { name: 'A/L Physics', organizationId: 'org-1' } };
const manual = { barcode: 'INST-001', classSessionId: SESSION_ID, instituteId: INSTITUTE, source: AttendanceSource.BARCODE } as const;
const auto = { barcode: 'INST-001', instituteId: INSTITUTE, source: AttendanceSource.BARCODE } as const;
const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

beforeEach(() => {
  m.autoMode.value = true;
  m.classSessionFindUnique.mockReset().mockResolvedValue(session);
  m.instituteFindUnique.mockReset().mockResolvedValue({ id: INSTITUTE, isActive: true, organizationId: 'org-1' });
  m.resolveStudent.mockReset().mockResolvedValue({ student });
  m.evaluateScan.mockReset().mockResolvedValue({ context: { enrollmentState: 'ENROLLED', paidThisMonth: true, covered: 'PAID', month: '2026-12', graceUntil: null, warnings: [] }, block: null });
  m.getNow.mockReset().mockResolvedValue(at(5));
  m.record.mockReset().mockResolvedValue({ id: 'a1', outcome: 'CREATED' });
  m.read.mockReset().mockResolvedValue({ id: 'a1', classSessionId: SESSION_ID, voidedAt: null, user: { name: 'Nimal', indexNumber: 42, profileImage: null } });
  m.audit.mockReset().mockResolvedValue(undefined);
  m.resolveOpen.mockReset().mockResolvedValue({ id: SESSION_ID, title: 'Mechanics 1', courseName: 'A/L Physics', courseId: 'course-1', organizationId: 'org-1', date: START, durationMinutes: 60 });
});

describe('the scan window on a chosen session', () => {
  it.each([
    ['exactly when the door opens', -60, false],
    ['at the start', 0, false],
    ['exactly at the late mark', 15, false],
    ['one minute past the late mark', 16, true],
    ['exactly when the door closes', 90, true],
  ])('records a scan %s, late: %s', async (_label, minutes, late) => {
    m.getNow.mockResolvedValue(at(minutes));
    m.read.mockResolvedValue({ id: 'a1', classSessionId: SESSION_ID, status: late ? 'LATE' : 'PRESENT', voidedAt: null, user: { name: 'Nimal', indexNumber: 42, profileImage: null } });
    const result = await scanBarcode(manual, DESK, ctx);
    expect(m.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: late ? AttendanceStatus.LATE : AttendanceStatus.PRESENT, at: at(minutes) }));
    expect(result.context.late).toBe(late);
  });

  it('reports the status of the row, not the time of this scan: a repeat scan after the late mark on an on-time row is not late', async () => {
    m.getNow.mockResolvedValue(at(40));
    m.record.mockResolvedValue({ id: 'a1', outcome: 'REFRESHED' });
    m.read.mockResolvedValue({ id: 'a1', classSessionId: SESSION_ID, status: 'PRESENT', voidedAt: null, user: { name: 'Nimal', indexNumber: 42, profileImage: null } });
    const result = await scanBarcode(manual, DESK, ctx);
    expect(result.context.late).toBe(false);
    expect(result.outcome).toBe('REFRESHED');
  });

  it.each([
    ['one minute before it opens', -61],
    ['one minute after it closes', 91],
    ['the next day', 24 * 60],
  ])('refuses a scan %s with 409 SCAN_WINDOW_CLOSED and writes nothing', async (_label, minutes) => {
    m.getNow.mockResolvedValue(at(minutes));
    await expect(scanBarcode(manual, DESK, ctx)).rejects.toMatchObject({ code: 'SCAN_WINDOW_CLOSED', statusCode: 409 });
    expect(m.record).not.toHaveBeenCalled();
    expect(m.evaluateScan).not.toHaveBeenCalled();
  });

  it('reads the clock of the session organization', async () => {
    await scanBarcode(manual, DESK, ctx);
    expect(m.getNow).toHaveBeenCalledWith('org-1');
  });
});

describe('the owner override', () => {
  it('records a scan outside the window with the reason, and audits it in the same transaction, naming the student and the reason', async () => {
    m.getNow.mockResolvedValue(at(120));
    await scanBarcode({ ...manual, overrideReason: 'Power cut delayed the door' }, OWNER, ctx);
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'SCAN_WINDOW_OVERRIDDEN', targetType: 'ClassSession', targetId: SESSION_ID, organizationId: 'org-1',
      metadata: { userId: 'student-1', reason: 'Power cut delayed the door', opensAt: at(-60).toISOString(), closesAt: at(90).toISOString() },
    }));
    expect(m.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: AttendanceStatus.LATE }));
  });

  it('is refused for the owner without a reason: 409, and nothing is written or audited', async () => {
    m.getNow.mockResolvedValue(at(120));
    await expect(scanBarcode(manual, OWNER, ctx)).rejects.toMatchObject({ code: 'SCAN_WINDOW_CLOSED', details: expect.objectContaining({ canOverride: true }) });
    expect(m.record).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('is refused for the front desk with 403 even inside the window, before anything is looked up', async () => {
    await expect(scanBarcode({ ...manual, overrideReason: 'please' }, DESK, ctx)).rejects.toMatchObject({ code: 'SCAN_OVERRIDE_FORBIDDEN', statusCode: 403 });
    expect(m.classSessionFindUnique).not.toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('writes no override audit row when the scan was inside the window anyway', async () => {
    await scanBarcode({ ...manual, overrideReason: 'not needed' }, OWNER, ctx);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('rolls the override audit back with the attendance write: audit is written before, in the same transaction', async () => {
    m.getNow.mockResolvedValue(at(120));
    m.record.mockRejectedValue(new Error('db down'));
    await expect(scanBarcode({ ...manual, overrideReason: 'Power cut' }, OWNER, ctx)).rejects.toThrow('db down');
    expect(m.audit).toHaveBeenCalledTimes(1);
  });
});

describe('auto mode (no session chosen)', () => {
  it('finds the student\'s own open session at the branch and credits it', async () => {
    const result = await scanBarcode(auto, DESK, ctx);
    expect(m.resolveOpen).toHaveBeenCalledWith(expect.objectContaining({ studentId: 'student-1', instituteId: INSTITUTE, organizationId: 'org-1', now: at(5), policy: expect.objectContaining({ autoMode: true }) }));
    expect(m.classSessionFindUnique).not.toHaveBeenCalled();
    expect(m.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ classSessionId: SESSION_ID, instituteId: INSTITUTE }));
    expect(result.context.session).toEqual({ id: SESSION_ID, title: 'Mechanics 1', courseName: 'A/L Physics', courseId: 'course-1' });
  });

  it('uses the institute organization for the clock and settings, since no session is known yet', async () => {
    await scanBarcode(auto, DESK, ctx);
    expect(m.getNow).toHaveBeenCalledWith('org-1');
  });

  it.each(['SESSION_CHOICE_REQUIRED', 'NO_OPEN_SESSION_HERE', 'SESSION_REQUIRED'])('passes the resolver refusal %s on and writes nothing', async (code) => {
    const { AppError } = await import('@/utils/app-error');
    m.resolveOpen.mockRejectedValue(new AppError(code, 409, 'x'));
    await expect(scanBarcode(auto, DESK, ctx)).rejects.toMatchObject({ code });
    expect(m.record).not.toHaveBeenCalled();
    expect(m.evaluateScan).not.toHaveBeenCalled();
  });

  it('resolves the student, with its refusals, BEFORE it looks for a session', async () => {
    m.resolveStudent.mockRejectedValue(Object.assign(new Error('x'), { code: 'CARD_REPORTED_LOST' }));
    await expect(scanBarcode(auto, DESK, ctx)).rejects.toMatchObject({ code: 'CARD_REPORTED_LOST' });
    expect(m.resolveOpen).not.toHaveBeenCalled();
  });

  it.each([
    ['a deactivated student', { ...student, deletedAt: new Date() }, 'STUDENT_DEACTIVATED'],
    ['a non-student', { ...student, role: Role.TEACHER }, 'INVALID_ROLE_FOR_ATTENDANCE'],
  ])('refuses %s before looking for a session', async (_label, who, code) => {
    m.resolveStudent.mockResolvedValue({ student: who });
    await expect(scanBarcode(auto, DESK, ctx)).rejects.toMatchObject({ code });
    expect(m.resolveOpen).not.toHaveBeenCalled();
  });

  it('refuses an unknown or inactive institute before anything else is resolved', async () => {
    m.instituteFindUnique.mockResolvedValue(null);
    await expect(scanBarcode(auto, DESK, ctx)).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND' });
    expect(m.resolveStudent).not.toHaveBeenCalled();
  });

  it('applies the window to the resolved session too (a resolver that ever returned a closed one would still be refused)', async () => {
    m.getNow.mockResolvedValue(at(200));
    await expect(scanBarcode(auto, DESK, ctx)).rejects.toMatchObject({ code: 'SCAN_WINDOW_CLOSED' });
    expect(m.record).not.toHaveBeenCalled();
  });

  it('still lets the clerk pick a session by hand when auto mode is on, and records a student who is not enrolled in it with the warning', async () => {
    m.evaluateScan.mockResolvedValue({ context: { enrollmentState: 'NOT_ENROLLED', paidThisMonth: false, covered: 'UNPAID', month: '2026-12', graceUntil: null, warnings: ['NOT_ENROLLED'] }, block: null });
    const result = await scanBarcode(manual, DESK, ctx);
    expect(m.resolveOpen).not.toHaveBeenCalled();
    expect(result.context.warnings).toEqual(['NOT_ENROLLED']);
    expect(m.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ snapshot: { enrollmentStateAtScan: 'NOT_ENROLLED', paidAtScan: false } }));
  });
});

describe('the order of the checks on a chosen session', () => {
  it('refuses a code held by several students (an ambiguous code) before the window is evaluated', async () => {
    m.getNow.mockResolvedValue(at(500));
    m.resolveStudent.mockRejectedValue(Object.assign(new Error('x'), { code: 'AMBIGUOUS_CODE' }));
    await expect(scanBarcode(manual, DESK, ctx)).rejects.toMatchObject({ code: 'AMBIGUOUS_CODE' });
    expect(m.getNow).not.toHaveBeenCalled();
  });

  it('checks the window before the fee and enrollment warnings are evaluated', async () => {
    m.getNow.mockResolvedValue(at(500));
    await expect(scanBarcode(manual, DESK, ctx)).rejects.toMatchObject({ code: 'SCAN_WINDOW_CLOSED' });
    expect(m.evaluateScan).not.toHaveBeenCalled();
  });

  it('still refuses a session at a different institute first', async () => {
    m.classSessionFindUnique.mockResolvedValue({ ...session, timetableSlot: { instituteId: '99999999-9999-4999-8999-999999999999' } });
    await expect(scanBarcode(manual, DESK, ctx)).rejects.toMatchObject({ code: 'SESSION_INSTITUTE_MISMATCH' });
    expect(m.resolveStudent).not.toHaveBeenCalled();
  });
});

describe('what the scan answer says happened', () => {
  it.each([['CREATED', 'CREATED'], ['REPLACED', 'REPLACED'], ['REFRESHED', 'REFRESHED']])('reports a %s write as %s', async (written, outcome) => {
    m.record.mockResolvedValue({ id: 'a1', outcome: written });
    await expect(scanBarcode(manual, DESK, ctx)).resolves.toMatchObject({ outcome });
  });

  it('reports a scan onto a voided row as VOIDED so the door does not say it was recorded', async () => {
    m.record.mockResolvedValue({ id: 'a1', outcome: 'REFRESHED' });
    m.read.mockResolvedValue({ id: 'a1', classSessionId: SESSION_ID, voidedAt: new Date(), user: { name: 'Nimal', indexNumber: 42, profileImage: null } });
    const result = await scanBarcode(manual, DESK, ctx);
    expect(result.outcome).toBe('VOIDED');
    expect(result.attendance).not.toHaveProperty('voidedAt');
  });
});

describe('a cancelled session takes no scan', () => {
  it.each([DESK, { userId: 'owner-1', role: Role.SUPER_ADMIN }])('refuses the chosen session for $role, also with a window override', async (actor) => {
    m.classSessionFindUnique.mockResolvedValue({ ...session, cancelledAt: START });
    await expect(scanBarcode({ ...manual, overrideReason: actor.role === Role.SUPER_ADMIN ? 'late arrival' : undefined }, actor, ctx)).rejects.toMatchObject({ code: 'SESSION_CANCELLED', statusCode: 409 });
    expect(m.record).not.toHaveBeenCalled();
  });
});
