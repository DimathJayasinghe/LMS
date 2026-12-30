import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { assertScanCodeFree, resolveStudentByCode } from '@/services/scan-code.service';
import { retireScanCode } from '@/services/card-reissue.service';
import { assertCanManagePrivilegedTarget } from '@/services/account-change-policy';
import { userSelect } from '@/services/user-select';
import { viewOfSafeUserFor, type UserView } from '@/services/user-view';
import type {
	AssignBarcodeInput,
	AcademicStaffQuery,
	CreateStudentBarcodeInput,
} from '@/schemas/user.schema';
import { currentOrganizationId } from '@/utils/tenant-context';

/** The list feeds searchable dropdowns, so it must be complete: a missing name reads as "no such teacher". */
const MAX_STAFF_CHOICES = 1000;

export const listAcademicStaff = async (
	query: AcademicStaffQuery,
	actorRole: Role,
) => {
	if (actorRole === Role.TEACHER && query.role !== Role.MARKER) {
		throw new AppError('FORBIDDEN', 403, 'Teachers may only access the marker directory.');
	}

	return prisma.user.findMany({
		where: { role: query.role, deletedAt: null },
		select: { id: true, name: true, role: true },
		orderBy: { name: 'asc' },
		take: MAX_STAFF_CHOICES,
	});
};

/**
 * Sets a student's or staff member's entrance code to a specific value (a pre-printed card). `actorRole` decides both who may and
 * what is returned: the owner gets the record without identity data, anyone else the desk view. `previousBarcode` is for the
 * audit row. A lost card is reported with `reportLost`, which draws a new random code.
 */
export const assignBarcode = async (
	id: string,
	input: AssignBarcodeInput,
	actorRole: Role,
): Promise<{ user: UserView; previousBarcode: string | null }> => {
	return prisma.$transaction(async (tx) => {
		// The same lock a reissue takes: a hand-assigned code and a reported loss for one student must not overwrite each other.
		await withAdvisoryLock(tx, 'card-reissue', currentOrganizationId(), id);
		const user = await tx.user.findUnique({ where: { id } });

		if (!user) {
			throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
		}

		assertCanManagePrivilegedTarget(actorRole, user.role);

		// Replacing a code is how a card is lost without being reported: the old code is retired (it never works again, and a scan
		// tells staff to ask for ID) and the account's sessions end, as for a reported loss. Saving the same code again changes
		// nothing, and is not checked as a new code (an older LMS-number card the student already holds must still save).
		const unchanged = user.barcode !== null && user.barcode.trim().toUpperCase() === input.barcode.trim().toUpperCase();
		if (!unchanged) {
			await assertScanCodeFree(tx, input.barcode, { exceptUserId: id });
			// Not a code the student already holds as an institute card: retiring either one would leave the other alive.
			const sharedWithInstituteCard = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "StudentBarcode" WHERE "organizationId" = ${currentOrganizationId()} AND "userId" = ${id} AND upper("barcode") = upper(${input.barcode.trim()})`;
			if (sharedWithInstituteCard.length > 0) throw new AppError('CODE_UNAVAILABLE', 409, 'This code is unavailable.');
		}
		const replaced = user.barcode !== null && !unchanged;
		if (replaced) await retireScanCode(tx, user, 'REASSIGNED');

		const updated = await tx.user.update({
			where: { id },
			data: { barcode: input.barcode, ...(replaced ? { tokenVersion: { increment: 1 } } : {}) },
			select: userSelect,
		});
		if (replaced) await tx.refreshToken.deleteMany({ where: { userId: id } });
		return { user: viewOfSafeUserFor(actorRole, updated), previousBarcode: user.barcode };
	});
};

// ─── Institute cards ─────────────────────────────────────────

interface StudentBarcodeSummary {
	id: string;
	barcode: string;
	instituteId: string;
	institute: { id: string; name: string; code: string; city: string | null };
	createdAt: Date;
	updatedAt: Date;
}

const studentBarcodeSelect = {
	id: true,
	barcode: true,
	instituteId: true,
	institute: { select: { id: true, name: true, code: true, city: true } },
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.StudentBarcodeSelect;

/** A student's own per-institute barcodes (see StudentBarcode's per-institute uniqueness). */
export const listMyInstituteBarcodes = async (userId: string): Promise<StudentBarcodeSummary[]> => {
	return prisma.studentBarcode.findMany({
		where: { userId },
		select: studentBarcodeSelect,
		orderBy: { createdAt: 'asc' },
	});
};

export const createMyInstituteBarcode = async (
	userId: string,
	input: CreateStudentBarcodeInput,
): Promise<StudentBarcodeSummary> => {
	return prisma.$transaction(async (tx) => {
		// The lock a reissue and a hand-assigned code take (always before the per-code locks): an institute card cannot slip in
		// with the student's own card code while that code is being retired.
		await withAdvisoryLock(tx, 'card-reissue', currentOrganizationId(), userId);
		const institute = await tx.institute.findUnique({ where: { id: input.instituteId } });

		if (!institute || !institute.isActive) {
			throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found.');
		}

		const ownExisting = await tx.studentBarcode.findUnique({
			where: { userId_instituteId: { userId, instituteId: input.instituteId } },
		});

		if (ownExisting) {
			throw new AppError(
				'STUDENT_BARCODE_EXISTS',
				409,
				'You already registered a barcode for this institute. Remove it first to change it.',
			);
		}

		// A code must identify one student across both code kinds and every institute.
		await assertScanCodeFree(tx, input.barcode, { exceptUserId: userId });

		// Not even the student's own card code: an institute card with that value would outlive the card if it is later retired.
		const own = await tx.user.findUnique({ where: { id: userId }, select: { barcode: true } });
		if (own?.barcode && own.barcode.trim().toUpperCase() === input.barcode.trim().toUpperCase()) {
			throw new AppError('CODE_UNAVAILABLE', 409, 'This code is unavailable.');
		}

		return tx.studentBarcode.create({
			data: { userId, instituteId: input.instituteId, barcode: input.barcode },
			select: studentBarcodeSelect,
		});
	});
};

export const deleteMyInstituteBarcode = async (userId: string, barcodeId: string): Promise<void> => {
	const existing = await prisma.studentBarcode.findUnique({ where: { id: barcodeId } });

	if (!existing || existing.userId !== userId) {
		throw new AppError('STUDENT_BARCODE_NOT_FOUND', 404, 'Institute barcode not found.');
	}

	await prisma.studentBarcode.delete({ where: { id: barcodeId } });
};

interface ResolvedBarcodeStudent {
	user: { id: string; name: string; indexNumber: number };
	instituteId: string | null;
	matchedBarcode: string;
}

/**
 * Resolves a scanned code to a student for the front desk's payment lookup, through the same
 * resolver as the entrance scanner: a code held by several students is refused (`AMBIGUOUS_CODE`),
 * never guessed, and the desk searches by index number or name instead.
 */
export const resolveStudentByBarcode = async (code: string): Promise<ResolvedBarcodeStudent> => {
	const { student, instituteId, matchedBarcode } = await resolveStudentByCode(code);

	return {
		user: { id: student.id, name: student.name, indexNumber: student.indexNumber },
		instituteId,
		matchedBarcode,
	};
};
