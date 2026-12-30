import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ enrollments: vi.fn(), progress: vi.fn(), sessions: vi.fn() }));

vi.mock('@/config/database', () => ({
  prisma: { enrollment: { findMany: m.enrollments }, courseContentProgress: { findMany: m.progress }, classSession: { findMany: m.sessions } },
}));
vi.mock('@/services/clock.service', () => ({ getNow: vi.fn().mockResolvedValue(new Date('2026-11-20T00:00:00Z')) }));

import { listMyLearningCourses } from './enrollment.service';

const at = (day: string) => new Date(`2026-11-${day}T08:00:00Z`);

describe('listMyLearningCourses and a cancelled session', () => {
  it('is not the next session or an upcoming one, but its recordings still count', async () => {
    m.enrollments.mockResolvedValue([{ id: 'e1', courseId: 'c1', createdAt: at('01') }]);
    m.progress.mockResolvedValue([]);
    m.sessions.mockResolvedValue([
      { courseId: 'c1', date: at('21'), cancelledAt: at('19'), videoRecordings: [{ createdAt: at('10') }] },
      { courseId: 'c1', date: at('28'), cancelledAt: null, videoRecordings: [] },
    ]);

    const [course] = await listMyLearningCourses('student-1');

    expect(course!.learning).toMatchObject({ upcomingSessionCount: 1, nextSessionAt: at('28'), newLessonCount: 1 });
  });
});
