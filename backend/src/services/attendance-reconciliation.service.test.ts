import { AttendanceSource, Role } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  assertCourseAccess,
  classSessionFindUnique,
  userFindMany,
  attendanceFindMany,
  record,
  transaction,
  listPastMeetingParticipants,
} = vi.hoisted(() => ({
  assertCourseAccess: vi.fn(),
  classSessionFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  attendanceFindMany: vi.fn(),
  record: vi.fn(),
  transaction: vi.fn(),
  listPastMeetingParticipants: vi.fn(),
}));

vi.mock('@/config/database', () => ({
  prisma: {
    classSession: { findUnique: classSessionFindUnique },
    user: { findMany: userFindMany },
    attendance: { findMany: attendanceFindMany },
    $transaction: transaction,
  },
}));
vi.mock('@/services/class.service', () => ({ assertCourseAccess }));
vi.mock('@/services/attendance-writer.service', () => ({ recordAttendance: record }));
vi.mock('@/utils/zoom-attendance', () => ({ listPastMeetingParticipants }));

import {
  previewZoomAttendance,
  reconcileZoomAttendance,
} from './attendance-reconciliation.service';

const actor = { userId: 'teacher-1', role: Role.TEACHER };
const session = { id: 'session-1', courseId: 'course-1', zoomMeetingId: '987654', deletedAt: null, course: { organizationId: 'org-1' } };
const student = {
  id: 'student-1',
  name: 'Nimal',
  email: 'nimal@example.com',
  indexNumber: 42,
  role: Role.STUDENT,
  enrollments: [{ id: 'enrollment-1' }],
};
const zoomRow = {
  name: 'Nimal (#42)',
  userEmail: null,
  joinTime: new Date('2026-08-17T10:00:00Z'),
  leaveTime: new Date('2026-08-17T10:45:00Z'),
  durationSeconds: 2700,
};

beforeEach(() => {
  assertCourseAccess.mockReset().mockResolvedValue(undefined);
  classSessionFindUnique.mockReset().mockResolvedValue(session);
  userFindMany.mockReset().mockResolvedValue([student]);
  attendanceFindMany.mockReset().mockResolvedValue([]);
  record.mockReset().mockResolvedValue({ id: 'a1', outcome: 'CREATED' });
  transaction.mockReset().mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => run({}));
  listPastMeetingParticipants.mockReset().mockResolvedValue([zoomRow]);
});

describe('previewZoomAttendance', () => {
  it.each([Role.ADMIN, Role.MARKER, Role.STUDENT])('blocks the %s role before reading a session', async (role) => {
    await expect(previewZoomAttendance('session-1', { userId: 'other-1', role })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect(classSessionFindUnique).not.toHaveBeenCalled();
  });

  it('checks course ownership before calling Zoom', async () => {
    assertCourseAccess.mockRejectedValue({ code: 'FORBIDDEN_COURSE', statusCode: 403 });

    await expect(previewZoomAttendance('session-1', actor)).rejects.toMatchObject({
      code: 'FORBIDDEN_COURSE',
    });
    expect(listPastMeetingParticipants).not.toHaveBeenCalled();
  });

  it('rejects missing and unscheduled sessions without calling Zoom', async () => {
    classSessionFindUnique.mockResolvedValueOnce(null);
    await expect(previewZoomAttendance('missing', actor)).rejects.toMatchObject({
      code: 'CLASS_SESSION_NOT_FOUND',
    });

    classSessionFindUnique.mockResolvedValueOnce({ ...session, zoomMeetingId: null });
    await expect(previewZoomAttendance('session-1', actor)).rejects.toMatchObject({
      code: 'LIVE_CLASS_NOT_SCHEDULED',
    });
    expect(listPastMeetingParticipants).not.toHaveBeenCalled();
  });

  it('returns a bounded diff without writing attendance', async () => {
    const result = await previewZoomAttendance('session-1', actor);

    expect(assertCourseAccess).toHaveBeenCalledWith('course-1', actor);
    expect(userFindMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        enrollments: expect.objectContaining({
          where: { courseId: 'course-1', isActive: true },
        }),
      }),
    }));
    expect(result.summary).toMatchObject({ matchedStudents: 1, missing: 1, alreadyRecorded: 0 });
    expect(record).not.toHaveBeenCalled();
  });

  it('does not offer a matched student without an active course enrollment for syncing', async () => {
    userFindMany.mockResolvedValue([{ ...student, enrollments: [] }]);

    const result = await previewZoomAttendance('session-1', actor);

    expect(result.summary).toMatchObject({ matchedStudents: 0, missing: 0, unmatched: 1 });
    expect(result.unmatched[0]).toMatchObject({ reason: 'NOT_ENROLLED' });
  });
});

describe('reconcileZoomAttendance', () => {
  it('writes only the missing matched students through the one writer, with the Zoom times and the teacher as actor', async () => {
    const result = await reconcileZoomAttendance('session-1', actor);

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(expect.anything(), {
      userId: 'student-1',
      classSessionId: 'session-1',
      organizationId: 'org-1',
      source: AttendanceSource.ZOOM_WEBHOOK,
      at: zoomRow.leaveTime,
      scannedAt: zoomRow.joinTime,
      context: { actorId: 'teacher-1', actorRole: Role.TEACHER },
    });
    expect(result.applied).toBe(1);
  });

  it('counts only rows that did not exist: a student who scanned in meanwhile is refreshed, not applied', async () => {
    record.mockResolvedValue({ id: 'a1', outcome: 'REFRESHED' });

    const result = await reconcileZoomAttendance('session-1', actor);

    expect(result.applied).toBe(0);
  });

  it('is safe to repeat after the missing record has already been created', async () => {
    attendanceFindMany.mockResolvedValue([{ userId: student.id }]);

    const result = await reconcileZoomAttendance('session-1', actor);

    expect(record).not.toHaveBeenCalled();
    expect(result.summary.alreadyRecorded).toBe(1);
    expect(result.applied).toBe(0);
  });

  it('writes a big class in chunks of 50 per transaction, with an explicit timeout, and sums what it created', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...student, id: `student-${i}`, indexNumber: 1000 + i }));
    userFindMany.mockResolvedValue(many);
    listPastMeetingParticipants.mockResolvedValue(many.map((s) => ({ ...zoomRow, name: `S (#${s.indexNumber})` })));

    const result = await reconcileZoomAttendance('session-1', actor);

    expect(record).toHaveBeenCalledTimes(120);
    expect(transaction.mock.calls.map((c) => c[1])).toEqual(Array(3).fill({ timeout: 30_000 }));
    expect(result.applied).toBe(120);
  });

  it('keeps the chunks already applied when a later one fails, and a repeat finishes the rest', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...student, id: `student-${i}`, indexNumber: 1000 + i }));
    userFindMany.mockResolvedValue(many);
    listPastMeetingParticipants.mockResolvedValue(many.map((s) => ({ ...zoomRow, name: `S (#${s.indexNumber})` })));
    record.mockImplementation(async (_tx: unknown, input: { userId: string }) => {
      if (input.userId === 'student-55') throw new Error('db down');
      return { id: input.userId, outcome: 'CREATED' };
    });

    await expect(reconcileZoomAttendance('session-1', actor)).rejects.toThrow('db down');
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('counts a row staff voided as already recorded: it is not read with a voided filter, so reconciliation never recreates it', async () => {
    await previewZoomAttendance('session-1', actor);
    expect(attendanceFindMany).toHaveBeenCalledWith({ where: { classSessionId: 'session-1' }, select: { userId: true } });
  });

  it('does not put the organization in the preview the controller returns', async () => {
    const result = await previewZoomAttendance('session-1', actor);
    expect(result).not.toHaveProperty('organizationId');
  });
});

describe('a cancelled session', () => {
  it('is not reconciled, and Zoom is not asked', async () => {
    classSessionFindUnique.mockResolvedValue({ ...session, cancelledAt: new Date('2026-08-17T09:00:00Z') });
    await expect(previewZoomAttendance('session-1', actor)).rejects.toMatchObject({ code: 'SESSION_CANCELLED', statusCode: 409 });
    expect(listPastMeetingParticipants).not.toHaveBeenCalled();
  });
});
