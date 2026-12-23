import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { colomboDayOf } from '@/utils/org-time';
import { phoneSearchMatch } from '@/utils/phone-search';
import { getNow } from '@/services/clock.service';
import { organizationClockForUser } from '@/services/organization-clock.service';
import { createSettingsReader } from '@/services/settings.service';
import { userSelect, type SafeUser } from '@/services/user-select';
import { deskUserSelect, ownerListSelect, ownerUserSelect, toDeskView, toOwnerListView, toOwnerView, type DeskViewContext, type UserView } from '@/services/user-view';
import type { ListUsersQuery } from '@/schemas/user.schema';
import type { AuthenticatedUser } from '@/types/auth.types';

/**
 * Reading user accounts, shaped by who is asking (decision D-IDENTITY-8). The owner opens the full record (audited) and lists
 * rows without identity data (NIC, birth date, address), so a page of the list is never a way around that audit. The front desk
 * reads the recognition-and-phone-a-parent view from `user-view.ts`. Anyone may read their own record. Nobody else lists or
 * opens accounts. The shape is decided here, so the API is the boundary and the UI hides nothing.
 */
interface PaginatedResult<T> {
	data: T[];
	count: number;
}

const userNotFound = (): AppError => new AppError('USER_NOT_FOUND', 404, 'User not found.');
const forbidden = (): AppError => new AppError('FORBIDDEN', 403, 'Only the front desk and the owner can read other accounts.');
const mayReadOthers = (role: Role): boolean => role === Role.SUPER_ADMIN || role === Role.ADMIN;

/** An index number is an `Int` column: only up to nine digits can be one. */
const INDEX_NUMBER = /^\d{1,9}$/;

interface SearchRights {
	owner: boolean;
	/** NIC search: the owner always, the desk only when the owner allowed it. */
	nic: boolean;
}

/**
 * What a search may match. The desk matches name and index number on any account (those it sees), but phone and NIC only on
 * students: a search that matched a field the view hides would let it be rebuilt one digit at a time.
 */
const buildSearchFilter = (search: string, { owner, nic }: SearchRights): Prisma.UserWhereInput => {
	const phone = phoneSearchMatch(search);
	const scope: Prisma.UserWhereInput = owner ? {} : { role: Role.STUDENT };
	return {
		OR: [
			{ name: { contains: search, mode: 'insensitive' } },
			...(owner ? [{ email: { contains: search, mode: 'insensitive' as const } }, { barcode: { contains: search, mode: 'insensitive' as const } }] : []),
			...(nic ? [{ ...scope, nic: { contains: search, mode: 'insensitive' as const } }] : []),
			...(phone ? [{ ...scope, phone }] : []),
			...(INDEX_NUMBER.test(search) ? [{ indexNumber: Number(search) }] : []),
		],
	};
};

const buildStatusFilter = (status: ListUsersQuery['status']): Prisma.UserWhereInput =>
	status === 'all' ? {} : status === 'active' ? { deletedAt: null } : { deletedAt: { not: null } };

type ReadContext = DeskViewContext & {
	canSearchNic: boolean;
	auditFullRecordReads: () => Promise<boolean>;
};

/** Who is asking, resolved before any account is read: their organization's settings and current day. */
const readContext = async (actor: AuthenticatedUser): Promise<ReadContext> => {
	const { organizationId, timezone } = await organizationClockForUser(actor.userId);
	const setting = createSettingsReader(organizationId);
	const [minorAgeYears, showAddress, canSearchNic, now] = await Promise.all([
		setting('identity.minorAgeYears'),
		setting('identity.adminCanSeeAddress'),
		setting('identity.adminCanSearchNic'),
		getNow(organizationId),
	]);
	return { minorAgeYears, showAddress, canSearchNic, today: colomboDayOf(now, timezone), auditFullRecordReads: () => setting('identity.auditFullRecordReads') };
};

export const listUsers = async (query: ListUsersQuery, actor: AuthenticatedUser): Promise<PaginatedResult<UserView>> => {
	if (!mayReadOthers(actor.role)) throw forbidden();
	const { page, limit, role, status, search, missingDetails } = query;
	const owner = actor.role === Role.SUPER_ADMIN;
	const context = await readContext(actor);

	const where: Prisma.UserWhereInput = {
		...(role ? { role } : {}),
		...buildStatusFilter(status),
		...(search ? buildSearchFilter(search, { owner, nic: owner || context.canSearchNic }) : {}),
		...(missingDetails ? { AND: [{ role: Role.STUDENT, OR: [{ dateOfBirth: null }, { phone: null, guardianMobile: null }] }] } : {}),
	};
	const paging = { orderBy: { createdAt: 'desc' as const }, skip: (page - 1) * limit, take: limit };

	if (owner) {
		const [rows, count] = await Promise.all([prisma.user.findMany({ where, select: ownerListSelect, ...paging }), prisma.user.count({ where })]);
		return { data: rows.map((row) => toOwnerListView(row, context)), count };
	}
	const [rows, count] = await Promise.all([prisma.user.findMany({ where, select: deskUserSelect(context.showAddress), ...paging }), prisma.user.count({ where })]);
	return { data: rows.map((row) => toDeskView(row, context)), count };
};

/**
 * One account for `actor`. `fullRecordRead` is true when the owner opened somebody else's complete record while
 * `identity.auditFullRecordReads` is on: the caller writes the audit row (it has the request context).
 */
export const getUserById = async (id: string, actor: AuthenticatedUser): Promise<{ user: UserView; fullRecordRead: boolean }> => {
	if (id === actor.userId) return { user: await getOwnRecord(id), fullRecordRead: false };
	if (!mayReadOthers(actor.role)) throw forbidden();

	// The organization and settings come first, so a missing organization fails before any account is read.
	const context = await readContext(actor);

	if (actor.role === Role.SUPER_ADMIN) {
		const row = await prisma.user.findUnique({ where: { id }, select: ownerUserSelect });
		if (!row) throw userNotFound();
		return { user: toOwnerView(row, context), fullRecordRead: await context.auditFullRecordReads() };
	}

	const row = await prisma.user.findUnique({ where: { id }, select: deskUserSelect(context.showAddress) });
	if (!row) throw userNotFound();
	return { user: toDeskView(row, context), fullRecordRead: false };
};

/** A person's own account, in full. */
export const getOwnRecord = async (userId: string): Promise<SafeUser> => {
	const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
	if (!user) throw userNotFound();
	return user;
};
