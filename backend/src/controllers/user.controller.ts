import { Request, Response } from 'express';
import { asyncHandler } from '@/utils/async-handler';
import { extractAuditContext } from '@/utils/audit-context';
import * as UserService from '@/services/user.service';
import * as UserReadService from '@/services/user-read.service';
import { viewOfSafeUserFor } from '@/services/user-view';
import * as StudentLookupService from '@/services/student-lookup.service';
import * as PasswordResetService from '@/services/password-reset.service';
import * as CardReissueService from '@/services/card-reissue.service';
import * as HomeBranchService from '@/services/home-branch.service';
import * as ContactChangeService from '@/services/contact-change.service';
import * as InstituteCardService from '@/services/institute-card.service';
import * as StaffAccountService from '@/services/staff-account.service';
import * as StudentRegistrationService from '@/services/student-registration.service';
import * as AccountChangeService from '@/services/account-change.service';
import * as HandoverService from '@/services/handover.service';
import * as AuditService from '@/services/audit.service';
import { AUDIT_ACTION } from '@/utils/constants';
import {
	listUsersQuerySchema,
	academicStaffQuerySchema,
	userIdParamSchema,
	instituteCardParamSchema,
	createStudentBarcodeSchema,
	studentBarcodeIdParamSchema,
	resolveBarcodeQuerySchema,
	studentLookupQuerySchema,
	type AssignBarcodeInput,
	type ChangeContactInput,
	type HomeBranchInput,
	type CreateStaffInput,
	type HandoverOrphanedInput,
	type ReportLostInput,
	type RetireInstituteCardInput,
	type ResetPasswordInput,
	type UpdateRoleInput,
	type UpdateStatusInput,
} from '@/schemas/user.schema';
import type { CreateStudentInput } from '@/schemas/student-registration.schema';

export const listUsers = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const query = listUsersQuerySchema.parse(req.query);
	const { data, count } = await UserReadService.listUsers(query, req.user!);

	// Identity data shaped for this caller: never held by a shared cache or the browser.
	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data,
		count,
	});
});

export const listAcademicStaff = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const query = academicStaffQuerySchema.parse(req.query);
	const staff = await UserService.listAcademicStaff(query, req.user!.role);

	res.status(200).json({ status: 'success', data: staff, count: staff.length });
});

export const getUserById = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const { user, fullRecordRead } = await UserReadService.getUserById(id, req.user!);

	if (fullRecordRead) {
		void AuditService.log({
			action: AUDIT_ACTION.USER_RECORD_VIEWED,
			description: 'Full account record viewed',
			targetType: 'User',
			targetId: id,
			context: extractAuditContext(req),
		});
	}

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: user,
	});
});

export const updateRole = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const { user } = await AccountChangeService.updateRole(id, req.body as UpdateRoleInput, req.user!, extractAuditContext(req));

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: viewOfSafeUserFor(req.user!.role, user),
		message: 'User role updated successfully.',
	});
});

export const updateStatus = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const input = req.body as UpdateStatusInput;
	const { user } = await AccountChangeService.updateStatus(id, input, req.user!, extractAuditContext(req));

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: viewOfSafeUserFor(req.user!.role, user),
		message: input.isActive ? 'User activated successfully.' : 'User deactivated successfully.',
	});
});

export const getOrphanedClasses = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const groups = await HandoverService.getOrphanedClasses(req.user!);

	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: groups, count: groups.length });
});

export const handOverOrphaned = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const result = await HandoverService.handOverOrphaned(id, req.body as HandoverOrphanedInput, req.user!, extractAuditContext(req));

	res.status(200).json({ status: 'success', data: result, message: 'Classes handed over.' });
});

export const assignBarcode = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const input = req.body as AssignBarcodeInput;

	const { user, previousBarcode } = await UserService.assignBarcode(id, input, req.user!.role);

	void AuditService.log({
		action: AUDIT_ACTION.BARCODE_ASSIGNED,
		description: `Barcode ${previousBarcode ? 'changed' : 'assigned'}`,
		targetType: 'User',
		targetId: id,
		metadata: { before: { barcode: previousBarcode }, after: { barcode: input.barcode } },
		context: extractAuditContext(req),
	});

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: user,
		message: 'Barcode assigned successfully.',
	});
});

export const getMe = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const user = await UserReadService.getOwnRecord(req.user!.userId);

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: user,
	});
});

// ─── Institute cards ─────────────────────────────────────────

export const listMyInstituteBarcodes = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const barcodes = await UserService.listMyInstituteBarcodes(req.user!.userId);

	res.status(200).json({
		status: 'success',
		data: barcodes,
		count: barcodes.length,
	});
});

export const createMyInstituteBarcode = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const input = createStudentBarcodeSchema.parse(req.body);
	const barcode = await UserService.createMyInstituteBarcode(req.user!.userId, input);

	void AuditService.log({
		action: AUDIT_ACTION.STUDENT_BARCODE_ASSIGNED,
		description: `Institute barcode registered for institute ${input.instituteId}`,
		targetType: 'User',
		targetId: req.user!.userId,
		context: extractAuditContext(req),
	});

	res.status(201).json({
		status: 'success',
		data: barcode,
		message: 'Institute barcode registered.',
	});
});

export const deleteMyInstituteBarcode = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { barcodeId } = studentBarcodeIdParamSchema.parse(req.params);
	await UserService.deleteMyInstituteBarcode(req.user!.userId, barcodeId);

	void AuditService.log({
		action: AUDIT_ACTION.STUDENT_BARCODE_REMOVED,
		targetType: 'User',
		targetId: req.user!.userId,
		context: extractAuditContext(req),
	});

	res.status(200).json({
		status: 'success',
		data: null,
		message: 'Institute barcode removed.',
	});
});

export const lookupStudents = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const data = await StudentLookupService.lookupStudents(req.user!, studentLookupQuerySchema.parse(req.query));

	// Student names and index numbers: never held by a shared cache or the browser.
	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data, count: data.length });
});

export const resolveBarcode = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { code } = resolveBarcodeQuerySchema.parse(req.query);
	const data = await UserService.resolveStudentByBarcode(code);

	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data,
	});
});

export const resetPassword = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const { ip, userAgent } = extractAuditContext(req);
	const { temporaryPassword } = await PasswordResetService.resetPassword(id, req.body as ResetPasswordInput, req.user!, { ip, userAgent });

	// The password is in this response only: no-store, and the idempotency record keeps a placeholder instead of this body.
	res.set('Cache-Control', 'no-store');
	res.status(200).json({
		status: 'success',
		data: { temporaryPassword, mustChangePassword: true },
		message: 'Password reset. Give the temporary password to the account holder; it is not shown again.',
	});
});

export const changeContact = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const result = await ContactChangeService.changeContact(id, req.body as ChangeContactInput, req.user!, extractAuditContext(req));

	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: result, message: 'Contact details updated.' });
});

export const setHomeBranch = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const result = await HomeBranchService.setHomeBranch(id, req.body as HomeBranchInput, req.user!, extractAuditContext(req));

	res.status(200).json({ status: 'success', data: result, message: 'Home branch saved.' });
});

export const listInstituteCards = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const cards = await InstituteCardService.listInstituteCards(id, req.user!);

	// Card codes are credentials: never cached.
	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: cards, count: cards.length });
});

export const retireInstituteCard = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id, cardId } = instituteCardParamSchema.parse(req.params);
	await InstituteCardService.retireInstituteCard(id, cardId, req.body as RetireInstituteCardInput, req.user!, extractAuditContext(req));

	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: { retired: true }, message: 'Institute card retired. It no longer works.' });
});

export const reportLost = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { id } = userIdParamSchema.parse(req.params);
	const card = await CardReissueService.reportLost(id, req.body as ReportLostInput, req.user!, extractAuditContext(req));

	// A card code is a credential: the answer is never cached.
	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: card, message: 'Card reissued. The old card no longer works.' });
});

export const generateMissingCodes = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const result = await CardReissueService.generateMissingCodes(req.user!, extractAuditContext(req));

	res.set('Cache-Control', 'no-store');
	res.status(200).json({ status: 'success', data: result.generated, count: result.generated.length, remaining: result.remaining });
});

export const createStudent = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { user, temporaryPassword } = await StudentRegistrationService.createStudentAsStaff(req.body as CreateStudentInput, req.user!, extractAuditContext(req));

	// The password is in this response only: no-store, and the idempotency record keeps a placeholder instead of this body.
	res.set('Cache-Control', 'no-store');
	res.status(201).json({
		status: 'success',
		data: { user, temporaryPassword, mustChangePassword: true },
		message: 'Student registered. Give the temporary password to the student; it is not shown again.',
	});
});

export const createStaff = asyncHandler(async (req: Request, res: Response): Promise<void> => {
	const { user, temporaryPassword } = await StaffAccountService.createStaff(req.body as CreateStaffInput, req.user!, extractAuditContext(req));

	// The password is in this response only: no-store, and the idempotency record keeps a placeholder instead of this body.
	res.set('Cache-Control', 'no-store');
	res.status(201).json({
		status: 'success',
		data: { user, temporaryPassword, mustChangePassword: true },
		message: 'Staff account created. Give the temporary password to the new user; it is not shown again.',
	});
});
