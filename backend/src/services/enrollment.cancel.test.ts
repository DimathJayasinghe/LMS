import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({ enrollment: vi.fn(), update: vi.fn(), course: vi.fn() }));
vi.mock('@/config/database', () => ({
  prisma: { enrollment: { findUnique: m.enrollment, update: m.update }, course: { findUnique: m.course } },
}));

import { cancelEnrollment } from './enrollment.service';

const actor = (role: Role, userId = 'actor-1') => ({ userId, role }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  m.enrollment.mockResolvedValue({ id: 'e1', userId: 'stu-1', courseId: 'c1', isActive: true });
  m.course.mockResolvedValue({ id: 'c1', teacherId: 'tea-1' });
  m.update.mockResolvedValue({ id: 'e1', isActive: false });
});

describe('cancelEnrollment — who may end whose enrollment', () => {
  it.each([
    ['the class teacher', actor(Role.TEACHER, 'tea-1')],
    ['the front desk', actor(Role.ADMIN)],
    ['the owner', actor(Role.SUPER_ADMIN)],
    ['the student themselves', actor(Role.STUDENT, 'stu-1')],
  ])('%s may', async (_who, who) => {
    await cancelEnrollment('e1', who);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'e1' }, data: { isActive: false } }));
  });

  it("a teacher may not touch another teacher's class", async () => {
    await expect(cancelEnrollment('e1', actor(Role.TEACHER, 'tea-2'))).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE', statusCode: 403 });
    expect(m.update).not.toHaveBeenCalled();
  });

  it('another student is told it does not exist', async () => {
    await expect(cancelEnrollment('e1', actor(Role.STUDENT, 'stu-2'))).rejects.toMatchObject({ code: 'ENROLLMENT_NOT_FOUND', statusCode: 404 });
    expect(m.update).not.toHaveBeenCalled();
  });

  it('an unknown id is not found before any ownership is looked at', async () => {
    m.enrollment.mockResolvedValue(null);
    await expect(cancelEnrollment('nope', actor(Role.TEACHER, 'tea-2'))).rejects.toMatchObject({ code: 'ENROLLMENT_NOT_FOUND', statusCode: 404 });
    expect(m.course).not.toHaveBeenCalled();
  });
});
