import { describe, expect, it } from 'vitest';
import { Role } from '@prisma/client';
import { deskUserSelect, deskViewOfSafeUser, ownerListSelect, ownerUserSelect, ownerViewOfSafeUser, toDeskView, toOwnerListView, toOwnerView, viewOfSafeUserFor, type DeskRow, type OwnerRow } from './user-view';
import type { SafeUser } from './user-select';

/** Every field a front-desk read must never carry, whoever the target is. */
const HIDDEN_FROM_DESK = ['email', 'nic', 'dateOfBirth', 'nicFrontUrl', 'nicBackUrl', 'password', 'tokenVersion', 'guardianConsentAt'];
const CTX = { minorAgeYears: 18, today: '2026-12-22', showAddress: false };

const student: DeskRow = {
  id: 's1', indexNumber: 12, name: 'Kasun Perera', role: Role.STUDENT, profileImage: 'https://cdn.test/k.png',
  phone: '0771110001', barcode: 'LMS-DEMO-01', guardianName: 'Nimal Perera', guardianMobile: '+94771110009',
  dateOfBirth: new Date('2012-03-14'), address: '12 Main St', city: 'Colombo',
  deletedAt: null, createdAt: new Date('2026-09-04T00:00:00Z'),
};
const teacher: DeskRow = { ...student, id: 't1', name: 'Physics Teacher', role: Role.TEACHER, dateOfBirth: null, guardianName: null, guardianMobile: null };

describe('toDeskView for a student', () => {
  it('shows what the desk needs to recognise a child and phone a parent', () => {
    expect(toDeskView(student, CTX)).toEqual({
      id: 's1', indexNumber: 12, name: 'Kasun Perera', role: Role.STUDENT, profileImage: 'https://cdn.test/k.png',
      phone: '0771110001', barcode: 'LMS-DEMO-01', guardianName: 'Nimal Perera', guardianMobile: '+94771110009',
      isMinor: true, deletedAt: null, createdAt: student.createdAt,
    });
  });

  it.each(HIDDEN_FROM_DESK)('never carries %s', (field) => {
    expect(Object.keys(toDeskView({ ...student, email: 'x@y.test', nic: '123456789V', nicFrontUrl: 'k', password: 'h' } as DeskRow, CTX))).not.toContain(field);
  });

  it('hides the home address unless the owner switched that on', () => {
    expect(toDeskView(student, CTX)).not.toHaveProperty('address');
    expect(toDeskView(student, CTX)).not.toHaveProperty('city');
    expect(toDeskView(student, { ...CTX, showAddress: true })).toMatchObject({ address: '12 Main St', city: 'Colombo' });
  });

  it.each([
    ['a child', '2012-03-14', true],
    ['someone who turns 18 today', '2008-12-22', false],
    ['someone one day short of 18', '2008-12-23', true],
    ['an adult', '1990-01-01', false],
  ])('flags %s as a minor correctly', (_label, dob, expected) => {
    expect(toDeskView({ ...student, dateOfBirth: new Date(dob) }, CTX).isMinor).toBe(expected);
  });

  it('says "unknown", not "adult", when there is no birth date', () => {
    expect(toDeskView({ ...student, dateOfBirth: null }, CTX).isMinor).toBeNull();
  });

  it('uses the organization\'s adult age', () => {
    expect(toDeskView({ ...student, dateOfBirth: new Date('2008-12-22') }, { ...CTX, minorAgeYears: 21 }).isMinor).toBe(true);
  });
});

describe('toDeskView for a staff account', () => {
  it.each([Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.MARKER])('shows a %s only as a name, role and index', (role) => {
    expect(toDeskView({ ...teacher, role }, CTX)).toEqual({
      id: 't1', indexNumber: 12, name: 'Physics Teacher', role, profileImage: 'https://cdn.test/k.png', deletedAt: null, createdAt: teacher.createdAt,
    });
  });

  it('keeps contact details and the card code off a staff row, even with the address switch on', () => {
    const view = toDeskView(teacher, { ...CTX, showAddress: true });
    for (const field of ['phone', 'barcode', 'guardianName', 'guardianMobile', 'isMinor', 'address', 'city']) expect(view).not.toHaveProperty(field);
  });
});

describe('deskUserSelect', () => {
  it('never asks the database for the fields the desk may not see', () => {
    const select = deskUserSelect(false) as Record<string, unknown>;
    for (const field of ['email', 'nic', 'address', 'city', 'nicFrontUrl', 'nicBackUrl', 'password', 'tokenVersion', 'guardianConsentAt']) expect(select).not.toHaveProperty(field);
    expect(select).toMatchObject({ id: true, name: true, indexNumber: true, role: true, phone: true, barcode: true, dateOfBirth: true });
  });

  it('adds the address only when it may be shown', () => {
    expect(deskUserSelect(true)).toMatchObject({ address: true, city: true });
  });
});

describe('deskViewOfSafeUser (the answer to a status or barcode change)', () => {
  const safe: SafeUser = {
    id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun Perera', role: Role.STUDENT, phone: '0771110001', nic: '123456789V',
    address: '12 Main St', city: 'Colombo', barcode: 'LMS-DEMO-01', deletedAt: null, createdAt: new Date('2026-09-04T00:00:00Z'),
  };

  it('keeps only what the desk may see of a student', () => {
    expect(deskViewOfSafeUser(safe)).toEqual({
      id: 's1', indexNumber: 12, name: 'Kasun Perera', role: Role.STUDENT, phone: '0771110001', barcode: 'LMS-DEMO-01', deletedAt: null, createdAt: safe.createdAt,
    });
  });

  it('shows a staff account as a name and role only', () => {
    expect(deskViewOfSafeUser({ ...safe, role: Role.TEACHER })).toEqual({
      id: 's1', indexNumber: 12, name: 'Kasun Perera', role: Role.TEACHER, deletedAt: null, createdAt: safe.createdAt,
    });
  });

  it.each(['email', 'nic', 'address', 'city'])('drops %s', (field) => {
    expect(Object.keys(deskViewOfSafeUser(safe))).not.toContain(field);
  });
});

describe('the owner view', () => {
  it('asks for every field the desk can be given, so the owner never reads less than the clerk', () => {
    for (const field of Object.keys(deskUserSelect(true))) expect(ownerUserSelect).toHaveProperty(field);
  });

  it('adds the minor flag, null when there is no birth date', () => {
    const row = {
      id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo',
      barcode: 'B', deletedAt: null, createdAt: new Date(), profileImage: null, dateOfBirth: new Date('2012-03-14'), guardianName: 'Nimal', guardianMobile: '+94771110009', guardianConsentAt: null,
    } as OwnerRow;
    expect(toOwnerView(row, CTX)).toMatchObject({ email: 'k@x.test', nic: '123456789V', guardianName: 'Nimal', isMinor: true });
    expect(toOwnerView({ ...row, dateOfBirth: null }, CTX).isMinor).toBeNull();
  });
});

describe('role by field matrix for a student account', () => {
  const full = {
    id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo',
    barcode: 'B-1', deletedAt: null, createdAt: new Date(), profileImage: 'p.png', dateOfBirth: new Date('2012-03-14'), guardianName: 'Nimal',
    guardianMobile: '+94771110009', guardianConsentAt: new Date(),
  } as OwnerRow;
  const owner = toOwnerView(full, CTX) as unknown as Record<string, unknown>;
  const desk = toDeskView(full as unknown as DeskRow, CTX) as unknown as Record<string, unknown>;
  const deskWithAddress = toDeskView(full as unknown as DeskRow, { ...CTX, showAddress: true }) as unknown as Record<string, unknown>;

  // field: [owner sees, desk sees, desk sees with the address switch on]
  it.each([
    ['name', true, true, true],
    ['indexNumber', true, true, true],
    ['profileImage', true, true, true],
    ['phone', true, true, true],
    ['guardianName', true, true, true],
    ['guardianMobile', true, true, true],
    ['isMinor', true, true, true],
    ['barcode', true, true, true],
    ['email', true, false, false],
    ['nic', true, false, false],
    ['dateOfBirth', true, false, false],
    ['guardianConsentAt', true, false, false],
    ['address', true, false, true],
    ['city', true, false, true],
  ])('%s: owner %s, desk %s, desk with the address switch %s', (field, ownerSees, deskSees, deskSeesWithSwitch) => {
    expect(field in owner).toBe(ownerSees);
    expect(field in desk).toBe(deskSees);
    expect(field in deskWithAddress).toBe(deskSeesWithSwitch);
  });
});

describe('the owner list row and the owner answer to a change carry no identity data', () => {
  const IDENTITY = ['nic', 'address', 'city', 'guardianConsentAt', 'dateOfBirth', 'nicFrontUrl', 'nicBackUrl', 'password', 'tokenVersion'];
  const row = {
    id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo',
    barcode: 'B-1', deletedAt: null, createdAt: new Date(), profileImage: 'p.png', dateOfBirth: new Date('2012-03-14'), guardianName: 'Nimal',
    guardianMobile: '+94771110009', guardianConsentAt: new Date(),
  } as OwnerRow;

  it('lists who the person is and how to reach them, with the minor flag', () => {
    expect(toOwnerListView(row, CTX)).toEqual({
      id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', barcode: 'B-1', deletedAt: null, createdAt: row.createdAt,
      profileImage: 'p.png', guardianName: 'Nimal', guardianMobile: '+94771110009', isMinor: true,
    });
  });

  it.each(IDENTITY)('never carries %s in a list row, even if a row object holds it', (field) => {
    expect(Object.keys(toOwnerListView(row, CTX))).not.toContain(field);
  });

  it('asks the database for the birth date only to work out the minor flag, and for no other identity data', () => {
    for (const field of IDENTITY.filter((name) => name !== 'dateOfBirth')) expect(ownerListSelect).not.toHaveProperty(field);
  });

  it('is a subset of what the audited by-id read returns', () => {
    for (const field of Object.keys(ownerListSelect)) expect(ownerUserSelect).toHaveProperty(field);
  });

  it('applies the same rule to the owner answer to a status, role or barcode change', () => {
    const stored = { id: 's1', indexNumber: 12, email: 'k@x.test', name: 'Kasun', role: Role.STUDENT, phone: '0771110001', nic: '123456789V', address: '12 Main St', city: 'Colombo', barcode: 'B-1', deletedAt: null, createdAt: row.createdAt };
    for (const answer of [ownerViewOfSafeUser(stored), viewOfSafeUserFor(Role.SUPER_ADMIN, stored)]) {
      expect(answer).toMatchObject({ email: 'k@x.test', phone: '0771110001', barcode: 'B-1' });
      for (const field of ['nic', 'address', 'city']) expect(answer).not.toHaveProperty(field);
    }
  });
});

describe('home branch', () => {
  it('is read for the owner list and full record, never for the desk', () => {
    expect(ownerListSelect.homeInstituteId).toBe(true);
    expect(ownerUserSelect.homeInstituteId).toBe(true);
    expect(deskUserSelect(true)).not.toHaveProperty('homeInstituteId');
  });
});
