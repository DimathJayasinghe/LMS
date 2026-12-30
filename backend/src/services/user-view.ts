import { Role, type Prisma } from '@prisma/client';
import { isMinorOn } from '@/utils/age';
import { userSelect, type SafeUser } from '@/services/user-select';

/**
 * What the front desk may read of an account (decision D-IDENTITY-8). The owner reads the full `SafeUser`; the desk gets
 * a recognition-and-phone-a-parent view of a student, and only a name and role for staff. The shape is built here, in the
 * service layer, and the database is not asked for the fields the desk must not see (the birth date is read only to
 * work out `isMinor` and is dropped).
 */
export interface DeskUserView {
	id: string;
	indexNumber: number;
	name: string;
	role: Role;
	deletedAt: Date | null;
	createdAt: Date;
	profileImage?: string | null;
	phone?: string | null;
	barcode?: string | null;
	guardianName?: string | null;
	guardianMobile?: string | null;
	/** `null` when no birth date is on file: unknown, not "adult". */
	isMinor?: boolean | null;
	address?: string | null;
	city?: string | null;
}

/**
 * The owner's full record: everything the desk may see (so the owner never sees less than the clerk) plus the identity
 * data only the owner reads. `isMinor` is `null` when no birth date is on file.
 */
export interface OwnerUserView extends SafeUser {
	profileImage: string | null;
	dateOfBirth: Date | null;
	guardianName: string | null;
	guardianMobile: string | null;
	guardianConsentAt: Date | null;
	homeInstituteId: string | null;
	isMinor: boolean | null;
}

/**
 * A row of the owner's list, and the answer to an owner's status, role or barcode change: who the person is and how to reach
 * them, but not the identity data (NIC, birth date, home address, consent time). Those come only from the audited
 * `GET /users/:id`, so a page of the list is never a way around the audit of full-record reads.
 */
export type OwnerListUserView = Pick<SafeUser, 'id' | 'indexNumber' | 'email' | 'name' | 'role' | 'phone' | 'barcode' | 'deletedAt' | 'createdAt'> & {
	profileImage: string | null;
	guardianName: string | null;
	guardianMobile: string | null;
	homeInstituteId: string | null;
	isMinor: boolean | null;
};

export type UserView = SafeUser | OwnerUserView | OwnerListUserView | Omit<SafeUser, 'nic' | 'address' | 'city'> | DeskUserView;

export const ownerUserSelect = {
	...userSelect,
	profileImage: true,
	dateOfBirth: true,
	guardianName: true,
	guardianMobile: true,
	guardianConsentAt: true,
	homeInstituteId: true,
} satisfies Prisma.UserSelect;

export type OwnerRow = SafeUser & Omit<OwnerUserView, keyof SafeUser | 'isMinor'>;

export const toOwnerView = (row: OwnerRow, { minorAgeYears, today }: Pick<DeskViewContext, 'minorAgeYears' | 'today'>): OwnerUserView => ({
	...row,
	isMinor: row.dateOfBirth ? isMinorOn(row.dateOfBirth.toISOString().slice(0, 10), today, minorAgeYears) : null,
});

/** The birth date is read only to work out `isMinor` and is dropped. */
export const ownerListSelect = {
	id: true,
	indexNumber: true,
	email: true,
	name: true,
	role: true,
	phone: true,
	barcode: true,
	deletedAt: true,
	createdAt: true,
	profileImage: true,
	guardianName: true,
	guardianMobile: true,
	dateOfBirth: true,
	homeInstituteId: true,
} satisfies Prisma.UserSelect;

export type OwnerListRow = Pick<OwnerRow, keyof typeof ownerListSelect>;

export const toOwnerListView = (row: OwnerListRow, { minorAgeYears, today }: Pick<DeskViewContext, 'minorAgeYears' | 'today'>): OwnerListUserView => ({
	id: row.id,
	indexNumber: row.indexNumber,
	email: row.email,
	name: row.name,
	role: row.role,
	phone: row.phone,
	barcode: row.barcode,
	deletedAt: row.deletedAt,
	createdAt: row.createdAt,
	profileImage: row.profileImage,
	guardianName: row.guardianName,
	guardianMobile: row.guardianMobile,
	homeInstituteId: row.homeInstituteId,
	isMinor: row.dateOfBirth ? isMinorOn(row.dateOfBirth.toISOString().slice(0, 10), today, minorAgeYears) : null,
});

export const deskUserSelect = (showAddress: boolean) =>
	({
		id: true,
		indexNumber: true,
		name: true,
		role: true,
		profileImage: true,
		phone: true,
		barcode: true,
		guardianName: true,
		guardianMobile: true,
		dateOfBirth: true,
		deletedAt: true,
		createdAt: true,
		...(showAddress ? { address: true, city: true } : {}),
	}) satisfies Prisma.UserSelect;

export type DeskRow = Pick<SafeUser, 'id' | 'indexNumber' | 'name' | 'role' | 'phone' | 'barcode' | 'deletedAt' | 'createdAt'> & {
	profileImage: string | null;
	guardianName: string | null;
	guardianMobile: string | null;
	dateOfBirth: Date | null;
	address?: string | null;
	city?: string | null;
};

export interface DeskViewContext {
	minorAgeYears: number;
	/** The organization's current day, `YYYY-MM-DD`. */
	today: string;
	showAddress: boolean;
}

export const toDeskView = (row: DeskRow, { minorAgeYears, today, showAddress }: DeskViewContext): DeskUserView => {
	const base: DeskUserView = {
		id: row.id,
		indexNumber: row.indexNumber,
		name: row.name,
		role: row.role,
		profileImage: row.profileImage,
		deletedAt: row.deletedAt,
		createdAt: row.createdAt,
	};
	if (row.role !== Role.STUDENT) return base;
	return {
		...base,
		phone: row.phone,
		barcode: row.barcode,
		guardianName: row.guardianName,
		guardianMobile: row.guardianMobile,
		isMinor: row.dateOfBirth ? isMinorOn(row.dateOfBirth.toISOString().slice(0, 10), today, minorAgeYears) : null,
		...(showAddress ? { address: row.address ?? null, city: row.city ?? null } : {}),
	};
};

/** For the answer to a status or barcode change, where only the stored `SafeUser` is at hand: the same rule, with fewer fields. */
export const deskViewOfSafeUser = (user: SafeUser): DeskUserView => {
	const base: DeskUserView = { id: user.id, indexNumber: user.indexNumber, name: user.name, role: user.role, deletedAt: user.deletedAt, createdAt: user.createdAt };
	return user.role === Role.STUDENT ? { ...base, phone: user.phone, barcode: user.barcode } : base;
};

/** For the owner's answer to a change: the stored record without its identity data (the same rule as a list row). */
export const ownerViewOfSafeUser = (user: SafeUser): Omit<SafeUser, 'nic' | 'address' | 'city'> => {
	return {
		id: user.id,
		indexNumber: user.indexNumber,
		email: user.email,
		name: user.name,
		role: user.role,
		phone: user.phone,
		barcode: user.barcode,
		deletedAt: user.deletedAt,
		createdAt: user.createdAt,
	};
};

/** The view an actor of this role may receive for any account but their own. */
export const viewOfSafeUserFor = (actorRole: Role, user: SafeUser): UserView => (actorRole === Role.SUPER_ADMIN ? ownerViewOfSafeUser(user) : deskViewOfSafeUser(user));
