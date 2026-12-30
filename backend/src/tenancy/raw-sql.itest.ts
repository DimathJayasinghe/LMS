import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { prisma, unscopedPrisma } from '@/config/database';
import { redis } from '@/config/redis';
import { assertParentOpen } from '@/services/archive-guard.service';
import { retireScanCode } from '@/services/card-reissue.service';
import { getFinancialReport } from '@/services/payment.service';
import { assertScanCodeFree, resolveStudentByCode } from '@/services/scan-code.service';
import { assignBarcode } from '@/services/user.service';
import { lockActiveFlag } from '@/utils/row-lock';
import { runAsOrganization } from '@/utils/tenant-context';
import { actorOf, seedOrganization, type World } from './world';

// Raw SQL is not seen by the scoped client, so each statement is proven here with data in two organizations.
let a: World;
let b: World;
const asA = <T>(fn: () => T | PromiseLike<T>) => runAsOrganization(a.organizationId, fn);
const asB = <T>(fn: () => T | PromiseLike<T>) => runAsOrganization(b.organizationId, fn);

beforeAll(async () => {
  a = await seedOrganization('ra');
  b = await seedOrganization('rb');
});
afterAll(async () => {
  await unscopedPrisma.$disconnect();
  redis.disconnect();
});

describe('row locks', () => {
  it.each(['course', 'subject', 'institute'] as const)('do not see another organization %s', async (parent) => {
    const lock = () => prisma.$transaction((tx) => lockActiveFlag(tx, parent, a[parent].id, 'SHARE'));
    await expect(asA(lock)).resolves.toBe(true);
    await expect(asB(lock)).resolves.toBeNull();
  });

  it.each([['subject', 'SUBJECT_NOT_FOUND'], ['institute', 'INSTITUTE_NOT_FOUND']] as const)('refuse to write under another organization %s', async (parent, code) => {
    const open = () => prisma.$transaction((tx) => assertParentOpen(tx, parent, a[parent].id));
    await expect(asA(open)).resolves.toBeUndefined();
    await expect(asB(open)).rejects.toMatchObject({ code, statusCode: 404 });
  });
});

describe('scan codes', () => {
  it.each(['userCode', 'cardCode'] as const)('another organization %s is not found', async (which) => {
    await expect(asA(() => resolveStudentByCode(a[which]))).resolves.toMatchObject({ student: { id: a.student.id } });
    await expect(asB(() => resolveStudentByCode(a[which]))).rejects.toMatchObject({ code: 'BARCODE_NOT_FOUND' });
  });

  it.each(['userCode', 'cardCode'] as const)('another organization %s does not make a code taken', async (which) => {
    const free = () => prisma.$transaction((tx) => assertScanCodeFree(tx, a[which], {}));
    await expect(asA(free)).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE' });
    await expect(asB(free)).resolves.toBeUndefined();
  });
});

// A card row carrying another organization is corrupt data; it shows that these two statements filter by organization.
describe('statements keyed by a user', () => {
  const plant = (barcode: string) => unscopedPrisma.studentBarcode.create({ data: { userId: a.student.id, instituteId: b.institute.id, barcode, organizationId: b.organizationId } });
  const planted = (id: string) => unscopedPrisma.studentBarcode.findUnique({ where: { id } });

  it('retiring a code deletes only this organization card', async () => {
    const other = await plant(a.userCode);
    try {
      await asA(() => prisma.$transaction((tx) => retireScanCode(tx, a.student, 'REASSIGNED')));
      await expect(planted(other.id)).resolves.not.toBeNull();
    } finally {
      await unscopedPrisma.studentBarcode.deleteMany({ where: { id: other.id } });
    }
  });

  it('assigning a code ignores another organization card', async () => {
    const code = `NEW-${a.tag}`.toUpperCase();
    const other = await plant(code);
    try {
      await expect(asA(() => assignBarcode(a.student.id, { barcode: code }, 'SUPER_ADMIN'))).resolves.toMatchObject({ user: { id: a.student.id } });
    } finally {
      await unscopedPrisma.studentBarcode.deleteMany({ where: { id: other.id } });
    }
  });
});

describe('financial report', () => {
  it('lists only the organization own classes and teachers', async () => {
    const own = await asA(() => getFinancialReport(a.month, {}, actorOf(a.owner)));
    expect(JSON.stringify(own)).toContain(a.course.id);
    const other = await asB(() => getFinancialReport(a.month, {}, actorOf(b.owner)));
    expect(JSON.stringify(other)).not.toContain(a.course.id);
    expect(JSON.stringify(other)).not.toContain(a.teacher.id);
  });
});
