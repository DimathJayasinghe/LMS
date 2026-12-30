import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceStatus, Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  classSessionFind: vi.fn(),
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  attendanceFind: vi.fn(),
  readBack: vi.fn(),
  assertCourseAccess: vi.fn(),
  evaluateScan: vi.fn(),
  getNow: vi.fn(),
  record: vi.fn(),
  voidRow: vi.fn(),
  instituteFind: vi.fn(),
  settings: {} as Record<string, unknown>,
}));

vi.mock('@/config/database', () => ({
  prisma: {
    classSession: { findUnique: m.classSessionFind },
    user: { findFirst: m.userFindFirst, findUnique: m.userFindUnique },
    institute: { findUnique: m.instituteFind },
    attendance: { findUnique: m.attendanceFind },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ attendance: { findUniqueOrThrow: m.readBack } }),
  },
}));
vi.mock('@/services/clock.service', () => ({ getNow: m.getNow }));
vi.mock('@/services/class.service', () => ({ assertCourseAccess: m.assertCourseAccess }));
vi.mock('@/services/scan-context.service', () => ({ evaluateScan: m.evaluateScan }));
vi.mock('@/services/attendance-writer.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/attendance-writer.service')>()),
  recordAttendance: m.record,
  voidAttendanceRow: m.voidRow,
}));
vi.mock('@/services/settings.service', () => ({
  createSettingsReader: () => async (key: string) => (key in m.settings ? m.settings[key] : DEFAULTS[key]),
}));

const DEFAULTS: Record<string, unknown> = {
  'attendance.scan.opensBeforeStartMinutes': 60,
  'attendance.scan.lateAfterStartMinutes': 15,
  'attendance.scan.closesAfterEndMinutes': 30,
  'attendance.scan.autoMode': true,
  'attendance.correctionWindowHours': 72,
  'attendance.frontDeskWindowHours': 24,
  'attendance.excuseWindowDays': 14,
  'attendance.excuse.frontDeskMay': false,
  'attendance.teacherMayMark': true,
  'attendance.voidReasonMinLength': 3,
};

import { markManualAttendance, voidAttendance } from './attendance-correction.service';

const START = new Date('2026-12-24T09:30:00Z');
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const ATT_ID = '44444444-4444-4444-8444-444444444444';
const OWNER = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const DESK = { userId: 'desk-1', role: Role.ADMIN };
const TEACHER = { userId: 'teacher-1', role: Role.TEACHER };
const ctx = { actorId: 'x', actorRole: 'X' };
const input = { userId: USER_ID, classSessionId: SESSION_ID };
const hoursAfter = (h: number) => new Date(START.getTime() + h * 3_600_000);

const session = { id: SESSION_ID, title: 'Mechanics 1', courseId: 'course-1', date: START, durationMinutes: 60, deletedAt: null, timetableSlot: null, course: { name: 'A/L Physics', organizationId: 'org-1' } };
const attendanceRow = { id: ATT_ID, classSession: { date: START, courseId: 'course-1', course: { organizationId: 'org-1' } } };

beforeEach(() => {
  for (const key of Object.keys(m.settings)) delete m.settings[key];
  m.classSessionFind.mockReset().mockResolvedValue(session);
  m.userFindFirst.mockReset().mockResolvedValue({ id: USER_ID });
  m.userFindUnique.mockReset().mockResolvedValue({ id: USER_ID, deletedAt: null, role: Role.STUDENT });
  m.attendanceFind.mockReset().mockResolvedValue(attendanceRow);
  m.readBack.mockReset().mockResolvedValue({ id: ATT_ID, classSessionId: SESSION_ID });
  m.assertCourseAccess.mockReset().mockResolvedValue(undefined);
  m.evaluateScan.mockReset().mockResolvedValue({ context: { enrollmentState: 'ENROLLED', paidThisMonth: true } });
  m.getNow.mockReset().mockResolvedValue(hoursAfter(1));
  m.record.mockReset().mockResolvedValue({ id: ATT_ID, outcome: 'CREATED' });
  m.voidRow.mockReset().mockResolvedValue({ id: ATT_ID, outcome: 'VOIDED' });
  m.instituteFind.mockReset().mockResolvedValue({ id: 'inst-b', isActive: true, organizationId: 'org-1' });
});

describe('markManualAttendance: who may mark', () => {
  it.each([
    ['the owner', OWNER],
    ['the front desk', DESK],
    ['the owning teacher', TEACHER],
  ])('lets %s mark a student present, writing through the one writer with the marker and a snapshot', async (_who, actor) => {
    await markManualAttendance(input, actor, ctx);
    expect(m.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      userId: USER_ID, classSessionId: SESSION_ID, organizationId: 'org-1', source: 'MANUAL', context: ctx,
      staff: expect.objectContaining({ markedById: actor.userId, status: AttendanceStatus.PRESENT }),
      snapshot: { enrollmentStateAtScan: 'ENROLLED', paidAtScan: true },
    }));
  });

  it.each([Role.MARKER, Role.STUDENT])('refuses a %s with 403 before anything is read', async (role) => {
    await expect(markManualAttendance(input, { userId: 'x', role } as never, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.classSessionFind).not.toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('refuses a teacher who does not teach the course, before the window, the setting or the target are looked at', async () => {
    m.assertCourseAccess.mockRejectedValue(Object.assign(new Error('x'), { code: 'FORBIDDEN_COURSE', statusCode: 403 }));
    await expect(markManualAttendance(input, { userId: 'teacher-2', role: Role.TEACHER }, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
    expect(m.assertCourseAccess).toHaveBeenCalledWith('course-1', { userId: 'teacher-2', role: Role.TEACHER });
    expect(m.userFindFirst).not.toHaveBeenCalled();
    expect(m.getNow).not.toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('does not run the course check for the owner or the front desk (they are not tied to one course)', async () => {
    await markManualAttendance(input, OWNER, ctx);
    await markManualAttendance(input, DESK, ctx);
    expect(m.assertCourseAccess).not.toHaveBeenCalled();
  });

  it('404s on a session that does not exist or was deleted', async () => {
    m.classSessionFind.mockResolvedValue({ ...session, deletedAt: new Date() });
    await expect(markManualAttendance(input, OWNER, ctx)).rejects.toMatchObject({ code: 'CLASS_SESSION_NOT_FOUND', statusCode: 404 });
  });
});

describe('markManualAttendance: the owner switch for teachers', () => {
  it('refuses a teacher when attendance.teacherMayMark is off, and leaves the owner and the desk alone', async () => {
    m.settings['attendance.teacherMayMark'] = false;
    await expect(markManualAttendance(input, TEACHER, ctx)).rejects.toMatchObject({ code: 'TEACHER_MARKING_DISABLED', statusCode: 403 });
    expect(m.record).not.toHaveBeenCalled();
    await expect(markManualAttendance(input, OWNER, ctx)).resolves.toBeDefined();
    await expect(markManualAttendance(input, DESK, ctx)).resolves.toBeDefined();
  });
});

describe('markManualAttendance: the target student', () => {
  it.each([
    ['unknown', null],
    ['a staff account, a deactivated student or one not enrolled in this class', null],
  ])('gives a teacher the same 404 for a target that is %s', async (_label, found) => {
    m.userFindFirst.mockResolvedValue(found);
    await expect(markManualAttendance(input, TEACHER, ctx)).rejects.toMatchObject({ code: 'STUDENT_NOT_IN_CLASS', statusCode: 404 });
    expect(m.record).not.toHaveBeenCalled();
  });

  it('asks for one live student with an active enrollment in this course, in one query', async () => {
    await markManualAttendance(input, TEACHER, ctx);
    expect(m.userFindFirst).toHaveBeenCalledWith({
      where: { id: USER_ID, role: Role.STUDENT, deletedAt: null, enrollments: { some: { courseId: 'course-1', isActive: true } } },
      select: { id: true },
    });
    expect(m.userFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['USER_NOT_FOUND', 404, null],
    ['STUDENT_DEACTIVATED', 403, { id: USER_ID, deletedAt: new Date(), role: Role.STUDENT }],
    ['INVALID_ROLE_FOR_ATTENDANCE', 400, { id: USER_ID, deletedAt: null, role: Role.TEACHER }],
  ])('keeps the specific answer %s for the owner and the front desk', async (code, statusCode, found) => {
    m.userFindUnique.mockResolvedValue(found);
    for (const actor of [OWNER, DESK]) {
      await expect(markManualAttendance(input, actor, ctx)).rejects.toMatchObject({ code, statusCode });
    }
  });

  it('does not refuse the owner or the desk for a student who is not enrolled or has not paid: the state is only recorded', async () => {
    m.evaluateScan.mockResolvedValue({ context: { enrollmentState: 'NOT_ENROLLED', paidThisMonth: false } });
    await markManualAttendance(input, DESK, ctx);
    expect(m.record.mock.calls[0]![1].snapshot).toEqual({ enrollmentStateAtScan: 'NOT_ENROLLED', paidAtScan: false });
  });
});

describe('markManualAttendance: status and windows', () => {
  it('defaults to PRESENT and passes the chosen status on', async () => {
    await markManualAttendance({ ...input, status: AttendanceStatus.LATE as 'LATE' }, TEACHER, ctx);
    expect(m.record.mock.calls[0]![1].staff.status).toBe('LATE');
  });

  it.each([
    ['the teacher marking present 80 hours later', TEACHER, undefined, 80, 'ATTENDANCE_WINDOW_CLOSED'],
    ['the teacher excusing 80 hours later (14 days allowed)', TEACHER, 'EXCUSED', 80, null],
    ['the front desk marking present 25 hours later', DESK, undefined, 25, 'ATTENDANCE_WINDOW_CLOSED'],
    ['the front desk excusing', DESK, 'EXCUSED', 1, 'FORBIDDEN'],
    ['the owner marking present a year later', OWNER, undefined, 24 * 365, null],
  ] as const)('%s', async (_label, actor, status, hours, refusal) => {
    m.getNow.mockResolvedValue(hoursAfter(hours));
    const call = markManualAttendance({ ...input, ...(status ? { status } : {}) }, actor, ctx);
    if (refusal) {
      await expect(call).rejects.toMatchObject({ code: refusal, statusCode: 403 });
      expect(m.record).not.toHaveBeenCalled();
      expect(m.evaluateScan).not.toHaveBeenCalled();
    } else {
      await expect(call).resolves.toBeDefined();
    }
  });

  it('follows the owner settings for the windows', async () => {
    m.settings['attendance.frontDeskWindowHours'] = 48;
    m.getNow.mockResolvedValue(hoursAfter(30));
    await expect(markManualAttendance(input, DESK, ctx)).resolves.toBeDefined();
  });

  it('refuses a mark before the door opens for the desk and the teacher, but not the owner', async () => {
    m.getNow.mockResolvedValue(new Date(START.getTime() - 61 * 60_000));
    for (const actor of [DESK, TEACHER]) await expect(markManualAttendance(input, actor, ctx)).rejects.toMatchObject({ code: 'SESSION_NOT_OPEN_YET', statusCode: 409 });
    await expect(markManualAttendance(input, OWNER, ctx)).resolves.toBeDefined();
  });
});

describe('markManualAttendance: never undoing a higher role (the guard handed to the writer)', () => {
  const guardFor = async (actor: { userId: string; role: Role }) => {
    await markManualAttendance(input, actor, ctx);
    return m.record.mock.calls.at(-1)![1].staff.guard as (row: unknown) => void;
  };
  const decided = (markedByRole: Role | null, voided = false, voidedByRole: Role | null = null) => ({ id: ATT_ID, voided, markedByRole, voidedByRole });

  it('refuses the front desk on a row the teacher or the owner decided, and a teacher on one the owner decided', async () => {
    const desk = await guardFor(DESK);
    expect(() => desk(decided(Role.TEACHER))).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_DECIDED_BY_HIGHER_ROLE', statusCode: 403 }));
    expect(() => desk(decided(Role.SUPER_ADMIN))).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_DECIDED_BY_HIGHER_ROLE' }));
    const teacher = await guardFor(TEACHER);
    expect(() => teacher(decided(Role.SUPER_ADMIN))).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_DECIDED_BY_HIGHER_ROLE' }));
  });

  it('lets each role change automatic rows, its own rank and below, and the owner anything', async () => {
    const desk = await guardFor(DESK);
    expect(() => desk(decided(null))).not.toThrow();
    expect(() => desk(decided(Role.ADMIN))).not.toThrow();
    const teacher = await guardFor(TEACHER);
    expect(() => teacher(decided(Role.TEACHER))).not.toThrow();
    expect(() => teacher(decided(Role.ADMIN))).not.toThrow();
    const owner = await guardFor(OWNER);
    for (const role of [Role.SUPER_ADMIN, Role.TEACHER, Role.ADMIN]) expect(() => owner(decided(role))).not.toThrow();
  });

  it('stops a teacher excusing over a recorded mark once the correction window has passed, under the writer lock', async () => {
    m.getNow.mockResolvedValue(new Date(START.getTime() + 97 * 3_600_000));
    await markManualAttendance({ ...input, status: AttendanceStatus.EXCUSED }, TEACHER, ctx);
    const guard = m.record.mock.calls.at(-1)![1].staff.guard as (row: unknown) => void;
    expect(() => guard({ ...decided(null), status: AttendanceStatus.PRESENT })).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_WINDOW_CLOSED', statusCode: 403 }));
    expect(() => guard({ ...decided(null), status: AttendanceStatus.EXCUSED })).not.toThrow();
  });

  it('judges a voided row by whoever voided it, so the desk cannot reinstate what the owner voided', async () => {
    const desk = await guardFor(DESK);
    expect(() => desk(decided(Role.ADMIN, true, Role.SUPER_ADMIN))).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_DECIDED_BY_HIGHER_ROLE' }));
    expect(() => desk(decided(Role.SUPER_ADMIN, true, Role.ADMIN))).not.toThrow();
  });
});

describe('voidAttendance', () => {
  const voidInput = { reason: 'Scanned the wrong child' };

  it.each([
    ['the owner', OWNER],
    ['the front desk', DESK],
    ['the owning teacher', TEACHER],
  ])('lets %s void a row inside their window, through the one writer, with the reason', async (_who, actor) => {
    const result = await voidAttendance(ATT_ID, voidInput, actor, ctx);
    expect(m.voidRow).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ attendanceId: ATT_ID, actorId: actor.userId, reason: 'Scanned the wrong child', context: ctx }));
    expect(result).toMatchObject({ id: ATT_ID, outcome: 'VOIDED' });
  });

  it.each([Role.MARKER, Role.STUDENT])('refuses a %s with 403 before the row is looked up', async (role) => {
    await expect(voidAttendance(ATT_ID, voidInput, { userId: 'x', role } as never, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.attendanceFind).not.toHaveBeenCalled();
  });

  it('answers 404 for a row that does not exist, before any access or window check', async () => {
    m.attendanceFind.mockResolvedValue(null);
    await expect(voidAttendance(ATT_ID, voidInput, TEACHER, ctx)).rejects.toMatchObject({ code: 'ATTENDANCE_NOT_FOUND', statusCode: 404 });
    expect(m.assertCourseAccess).not.toHaveBeenCalled();
  });

  it('refuses a teacher of another class before anything about the window, the setting or the void state is revealed', async () => {
    m.assertCourseAccess.mockRejectedValue(Object.assign(new Error('x'), { code: 'FORBIDDEN_COURSE', statusCode: 403 }));
    m.getNow.mockResolvedValue(hoursAfter(1000));
    await expect(voidAttendance(ATT_ID, { reason: 'x' }, { userId: 'teacher-2', role: Role.TEACHER }, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
    expect(m.getNow).not.toHaveBeenCalled();
    expect(m.voidRow).not.toHaveBeenCalled();
  });

  it('is blocked for teachers by the owner switch too (the switch restores the old behaviour, which had no teacher writes)', async () => {
    m.settings['attendance.teacherMayMark'] = false;
    await expect(voidAttendance(ATT_ID, voidInput, TEACHER, ctx)).rejects.toMatchObject({ code: 'TEACHER_MARKING_DISABLED', statusCode: 403 });
    await expect(voidAttendance(ATT_ID, voidInput, OWNER, ctx)).resolves.toBeDefined();
  });

  it.each([
    ['the teacher after 72 hours', TEACHER, 73, 'ATTENDANCE_WINDOW_CLOSED'],
    ['the teacher at 72 hours', TEACHER, 72, null],
    ['the front desk after 24 hours', DESK, 25, 'ATTENDANCE_WINDOW_CLOSED'],
    ['the front desk at 24 hours', DESK, 24, null],
    ['the owner after a year', OWNER, 24 * 365, null],
  ] as const)('%s', async (_label, actor, hours, refusal) => {
    m.getNow.mockResolvedValue(hoursAfter(hours));
    const call = voidAttendance(ATT_ID, voidInput, actor, ctx);
    if (refusal) {
      await expect(call).rejects.toMatchObject({ code: refusal, statusCode: 403 });
      expect(m.voidRow).not.toHaveBeenCalled();
    } else {
      await expect(call).resolves.toBeDefined();
    }
  });

  it('judges the window before the reason: an out-of-window request with a short reason is told about the window', async () => {
    m.getNow.mockResolvedValue(hoursAfter(100));
    await expect(voidAttendance(ATT_ID, { reason: 'x' }, TEACHER, ctx)).rejects.toMatchObject({ code: 'ATTENDANCE_WINDOW_CLOSED' });
  });

  it('answers 422 when the reason is shorter than the owner setting, counting after trimming', async () => {
    await expect(voidAttendance(ATT_ID, { reason: '  ab  ' }, OWNER, ctx)).rejects.toMatchObject({ code: 'VOID_REASON_TOO_SHORT', statusCode: 422 });
    m.settings['attendance.voidReasonMinLength'] = 10;
    await expect(voidAttendance(ATT_ID, { reason: 'too short' }, OWNER, ctx)).rejects.toMatchObject({ code: 'VOID_REASON_TOO_SHORT', statusCode: 422 });
    expect(m.voidRow).not.toHaveBeenCalled();
    await expect(voidAttendance(ATT_ID, { reason: 'long enough!' }, OWNER, ctx)).resolves.toBeDefined();
  });

  it('passes a second void through as ALREADY_VOIDED (a no-op the writer reports)', async () => {
    m.voidRow.mockResolvedValue({ id: ATT_ID, outcome: 'ALREADY_VOIDED' });
    await expect(voidAttendance(ATT_ID, voidInput, OWNER, ctx)).resolves.toMatchObject({ outcome: 'ALREADY_VOIDED' });
  });

  it('hands the writer a guard that stops a lower role undoing a higher one', async () => {
    await voidAttendance(ATT_ID, voidInput, DESK, ctx);
    const guard = m.voidRow.mock.calls[0]![1].guard as (row: unknown) => void;
    expect(() => guard({ id: ATT_ID, voided: false, markedByRole: Role.TEACHER, voidedByRole: null })).toThrowError(expect.objectContaining({ code: 'ATTENDANCE_DECIDED_BY_HIGHER_ROLE' }));
    expect(() => guard({ id: ATT_ID, voided: false, markedByRole: null, voidedByRole: null })).not.toThrow();
  });

  it('reads the organization clock and settings of the course', async () => {
    await voidAttendance(ATT_ID, voidInput, OWNER, ctx);
    expect(m.getNow).toHaveBeenCalledWith('org-1');
  });
});

describe('markManualAttendance on a cancelled session', () => {
  it.each([OWNER, DESK])('refuses $role and writes nothing', async (actor) => {
    m.classSessionFind.mockResolvedValue({ ...session, cancelledAt: START });
    await expect(markManualAttendance(input, actor, ctx)).rejects.toMatchObject({ code: 'SESSION_CANCELLED', statusCode: 409 });
    expect(m.record).not.toHaveBeenCalled();
  });
});

describe('markManualAttendance: the branch', () => {
  const atA = { ...session, timetableSlot: { instituteId: 'inst-a' } };
  const written = () => m.record.mock.calls[0]![1] as { instituteId?: string; fallbackInstituteId?: string };

  it('refuses a branch that is unknown or inactive, writing nothing', async () => {
    m.instituteFind.mockResolvedValue({ id: 'inst-a', isActive: false });
    await expect(markManualAttendance({ ...input, instituteId: 'inst-a' }, DESK, ctx)).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND', statusCode: 404 });
    m.instituteFind.mockResolvedValue(null);
    await expect(markManualAttendance({ ...input, instituteId: 'inst-z' }, DESK, ctx)).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND' });
    expect(m.record).not.toHaveBeenCalled();
  });

  it("answers not found for another organization's branch, and writes nothing", async () => {
    m.instituteFind.mockResolvedValue({ id: 'inst-b', isActive: true, organizationId: 'org-2' });

    await expect(markManualAttendance({ userId: USER_ID, classSessionId: SESSION_ID, instituteId: 'inst-b' }, DESK, ctx)).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND', statusCode: 404 });
    expect(m.record).not.toHaveBeenCalled();
  });

  it('refuses a session whose slot is at another branch, as the scan does', async () => {
    m.classSessionFind.mockResolvedValue(atA);
    await expect(markManualAttendance({ ...input, instituteId: 'inst-b' }, DESK, ctx)).rejects.toMatchObject({ code: 'SESSION_INSTITUTE_MISMATCH', statusCode: 409 });
    expect(m.record).not.toHaveBeenCalled();
  });

  it('checks a teacher for the course before it says anything about the branch', async () => {
    m.classSessionFind.mockResolvedValue(atA);
    m.assertCourseAccess.mockRejectedValue(Object.assign(new Error('x'), { code: 'FORBIDDEN_COURSE', statusCode: 403 }));
    await expect(markManualAttendance({ ...input, instituteId: 'inst-b' }, TEACHER, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
    expect(m.instituteFind).not.toHaveBeenCalled();
  });

  it('records the branch that was sent', async () => {
    await markManualAttendance({ ...input, instituteId: 'inst-b' }, DESK, ctx);
    expect(written().instituteId).toBe('inst-b');
  });

  it('offers the slot branch only for a new row when none was sent', async () => {
    m.classSessionFind.mockResolvedValue(atA);
    await markManualAttendance(input, DESK, ctx);
    expect(written().instituteId).toBeUndefined();
    expect(written().fallbackInstituteId).toBe('inst-a');
    expect(m.instituteFind).not.toHaveBeenCalled();
  });

  it('records no branch for an excused student, who was not there', async () => {
    m.classSessionFind.mockResolvedValue(atA);
    await markManualAttendance({ ...input, status: 'EXCUSED', instituteId: 'inst-a' }, OWNER, ctx);
    expect(written().instituteId).toBeUndefined();
    expect(written().fallbackInstituteId).toBeUndefined();
  });
});
