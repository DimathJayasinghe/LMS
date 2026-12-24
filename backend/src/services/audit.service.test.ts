import { describe, it, expect, vi, beforeEach } from 'vitest';

const { findMany, count, create } = vi.hoisted(() => ({
	create: vi.fn().mockResolvedValue({}),
	findMany: vi.fn().mockResolvedValue([]),
	count: vi.fn().mockResolvedValue(0),
}));

vi.mock('@/config/database', () => ({
	prisma: { auditLog: { findMany, count, create } },
}));

vi.mock('@/services/organization-clock.service', () => ({
	organizationClockForUser: vi.fn().mockResolvedValue({ organizationId: 'org', timezone: 'Asia/Colombo' }),
}));

vi.mock('@/config/logger', () => ({
	logger: { debug: vi.fn(), error: vi.fn() },
}));

import { listAuditLogs, log, logInTransaction } from './audit.service';

const baseQuery = { page: 1, limit: 20 } as const;

beforeEach(() => {
	findMany.mockClear();
	count.mockClear();
});

describe('listAuditLogs — filter construction', () => {
	it('builds an empty where clause with no optional filters', async () => {
		await listAuditLogs(baseQuery, 'owner');
		expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
		expect(count).toHaveBeenCalledWith({ where: {} });
	});

	it('filters by action alone', async () => {
		await listAuditLogs({ ...baseQuery, action: 'USER_DEACTIVATED' }, 'owner');
		expect(findMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: { action: 'USER_DEACTIVATED' } }),
		);
	});

	it('filters by actorId alone', async () => {
		await listAuditLogs({ ...baseQuery, actorId: 'actor-1' }, 'owner');
		expect(findMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: { actorId: 'actor-1' } }),
		);
	});

	it('combines targetType and targetId', async () => {
		await listAuditLogs({ ...baseQuery, targetType: 'User', targetId: 'user-1' }, 'owner');
		expect(findMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: { targetType: 'User', targetId: 'user-1' } }),
		);
	});

	const day = '2026-12-25';
	// Colombo is UTC+05:30, so that day runs from 18:30 the evening before.
	const start = new Date('2026-12-24T18:30:00.000Z');
	const end = new Date('2026-12-25T18:30:00.000Z');

	it('starts a "from" day at midnight where the organization is', async () => {
		await listAuditLogs({ ...baseQuery, from: day }, 'owner');
		expect(count).toHaveBeenCalledWith({ where: { createdAt: { gte: start } } });
	});

	it('includes the whole of the "to" day', async () => {
		await listAuditLogs({ ...baseQuery, to: day }, 'owner');
		expect(count).toHaveBeenCalledWith({ where: { createdAt: { lt: end } } });
	});

	it('applies both bounds together', async () => {
		await listAuditLogs({ ...baseQuery, from: day, to: day }, 'owner');
		expect(count).toHaveBeenCalledWith({ where: { createdAt: { gte: start, lt: end } } });
	});

	it('searches who did it and the description, every word somewhere', async () => {
		await listAuditLogs({ ...baseQuery, search: 'nimal deactivated', action: 'USER_DEACTIVATED' }, 'owner');
		const match = (word: string) => ({
			OR: [
				{ description: { contains: word, mode: 'insensitive' } },
				{ actor: { name: { contains: word, mode: 'insensitive' } } },
				{ actor: { email: { contains: word, mode: 'insensitive' } } },
			],
		});
		expect(count).toHaveBeenCalledWith({ where: { action: 'USER_DEACTIVATED', AND: [match('nimal'), match('deactivated')] } });
	});
});

describe('logInTransaction', () => {
	const input = {
		action: 'HALL_MARKS_ENTERED',
		targetType: 'Exam',
		targetId: 'exam-1',
		organizationId: 'org-1',
		metadata: { changed: 2 },
		context: { actorId: 'actor-1', actorRole: 'TEACHER', ip: '10.0.0.1', userAgent: 'test' },
	};

	it('writes through the transaction client, not the shared one', async () => {
		const txCreate = vi.fn().mockResolvedValue({});
		await logInTransaction({ auditLog: { create: txCreate } } as never, input);
		expect(txCreate).toHaveBeenCalledWith({
			data: {
				action: 'HALL_MARKS_ENTERED', description: null, targetType: 'Exam', targetId: 'exam-1', metadata: { changed: 2 },
				organizationId: 'org-1', ip: '10.0.0.1', userAgent: 'test', actorId: 'actor-1', actorRole: 'TEACHER',
			},
		});
		expect(create).not.toHaveBeenCalled();
	});

	it('throws when the write fails, so the surrounding transaction rolls back', async () => {
		const txCreate = vi.fn().mockRejectedValue(new Error('audit down'));
		await expect(logInTransaction({ auditLog: { create: txCreate } } as never, input)).rejects.toThrow('audit down');
	});

	it('leaves the tenant column to its default when no organization is given', async () => {
		const txCreate = vi.fn().mockResolvedValue({});
		const { organizationId: _omit, ...withoutOrganization } = input;
		void _omit;
		await logInTransaction({ auditLog: { create: txCreate } } as never, withoutOrganization);
		expect(txCreate.mock.calls[0]![0].data).not.toHaveProperty('organizationId');
	});
});

describe('log (fire-and-forget)', () => {
	it('never throws to the caller when the write fails', async () => {
		create.mockRejectedValueOnce(new Error('db down'));
		expect(() => log({ action: 'X', context: { actorId: 'a', actorRole: 'ADMIN' } })).not.toThrow();
		await new Promise((resolve) => setImmediate(resolve));
	});
});
