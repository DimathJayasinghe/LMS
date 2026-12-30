import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma, Role } from '@prisma/client';

const { instituteFindUnique, getNow, adjustmentCreate, paymentAggregate, paymentCount, paymentFindUnique, paymentUpdate, paymentCreate, enrollmentFindUnique, dispatch, getCurrentPaymentMonth, transaction, userFindUnique, paymentGroupBy, queryRaw, paymentFindMany } = vi.hoisted(() => ({
	instituteFindUnique: vi.fn(),
	paymentFindMany: vi.fn(),
	getNow: vi.fn(),
	adjustmentCreate: vi.fn(),
	paymentAggregate: vi.fn(),
	paymentCount: vi.fn(),
	paymentFindUnique: vi.fn(),
	paymentUpdate: vi.fn(),
	paymentCreate: vi.fn(),
	enrollmentFindUnique: vi.fn(),
	dispatch: vi.fn(),
	getCurrentPaymentMonth: vi.fn(() => '2026-07'),
	transaction: vi.fn(),
	userFindUnique: vi.fn(),
	paymentGroupBy: vi.fn(),
	queryRaw: vi.fn(),
}));

const transactionClient = {
	payment: { findUnique: paymentFindUnique, update: paymentUpdate },
	paymentAdjustment: { create: adjustmentCreate },
};

vi.mock('@/config/database', () => ({
	prisma: {
		$transaction: transaction,
		$queryRaw: queryRaw,
		user: { findUnique: userFindUnique },
		payment: {
			findMany: paymentFindMany,
			aggregate: paymentAggregate,
			groupBy: paymentGroupBy,
			count: paymentCount,
			findUnique: paymentFindUnique,
			update: paymentUpdate,
			create: paymentCreate,
		},
		enrollment: { findUnique: enrollmentFindUnique },
		institute: { findUnique: instituteFindUnique },
	},
}));

vi.mock('@/services/notification.service', () => ({ dispatch }));
vi.mock('@/services/access.service', () => ({ getCurrentPaymentMonth }));
vi.mock('@/services/clock.service', () => ({ getNow }));
vi.mock('@/services/outstanding.service', () => ({ countOutstanding: vi.fn().mockResolvedValue({ count: 0, expected: '0.00' }) }));

import { getPaymentsSummary, getFinancialReport, listPayments, overridePayment, collectEntrancePayment } from './payment.service';

beforeEach(() => {
	adjustmentCreate.mockReset();
	paymentAggregate.mockReset();
	paymentCount.mockReset();
	paymentFindUnique.mockReset();
	paymentUpdate.mockReset();
	paymentCreate.mockReset();
	enrollmentFindUnique.mockReset();
	dispatch.mockReset();
	getCurrentPaymentMonth.mockReturnValue('2026-07');
	getNow.mockReset();
	getNow.mockImplementation(async () => new Date());
	transaction.mockReset();
	transaction.mockImplementation(async (callback) => callback(transactionClient));
	userFindUnique.mockReset();
	paymentGroupBy.mockReset();
	queryRaw.mockReset();
});

describe('getPaymentsSummary', () => {
	it('sums SUCCESS amounts and tallies per-status counts', async () => {
		paymentAggregate.mockResolvedValue({
			_sum: { amount: new Prisma.Decimal('7500'), refundedAmount: new Prisma.Decimal('500') },
		});
		// Promise.all invokes the counts in order: paid, pending, failed, refunded.
		paymentCount.mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValueOnce(1).mockResolvedValueOnce(1);

		const result = await getPaymentsSummary('2026-07');

		expect(result).toEqual({
			month: '2026-07',
			collectedTotal: '7000.00',
			paidCount: 3,
			pendingCount: 2,
			failedCount: 1,
			refundedCount: 1,
		});
		// The rupee total is scoped to SUCCESS payments in that month only.
		expect(paymentAggregate).toHaveBeenCalledWith({
			_sum: { amount: true, refundedAmount: true },
			where: { paymentMonth: '2026-07', status: 'SUCCESS' },
		});
		expect(paymentCount).toHaveBeenNthCalledWith(1, {
			where: { paymentMonth: '2026-07', status: 'SUCCESS' },
		});
		expect(paymentCount).toHaveBeenNthCalledWith(2, {
			where: { paymentMonth: '2026-07', status: 'PENDING' },
		});
		expect(paymentCount).toHaveBeenNthCalledWith(3, {
			where: { paymentMonth: '2026-07', status: 'FAILED' },
		});
		expect(paymentCount).toHaveBeenNthCalledWith(4, {
			where: { paymentMonth: '2026-07', status: 'REFUNDED' },
		});
	});

	it('returns a zeroed total for an empty month (null sum)', async () => {
		paymentAggregate.mockResolvedValue({ _sum: { amount: null, refundedAmount: null } });
		paymentCount.mockResolvedValue(0);

		const result = await getPaymentsSummary('2026-01');

		expect(result).toEqual({
			month: '2026-01',
			collectedTotal: '0.00',
			paidCount: 0,
			pendingCount: 0,
			failedCount: 0,
			refundedCount: 0,
		});
	});
});

describe('overridePayment — method/collectedById', () => {
	const existingPayment = {
		id: 'pay-1',
		amount: new Prisma.Decimal('2500'),
		refundedAmount: new Prisma.Decimal('0'),
		status: 'PENDING',
	};
	const updatedPayment = {
		id: 'pay-1',
		amount: new Prisma.Decimal('2500'),
		status: 'SUCCESS',
		method: 'MANUAL',
		collectedById: 'admin-1',
		paymentMonth: '2026-07',
		enrollment: { userId: 'u1', course: { name: 'Physics' } },
	};

	it('sets method: MANUAL and collectedById to the acting admin', async () => {
		paymentFindUnique.mockResolvedValueOnce(existingPayment);
		paymentUpdate.mockResolvedValueOnce(updatedPayment);
		adjustmentCreate.mockResolvedValueOnce({ id: 'adjustment-1' });

		await overridePayment('pay-1', { status: 'SUCCESS' as const, amount: 2500, note: 'Cash correction' }, 'admin-1');

		expect(paymentUpdate).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ method: 'MANUAL', collectedById: 'admin-1' }),
			}),
		);
		expect(adjustmentCreate).toHaveBeenCalledWith({
			data: expect.objectContaining({
				paymentId: 'pay-1',
				createdById: 'admin-1',
				type: 'OVERRIDE',
				statusBefore: 'PENDING',
				statusAfter: 'SUCCESS',
				reason: 'Cash correction',
			}),
		});
	});

	it('refuses to rewrite a fully refunded payment', async () => {
		paymentFindUnique.mockResolvedValueOnce({ ...existingPayment, status: 'REFUNDED' });
		await expect(overridePayment('pay-1', {
			status: 'SUCCESS', amount: 2500, note: 'Reopen payment',
		}, 'admin-1')).rejects.toMatchObject({ code: 'PAYMENT_REFUNDED_IMMUTABLE', statusCode: 409 });
		expect(paymentUpdate).not.toHaveBeenCalled();
	});

	it('refuses to lower the gross amount below completed refunds', async () => {
		paymentFindUnique.mockResolvedValueOnce({ ...existingPayment, refundedAmount: new Prisma.Decimal('1000') });
		await expect(overridePayment('pay-1', {
			status: 'SUCCESS', amount: 999, note: 'Incorrect reduction',
		}, 'admin-1')).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_BELOW_REFUNDED', statusCode: 409 });
		expect(adjustmentCreate).not.toHaveBeenCalled();
	});
});

describe('collectEntrancePayment', () => {
	const activeEnrollment = {
		id: 'e1',
		isActive: true,
		organization: { timezone: 'Asia/Colombo' },
		userId: 'u1',
		course: { isActive: true, name: 'Physics', monthlyFee: new Prisma.Decimal('2500') },
	};
	const created = {
		id: 'pay-new',
		amount: new Prisma.Decimal('2500'),
		status: 'SUCCESS',
		method: 'ENTRANCE',
		paymentMonth: '2026-07',
		enrollment: { userId: 'u1', course: { name: 'Physics' } },
	};

	it('takes no cash at a branch this organization does not have', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		instituteFindUnique.mockResolvedValueOnce(null);
		await expect(collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07', collectedAtInstituteId: 'elsewhere' })).rejects.toMatchObject({ code: 'INSTITUTE_NOT_FOUND', statusCode: 404 });
		expect(paymentCreate).not.toHaveBeenCalled();
	});

	it('takes no cash for an archived course', async () => {
		enrollmentFindUnique.mockResolvedValueOnce({ ...activeEnrollment, course: { ...activeEnrollment.course, isActive: false } });
		await expect(collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' })).rejects.toMatchObject({ code: 'COURSE_ARCHIVED', statusCode: 409 });
		expect(paymentCreate).not.toHaveBeenCalled();
	});

	it('uses the enrollment organization timezone for the current month', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockResolvedValueOnce(created);
		await collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' });
		expect(getCurrentPaymentMonth).toHaveBeenCalledWith(expect.any(Date), 'Asia/Colombo');
	});

	it('judges the month by the clock and stamps the collection with it, so the cash day matches', async () => {
		const moment = new Date('2026-12-11T06:00:00Z');
		getNow.mockResolvedValue(moment);
		enrollmentFindUnique.mockResolvedValueOnce({ ...activeEnrollment, organizationId: 'org-1' });
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockResolvedValueOnce(created);

		await collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' });

		expect(getNow).toHaveBeenCalledWith('org-1');
		expect(getCurrentPaymentMonth).toHaveBeenCalledWith(moment, 'Asia/Colombo');
		expect(paymentCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ collectedAt: moment }) }));
	});

	it('creates a new SUCCESS/ENTRANCE payment when none exists, defaulting the amount to monthlyFee', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockResolvedValueOnce(created);

		const result = await collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' });

		expect(paymentCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					enrollmentId: 'e1',
					paymentMonth: '2026-07',
					amount: 2500,
					status: 'SUCCESS',
					method: 'ENTRANCE',
					collectedById: 'admin-1',
				}),
			}),
		);
		expect(result).toEqual(created);
	});

	it.each(['PENDING', 'FAILED'])('converts an existing %s row instead of creating a duplicate, only while it is still not paid', async (status) => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce({ id: 'pay-old', status, payhereId: null });
		paymentUpdate.mockResolvedValueOnce(created);

		await collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' });

		expect(paymentUpdate).toHaveBeenCalledWith(
			expect.objectContaining({ where: { id: 'pay-old', status: { in: ['PENDING', 'FAILED'] } } }),
		);
		expect(paymentCreate).not.toHaveBeenCalled();
	});

	it.each([
		['a cash row from the desk', { method: 'ENTRANCE', payhereId: null }],
		['a manual or bulk row', { method: 'MANUAL', payhereId: null }],
	])('refuses to overwrite %s that is already paid, so a day of cash never changes silently', async (_label, row) => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce({ id: 'pay-cash', status: 'SUCCESS', ...row });

		await expect(
			collectEntrancePayment('admin-2', { enrollmentId: 'e1', paymentMonth: '2026-07', amount: 1 }),
		).rejects.toMatchObject({ code: 'ALREADY_PAID', statusCode: 409 });
		expect(paymentUpdate).not.toHaveBeenCalled();
		expect(paymentCreate).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('answers ALREADY_PAID when another desk paid the row between the lookup and the conversion', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce({ id: 'pay-old', status: 'PENDING', payhereId: null });
		paymentUpdate.mockRejectedValueOnce(Object.assign(new Error('no row'), { code: 'P2025' }));

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toMatchObject({ code: 'ALREADY_PAID', statusCode: 409 });
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('answers ALREADY_PAID when another desk created the row between the lookup and the insert', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toMatchObject({ code: 'ALREADY_PAID', statusCode: 409 });
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('lets any other database error through unchanged', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockRejectedValueOnce(new Error('boom'));

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toThrow('boom');
	});

	it.each([
		['creating', () => { paymentFindUnique.mockResolvedValueOnce(null); paymentCreate.mockResolvedValueOnce(created); }, () => paymentCreate],
		['converting', () => { paymentFindUnique.mockResolvedValueOnce({ id: 'p', status: 'PENDING', payhereId: null }); paymentUpdate.mockResolvedValueOnce(created); }, () => paymentUpdate],
	])('stamps when the money was taken (collectedAt) when %s', async (_label, arrange, writer) => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-07-15T10:00:00Z'));
		try {
			enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
			arrange();
			await collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' });
			expect(writer()).toHaveBeenCalledWith(
				expect.objectContaining({ data: expect.objectContaining({ collectedAt: new Date('2026-07-15T10:00:00Z') }) }),
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('rejects with ALREADY_PAID_ONLINE when the month is already a confirmed online payment', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce({ id: 'pay-online', status: 'SUCCESS', payhereId: 'payhere_1' });

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toMatchObject({ code: 'ALREADY_PAID_ONLINE', statusCode: 409 });
		expect(paymentUpdate).not.toHaveBeenCalled();
		expect(paymentCreate).not.toHaveBeenCalled();
	});

	it('does not overwrite a fully refunded payment', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce({ id: 'pay-refunded', status: 'REFUNDED', payhereId: null });

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toMatchObject({ code: 'PAYMENT_REFUNDED_IMMUTABLE', statusCode: 409 });
		expect(paymentUpdate).not.toHaveBeenCalled();
	});

	it('rejects ENROLLMENT_NOT_ACTIVE before touching Payment', async () => {
		enrollmentFindUnique.mockResolvedValueOnce({ ...activeEnrollment, isActive: false });

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-07' }),
		).rejects.toMatchObject({ code: 'ENROLLMENT_NOT_ACTIVE', statusCode: 400 });
		expect(paymentFindUnique).not.toHaveBeenCalled();
	});

	it('rejects FUTURE_MONTH', async () => {
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);

		await expect(
			collectEntrancePayment('admin-1', { enrollmentId: 'e1', paymentMonth: '2026-08' }),
		).rejects.toMatchObject({ code: 'FUTURE_MONTH', statusCode: 400 });
		expect(paymentFindUnique).not.toHaveBeenCalled();
	});

	it('persists collectedAtInstituteId/collectedViaBarcode when passed', async () => {
		instituteFindUnique.mockResolvedValueOnce({ id: 'inst-1' });
		enrollmentFindUnique.mockResolvedValueOnce(activeEnrollment);
		paymentFindUnique.mockResolvedValueOnce(null);
		paymentCreate.mockResolvedValueOnce(created);

		await collectEntrancePayment('admin-1', {
			enrollmentId: 'e1',
			paymentMonth: '2026-07',
			collectedAtInstituteId: 'inst-1',
			collectedViaBarcode: 'NUG-001',
		});

		expect(paymentCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					collectedAtInstituteId: 'inst-1',
					collectedViaBarcode: 'NUG-001',
				}),
			}),
		);
	});
});

describe('financial report default month', () => {
	it('uses the actor organization timezone when no month is supplied', async () => {
		userFindUnique.mockResolvedValue({ organizationId: 'org', organization: { timezone: 'Pacific/Auckland' } });
		paymentGroupBy.mockResolvedValue([]);
		queryRaw.mockResolvedValue([]);
		const report = await getFinancialReport(undefined, {}, { userId: 'owner', role: Role.SUPER_ADMIN });
		expect(report.month).toBe('2026-07');
		expect(getCurrentPaymentMonth).toHaveBeenCalledWith(expect.any(Date), 'Pacific/Auckland');
	});
	it('orders equal totals the same way every time, so paging the lists cannot repeat or drop a row', async () => {
		userFindUnique.mockResolvedValue({ organizationId: 'org', organization: { timezone: 'Asia/Colombo' } });
		paymentGroupBy.mockResolvedValue([]);
		queryRaw.mockResolvedValue([]);
		await getFinancialReport('2026-07', {}, { userId: 'owner', role: Role.SUPER_ADMIN });
		const statements = queryRaw.mock.calls.map(([strings]) => (strings as readonly string[]).join('?'));
		expect(statements[0]).toMatch(/ORDER BY total DESC, c\.name, c\.id/);
		expect(statements[1]).toMatch(/ORDER BY total DESC, u\.name, u\.id/);
	});
	it('rejects a non-owner before looking up an organization', async () => {
		await expect(getFinancialReport(undefined, {}, { userId: 'student', role: Role.STUDENT })).rejects.toMatchObject({ statusCode: 403 });
		expect(userFindUnique).not.toHaveBeenCalled();
	});
	it('rejects an absent organization', async () => {
		userFindUnique.mockResolvedValue(null);
		await expect(getFinancialReport(undefined, {}, { userId: 'owner', role: Role.SUPER_ADMIN })).rejects.toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
		expect(paymentGroupBy).not.toHaveBeenCalled();
	});
});

describe('listPayments search', () => {
	const match = { AND: [{ OR: [{ name: { contains: 'nimali', mode: 'insensitive' } }] }] };

	beforeEach(() => {
		paymentFindMany.mockReset().mockResolvedValue([]);
		paymentCount.mockResolvedValue(0);
	});

	it('finds the student among all the pages, keeping the month and status filters', async () => {
		await listPayments({ page: 1, limit: 20, search: 'nimali', paymentMonth: '2026-12', status: 'SUCCESS', courseId: 'c1' });
		const where = { status: 'SUCCESS', paymentMonth: '2026-12', enrollment: { courseId: 'c1', user: match } };
		expect(paymentFindMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
		expect(paymentCount).toHaveBeenCalledWith({ where });
	});

	it('narrows by student even with no other enrollment filter', async () => {
		await listPayments({ page: 1, limit: 20, search: 'nimali' });
		expect(paymentCount).toHaveBeenCalledWith({ where: { enrollment: { user: match } } });
	});
});
