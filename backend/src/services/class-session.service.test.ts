import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';

const {
	courseFindUnique,
	classSessionFindMany,
	classSessionFindUnique,
	classSessionUpdate,
	classSessionCreate,
	assertStudentContentAccess,
	assertCourseAccess,
	attendanceCount,
	getNow,
	logInTransaction,
} = vi.hoisted(() => ({
	attendanceCount: vi.fn(),
	getNow: vi.fn(),
	logInTransaction: vi.fn(),
	courseFindUnique: vi.fn(),
	classSessionFindMany: vi.fn(),
	classSessionFindUnique: vi.fn(),
	classSessionUpdate: vi.fn(),
	classSessionCreate: vi.fn(),
	assertStudentContentAccess: vi.fn(),
	assertCourseAccess: vi.fn().mockResolvedValue({ id: 'course-1', teacherId: 'teacher-1' }),
}));

vi.mock('@/config/database', () => {
	const classSession = { findMany: classSessionFindMany, findUnique: classSessionFindUnique, update: classSessionUpdate, create: classSessionCreate };
	return {
		prisma: {
			course: { findUnique: courseFindUnique },
			classSession,
			attendance: { count: attendanceCount },
			$transaction: async (run: (tx: { classSession: typeof classSession }) => unknown) => run({ classSession }),
		},
	};
});

vi.mock('@/services/clock.service', () => ({ getNow }));
vi.mock('@/services/audit.service', () => ({ logInTransaction }));
vi.mock('@/services/access.service', () => ({ assertStudentContentAccess }));
vi.mock('@/services/class.service', () => ({ assertCourseAccess }));
vi.mock('@/services/stream.service', () => ({ broadcastTimetableUpdated: vi.fn() }));

import { listClassSessions, getClassSessionById, updateClassSession } from './class-session.service';

const ctx = {} as never;
const teacher = { userId: 'teacher-1', role: Role.TEACHER } as const;
const otherTeacher = { userId: 'teacher-2', role: Role.TEACHER } as const;
const superAdmin = { userId: 'admin-1', role: Role.SUPER_ADMIN } as const;
const student = { userId: 'student-1', role: Role.STUDENT } as const;
const marker = { userId: 'marker-1', role: Role.MARKER } as const;
const forbidden = new AppError('FORBIDDEN_COURSE', 403, 'You can only manage your own courses.');

const sessionRow = {
	id: 'sess-1',
	title: 'Session 1',
	description: null,
	classType: 'PHYSICAL',
	date: new Date('2026-07-01T00:00:00.000Z'),
	durationMinutes: 60,
	zoomMeetingId: null,
	courseId: 'course-1',
	deletedAt: null,
	createdAt: new Date('2026-06-01T00:00:00.000Z'),
	updatedAt: new Date('2026-06-01T00:00:00.000Z'),
	_count: { videoRecordings: 0 },
};

beforeEach(() => {
	vi.clearAllMocks();
	assertCourseAccess.mockResolvedValue({ id: 'course-1', teacherId: 'teacher-1' });
	courseFindUnique.mockResolvedValue({ id: 'course-1' });
	// Before every fixture date, so a date move is allowed unless a test says the class has started.
	getNow.mockResolvedValue(new Date('2026-06-15T00:00:00.000Z'));
	attendanceCount.mockResolvedValue(0);
});

describe('listClassSessions — TEACHER course-ownership scoping', () => {
	it('calls assertCourseAccess with the classId and acting TEACHER', async () => {
		classSessionFindMany.mockResolvedValueOnce([]);

		await listClassSessions('course-1', {}, teacher);

		expect(assertCourseAccess).toHaveBeenCalledWith('course-1', teacher);
	});

	it('rejects a non-owning TEACHER with FORBIDDEN_COURSE, never querying sessions', async () => {
		assertCourseAccess.mockRejectedValueOnce(forbidden);

		await expect(listClassSessions('course-1', {}, otherTeacher)).rejects.toMatchObject({
			code: 'FORBIDDEN_COURSE',
			statusCode: 403,
		});
		expect(classSessionFindMany).not.toHaveBeenCalled();
	});

	it("SUPER_ADMIN lists any course's sessions unaffected", async () => {
		classSessionFindMany.mockResolvedValueOnce([sessionRow]);

		const result = await listClassSessions('course-1', {}, superAdmin);

		const { _count, ...publicFields } = sessionRow;
		void _count;
		expect(result).toEqual([{ ...publicFields, instituteId: null, liveScheduled: false, hasRecording: false }]);
		expect(assertCourseAccess).toHaveBeenCalledWith('course-1', superAdmin);
	});

	it('redacts the provider meeting number from students while exposing scheduled state', async () => {
		classSessionFindMany.mockResolvedValueOnce([{ ...sessionRow, zoomMeetingId: 'provider-secret' }]);
		const result = await listClassSessions('course-1', {}, student);
		expect(result[0]).toMatchObject({ zoomMeetingId: null, liveScheduled: true });
	});

	it('denies markers before querying course or session data', async () => {
		await expect(listClassSessions('course-1', {}, marker)).rejects.toMatchObject({
			code: 'FORBIDDEN', statusCode: 403,
		});
		expect(classSessionFindMany).not.toHaveBeenCalled();
	});
});

describe('getClassSessionById — TEACHER course-ownership scoping', () => {
	it('calls assertCourseAccess with the classId and acting TEACHER', async () => {
		classSessionFindUnique.mockResolvedValueOnce(sessionRow);

		await getClassSessionById('course-1', 'sess-1', teacher);

		expect(assertCourseAccess).toHaveBeenCalledWith('course-1', teacher);
	});

	it('rejects a non-owning TEACHER with FORBIDDEN_COURSE, never querying the session', async () => {
		assertCourseAccess.mockRejectedValueOnce(forbidden);

		await expect(getClassSessionById('course-1', 'sess-1', otherTeacher)).rejects.toMatchObject({
			code: 'FORBIDDEN_COURSE',
			statusCode: 403,
		});
		expect(classSessionFindUnique).not.toHaveBeenCalled();
	});
});

describe('hasRecording flag', () => {
	const rowWith = (ready: number) => ({ ...sessionRow, _count: { videoRecordings: ready } });

	it.each([
		['owner', superAdmin],
		['owning teacher', teacher],
		['student', student],
	])('%s: true when a ready recording exists, and the raw count is not exposed', async (_n, actor) => {
		classSessionFindMany.mockResolvedValueOnce([rowWith(2)]);
		const [result] = await listClassSessions('course-1', { page: 1, limit: 20 } as never, actor);

		expect(result).toMatchObject({ id: 'sess-1', hasRecording: true });
		expect(result).not.toHaveProperty('_count');
	});

	it('false when there is no ready recording', async () => {
		classSessionFindMany.mockResolvedValueOnce([rowWith(0)]);
		const [result] = await listClassSessions('course-1', { page: 1, limit: 20 } as never, superAdmin);
		expect(result).toMatchObject({ hasRecording: false });
	});

	it('counts only READY recordings (the select filters on status)', async () => {
		classSessionFindMany.mockResolvedValueOnce([rowWith(1)]);
		await listClassSessions('course-1', { page: 1, limit: 20 } as never, superAdmin);

		const select = classSessionFindMany.mock.calls[0]![0].select;
		expect(select._count).toEqual({ select: { videoRecordings: { where: { status: 'READY' } } } });
	});

	it('getClassSessionById carries the flag too', async () => {
		classSessionFindUnique.mockResolvedValueOnce({ ...rowWith(1), deletedAt: null });
		const result = await getClassSessionById('course-1', 'sess-1', teacher);
		expect(result).toMatchObject({ hasRecording: true });
		expect(result).not.toHaveProperty('_count');
	});
});


describe('updating session mode with a live class', () => {
	it('rejects switching a scheduled session to hall only', async () => {
		classSessionFindUnique.mockResolvedValueOnce({ ...sessionRow, zoomMeetingId: 'meeting' });
		await expect(updateClassSession('course-1', 'sess-1', { classType: 'PHYSICAL' }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_HAS_LIVE_CLASS', statusCode: 409 });
		expect(classSessionUpdate).not.toHaveBeenCalled();
	});
	it('allows a hall-only change when no meeting exists', async () => {
		classSessionFindUnique.mockResolvedValueOnce(sessionRow);
		classSessionUpdate.mockResolvedValueOnce(sessionRow);
		await expect(updateClassSession('course-1', 'sess-1', { classType: 'PHYSICAL' }, teacher, ctx)).resolves.toMatchObject({ classType: 'PHYSICAL' });
	});
	it('allows a scheduled session to retain simulcast mode', async () => {
		classSessionFindUnique.mockResolvedValueOnce({ ...sessionRow, zoomMeetingId: 'meeting' });
		classSessionUpdate.mockResolvedValueOnce({ ...sessionRow, classType: null, zoomMeetingId: 'meeting' });
		await expect(updateClassSession('course-1', 'sess-1', { classType: null }, teacher, ctx)).resolves.toMatchObject({ classType: null, liveScheduled: true });
	});
	it('returns not found before checking the mode', async () => {
		classSessionFindUnique.mockResolvedValueOnce(null);
		await expect(updateClassSession('course-1', 'sess-1', { classType: 'PHYSICAL' }, teacher, ctx)).rejects.toMatchObject({ code: 'CLASS_SESSION_NOT_FOUND', statusCode: 404 });
	});
	it('checks course ownership before loading the session', async () => {
		assertCourseAccess.mockRejectedValueOnce(forbidden);
		await expect(updateClassSession('course-1', 'sess-1', { classType: 'PHYSICAL' }, otherTeacher, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE', statusCode: 403 });
		expect(classSessionFindUnique).not.toHaveBeenCalled();
	});
});

describe('updating a session that came from a timetable slot', () => {
	const slotRow = { ...sessionRow, timetableSlotId: 'slot-1' };
	const prismaError = (code: string) => Object.assign(new Error(code), { code });
	it('keeps the original occurrence reserved when the date moves so generation does not repeat the lesson', async () => {
		classSessionFindUnique.mockResolvedValueOnce(slotRow);
		classSessionUpdate.mockResolvedValueOnce({ ...slotRow, date: new Date('2026-07-02T00:00:00.000Z') });
		await updateClassSession('course-1', 'sess-1', { date: new Date('2026-07-02T00:00:00.000Z') }, teacher, ctx);
		expect(classSessionCreate).toHaveBeenCalledTimes(1);
		expect(classSessionCreate.mock.calls[0]?.[0].data).toMatchObject({
			timetableSlotId: 'slot-1', date: slotRow.date, courseId: 'course-1', deletedAt: expect.any(Date),
		});
		expect(classSessionUpdate.mock.invocationCallOrder[0]).toBeLessThan(classSessionCreate.mock.invocationCallOrder[0]!);
	});
	it('reserves nothing when the date is unchanged, absent, or the session has no slot', async () => {
		classSessionFindUnique.mockResolvedValue(slotRow);
		classSessionUpdate.mockResolvedValue(slotRow);
		await updateClassSession('course-1', 'sess-1', { date: slotRow.date, durationMinutes: 90 }, teacher, ctx);
		await updateClassSession('course-1', 'sess-1', { durationMinutes: 90 }, teacher, ctx);
		classSessionFindUnique.mockResolvedValue(sessionRow);
		await updateClassSession('course-1', 'sess-1', { date: new Date('2026-07-02T00:00:00.000Z') }, teacher, ctx);
		expect(classSessionCreate).not.toHaveBeenCalled();
	});
	it('answers 409 when the new date is already taken by the same slot', async () => {
		classSessionFindUnique.mockResolvedValueOnce(slotRow);
		classSessionUpdate.mockRejectedValueOnce(prismaError('P2002'));
		await expect(updateClassSession('course-1', 'sess-1', { date: new Date('2026-07-08T00:00:00.000Z') }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_DATE_TAKEN', statusCode: 409 });
	});
	it('answers 409 when a live class appeared after the check and the mode is hall only', async () => {
		classSessionFindUnique.mockResolvedValueOnce(sessionRow);
		classSessionUpdate.mockRejectedValueOnce(prismaError('P2025'));
		await expect(updateClassSession('course-1', 'sess-1', { classType: 'PHYSICAL' }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_HAS_LIVE_CLASS', statusCode: 409 });
		expect(classSessionUpdate.mock.calls[0]?.[0].where).toEqual({ id: 'sess-1', zoomMeetingId: null });
	});
	it('does not guard on the meeting for other mode changes', async () => {
		classSessionFindUnique.mockResolvedValueOnce(sessionRow);
		classSessionUpdate.mockResolvedValueOnce(sessionRow);
		await updateClassSession('course-1', 'sess-1', { classType: 'ONLINE' }, teacher, ctx);
		expect(classSessionUpdate.mock.calls[0]?.[0].where).toEqual({ id: 'sess-1' });
	});
});

describe('moving the date of a class that has started or has attendance', () => {
	const admin = { userId: 'desk-1', role: Role.ADMIN } as const;
	const later = new Date('2026-07-20T00:00:00.000Z');
	const afterStart = new Date('2026-07-05T00:00:00.000Z');

	beforeEach(() => {
		classSessionFindUnique.mockResolvedValue(sessionRow);
		classSessionUpdate.mockResolvedValue(sessionRow);
	});

	it.each([teacher, admin])('refuses $role once the class has started, because attendance windows count from the date', async (actor) => {
		getNow.mockResolvedValue(afterStart);
		await expect(updateClassSession('course-1', 'sess-1', { date: later }, actor, ctx)).rejects.toMatchObject({ code: 'SESSION_DATE_LOCKED', statusCode: 409 });
		expect(classSessionUpdate).not.toHaveBeenCalled();
	});

	it('counts the exact start instant as started', async () => {
		getNow.mockResolvedValue(sessionRow.date);
		await expect(updateClassSession('course-1', 'sess-1', { date: later }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_DATE_LOCKED' });
	});

	it('refuses a move when attendance exists even before the start (the door opens early)', async () => {
		attendanceCount.mockResolvedValue(1);
		await expect(updateClassSession('course-1', 'sess-1', { date: later }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_DATE_LOCKED' });
		expect(attendanceCount).toHaveBeenCalledWith({ where: { classSessionId: 'sess-1' } });
	});

	it('writes a non-owner move only while the class is still unstarted and unrecorded', async () => {
		await updateClassSession('course-1', 'sess-1', { date: later }, teacher, ctx);
		expect(classSessionUpdate.mock.calls[0]?.[0].where).toEqual({
			id: 'sess-1', date: { equals: sessionRow.date, gt: new Date('2026-06-15T00:00:00.000Z') }, attendance: { none: {} },
		});
		expect(logInTransaction).not.toHaveBeenCalled();
	});

	it.each([{ date: later }, { date: later, classType: 'PHYSICAL' as const }])('answers 409 when the class changed between the check and the write (%o)', async (input) => {
		classSessionUpdate.mockRejectedValue(Object.assign(new Error('P2025'), { code: 'P2025' }));
		await expect(updateClassSession('course-1', 'sess-1', input, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_CHANGED', statusCode: 409 });
	});

	it('lets the owner move it and records the old and new date with the change', async () => {
		getNow.mockResolvedValue(afterStart);
		await updateClassSession('course-1', 'sess-1', { date: later }, superAdmin, ctx);
		expect(classSessionUpdate.mock.calls[0]?.[0].where).toEqual({ id: 'sess-1' });
		expect(logInTransaction.mock.calls[0]?.[1]).toMatchObject({
			action: 'SESSION_RESCHEDULED', targetId: 'sess-1', metadata: { from: sessionRow.date.toISOString(), to: later.toISOString() },
		});
	});

	it('leaves other edits of a started class alone, including a resent date', async () => {
		getNow.mockResolvedValue(afterStart);
		await updateClassSession('course-1', 'sess-1', { date: sessionRow.date, durationMinutes: 45 }, teacher, ctx);
		expect(classSessionUpdate).toHaveBeenCalledTimes(1);
		expect(attendanceCount).not.toHaveBeenCalled();
	});
});

describe('lengthening a class that has started or has attendance', () => {
	const admin = { userId: 'desk-1', role: Role.ADMIN } as const;

	beforeEach(() => {
		classSessionFindUnique.mockResolvedValue(sessionRow);
		classSessionUpdate.mockResolvedValue(sessionRow);
		getNow.mockResolvedValue(new Date('2026-07-05T00:00:00.000Z'));
	});

	it.each([teacher, admin])('refuses $role, because door scanning closes by start plus duration', async (actor) => {
		await expect(updateClassSession('course-1', 'sess-1', { durationMinutes: 61 }, actor, ctx)).rejects.toMatchObject({ code: 'SESSION_DURATION_LOCKED', statusCode: 409 });
		expect(classSessionUpdate).not.toHaveBeenCalled();
	});

	it('refuses it when attendance exists before the start', async () => {
		getNow.mockResolvedValue(new Date('2026-06-15T00:00:00.000Z'));
		attendanceCount.mockResolvedValue(1);
		await expect(updateClassSession('course-1', 'sess-1', { durationMinutes: 90 }, teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_DURATION_LOCKED' });
	});

	it('allows the same or a shorter duration', async () => {
		await updateClassSession('course-1', 'sess-1', { durationMinutes: 60 }, teacher, ctx);
		await updateClassSession('course-1', 'sess-1', { durationMinutes: 45 }, teacher, ctx);
		expect(classSessionUpdate).toHaveBeenCalledTimes(2);
	});

	it('guards an allowed lengthening in the write itself', async () => {
		getNow.mockResolvedValue(new Date('2026-06-15T00:00:00.000Z'));
		await updateClassSession('course-1', 'sess-1', { durationMinutes: 90 }, teacher, ctx);
		expect(classSessionUpdate.mock.calls[0]?.[0].where).toMatchObject({ date: { equals: sessionRow.date }, attendance: { none: {} } });
	});

	it('lets the owner lengthen it and records both durations', async () => {
		await updateClassSession('course-1', 'sess-1', { durationMinutes: 90 }, superAdmin, ctx);
		expect(logInTransaction.mock.calls[0]?.[1]).toMatchObject({ action: 'SESSION_RESCHEDULED', metadata: { durationFrom: '60', durationTo: '90' } });
	});
});

it('lists classes that start together in one order', async () => {
	classSessionFindMany.mockResolvedValue([]);
	await listClassSessions('course-1', {}, superAdmin);
	expect(classSessionFindMany.mock.calls[0]![0].orderBy).toEqual([{ date: 'asc' }, { id: 'asc' }]);
});

describe('the branch of a session', () => {
	it.each([
		[{ instituteId: 'inst-a' }, 'inst-a'],
		[{ instituteId: null }, null],
		[null, null],
	])('answers the slot branch of %o as instituteId, without the slot itself', async (timetableSlot, expected) => {
		classSessionFindMany.mockResolvedValue([{ ...sessionRow, timetableSlot }]);
		const [session] = await listClassSessions('course-1', {}, superAdmin);
		expect(session!.instituteId).toBe(expected);
		expect(session).not.toHaveProperty('timetableSlot');
		expect(classSessionFindMany.mock.calls.at(-1)![0].select.timetableSlot).toEqual({ select: { instituteId: true } });
	});
});
