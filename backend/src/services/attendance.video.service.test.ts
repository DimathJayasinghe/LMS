import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Role } from '@prisma/client';

const { classSessionFindUnique, enrollmentFindFirst, attendanceRead, record } = vi.hoisted(() => ({
  classSessionFindUnique: vi.fn(),
  enrollmentFindFirst: vi.fn(),
  attendanceRead: vi.fn(),
  record: vi.fn(),
}));

vi.mock('@/services/attendance-writer.service', () => ({ recordAttendance: record }));

vi.mock('@/config/database', () => ({
  prisma: {
    classSession: { findUnique: classSessionFindUnique },
    enrollment: { findFirst: enrollmentFindFirst },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ attendance: { findUniqueOrThrow: attendanceRead } }),
  },
}));

import { markVideoAttendance } from './attendance.service';

const STUDENT = { userId: 'stu-1', role: Role.STUDENT };
const session = { id: 'sess-1', courseId: 'course-1', deletedAt: null, course: { organizationId: 'org-1' } };

beforeEach(() => {
  classSessionFindUnique.mockReset().mockResolvedValue(session);
  enrollmentFindFirst.mockReset();
  attendanceRead.mockReset().mockResolvedValue({ id: 'att-1', userId: 'stu-1', classSessionId: 'sess-1' });
  record.mockReset().mockResolvedValue({ id: 'att-1', outcome: 'CREATED' });
});

describe('markVideoAttendance — enrollment gate', () => {
  it('records attendance for a student enrolled in the session course', async () => {
    enrollmentFindFirst.mockResolvedValue({ id: 'enr-1' });
    await expect(markVideoAttendance(STUDENT, 'sess-1')).resolves.toMatchObject({ id: 'att-1' });
    expect(enrollmentFindFirst).toHaveBeenCalledWith({
      where: { userId: 'stu-1', courseId: 'course-1', isActive: true, course: { isActive: true } },
      select: { id: true },
    });
    // Same source as a live join until the VIDEO source is switched on (Wave 2), credited to the student, in the course organization.
    expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      userId: 'stu-1', classSessionId: 'sess-1', organizationId: 'org-1', source: 'ZOOM_WEBHOOK', context: { actorId: 'stu-1', actorRole: Role.STUDENT },
    }));
  });

  it('rejects a student not enrolled in the course (no attendance written)', async () => {
    enrollmentFindFirst.mockResolvedValue(null);
    await expect(markVideoAttendance(STUDENT, 'sess-1')).rejects.toMatchObject({
      code: 'NOT_ENROLLED',
      statusCode: 403,
    });
    expect(record).not.toHaveBeenCalled();
  });

  it('404s on a missing/deleted session before any gate', async () => {
    classSessionFindUnique.mockResolvedValue(null);
    await expect(markVideoAttendance(STUDENT, 'sess-x')).rejects.toMatchObject({
      code: 'CLASS_SESSION_NOT_FOUND',
      statusCode: 404,
    });
    expect(enrollmentFindFirst).not.toHaveBeenCalled();
  });
});

describe('markVideoAttendance on a cancelled session', () => {
  it('records nothing', async () => {
    classSessionFindUnique.mockResolvedValue({ ...session, cancelledAt: new Date('2026-07-01T00:00:00Z') });
    enrollmentFindFirst.mockResolvedValue({ id: 'enr-1' });
    await expect(markVideoAttendance(STUDENT, 'sess-1')).rejects.toMatchObject({ code: 'SESSION_CANCELLED', statusCode: 409 });
    expect(record).not.toHaveBeenCalled();
  });

  it('tells a student who is not in the class nothing about it', async () => {
    classSessionFindUnique.mockResolvedValue({ ...session, cancelledAt: new Date('2026-07-01T00:00:00Z') });
    enrollmentFindFirst.mockResolvedValue(null);
    await expect(markVideoAttendance(STUDENT, 'sess-1')).rejects.toMatchObject({ code: 'NOT_ENROLLED' });
  });
});
