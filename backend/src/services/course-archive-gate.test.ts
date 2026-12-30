import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * D-STRUCTURE-5: an archived course is gone from the student world. A stand-in database records every query; each student
 * path must ask only for active courses. A new student-facing query belongs in this table.
 */
const db = vi.hoisted(() => {
  const calls: { model: string; method: string; where: unknown }[] = [];
  const answers = new Map<string, unknown>();
  const model = (name: string): unknown => new Proxy({}, {
    get: (_t, method: string) => async (args?: { where?: unknown }) => {
      calls.push({ model: name, method, where: args?.where });
      const key = `${name}.${method}`;
      if (answers.has(key)) return answers.get(key);
      return method === 'findMany' || method === 'groupBy' ? [] : method === 'count' ? 0 : null;
    },
  });
  const prisma: unknown = new Proxy({}, {
    get: (_t, name: string) => {
      if (name === '$transaction') return async (work: unknown) => (typeof work === 'function' ? (work as (tx: unknown) => unknown)(prisma) : Promise.all(work as unknown[]));
      if (name === '$executeRaw' || name === '$queryRaw') return async () => [];
      if (name === 'then') return undefined;
      return model(name);
    },
  });
  return { calls, answers, prisma };
});
vi.mock('@/config/database', () => ({ prisma: db.prisma }));
vi.mock('@/services/clock.service', () => ({ getNow: async () => new Date('2026-12-15T04:00:00Z') }));
vi.mock('@/services/settings.service', () => ({ createSettingsReader: () => async () => 0 }));

import { Role } from '@prisma/client';
import { assertStudentContentAccess, isStudentCovered } from './access.service';
import { listMyEnrollments, getEnrollmentById } from './enrollment.service';
import { listExams } from './exam.service';
import { listMySubmissions } from './submission.service';
import { getStudentAttendance } from './attendance.service';
import { evaluateScan } from './scan-context.service';
import { resolveOpenSessionForStudent } from './scan-session-resolver.service';
import { generateSessions, listSlots, previewGeneration } from './timetable.service';

const student = { userId: 'stu-1', role: Role.STUDENT, organizationId: 'org-1' } as never;
const teacher = { userId: 'tea-1', role: Role.TEACHER, organizationId: 'org-1' } as never;
const owner = { userId: 'own-1', role: Role.SUPER_ADMIN, organizationId: 'org-1' } as never;
const range = [new Date('2026-12-01T00:00:00Z'), new Date('2026-12-08T00:00:00Z')] as const;

type Where = { course?: { isActive?: boolean }; AND?: Where[]; OR?: Where[] } | undefined;
/** True only when the filter cannot return a row of an archived course: on the course itself, in an AND, or in every OR arm. */
const restrictsToActiveCourse = (where: Where): boolean =>
  where?.course?.isActive === true
  || (where?.AND?.some(restrictsToActiveCourse) ?? false)
  || (!!where?.OR?.length && where.OR.every(restrictsToActiveCourse));

const onlyActiveCourses = (model: string, method: string): void => {
  const found = db.calls.filter((c) => c.model === model && c.method === method);
  expect(found.length).toBeGreaterThan(0);
  for (const call of found) expect(restrictsToActiveCourse(call.where as Where), JSON.stringify(call.where)).toBe(true);
};

beforeEach(() => {
  db.calls.length = 0;
  db.answers.clear();
  db.answers.set('user.findUnique', { organizationId: 'org-1', organization: { timezone: 'Asia/Colombo' } });
});

describe('archived courses and students', () => {
  it('the content gate only counts an enrollment on an active course', async () => {
    await expect(assertStudentContentAccess(student, 'c1')).rejects.toMatchObject({ code: 'NOT_ENROLLED' });
    onlyActiveCourses('enrollment', 'findFirst');
  });

  it('coverage does too', async () => {
    await isStudentCovered({ userId: 'stu-1', courseId: 'c1', now: new Date('2026-12-15T04:00:00Z') });
    onlyActiveCourses('enrollment', 'findFirst');
  });

  it('the door does not count it', async () => {
    await evaluateScan({ studentId: 'stu-1', courseId: 'c1', organizationId: 'org-1', now: new Date('2026-12-15T04:00:00Z') });
    onlyActiveCourses('enrollment', 'findMany');
  });

  it('the scan does not find its session', async () => {
    await resolveOpenSessionForStudent({ studentId: 'stu-1', instituteId: 'i1', organizationId: 'org-1', now: new Date('2026-12-15T04:00:00Z'), policy: { autoMode: true, opensBeforeStartMinutes: 30, closesAfterEndMinutes: 30 } as never }).catch(() => undefined);
    onlyActiveCourses('classSession', 'findMany');
  });

  it('the exam list leaves it out', async () => {
    await listExams({} as never, student);
    onlyActiveCourses('exam', 'findMany');
  });

  it('the timetable leaves it out', async () => {
    await listSlots({} as never, student);
    onlyActiveCourses('timetableSlot', 'findMany');
  });

  it('their enrollment list leaves it out, and the detail is not found', async () => {
    await listMyEnrollments(student, {} as never);
    onlyActiveCourses('enrollment', 'findMany');
    db.answers.set('enrollment.findUnique', { id: 'e1', userId: 'stu-1', course: { isActive: false } });
    await expect(getEnrollmentById('e1', student)).rejects.toMatchObject({ code: 'ENROLLMENT_NOT_FOUND', statusCode: 404 });
  });
});

describe('archived courses and a student\'s own history', () => {
  type Nested = { exam?: { course?: { isActive?: boolean } }; classSession?: { course?: { isActive?: boolean } } };

  it('their results leave it out', async () => {
    await listMySubmissions('stu-1');
    const call = db.calls.find((c) => c.model === 'submission' && c.method === 'findMany');
    expect((call?.where as Nested).exam?.course?.isActive).toBe(true);
  });

  it.each([['the student', student, true], ['the owner reading it', owner, undefined]])(
    'attendance history as %s sees it', async (_who, actor, filter) => {
      db.answers.set('user.findUnique', { id: 'stu-1', role: Role.STUDENT, deletedAt: null });
      await getStudentAttendance('stu-1', actor, { page: 1, limit: 20 });
      for (const method of ['findMany', 'count']) {
        const call = db.calls.find((c) => c.model === 'attendance' && c.method === method);
        expect((call?.where as Nested).classSession?.course?.isActive).toBe(filter);
      }
    });
});

describe('archived courses and session generation', () => {
  it.each([['the weekly job', undefined], ['the owner', owner], ['the teacher', teacher]])('%s generates none', async (_who, actor) => {
    await generateSessions(range[0], range[1], actor);
    onlyActiveCourses('timetableSlot', 'findMany');
  });

  it.each([['the owner', owner], ['the teacher', teacher]])('%s is offered none in the preview', async (_who, actor) => {
    await previewGeneration(range[0], range[1], actor);
    onlyActiveCourses('timetableSlot', 'findMany');
  });
});
