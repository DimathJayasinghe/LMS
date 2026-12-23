import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const db = vi.hoisted(() => ({ user: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() } }));
const settings = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  defaults: { 'identity.minorAgeYears': 18, 'identity.adminCanSeeAddress': false, 'identity.adminCanSearchNic': false, 'identity.auditFullRecordReads': true } as Record<string, unknown>,
}));
vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn().mockResolvedValue({ organizationId: 'org-1', timezone: 'Asia/Colombo' }) }));
vi.mock('@/services/clock.service', () => ({ getNow: vi.fn().mockResolvedValue(new Date('2026-12-22T05:00:00Z')) }));
vi.mock('@/services/settings.service', () => ({
  createSettingsReader: () => async (key: string) => (key in settings.values ? settings.values[key] : settings.defaults[key]),
}));

import { getOwnRecord, getUserById, listUsers } from './user-read.service';
import { getNow } from '@/services/clock.service';
import { userSelect } from './user-select';
import { ownerListSelect, ownerUserSelect } from './user-view';

const actor = (role: Role, userId = 'actor-1') => ({ userId, role, email: 'a@x.test' }) as never;
const query = { page: 1, limit: 20, status: 'active' as const, missingDetails: false };
const studentRow = {
  id: 's1', indexNumber: 12, name: 'Kasun Perera', role: Role.STUDENT, profileImage: null, phone: '0771110001', barcode: 'LMS-DEMO-01',
  guardianName: 'Nimal', guardianMobile: '+94771110009', dateOfBirth: new Date('2012-03-14'), deletedAt: null, createdAt: new Date('2026-09-04T00:00:00Z'),
};
const teacherRow = { ...studentRow, id: 't1', name: 'Physics Teacher', role: Role.TEACHER, dateOfBirth: null, guardianName: null, guardianMobile: null };
const fullRow = { id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun Perera', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo', barcode: 'LMS-DEMO-01', deletedAt: null, createdAt: new Date() };

const ownerRow = { ...fullRow, profileImage: null, dateOfBirth: new Date('2012-03-14'), guardianName: 'Nimal', guardianMobile: '+94771110009', guardianConsentAt: null };
const ownerView = { ...ownerRow, isMinor: true };

const lastFindManyArgs = () => db.user.findMany.mock.calls.at(-1)?.[0] as { where: { OR?: object[] }; select: Record<string, unknown> };
const clauses = () => (lastFindManyArgs().where.OR ?? []) as Array<Record<string, unknown>>;
/** The fields a search matches, ignoring the role scope some clauses carry. */
const searchedFields = () => clauses().flatMap((clause) => Object.keys(clause).filter((key) => key !== 'role'));
const clauseFor = (field: string) => clauses().find((clause) => field in clause);

beforeEach(() => {
  vi.clearAllMocks();
  settings.values = {};
  db.user.findMany.mockResolvedValue([studentRow, teacherRow]);
  db.user.count.mockResolvedValue(2);
});

describe('listUsers for the owner', () => {
  it('returns rows without identity data and may search every field', async () => {
    db.user.findMany.mockResolvedValue([ownerRow]);
    const result = await listUsers({ ...query, search: 'kasun' }, actor(Role.SUPER_ADMIN));
    expect(lastFindManyArgs().select).toBe(ownerListSelect);
    expect(result.data).toEqual([{
      id: ownerRow.id, indexNumber: ownerRow.indexNumber, email: ownerRow.email, name: ownerRow.name, role: ownerRow.role, phone: ownerRow.phone,
      barcode: ownerRow.barcode, deletedAt: ownerRow.deletedAt, createdAt: ownerRow.createdAt, profileImage: null, guardianName: 'Nimal',
      guardianMobile: '+94771110009', isMinor: true,
    }]);
    expect(searchedFields().sort()).toEqual(['barcode', 'email', 'name', 'nic']);
  });

  it('never asks the database for the identity data a list must not carry (only the audited by-id read does)', async () => {
    await listUsers(query, actor(Role.SUPER_ADMIN));
    const select = lastFindManyArgs().select as Record<string, unknown>;
    for (const field of ['nic', 'address', 'city', 'nicFrontUrl', 'nicBackUrl', 'password', 'tokenVersion', 'guardianConsentAt']) expect(select).not.toHaveProperty(field);
  });

  it('adds the phone number when the text looks like one', async () => {
    await listUsers({ ...query, search: '077111' }, actor(Role.SUPER_ADMIN));
    expect(searchedFields().sort()).toEqual(['barcode', 'email', 'indexNumber', 'name', 'nic', 'phone']);
  });

  it('also searches by index number when the text is a number', async () => {
    await listUsers({ ...query, search: '12' }, actor(Role.SUPER_ADMIN));
    expect(searchedFields()).toContain('indexNumber');
  });

  it.each(['99999999999', '1e5', '12.5'])('does not treat %s as an index number, which the column cannot hold', async (search) => {
    await listUsers({ ...query, search }, actor(Role.SUPER_ADMIN));
    expect(searchedFields()).not.toContain('indexNumber');
  });
});

describe('listUsers for the front desk', () => {
  it('asks the database only for the desk fields and returns the desk view', async () => {
    const result = await listUsers(query, actor(Role.ADMIN));
    const select = lastFindManyArgs().select;
    for (const field of ['email', 'nic', 'address', 'city']) expect(select).not.toHaveProperty(field);
    expect(result.count).toBe(2);
    expect(result.data[0]).toMatchObject({ id: 's1', phone: '0771110001', guardianName: 'Nimal', isMinor: true });
    expect(result.data[0]).not.toHaveProperty('dateOfBirth');
    expect(result.data[1]).toEqual(expect.objectContaining({ id: 't1', role: Role.TEACHER }));
    expect(result.data[1]).not.toHaveProperty('phone');
    expect(result.data[1]).not.toHaveProperty('barcode');
  });

  it('searches by name and phone, and by index number for a number, but not by email, card code or NIC', async () => {
    await listUsers({ ...query, search: '077111' }, actor(Role.ADMIN));
    expect(searchedFields().sort()).toEqual(['indexNumber', 'name', 'phone']);
    for (const field of ['email', 'barcode', 'nic']) expect(searchedFields()).not.toContain(field);
  });

  it('finds a student by a phone number typed the way a parent says it, under both stored spellings', async () => {
    await listUsers({ ...query, search: '077 111-0001' }, actor(Role.ADMIN));
    expect(clauseFor('phone')?.phone).toEqual({ in: ['+94771110001', '0771110001'] });
  });

  it('matches part of a number by its digits, and never searches by separators alone', async () => {
    await listUsers({ ...query, search: '0771' }, actor(Role.ADMIN));
    expect(clauseFor('phone')?.phone).toEqual({ contains: '771' });
    await listUsers({ ...query, search: '- - -' }, actor(Role.ADMIN));
    expect(searchedFields()).not.toContain('phone');
  });

  it('matches phone and NIC only on students, so a search cannot rebuild a staff number the view hides', async () => {
    settings.values['identity.adminCanSearchNic'] = true;
    await listUsers({ ...query, search: '0771110001' }, actor(Role.ADMIN));
    expect(clauseFor('phone')).toMatchObject({ role: Role.STUDENT });
    await listUsers({ ...query, search: '123456789V' }, actor(Role.ADMIN));
    expect(clauseFor('nic')).toMatchObject({ role: Role.STUDENT });
    expect(clauseFor('name')).not.toHaveProperty('role');
  });

  it('lets the owner match phone and NIC on any account', async () => {
    await listUsers({ ...query, search: '0771110001' }, actor(Role.SUPER_ADMIN));
    expect(clauseFor('phone')).not.toHaveProperty('role');
    await listUsers({ ...query, search: '123456789V' }, actor(Role.SUPER_ADMIN));
    expect(clauseFor('nic')).not.toHaveProperty('role');
  });

  it('searches by NIC only when the owner allowed it', async () => {
    await listUsers({ ...query, search: '123456789V' }, actor(Role.ADMIN));
    expect(searchedFields()).not.toContain('nic');
    settings.values['identity.adminCanSearchNic'] = true;
    await listUsers({ ...query, search: '123456789V' }, actor(Role.ADMIN));
    expect(searchedFields()).toContain('nic');
  });

  it('shows the home address of students only when the owner allowed it', async () => {
    settings.values['identity.adminCanSeeAddress'] = true;
    db.user.findMany.mockResolvedValue([{ ...studentRow, address: '12 Main St', city: 'Colombo' }, { ...teacherRow, address: 'x', city: 'y' }]);
    const result = await listUsers(query, actor(Role.ADMIN));
    expect(lastFindManyArgs().select).toMatchObject({ address: true, city: true });
    expect(result.data[0]).toMatchObject({ address: '12 Main St', city: 'Colombo' });
    expect(result.data[1]).not.toHaveProperty('address');
  });

  it('keeps the role, status and paging filters', async () => {
    await listUsers({ ...query, page: 2, limit: 5, role: Role.STUDENT, status: 'inactive' }, actor(Role.ADMIN));
    const args = db.user.findMany.mock.calls.at(-1)?.[0] as { where: object; skip: number; take: number };
    expect(args).toMatchObject({ skip: 5, take: 5, where: { role: Role.STUDENT, deletedAt: { not: null } } });
  });
});

describe('the desk view is built for the organization, not for the server', () => {
  const turning18 = { ...studentRow, dateOfBirth: new Date('2008-12-23') };

  it('uses the Colombo day: a student turning 18 on the 23rd is an adult at 00:30 on the 23rd in Colombo, still the 22nd in UTC', async () => {
    vi.mocked(getNow).mockResolvedValueOnce(new Date('2026-12-22T19:00:00Z'));
    db.user.findMany.mockResolvedValue([turning18]);
    expect((await listUsers(query, actor(Role.ADMIN))).data[0]).toMatchObject({ isMinor: false });
  });

  it('is still a minor the evening before', async () => {
    vi.mocked(getNow).mockResolvedValueOnce(new Date('2026-12-22T17:00:00Z'));
    db.user.findMany.mockResolvedValue([turning18]);
    expect((await listUsers(query, actor(Role.ADMIN))).data[0]).toMatchObject({ isMinor: true });
  });

  it('takes the adult age from the organization setting', async () => {
    settings.values['identity.minorAgeYears'] = 21;
    db.user.findMany.mockResolvedValue([{ ...studentRow, dateOfBirth: new Date('2008-12-22') }]);
    expect((await listUsers(query, actor(Role.ADMIN))).data[0]).toMatchObject({ isMinor: true });
  });

  it('reads the clock through the organization clock, so the settable test clock applies', async () => {
    await listUsers(query, actor(Role.ADMIN));
    expect(vi.mocked(getNow)).toHaveBeenCalledWith('org-1');
  });
});

describe('the missing-details list the front desk works from', () => {
  const missing = { AND: [{ role: Role.STUDENT, OR: [{ dateOfBirth: null }, { phone: null, guardianMobile: null }] }] };

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('limits %s to students with no birth date or no way to reach the family, from the stored data', async (role) => {
    await listUsers({ ...query, missingDetails: true }, actor(role));
    expect(lastFindManyArgs().where).toMatchObject(missing);
  });

  it('adds nothing when the filter is off', async () => {
    await listUsers({ ...query, missingDetails: false }, actor(Role.ADMIN));
    expect(lastFindManyArgs().where).not.toHaveProperty('AND');
  });

  it('combines with a search without replacing its clauses', async () => {
    await listUsers({ ...query, missingDetails: true, search: 'kasun' }, actor(Role.ADMIN));
    expect(lastFindManyArgs().where).toMatchObject(missing);
    expect(searchedFields()).toContain('name');
  });

  it('still shapes the rows for the caller: the desk gets no birth date back although the filter reads it', async () => {
    db.user.findMany.mockResolvedValue([studentRow]);
    const { data } = await listUsers({ ...query, missingDetails: true }, actor(Role.ADMIN));
    expect(data[0]).not.toHaveProperty('dateOfBirth');
  });
});

describe('who may list users at all', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s before reading anything', async (role) => {
    await expect(listUsers(query, actor(role))).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

describe('getUserById', () => {
  it('gives the owner the full record and says it should be audited', async () => {
    db.user.findUnique.mockResolvedValue(ownerRow);
    const result = await getUserById('s1', actor(Role.SUPER_ADMIN));
    expect(result).toEqual({ user: ownerView, fullRecordRead: true });
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { id: 's1' }, select: ownerUserSelect });
  });

  it('does not ask for an audit row when the owner switched auditing off', async () => {
    settings.values['identity.auditFullRecordReads'] = false;
    db.user.findUnique.mockResolvedValue(ownerRow);
    expect((await getUserById('s1', actor(Role.SUPER_ADMIN))).fullRecordRead).toBe(false);
  });

  it('gives the front desk the desk view and never an audit flag', async () => {
    db.user.findUnique.mockResolvedValue(studentRow);
    const result = await getUserById('s1', actor(Role.ADMIN));
    const select = (db.user.findUnique.mock.calls.at(-1)?.[0] as { select: object }).select;
    for (const field of ['email', 'nic', 'address']) expect(select).not.toHaveProperty(field);
    expect(result.fullRecordRead).toBe(false);
    expect(result.user).toMatchObject({ id: 's1', isMinor: true, guardianMobile: '+94771110009' });
    expect(result.user).not.toHaveProperty('dateOfBirth');
  });

  it('shows the front desk a staff account as a name and role only', async () => {
    db.user.findUnique.mockResolvedValue(teacherRow);
    const { user } = await getUserById('t1', actor(Role.ADMIN));
    expect(user).not.toHaveProperty('phone');
    expect(user).toMatchObject({ role: Role.TEACHER, name: 'Physics Teacher' });
  });

  it.each([Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('lets a %s read their own record in full, with no audit row', async (role) => {
    db.user.findUnique.mockResolvedValue(fullRow);
    const result = await getUserById('me', actor(role, 'me'));
    expect(result).toEqual({ user: fullRow, fullRecordRead: false });
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { id: 'me' }, select: userSelect });
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s reading another account, before touching the database', async (role) => {
    await expect(getUserById('s1', actor(role))).rejects.toMatchObject({ statusCode: 403 });
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it.each([Role.SUPER_ADMIN, Role.ADMIN])('answers 404 for a missing account (%s)', async (role) => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(getUserById('nope', actor(role))).rejects.toMatchObject({ statusCode: 404, code: 'USER_NOT_FOUND' });
  });
});

describe('the owner reads at least what the desk reads', () => {
  it('gives the owner every key the desk view of the same student carries', async () => {
    db.user.findUnique.mockResolvedValue(studentRow);
    const desk = (await getUserById('s1', actor(Role.ADMIN))).user;
    db.user.findUnique.mockResolvedValue({ ...ownerRow, ...studentRow });
    const owner = (await getUserById('s1', actor(Role.SUPER_ADMIN))).user;
    for (const key of Object.keys(desk)) expect(owner).toHaveProperty(key);
    expect(owner).toMatchObject({ guardianName: 'Nimal', guardianMobile: '+94771110009', isMinor: true });
  });

  it('fails on a missing organization before reading any account', async () => {
    const { organizationClockForUser } = await import('@/services/organization-clock.service');
    vi.mocked(organizationClockForUser).mockRejectedValueOnce(new Error('ORGANIZATION_NOT_FOUND'));
    await expect(getUserById('s1', actor(Role.SUPER_ADMIN))).rejects.toThrow('ORGANIZATION_NOT_FOUND');
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });
});

describe('getOwnRecord', () => {
  it('returns the caller\'s full record and 404s a missing one', async () => {
    db.user.findUnique.mockResolvedValueOnce(fullRow);
    expect(await getOwnRecord('me')).toEqual(fullRow);
    db.user.findUnique.mockResolvedValueOnce(null);
    await expect(getOwnRecord('me')).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });
});
