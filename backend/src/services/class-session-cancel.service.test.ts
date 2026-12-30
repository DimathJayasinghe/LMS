import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';

const m = vi.hoisted(() => ({
	findUnique: vi.fn(),
	findUniqueOrThrow: vi.fn(),
	updateMany: vi.fn(),
	assertCourseAccess: vi.fn(),
	getNow: vi.fn(),
	logInTransaction: vi.fn(),
	broadcast: vi.fn(),
}));

vi.mock('@/config/database', () => {
	const classSession = { findUnique: m.findUnique, findUniqueOrThrow: m.findUniqueOrThrow, updateMany: m.updateMany };
	return { prisma: { classSession, $transaction: async (run: (tx: unknown) => unknown) => run({ classSession }) } };
});
vi.mock('@/services/clock.service', () => ({ getNow: m.getNow }));
vi.mock('@/services/audit.service', () => ({ logInTransaction: m.logInTransaction }));
vi.mock('@/services/class.service', () => ({ assertCourseAccess: m.assertCourseAccess }));
vi.mock('@/services/stream.service', () => ({ broadcastTimetableUpdated: m.broadcast }));
vi.mock('@/services/access.service', () => ({ assertStudentContentAccess: vi.fn() }));

import { cancelClassSession, restoreClassSession } from './class-session-cancel.service';

const ctx = { actorId: 'u', actorRole: Role.ADMIN } as never;
const owner = { userId: 'owner-1', role: Role.SUPER_ADMIN } as const;
const desk = { userId: 'desk-1', role: Role.ADMIN } as const;
const teacher = { userId: 'teacher-1', role: Role.TEACHER } as const;

const START = new Date('2026-07-01T10:00:00.000Z');
const END = new Date('2026-07-01T11:00:00.000Z');
const row = { id: 'sess-1', courseId: 'course-1', date: START, durationMinutes: 60, deletedAt: null, cancelledAt: null, organizationId: 'org-1' };
const cancelled = { ...row, cancelledAt: new Date('2026-07-01T08:00:00.000Z') };
const presented = { ...row, title: 'S', zoomMeetingId: null, cancelReason: 'Teacher is ill', _count: { videoRecordings: 0 } };

beforeEach(() => {
	vi.clearAllMocks();
	m.assertCourseAccess.mockResolvedValue({});
	m.getNow.mockResolvedValue(new Date('2026-07-01T09:00:00.000Z'));
	m.findUnique.mockResolvedValue(row);
	m.findUniqueOrThrow.mockResolvedValue(presented);
	m.updateMany.mockResolvedValue({ count: 1 });
});

describe('cancelClassSession', () => {
	it.each([owner, desk, teacher])('writes the reason, who and when for $role and records it once', async (actor) => {
		const result = await cancelClassSession('course-1', 'sess-1', 'Teacher is ill', actor, ctx);

		expect(m.updateMany).toHaveBeenCalledWith({
			where: { id: 'sess-1', deletedAt: null, cancelledAt: null },
			data: { cancelledAt: new Date('2026-07-01T09:00:00.000Z'), cancelReason: 'Teacher is ill', cancelledById: actor.userId },
		});
		expect(m.logInTransaction).toHaveBeenCalledTimes(1);
		expect(m.logInTransaction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'SESSION_CANCELLED', targetId: 'sess-1', organizationId: 'org-1', metadata: { reason: 'Teacher is ill' } }));
		expect(m.broadcast).toHaveBeenCalledWith({ courseId: 'course-1', sessionId: 'sess-1', action: 'updated' });
		expect(result.cancelReason).toBe('Teacher is ill');
	});

	it("leaves another teacher's class alone", async () => {
		m.assertCourseAccess.mockRejectedValue(new AppError('FORBIDDEN_COURSE', 403, 'no'));
		await expect(cancelClassSession('course-1', 'sess-1', 'x', teacher, ctx)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
		expect(m.findUnique).not.toHaveBeenCalled();
		expect(m.updateMany).not.toHaveBeenCalled();
	});

	it.each([
		['does not exist', null],
		['belongs to another class', { ...row, courseId: 'course-2' }],
		['was deleted', { ...row, deletedAt: START }],
	])('answers not found for a session that %s', async (_label, found) => {
		m.findUnique.mockResolvedValue(found);
		await expect(cancelClassSession('course-1', 'sess-1', 'x', desk, ctx)).rejects.toMatchObject({ code: 'CLASS_SESSION_NOT_FOUND', statusCode: 404 });
		expect(m.updateMany).not.toHaveBeenCalled();
	});

	// Also after it has ended: a repeated request is not a change, so it is not refused either.
	it('changes and logs nothing when the session is already cancelled', async () => {
		m.findUnique.mockResolvedValue(cancelled);
		m.getNow.mockResolvedValue(new Date('2026-07-02T00:00:00.000Z'));
		await cancelClassSession('course-1', 'sess-1', 'again', desk, ctx);
		expect(m.updateMany).not.toHaveBeenCalled();
		expect(m.logInTransaction).not.toHaveBeenCalled();
	});

	it('logs nothing when someone else cancelled it in between', async () => {
		m.updateMany.mockResolvedValue({ count: 0 });
		await cancelClassSession('course-1', 'sess-1', 'x', desk, ctx);
		expect(m.logInTransaction).not.toHaveBeenCalled();
		expect(m.broadcast).not.toHaveBeenCalled();
	});

	it.each([desk, teacher])('lets $role cancel up to the moment the session ends, not after', async (actor) => {
		m.getNow.mockResolvedValue(END);
		await cancelClassSession('course-1', 'sess-1', 'x', actor, ctx);
		expect(m.updateMany).toHaveBeenCalledTimes(1);

		m.updateMany.mockClear();
		m.getNow.mockResolvedValue(new Date(END.getTime() + 1));
		await expect(cancelClassSession('course-1', 'sess-1', 'x', actor, ctx)).rejects.toMatchObject({ code: 'SESSION_ENDED', statusCode: 409 });
		expect(m.updateMany).not.toHaveBeenCalled();
	});

	it('lets the owner cancel a session that has ended', async () => {
		m.getNow.mockResolvedValue(new Date('2026-08-01T00:00:00.000Z'));
		await cancelClassSession('course-1', 'sess-1', 'x', owner, ctx);
		expect(m.updateMany).toHaveBeenCalledTimes(1);
	});
});

describe('restoreClassSession', () => {
	it('clears all three fields and records it', async () => {
		m.findUnique.mockResolvedValue(cancelled);
		await restoreClassSession('course-1', 'sess-1', 'Teacher arrived', desk, ctx);
		expect(m.updateMany).toHaveBeenCalledWith({
			where: { id: 'sess-1', deletedAt: null, cancelledAt: { not: null } },
			data: { cancelledAt: null, cancelReason: null, cancelledById: null },
		});
		expect(m.logInTransaction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'SESSION_RESTORED', metadata: { reason: 'Teacher arrived' } }));
	});

	it('changes nothing for a session that is not cancelled', async () => {
		await restoreClassSession('course-1', 'sess-1', 'x', desk, ctx);
		expect(m.updateMany).not.toHaveBeenCalled();
		expect(m.logInTransaction).not.toHaveBeenCalled();
	});

	it('is for the owner alone once the session has ended', async () => {
		m.findUnique.mockResolvedValue(cancelled);
		m.getNow.mockResolvedValue(new Date(END.getTime() + 1));
		await expect(restoreClassSession('course-1', 'sess-1', 'x', teacher, ctx)).rejects.toMatchObject({ code: 'SESSION_ENDED' });
	});
});
