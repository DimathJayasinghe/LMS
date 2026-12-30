import { beforeEach, describe, expect, it, vi } from 'vitest';

/** D-STRUCTURE-5 write rules: what blocks archiving or retiring, and that each check holds a lock on the parent row. */
const db = vi.hoisted(() => {
  const log: string[] = [];
  const writes: { model: string; method: string; args: unknown }[] = [];
  const wheres = new Map<string, unknown>();
  const answers = new Map<string, unknown>();
  const active = { Course: true as boolean | null, Subject: true as boolean | null, Institute: true as boolean | null };
  const model = (name: string): unknown => new Proxy({}, {
    get: (_t, method: string) => async (args?: { where?: unknown }) => {
      const key = `${name}.${method}`;
      log.push(key);
      wheres.set(key, args?.where);
      if (method === 'create' || method === 'update') writes.push({ model: name, method, args });
      if (answers.has(key)) return answers.get(key);
      if (method === 'create' || method === 'update') return { id: 'written' };
      return method === 'findMany' ? [] : method === 'count' ? 0 : null;
    },
  });
  const prisma: unknown = new Proxy({}, {
    get: (_t, name: string) => {
      if (name === '$transaction') return async (work: (tx: unknown) => unknown) => work(prisma);
      if (name === '$executeRaw') return async () => 0;
      if (name === '$queryRaw') return async (query: { sql: string }) => {
        const table = /FROM "(\w+)"/.exec(query.sql)![1] as keyof typeof active;
        log.push(`lock:${table}:${query.sql.trim().split(' ').pop()}`);
        return active[table] === null ? [] : [{ isActive: active[table] }];
      };
      if (name === 'then') return undefined;
      return model(name);
    },
  });
  return { log, writes, wheres, answers, active, prisma };
});
vi.mock('@/config/database', () => ({ prisma: db.prisma }));
vi.mock('@/services/clock.service', () => ({ getNow: async () => new Date('2026-12-15T04:00:00Z') }));

import { ClassType, Role } from '@prisma/client';
import { createClass, getClassById, listClasses, updateClass } from './class.service';
import { createEnrollment } from './enrollment.service';
import { updateInstitute } from './institute.service';
import { updateSubject } from './subject.service';
import { createSlot, updateSlot } from './timetable.service';

const owner = { userId: 'own-1', role: Role.SUPER_ADMIN } as never;
const desk = { userId: 'desk-1', role: Role.ADMIN } as never;
const teacher = { userId: 'tea-1', role: Role.TEACHER } as never;
const student = { userId: 'stu-1', role: Role.STUDENT } as never;
const course = { id: 'c1', name: 'Physics', year: 2026, subjectId: 's1', teacherId: 'tea-1', isActive: true };
const written = () => db.writes.map((w) => `${w.model}.${w.method}`);

beforeEach(() => {
  db.log.length = 0;
  db.writes.length = 0;
  db.wheres.clear();
  db.answers.clear();
  Object.assign(db.active, { Course: true, Subject: true, Institute: true });
  db.answers.set('course.findUnique', course);
});

describe('archiving a course', () => {
  beforeEach(() => db.answers.set('course.findUnique', course));
  const archive = (actor: never = owner) => updateClass('c1', { isActive: false }, actor);
  // The duplicate-name lookup shares course.findUnique and must find the course itself.

  it('is refused while students are enrolled, naming how many', async () => {
    db.answers.set('enrollment.count', 2);
    await expect(archive()).rejects.toMatchObject({ code: 'COURSE_HAS_ACTIVE_ENROLLMENTS', statusCode: 409, message: expect.stringMatching(/2 enrolled students.*student list.*owner or front desk/) });
    expect(written()).toEqual([]);
    expect(db.wheres.get('enrollment.count')).toEqual({ courseId: 'c1', isActive: true, user: { deletedAt: null } });
  });

  it('counts only after the course row is locked, then writes', async () => {
    await archive(teacher);
    expect(db.log.indexOf('lock:Course:UPDATE')).toBeGreaterThanOrEqual(0);
    expect(db.log.indexOf('lock:Course:UPDATE')).toBeLessThan(db.log.indexOf('enrollment.count'));
    expect(written()).toEqual(['course.update']);
  });

  it('is not re-checked when the course is already archived', async () => {
    db.active.Course = false;
    db.answers.set('course.findUnique', { ...course, isActive: false });
    db.answers.set('enrollment.count', 4);
    await archive();
    expect(written()).toEqual(['course.update']);
  });

  it('refuses another teacher before counting anything', async () => {
    db.answers.set('course.findUnique', { ...course, teacherId: 'other' });
    await expect(archive(teacher)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
    expect(db.log).not.toContain('enrollment.count');
  });
});

describe('a course under an inactive subject', () => {
  beforeEach(() => { db.active.Subject = false; });

  it('cannot be un-archived', async () => {
    db.answers.set('course.findUnique', { ...course, isActive: false });
    await expect(updateClass('c1', { isActive: true }, owner)).rejects.toMatchObject({ code: 'SUBJECT_INACTIVE', statusCode: 409 });
    expect(written()).toEqual([]);
  });

  it('can still be renamed', async () => {
    await updateClass('c1', { name: 'Physics A' }, owner);
    expect(written()).toEqual(['course.update']);
  });

  it('cannot be created', async () => {
    db.answers.set('course.findUnique', null);
    db.answers.set('subject.findUnique', { id: 's1' });
    db.answers.set('user.findFirst', { id: 'tea-1' });
    db.answers.set('subjectTeacher.findUnique', { id: 'assignment-1' });
    await expect(createClass({ name: 'Physics', year: 2027, subjectId: 's1', monthlyFee: 1000 } as never, teacher)).rejects.toMatchObject({ code: 'SUBJECT_INACTIVE' });
    expect(written()).toEqual([]);
  });
});

describe('who sees an archived course', () => {
  const archived = { ...course, isActive: false };
  const whereOf = async (actor: never, includeInactive?: boolean) => {
    await listClasses({ includeInactive } as never, actor);
    return db.wheres.get('course.findMany');
  };

  it('lists active courses only unless the owner or teacher asks for the rest', async () => {
    expect(await whereOf(owner)).toEqual({ isActive: true });
    expect(await whereOf(owner, true)).toEqual({});
    expect(await whereOf(teacher)).toEqual({ isActive: true, teacherId: 'tea-1' });
    expect(await whereOf(teacher, true)).toEqual({ teacherId: 'tea-1' });
  });

  it.each([['the front desk', desk], ['a student', student]])('never lists them for %s', async (_who, actor) => {
    expect(await whereOf(actor, true)).toEqual({ isActive: true });
  });

  it.each([['the owner', owner], ['its teacher', teacher]])('opens for %s', async (_who, actor) => {
    db.answers.set('course.findFirst', archived);
    await expect(getClassById('c1', actor)).resolves.toMatchObject({ id: 'c1' });
  });

  it.each([['the front desk', desk], ['a student', student], ['another teacher', { userId: 'x', role: Role.TEACHER } as never]])('is not found for %s', async (_who, actor) => {
    db.answers.set('course.findFirst', archived);
    await expect(getClassById('c1', actor)).rejects.toMatchObject({ code: 'CLASS_NOT_FOUND', statusCode: 404 });
  });
});

describe('enrolling', () => {
  it('stops when the course was archived while it was starting', async () => {
    db.answers.set('user.findFirst', { id: 'stu-1', role: Role.STUDENT });
    db.answers.set('course.findFirst', { id: 'c1', organizationId: 'org-1' });
    db.active.Course = false;
    await expect(createEnrollment({ courseId: 'c1', classType: ClassType.PHYSICAL }, student)).rejects.toMatchObject({ code: 'CLASS_NOT_FOUND' });
    expect(db.log).toContain('lock:Course:SHARE');
    expect(written()).toEqual([]);
  });
});

describe('deactivating a subject', () => {
  beforeEach(() => db.answers.set('subject.findUnique', { id: 's1', name: 'Physics', isActive: true }));

  it('is refused while it has active classes, naming how many', async () => {
    db.answers.set('course.count', 3);
    await expect(updateSubject('s1', { isActive: false })).rejects.toMatchObject({ code: 'SUBJECT_HAS_ACTIVE_COURSES', statusCode: 409, message: expect.stringContaining('3 active classes') });
    expect(written()).toEqual([]);
    expect(db.wheres.get('course.count')).toEqual({ subjectId: 's1', isActive: true });
    expect(db.log.indexOf('lock:Subject:UPDATE')).toBeLessThan(db.log.indexOf('course.count'));
  });

  it('goes through with none', async () => {
    await updateSubject('s1', { isActive: false });
    expect(written()).toEqual(['subject.update']);
  });

  it('is not re-checked on an already inactive subject', async () => {
    db.active.Subject = false;
    db.answers.set('course.count', 3);
    await updateSubject('s1', { isActive: false });
    expect(written()).toEqual(['subject.update']);
  });
});

describe('deactivating a branch', () => {
  beforeEach(() => db.answers.set('institute.findUnique', { id: 'i1', name: 'Colombo', code: 'CMB', isActive: true }));

  it.each([[1, 0, '1 timetable slot'], [0, 2, '2 upcoming exam sittings']])('is refused with %i slots and %i sittings', async (slots, sittings, words) => {
    db.answers.set('timetableSlot.count', slots);
    db.answers.set('examAudience.count', sittings);
    await expect(updateInstitute('i1', { isActive: false })).rejects.toMatchObject({ code: 'INSTITUTE_IN_USE', statusCode: 409, message: expect.stringContaining(words) });
    expect(written()).toEqual([]);
    expect(db.wheres.get('timetableSlot.count')).toEqual({ instituteId: 'i1', isActive: true });
    expect(db.wheres.get('examAudience.count')).toEqual({ instituteId: 'i1', exam: { deletedAt: null, endTime: { gt: new Date('2026-12-15T04:00:00Z') }, course: { isActive: true } } });
  });

  it('goes through when nothing uses it', async () => {
    await updateInstitute('i1', { isActive: false });
    expect(db.log.indexOf('lock:Institute:UPDATE')).toBeLessThan(db.log.indexOf('timetableSlot.count'));
    expect(written()).toEqual(['institute.update']);
  });
});

describe('a timetable slot and an inactive branch', () => {
  const slot = { id: 't1', courseId: 'c1', instituteId: 'i1', dayOfWeek: 1, startTime: '09:00', durationMinutes: 60, isActive: true };
  beforeEach(() => {
    db.active.Institute = false;
    db.answers.set('institute.findUnique', { id: 'i2' });
    db.answers.set('timetableSlot.findUnique', slot);
  });
  const refused = { code: 'INSTITUTE_INACTIVE', statusCode: 409 };

  it('cannot be created there', async () => {
    await expect(createSlot({ courseId: 'c1', instituteId: 'i2', dayOfWeek: 1, startTime: '09:00' } as never, owner)).rejects.toMatchObject(refused);
    expect(written()).toEqual([]);
  });

  it('cannot be moved there', async () => {
    await expect(updateSlot('t1', { instituteId: 'i2' }, owner)).rejects.toMatchObject(refused);
    expect(written()).toEqual([]);
  });

  it('cannot be switched back on there', async () => {
    db.answers.set('timetableSlot.findUnique', { ...slot, isActive: false });
    await expect(updateSlot('t1', { isActive: true }, owner)).rejects.toMatchObject(refused);
  });

  it('can still be edited or switched off where it already is', async () => {
    await updateSlot('t1', { title: 'Theory' }, owner);
    await updateSlot('t1', { isActive: false }, owner);
    expect(written()).toEqual(['timetableSlot.update', 'timetableSlot.update']);
  });
});
