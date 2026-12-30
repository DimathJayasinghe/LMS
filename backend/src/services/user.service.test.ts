import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Role } from '@prisma/client';
import { DEFAULT_ORGANIZATION_ID } from '@/utils/constants';
import { AppError } from '@/utils/app-error';

const {
	findUnique,
	update,
	instituteFindUnique,
	studentBarcodeFindUnique,
	studentBarcodeCreate,
	transaction,
	count,
	deleteMany,
	withAdvisoryLock,
	assertScanCodeFree,
	resolveStudentByCode,
	retireScanCode,
	queryRaw,
	findMany,
} = vi.hoisted(() => ({
	findMany: vi.fn(),
	findUnique: vi.fn(),
	update: vi.fn(),
	instituteFindUnique: vi.fn(),
	studentBarcodeFindUnique: vi.fn(),
	studentBarcodeCreate: vi.fn(),
	transaction: vi.fn(),
	count: vi.fn(),
	deleteMany: vi.fn(),
	withAdvisoryLock: vi.fn(),
	assertScanCodeFree: vi.fn(),
	resolveStudentByCode: vi.fn(),
	retireScanCode: vi.fn(),
	queryRaw: vi.fn(),
}));

const txClient = {
	user: { findUnique, update, count },
	refreshToken: { deleteMany },
	institute: { findUnique: instituteFindUnique },
	studentBarcode: { findUnique: studentBarcodeFindUnique, create: studentBarcodeCreate },
	$queryRaw: queryRaw,
};

vi.mock('@/config/database', () => ({
	prisma: {
		user: { findUnique, update, findMany },
		institute: { findUnique: instituteFindUnique },
		studentBarcode: { findUnique: studentBarcodeFindUnique, create: studentBarcodeCreate },
		$transaction: transaction,
	},
}));

vi.mock('@/utils/advisory-lock', () => ({ withAdvisoryLock }));

vi.mock('@/services/scan-code.service', () => ({ assertScanCodeFree, resolveStudentByCode }));
vi.mock('@/services/card-reissue.service', () => ({ retireScanCode }));

import {
	assignBarcode,
	createMyInstituteBarcode,
	resolveStudentByBarcode,
} from './user.service';

const baseUser = (overrides: Partial<{ id: string; role: Role; barcode: string | null }> = {}) => ({
	id: 'target-id',
	indexNumber: 5,
	role: Role.STUDENT,
	organizationId: 'org-id',
	deletedAt: null,
	barcode: null,
	...overrides,
});

const unavailable = () => new AppError('CODE_UNAVAILABLE', 409, 'This code is unavailable.');

beforeEach(() => {
	findUnique.mockReset();
	count.mockReset().mockResolvedValue(2);
	deleteMany.mockReset().mockResolvedValue({ count: 1 });
	withAdvisoryLock.mockReset().mockResolvedValue(undefined);
	update.mockReset();
	retireScanCode.mockReset().mockResolvedValue(undefined);
	queryRaw.mockReset().mockResolvedValue([]);
	instituteFindUnique.mockReset();
	studentBarcodeFindUnique.mockReset();
	studentBarcodeCreate.mockReset();
	transaction.mockReset().mockImplementation(async (callback: (tx: typeof txClient) => unknown) => callback(txClient));
	assertScanCodeFree.mockReset().mockResolvedValue(undefined);
	resolveStudentByCode.mockReset();
});

describe('assignBarcode — privileged-target guard and code uniqueness', () => {
	it('blocks an ADMIN actor from reassigning a SUPER_ADMIN target\'s barcode', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ role: Role.SUPER_ADMIN }));

		await expect(
			assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN),
		).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
		expect(update).not.toHaveBeenCalled();
	});

	it('the privilege check runs before the code-uniqueness check', async () => {
		// Target is privileged AND the code is already taken — must fail with FORBIDDEN (403),
		// not CODE_UNAVAILABLE (409): an ADMIN shouldn't learn anything about code collisions
		// on an account they can't touch.
		findUnique.mockResolvedValueOnce(baseUser({ role: Role.SUPER_ADMIN }));
		assertScanCodeFree.mockRejectedValue(unavailable());

		await expect(
			assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN),
		).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
		expect(assertScanCodeFree).not.toHaveBeenCalled();
	});

	it('allows an ADMIN actor to assign a barcode to a STUDENT target, checking the code under the lock first', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ role: Role.STUDENT }));
		update.mockResolvedValueOnce(baseUser({ role: Role.STUDENT, barcode: 'BC-1' }));

		await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);

		expect(assertScanCodeFree).toHaveBeenCalledWith(txClient, 'BC-1', { exceptUserId: 'target-id' });
		expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { barcode: 'BC-1' } }));
		expect(assertScanCodeFree.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]!);
	});

	it('answers the front desk with the desk view and the owner without identity data, and reports the old code for the audit row', async () => {
		const stored = { id: 'target-id', indexNumber: 5, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo', barcode: 'BC-1', deletedAt: null, createdAt: new Date() };
		findUnique.mockResolvedValue(baseUser({ role: Role.STUDENT, barcode: 'OLD-1' }));
		update.mockResolvedValue(stored);

		const desk = await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);
		expect(desk.previousBarcode).toBe('OLD-1');
		expect(desk.user).toMatchObject({ id: 'target-id', phone: '0771110001', barcode: 'BC-1' });
		for (const field of ['email', 'nic', 'address', 'city']) expect(desk.user).not.toHaveProperty(field);

		// The owner also gets contact details, but never the identity data: that comes only from the audited by-id read.
		const owner = await assignBarcode('target-id', { barcode: 'BC-1' }, Role.SUPER_ADMIN);
		expect(owner.user).toMatchObject({ email: 'k@x.test', phone: '0771110001', barcode: 'BC-1' });
		for (const field of ['nic', 'address', 'city']) expect(owner.user).not.toHaveProperty(field);
	});

	it('takes the per-student reissue lock before reading the row, so it cannot interleave with a reported loss', async () => {
		withAdvisoryLock.mockImplementation(async () => { expect(findUnique).not.toHaveBeenCalled(); });
		findUnique.mockResolvedValueOnce(baseUser());
		update.mockResolvedValueOnce(baseUser({ barcode: 'BC-1' }));
		await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);
		expect(withAdvisoryLock).toHaveBeenCalledWith(txClient, 'card-reissue', '00000000-0000-4000-8000-000000000001', 'target-id');
	});

	it('runs the check and the write in one transaction', async () => {
		findUnique.mockResolvedValueOnce(baseUser());
		update.mockResolvedValueOnce(baseUser({ barcode: 'BC-1' }));

		await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);

		expect(transaction).toHaveBeenCalledTimes(1);
	});

	it('rejects a code another student holds (as an LMS card or an institute card) and writes nothing', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ role: Role.STUDENT }));
		assertScanCodeFree.mockRejectedValue(unavailable());

		await expect(
			assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN),
		).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE', statusCode: 409, message: 'This code is unavailable.' });
		expect(update).not.toHaveBeenCalled();
	});

	it('still 404s for a missing target before any code check', async () => {
		findUnique.mockResolvedValueOnce(null);

		await expect(
			assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN),
		).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
		expect(assertScanCodeFree).not.toHaveBeenCalled();
	});

	it('retires the previous code and ends the student\'s sessions when the code is replaced', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'OLD-1' }));
		update.mockResolvedValueOnce(baseUser({ barcode: 'BC-1' }));
		await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);
		expect(retireScanCode).toHaveBeenCalledWith(txClient, expect.objectContaining({ id: 'target-id', barcode: 'OLD-1' }), 'REASSIGNED');
		expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { barcode: 'BC-1', tokenVersion: { increment: 1 } } }));
		expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'target-id' } });
		expect(retireScanCode.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]!);
	});

	it('changes no session when the same code is saved again, even in another letter case', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'BC-1' }));
		update.mockResolvedValueOnce(baseUser({ barcode: 'bc-1' }));
		await assignBarcode('target-id', { barcode: 'bc-1' }, Role.ADMIN);
		expect(retireScanCode).not.toHaveBeenCalled();
		expect(deleteMany).not.toHaveBeenCalled();
		expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { barcode: 'bc-1' } }));
	});

	it('lets an older LMS-number card be saved again unchanged: it is the student\'s own code, not a new one', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'LMS-000012' }));
		update.mockResolvedValueOnce(baseUser({ barcode: 'LMS-000012' }));
		await assignBarcode('target-id', { barcode: 'lms-000012' }, Role.ADMIN);
		expect(assertScanCodeFree).not.toHaveBeenCalled();
		expect(retireScanCode).not.toHaveBeenCalled();
		expect(deleteMany).not.toHaveBeenCalled();
	});

	it('refuses a code the student already holds as an institute card, so retiring either cannot leave the other alive', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'OLD-1' }));
		queryRaw.mockResolvedValueOnce([{ id: 'card-1' }]);
		await expect(assignBarcode('target-id', { barcode: 'nug-4821' }, Role.ADMIN)).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE', statusCode: 409 });
		const [strings, ...values] = queryRaw.mock.calls[0]!;
		expect((strings as string[]).join('?')).toMatch(/FROM "StudentBarcode" WHERE "organizationId" = \? AND "userId" = \? AND upper\("barcode"\) = upper\(\?\)/);
		expect(values).toEqual([DEFAULT_ORGANIZATION_ID, 'target-id', 'nug-4821']);
		expect(retireScanCode).not.toHaveBeenCalled();
		expect(update).not.toHaveBeenCalled();
	});

	it('first code for an account that has none: nothing to retire, no session change', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: null }));
		update.mockResolvedValueOnce(baseUser({ barcode: 'BC-1' }));
		await assignBarcode('target-id', { barcode: 'BC-1' }, Role.ADMIN);
		expect(retireScanCode).not.toHaveBeenCalled();
		expect(deleteMany).not.toHaveBeenCalled();
	});

	it('no longer lets staff type an LMS-number code, not even the student\'s old default: that format is closed', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'CUSTOM-1' }));
		update.mockResolvedValueOnce(baseUser({ barcode: 'LMS-000005' }));
		await assignBarcode('target-id', { barcode: 'LMS-000005' }, Role.ADMIN);
		expect(assertScanCodeFree).toHaveBeenCalledWith(txClient, 'LMS-000005', { exceptUserId: 'target-id' });
	});

	it('checks a case variant of another user’s code', async () => {
		findUnique.mockResolvedValueOnce(baseUser({ barcode: 'OTHER' }));
		assertScanCodeFree.mockRejectedValue(unavailable());
		await expect(assignBarcode('target-id', { barcode: 'bc-1' }, Role.ADMIN)).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE' });
		expect(update).not.toHaveBeenCalled();
	});

});

describe('createMyInstituteBarcode — code uniqueness', () => {
	const input = { instituteId: 'inst-1', barcode: 'NUG-001' };
	const created = { id: 'b1', barcode: 'NUG-001', instituteId: 'inst-1' };

	beforeEach(() => {
		instituteFindUnique.mockResolvedValue({ id: 'inst-1', isActive: true });
		studentBarcodeFindUnique.mockResolvedValue(null);
		studentBarcodeCreate.mockResolvedValue(created);
	});

	it('checks the code under the lock, in the same transaction as the insert', async () => {
		await createMyInstituteBarcode('u1', input);

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(assertScanCodeFree).toHaveBeenCalledWith(txClient, 'NUG-001', { exceptUserId: 'u1' });
		expect(studentBarcodeCreate).toHaveBeenCalledWith(
			expect.objectContaining({ data: { userId: 'u1', instituteId: 'inst-1', barcode: 'NUG-001' } }),
		);
		expect(assertScanCodeFree.mock.invocationCallOrder[0]).toBeLessThan(
			studentBarcodeCreate.mock.invocationCallOrder[0]!,
		);
	});

	it('takes the per-student reissue lock before reading anything, so it cannot interleave with a reissue', async () => {
		withAdvisoryLock.mockImplementation(async () => { expect(instituteFindUnique).not.toHaveBeenCalled(); });
		await createMyInstituteBarcode('u1', input);
		expect(withAdvisoryLock).toHaveBeenCalledWith(txClient, 'card-reissue', '00000000-0000-4000-8000-000000000001', 'u1');
		expect(withAdvisoryLock.mock.invocationCallOrder[0]).toBeLessThan(assertScanCodeFree.mock.invocationCallOrder[0]!);
	});

	it('refuses the student\'s own card code as an institute card, in any letter case: it would outlive the card if that is retired', async () => {
		findUnique.mockResolvedValueOnce({ barcode: 'ABC12DEF34' });
		await expect(createMyInstituteBarcode('u1', { ...input, barcode: 'abc12def34' })).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE', statusCode: 409 });
		expect(studentBarcodeCreate).not.toHaveBeenCalled();
	});

	it.each([
		['another student\'s LMS card', 'LMS-000042'],
		['another student\'s institute card at a different institute', 'NUG-001'],
		['the reserved card format', 'LMS-999999'],
	])('rejects a code that is %s and writes nothing', async (_name, barcode) => {
		assertScanCodeFree.mockRejectedValue(unavailable());

		await expect(createMyInstituteBarcode('u1', { ...input, barcode })).rejects.toMatchObject({
			code: 'CODE_UNAVAILABLE',
			statusCode: 409,
		});
		expect(studentBarcodeCreate).not.toHaveBeenCalled();
	});

	it('keeps the own-code refusal ahead of the uniqueness check', async () => {
		studentBarcodeFindUnique.mockResolvedValueOnce({ id: 'mine' });

		await expect(createMyInstituteBarcode('u1', input)).rejects.toMatchObject({
			code: 'STUDENT_BARCODE_EXISTS',
			statusCode: 409,
		});
		expect(assertScanCodeFree).not.toHaveBeenCalled();
	});

	it('404s for an inactive institute before anything else', async () => {
		instituteFindUnique.mockResolvedValue({ id: 'inst-1', isActive: false });

		await expect(createMyInstituteBarcode('u1', input)).rejects.toMatchObject({
			code: 'INSTITUTE_NOT_FOUND',
			statusCode: 404,
		});
		expect(assertScanCodeFree).not.toHaveBeenCalled();
	});

	it('runs the guard before the write inside one transaction', async () => {
		await createMyInstituteBarcode('u1', input);
		expect(transaction).toHaveBeenCalledTimes(1);
		expect(assertScanCodeFree).toHaveBeenCalledWith(txClient, input.barcode, { exceptUserId: 'u1' });
		expect(assertScanCodeFree.mock.invocationCallOrder[0]).toBeLessThan(studentBarcodeCreate.mock.invocationCallOrder[0]!);
	});

});

describe('resolveStudentByBarcode', () => {
	const holder = { id: 'u1', name: 'Nimal Perera', indexNumber: 42, role: Role.STUDENT, deletedAt: null };

	it('returns the resolved student without role or state, plus institute and scanned code', async () => {
		resolveStudentByCode.mockResolvedValue({ student: holder, instituteId: 'inst-1', matchedBarcode: 'NUG-001' });

		const result = await resolveStudentByBarcode('NUG-001');

		expect(result).toEqual({
			user: { id: 'u1', name: 'Nimal Perera', indexNumber: 42 },
			instituteId: 'inst-1',
			matchedBarcode: 'NUG-001',
		});
		expect(resolveStudentByCode).toHaveBeenCalledWith('NUG-001');
	});

	it('keeps the desk lookup behaviour for a deactivated or non-student holder (returned as before)', async () => {
		resolveStudentByCode.mockResolvedValue({
			student: { ...holder, role: Role.TEACHER, deletedAt: new Date() },
			instituteId: null,
			matchedBarcode: 'LMS-000042',
		});

		await expect(resolveStudentByBarcode('LMS-000042')).resolves.toMatchObject({
			user: { id: 'u1' },
			instituteId: null,
		});
	});

	it.each([
		['AMBIGUOUS_CODE', 409],
		['BARCODE_NOT_FOUND', 404],
	])('passes %s through unchanged', async (code, statusCode) => {
		resolveStudentByCode.mockRejectedValue(new AppError(code, statusCode, 'x'));

		await expect(resolveStudentByBarcode('DUP')).rejects.toMatchObject({ code, statusCode });
	});
});



describe('listAcademicStaff', () => {
	beforeEach(() => {
		findMany.mockReset().mockResolvedValue([]);
	});

	it('returns enough names for a searchable list, not only the first hundred', async () => {
		const { listAcademicStaff } = await import('@/services/user.service');

		await listAcademicStaff({ role: Role.TEACHER }, Role.SUPER_ADMIN);

		expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 1000, orderBy: { name: 'asc' } }));
	});
});
