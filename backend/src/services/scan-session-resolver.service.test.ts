import { beforeEach, describe, expect, it, vi } from 'vitest';

const findMany = vi.hoisted(() => vi.fn());
vi.mock('@/config/database', () => ({ prisma: { classSession: { findMany } } }));

import { resolveOpenSessionForStudent } from './scan-session-resolver.service';

const policy = { opensBeforeStartMinutes: 60, lateAfterStartMinutes: 15, closesAfterEndMinutes: 30, autoMode: true };
const NOW = new Date('2026-12-24T09:40:00Z'); // 15:10 Colombo
const input = { studentId: 's1', instituteId: 'inst-1', organizationId: 'org-1', now: NOW, policy };
const row = (over: Record<string, unknown> = {}) => ({
  id: 'ses-1', title: 'Mechanics 1', date: new Date('2026-12-24T09:30:00Z'), durationMinutes: 60, courseId: 'c1',
  course: { name: 'A/L Physics', organizationId: 'org-1' }, ...over,
});

beforeEach(() => findMany.mockReset().mockResolvedValue([row()]));

describe('resolveOpenSessionForStudent', () => {
  it('credits the one open session of a course the student is enrolled in at this branch', async () => {
    await expect(resolveOpenSessionForStudent(input)).resolves.toMatchObject({ id: 'ses-1', courseName: 'A/L Physics', organizationId: 'org-1', durationMinutes: 60 });
  });

  it('asks only for the student\'s own live sessions at this branch within the lookback', async () => {
    await resolveOpenSessionForStudent(input);
    const where = findMany.mock.calls[0]![0].where;
    expect(where).toMatchObject({
      deletedAt: null,
      timetableSlot: { instituteId: 'inst-1' },
      course: { enrollments: { some: { userId: 's1', isActive: true } } },
    });
    expect(where.date.lte).toEqual(new Date('2026-12-24T10:40:00Z'));
    expect(where.date.gte).toEqual(new Date('2026-12-22T09:40:00Z'));
  });

  it('does not filter on the class type: an online class run from this branch is offered like any other', async () => {
    await resolveOpenSessionForStudent(input);
    expect(findMany.mock.calls[0]![0].where).not.toHaveProperty('classType');
    expect(findMany.mock.calls[0]![0].where.timetableSlot).toEqual({ instituteId: 'inst-1' });
  });

  it('refuses with 404 NO_OPEN_SESSION_HERE when nothing matches, and when the only match has closed', async () => {
    findMany.mockResolvedValue([]);
    await expect(resolveOpenSessionForStudent(input)).rejects.toMatchObject({ code: 'NO_OPEN_SESSION_HERE', statusCode: 404 });
    findMany.mockResolvedValue([row({ date: new Date('2026-12-24T07:00:00Z') })]); // ended 08:00Z, closed 08:30Z
    await expect(resolveOpenSessionForStudent(input)).rejects.toMatchObject({ code: 'NO_OPEN_SESSION_HERE' });
  });

  it('ignores a session whose window has not opened yet', async () => {
    findMany.mockResolvedValue([row({ date: new Date('2026-12-24T10:45:00Z') })]); // opens 09:45Z, now 09:40Z
    await expect(resolveOpenSessionForStudent(input)).rejects.toMatchObject({ code: 'NO_OPEN_SESSION_HERE' });
  });

  it('refuses with 409 SESSION_CHOICE_REQUIRED and the student\'s own candidates when two are open', async () => {
    findMany.mockResolvedValue([row(), row({ id: 'ses-2', title: 'Chemistry 2', courseId: 'c2', course: { name: 'A/L Chemistry', organizationId: 'org-1' } })]);
    await expect(resolveOpenSessionForStudent(input)).rejects.toMatchObject({
      code: 'SESSION_CHOICE_REQUIRED',
      statusCode: 409,
      details: {
        candidates: [
          { id: 'ses-1', title: 'Mechanics 1', courseName: 'A/L Physics', startsAt: new Date('2026-12-24T09:30:00Z'), endsAt: new Date('2026-12-24T10:30:00Z') },
          { id: 'ses-2', title: 'Chemistry 2', courseName: 'A/L Chemistry', startsAt: new Date('2026-12-24T09:30:00Z'), endsAt: new Date('2026-12-24T10:30:00Z') },
        ],
      },
    });
  });

  it('counts a closed session out of the choice: one open and one closed credits the open one', async () => {
    findMany.mockResolvedValue([row({ id: 'old', date: new Date('2026-12-24T05:00:00Z') }), row()]);
    await expect(resolveOpenSessionForStudent(input)).resolves.toMatchObject({ id: 'ses-1' });
  });

  it('answers 400 SESSION_REQUIRED, and reads nothing, when the owner has switched auto mode off', async () => {
    await expect(resolveOpenSessionForStudent({ ...input, policy: { ...policy, autoMode: false } })).rejects.toMatchObject({ code: 'SESSION_REQUIRED', statusCode: 400 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('falls back to the given organization for a course with none', async () => {
    findMany.mockResolvedValue([row({ course: { name: 'A/L Physics', organizationId: null } })]);
    await expect(resolveOpenSessionForStudent(input)).resolves.toMatchObject({ organizationId: 'org-1' });
  });
});

describe('a cancelled session', () => {
  it('is never offered or chosen by the automatic scan', async () => {
    findMany.mockResolvedValue([row()]);
    await resolveOpenSessionForStudent(input);
    expect(findMany.mock.calls[0]![0].where).toMatchObject({ deletedAt: null, cancelledAt: null });
  });
});
