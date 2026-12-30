import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  tx: {
    user: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
    refreshToken: { deleteMany: vi.fn() },
    retiredBarcode: { upsert: vi.fn() },
    auditLog: { create: vi.fn() },
    $executeRaw: vi.fn(),
  },
  lock: vi.fn(),
  generate: vi.fn(),
  length: { value: 10 },
}));
vi.mock('@/config/database', () => ({ prisma: { $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(m.tx) } }));
vi.mock('@/utils/advisory-lock', () => ({ withAdvisoryLock: m.lock }));
vi.mock('@/services/scan-code.service', () => ({ generateFreeScanCode: m.generate }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn().mockResolvedValue({ organizationId: 'org-1', timezone: 'Asia/Colombo' }) }));
vi.mock('@/services/settings.service', () => ({ createSettingsReader: () => async () => m.length.value }));

import { generateMissingCodes, reportLost, retireScanCode, revokeSessions } from './card-reissue.service';

const desk = { userId: 'desk-1', role: Role.ADMIN };
const owner = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const context = { actorId: 'desk-1', actorRole: Role.ADMIN, ip: '127.0.0.1' };
const student = { id: 's1', role: Role.STUDENT, deletedAt: null, barcode: 'OLD0CODE12', organizationId: 'org-1', name: 'Kasun', indexNumber: 12 };
const input = { reason: 'LOST_CARD' as const, identityCheck: 'IN_PERSON_CARD' as const };

beforeEach(() => {
  vi.clearAllMocks();
  m.length.value = 10;
  m.tx.user.findUnique.mockResolvedValue(student);
  m.tx.user.update.mockResolvedValue({ id: 's1', name: 'Kasun', indexNumber: 12, barcode: '7Q2M9XK4TD' });
  m.generate.mockResolvedValue('7Q2M9XK4TD');
  m.lock.mockResolvedValue(undefined);
});

describe('reportLost', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s before reading anything', async (role) => {
    await expect(reportLost('s1', input, { userId: 'x', role } as never, context)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.tx.user.findUnique).not.toHaveBeenCalled();
  });

  it.each([desk, owner])('reissues for a student on behalf of %j: new code, old code retired, sessions ended, one audit row', async (actor) => {
    const result = await reportLost('s1', input, actor, context);

    expect(result).toEqual({ user: { id: 's1', name: 'Kasun', indexNumber: 12 }, barcode: '7Q2M9XK4TD' });
    expect(m.generate).toHaveBeenCalledWith(m.tx, 10);
    expect(m.tx.retiredBarcode.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ barcode: 'OLD0CODE12', reason: 'LOST_CARD', userId: 's1', organizationId: 'org-1' }),
      update: {},
    }));
    expect(m.tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's1' }, data: { barcode: '7Q2M9XK4TD', tokenVersion: { increment: 1 } },
    }));
    expect(m.tx.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 's1' } });
    expect(m.tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('records who asked and how identity was checked, but never a card code', async () => {
    await reportLost('s1', { reason: 'STOLEN', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    const data = m.tx.auditLog.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ action: 'CARD_REPORTED_LOST', targetType: 'User', targetId: 's1', actorId: 'desk-1', organizationId: 'org-1' });
    expect(data.metadata).toEqual({ reason: 'STOLEN', identityCheck: 'GUARDIAN_PHONE', hadCode: true });
    expect(JSON.stringify(data)).not.toContain('OLD0CODE12');
    expect(JSON.stringify(data)).not.toContain('7Q2M9XK4TD');
  });

  it('serializes concurrent reissues of one student and takes the lock before reading the row', async () => {
    m.lock.mockImplementation(async () => { expect(m.tx.user.findUnique).not.toHaveBeenCalled(); });
    await reportLost('s1', input, desk, context);
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'card-reissue', '00000000-0000-4000-8000-000000000001', 's1');
  });

  it('gives a student with no code a first one without retiring anything', async () => {
    m.tx.user.findUnique.mockResolvedValue({ ...student, barcode: null });
    await reportLost('s1', input, desk, context);
    expect(m.tx.retiredBarcode.upsert).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create.mock.calls[0]![0].data.metadata).toMatchObject({ hadCode: false });
  });

  it.each([
    ['an unknown account', null, 'USER_NOT_FOUND', 404],
    ['a staff account', { ...student, role: Role.TEACHER }, 'FORBIDDEN', 403],
    ['a deactivated student', { ...student, deletedAt: new Date() }, 'ACCOUNT_DEACTIVATED', 409],
  ])('refuses %s and changes nothing', async (_label, row, code, status) => {
    m.tx.user.findUnique.mockResolvedValue(row);
    await expect(reportLost('s1', input, desk, context)).rejects.toMatchObject({ code, statusCode: status });
    expect(m.generate).not.toHaveBeenCalled();
    expect(m.tx.user.update).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('uses the owner-set code length', async () => {
    m.length.value = 12;
    await reportLost('s1', input, desk, context);
    expect(m.generate).toHaveBeenCalledWith(m.tx, 12);
  });

  it('writes nothing when no free code could be drawn', async () => {
    m.generate.mockRejectedValue(Object.assign(new Error('x'), { code: 'CODE_GENERATION_FAILED' }));
    await expect(reportLost('s1', input, desk, context)).rejects.toMatchObject({ code: 'CODE_GENERATION_FAILED' });
    expect(m.tx.retiredBarcode.upsert).not.toHaveBeenCalled();
    expect(m.tx.user.update).not.toHaveBeenCalled();
  });
});

describe('retireScanCode and revokeSessions', () => {
  it('stores the code upper-cased so every spelling of it is caught, once, even if it is retired twice', async () => {
    await retireScanCode(m.tx as never, { id: 's1', barcode: 'abc12def34', organizationId: null }, 'REASSIGNED');
    expect(m.tx.retiredBarcode.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId_barcode: { organizationId: '00000000-0000-4000-8000-000000000001', barcode: 'ABC12DEF34' } },
      create: expect.objectContaining({ barcode: 'ABC12DEF34', organizationId: '00000000-0000-4000-8000-000000000001' }),
      update: {},
    }));
  });

  it('also removes this student\'s own institute card carrying the same value, so the retired code cannot stay alive through it', async () => {
    await retireScanCode(m.tx as never, { id: 's1', barcode: 'abc12def34', organizationId: 'org-1' }, 'LOST_CARD');
    expect(m.tx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = m.tx.$executeRaw.mock.calls[0]!;
    expect((strings as string[]).join('?')).toMatch(/DELETE FROM "StudentBarcode" WHERE "organizationId" = \? AND "userId" = \? AND upper\("barcode"\) = \?/);
    expect(values).toEqual(['org-1', 's1', 'ABC12DEF34']);
  });

  it('does nothing for an account with no code', async () => {
    await retireScanCode(m.tx as never, { id: 's1', barcode: null, organizationId: 'org-1' }, 'REASSIGNED');
    expect(m.tx.retiredBarcode.upsert).not.toHaveBeenCalled();
  });

  it('ends every session: the access token stops working and the refresh tokens are deleted', async () => {
    await revokeSessions(m.tx as never, 's1');
    expect(m.tx.user.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { tokenVersion: { increment: 1 } } });
    expect(m.tx.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 's1' } });
  });
});

describe('generateMissingCodes', () => {
  const lacking = [
    { id: 's1', name: 'Kasun', indexNumber: 12 },
    { id: 's2', name: 'Nimali', indexNumber: 13 },
  ];

  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('is for the owner only, not %s', async (role) => {
    await expect(generateMissingCodes({ userId: 'x', role } as never, context)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.tx.user.findMany).not.toHaveBeenCalled();
  });

  it('gives each active student without a code a free one, and says who got what', async () => {
    m.tx.user.findMany.mockResolvedValue(lacking);
    m.generate.mockResolvedValueOnce('AAAAAAAAAA').mockResolvedValueOnce('BBBBBBBBBB');
    m.tx.user.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: { barcode: string } }) => ({ id: where.id, barcode: data.barcode }));

    const result = await generateMissingCodes(owner, { ...context, actorId: 'owner-1', actorRole: Role.SUPER_ADMIN });

    expect(m.tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org-1', role: Role.STUDENT, deletedAt: null, barcode: null },
    }));
    expect(result.generated).toEqual([
      { id: 's1', name: 'Kasun', indexNumber: 12, barcode: 'AAAAAAAAAA' },
      { id: 's2', name: 'Nimali', indexNumber: 13, barcode: 'BBBBBBBBBB' },
    ]);
    expect(m.tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(m.tx.auditLog.create.mock.calls[0]![0].data).toMatchObject({ action: 'MISSING_CODES_GENERATED', metadata: { count: 2 } });
  });

  it('is idempotent: a second run finds nobody and writes no audit row', async () => {
    m.tx.user.findMany.mockResolvedValue([]);
    const result = await generateMissingCodes(owner, context);
    expect(result.generated).toEqual([]);
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('takes one lock so two owners clicking at once cannot both generate', async () => {
    m.tx.user.findMany.mockResolvedValue([]);
    await generateMissingCodes(owner, context);
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'generate-missing-codes', 'org-1', 'all');
  });
});
