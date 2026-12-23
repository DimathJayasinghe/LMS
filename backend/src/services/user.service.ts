import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { assertScanCodeFree, resolveStudentByCode } from '@/services/scan-code.service';
import { formatLmsBarcode } from '@/utils/scan-code';
import { assertCanManagePrivilegedTarget } from '@/services/account-change-policy';
import { userSelect } from '@/services/user-select';
import { viewOfSafeUserFor, type UserView } from '@/services/user-view';
import type {
	AssignBarcodeInput,
	AcademicStaffQuery,
	CreateStudentBarcodeInput,
} from '@/schemas/user.schema';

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
		take: 100,
	});
};

/**
 * Sets a student's or staff member's entrance code. `actorRole` decides both who may and what is returned: the owner gets the
 * full record, anyone else the desk view. `previousBarcode` is for the audit row.
 */
export const assignBarcode = async (
	id: string,
	input: AssignBarcodeInput,
	actorRole: Role,
): Promise<{ user: UserView; previousBarcode: string | null }> => {
	return prisma.$transaction(async (tx) => {
		const user = await tx.user.findUnique({ where: { id } });

		if (!user) {
			throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
		}

		assertCanManagePrivilegedTarget(actorRole, user.role);

		const ownDefault = input.barcode.trim().toUpperCase() === formatLmsBarcode(user.indexNumber);
		await assertScanCodeFree(tx, input.barcode, {
			exceptUserId: id,
			...(ownDefault ? { allowLmsFormat: true } : {}),
		});

		const updated = await tx.user.update({
			where: { id },
			data: { barcode: input.barcode },
			select: userSelect,
		});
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
