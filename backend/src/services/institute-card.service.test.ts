import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  tx: {
    user: { findUnique: vi.fn() },
    studentBarcode: { findFirst: vi.fn(), findMany: vi.fn() },
    $executeRaw: vi.fn(),
    retiredBarcode: { upsert: vi.fn() },
    auditLog: { create: vi.fn() },
  },
  lock: vi.fn(),
}));
vi.mock('@/config/database', () => ({ prisma: { $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(m.tx), user: m.tx.user, studentBarcode: m.tx.studentBarcode } }));
vi.mock('@/utils/advisory-lock', () => ({ withAdvisoryLock: m.lock }));

import { listInstituteCards, retireInstituteCard } from './institute-card.service';

const desk = { userId: 'desk-1', role: Role.ADMIN };
const owner = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const context = { actorId: 'desk-1', actorRole: Role.ADMIN, ip: '127.0.0.1' };
const student = { id: 's1', role: Role.STUDENT, organizationId: 'org-1' };
const card = { id: 'c1', barcode: 'nug-4821', userId: 's1', instituteId: 'i1', organizationId: 'org-1' };
const input = { reason: 'LOST_CARD' as const, identityCheck: 'IN_PERSON_CARD' as const };

beforeEach(() => {
  vi.clearAllMocks();
  m.lock.mockReset().mockResolvedValue(undefined);
  m.tx.user.findUnique.mockResolvedValue(student);
  m.tx.studentBarcode.findFirst.mockResolvedValue(card);
});

describe('listInstituteCards', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('is not for %s', async (role) => {
    await expect(listInstituteCards('s1', { userId: 'x', role } as never)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.tx.user.findUnique).not.toHaveBeenCalled();
  });

  it('lists a student\'s cards with the institute named, for the front desk and the owner', async () => {
    m.tx.studentBarcode.findMany.mockResolvedValue([{ id: 'c1', barcode: 'NUG-4821', institute: { id: 'i1', name: 'Nugegoda', code: 'NUG' } }]);
    for (const actor of [desk, owner]) {
      await expect(listInstituteCards('s1', actor)).resolves.toEqual([{ id: 'c1', barcode: 'NUG-4821', institute: { id: 'i1', name: 'Nugegoda', code: 'NUG' } }]);
    }
    expect(m.tx.studentBarcode.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 's1' } }));
  });

  it('answers 404 for an unknown account and 403 for a staff account', async () => {
    m.tx.user.findUnique.mockResolvedValueOnce(null);
    await expect(listInstituteCards('s1', desk)).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
    m.tx.user.findUnique.mockResolvedValueOnce({ ...student, role: Role.TEACHER });
    await expect(listInstituteCards('s1', desk)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });
});

describe('retireInstituteCard', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('is not for %s, and reads nothing', async (role) => {
    await expect(retireInstituteCard('s1', 'c1', input, { userId: 'x', role } as never, context)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.tx.studentBarcode.findFirst).not.toHaveBeenCalled();
  });

  it.each([desk, owner])('retires the card for %j: the code goes on the retired list and the row is removed', async (actor) => {
    await retireInstituteCard('s1', 'c1', input, actor, context);
    expect(m.tx.retiredBarcode.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ barcode: 'NUG-4821', reason: 'LOST_CARD', userId: 's1', organizationId: 'org-1' }),
      update: {},
    }));
    // The card row is removed by the same exact-value delete a card reissue uses, so the retired code cannot live on through it.
    const [strings, ...values] = m.tx.$executeRaw.mock.calls[0]!;
    expect((strings as string[]).join('?')).toMatch(/DELETE FROM "StudentBarcode" WHERE "organizationId" = \? AND "userId" = \? AND upper\("barcode"\) = \?/);
    expect(values).toEqual(['org-1', 's1', 'NUG-4821']);
  });

  it('looks the card up by id AND student, so a card id of another student is not found', async () => {
    m.tx.studentBarcode.findFirst.mockResolvedValue(null);
    await expect(retireInstituteCard('s1', 'c-of-someone-else', input, desk, context)).rejects.toMatchObject({ code: 'STUDENT_BARCODE_NOT_FOUND', statusCode: 404 });
    expect(m.tx.studentBarcode.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'c-of-someone-else', userId: 's1' } }));
    expect(m.tx.$executeRaw).not.toHaveBeenCalled();
    expect(m.tx.retiredBarcode.upsert).not.toHaveBeenCalled();
  });

  it('takes the same per-student lock a reissue takes, before reading anything', async () => {
    m.lock.mockImplementation(async () => { expect(m.tx.user.findUnique).not.toHaveBeenCalled(); });
    await retireInstituteCard('s1', 'c1', input, desk, context);
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'card-reissue', '00000000-0000-4000-8000-000000000001', 's1');
  });

  it('writes one audit row with the reason, the check and the institute, and no code', async () => {
    await retireInstituteCard('s1', 'c1', { reason: 'STOLEN', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    const data = m.tx.auditLog.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ action: 'INSTITUTE_CARD_RETIRED', targetType: 'User', targetId: 's1', actorId: 'desk-1' });
    expect(data.metadata).toEqual({ reason: 'STOLEN', identityCheck: 'GUARDIAN_PHONE', instituteId: 'i1' });
    expect(JSON.stringify(data)).not.toMatch(/nug-4821/i);
  });

  it('refuses a card whose value is also the student\'s LMS card code, which a retire would leave alive, and points to a reissue', async () => {
    m.tx.user.findUnique.mockResolvedValue({ ...student, barcode: 'NUG-4821' });
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).rejects.toMatchObject({ code: 'CARD_CODE_SHARED', statusCode: 409 });
    expect(m.tx.retiredBarcode.upsert).not.toHaveBeenCalled();
    expect(m.tx.$executeRaw).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('compares the two codes ignoring case and spaces', async () => {
    m.tx.user.findUnique.mockResolvedValue({ ...student, barcode: ' Nug-4821 ' });
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).rejects.toMatchObject({ code: 'CARD_CODE_SHARED' });
  });

  it('retires normally when the LMS card code is a different one', async () => {
    m.tx.user.findUnique.mockResolvedValue({ ...student, barcode: 'ABCDE12345' });
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).resolves.toBeUndefined();
  });

  it('refuses a staff account and an unknown account, and changes nothing', async () => {
    m.tx.user.findUnique.mockResolvedValueOnce({ ...student, role: Role.TEACHER });
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    m.tx.user.findUnique.mockResolvedValueOnce(null);
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
    expect(m.tx.$executeRaw).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('can be repeated safely: a second retire of the same card finds nothing (404) and writes nothing more', async () => {
    await retireInstituteCard('s1', 'c1', input, desk, context);
    m.tx.studentBarcode.findFirst.mockResolvedValue(null);
    await expect(retireInstituteCard('s1', 'c1', input, desk, context)).rejects.toMatchObject({ code: 'STUDENT_BARCODE_NOT_FOUND' });
    expect(m.tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
