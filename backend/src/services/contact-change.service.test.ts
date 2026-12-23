import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  tx: { user: { findUnique: vi.fn(), update: vi.fn() }, auditLog: { create: vi.fn() } },
  lock: vi.fn(),
  refresh: vi.fn(),
  notice: vi.fn(),
  settings: { 'identity.notifyOldPhoneOnChange': true } as Record<string, unknown>,
}));
vi.mock('@/config/database', () => ({ prisma: { $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(m.tx) } }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/utils/advisory-lock', () => ({ withAdvisoryLock: m.lock }));
vi.mock('@/services/profile-completeness.service', () => ({ refreshSetupCompleted: m.refresh }));
vi.mock('@/services/sms-notification.service', () => ({ sendNotice: m.notice }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn().mockResolvedValue({ organizationId: 'org-1', timezone: 'Asia/Colombo' }) }));
vi.mock('@/services/settings.service', () => ({ createSettingsReader: () => async (key: string) => m.settings[key] }));

import { changeContact } from './contact-change.service';

const desk = { userId: 'desk-1', role: Role.ADMIN };
const owner = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const context = { actorId: 'desk-1', actorRole: Role.ADMIN, ip: '127.0.0.1' };
const student = { id: 's1', role: Role.STUDENT, deletedAt: null, phone: '+94771110001', guardianMobile: '+94719876543', organizationId: 'org-1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.settings['identity.notifyOldPhoneOnChange'] = true;
  m.tx.user.findUnique.mockResolvedValue(student);
  m.tx.user.update.mockResolvedValue({ id: 's1', name: 'Kasun', indexNumber: 12, phone: '+94772220002', guardianMobile: '+94719876543' });
  m.refresh.mockResolvedValue(true);
  m.notice.mockReset().mockResolvedValue(undefined);
  m.lock.mockReset().mockResolvedValue(undefined);
});

describe('changeContact', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s before reading anything', async (role) => {
    await expect(changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, { userId: 'x', role } as never, context)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(m.tx.user.findUnique).not.toHaveBeenCalled();
  });

  it.each([desk, owner])('changes a student\'s own number for %j and says what changed', async (actor) => {
    const result = await changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, actor, context);
    expect(m.tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's1' }, data: { phone: '+94772220002' } }));
    expect(result).toEqual({ user: { id: 's1', name: 'Kasun', indexNumber: 12 }, changed: ['phone'] });
  });

  it('changes the guardian\'s number on its own, and both at once', async () => {
    await changeContact('s1', { guardianMobile: '+94713334444', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    expect(m.tx.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { guardianMobile: '+94713334444' } }));
    const both = await changeContact('s1', { phone: '+94772220002', guardianMobile: '+94713334444', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    expect(both.changed).toEqual(['phone', 'guardianMobile']);
  });

  it('serializes changes to one student and takes the lock before reading the row', async () => {
    m.lock.mockImplementation(async () => { expect(m.tx.user.findUnique).not.toHaveBeenCalled(); });
    await changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context);
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'contact-change', '00000000-0000-4000-8000-000000000001', 's1');
  });

  it('writes one audit row naming the actor, the fields and the identity check, and no phone numbers', async () => {
    await changeContact('s1', { phone: '+94772220002', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    const data = m.tx.auditLog.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ action: 'CONTACT_CHANGED_BY_STAFF', targetType: 'User', targetId: 's1', actorId: 'desk-1', organizationId: 'org-1' });
    expect(data.metadata).toEqual({ fields: ['phone'], identityCheck: 'GUARDIAN_PHONE' });
    expect(JSON.stringify(data)).not.toMatch(/\+94\d{9}/);
  });

  it('tells the OLD number, not the new one, after the change is saved', async () => {
    await changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context);
    expect(m.notice).toHaveBeenCalledTimes(1);
    expect(m.notice).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: '+94771110001', userId: 's1', message: expect.stringMatching(/changed/i) }));
    expect(m.notice.mock.invocationCallOrder[0]).toBeGreaterThan(m.tx.auditLog.create.mock.invocationCallOrder[0]!);
  });

  it('tells the old guardian number when the guardian number changes', async () => {
    await changeContact('s1', { guardianMobile: '+94713334444', identityCheck: 'GUARDIAN_PHONE' }, desk, context);
    expect(m.notice).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: '+94719876543' }));
  });

  it('sends no notice when the owner switched the notice off, or when there was no old number', async () => {
    m.settings['identity.notifyOldPhoneOnChange'] = false;
    await changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context);
    expect(m.notice).not.toHaveBeenCalled();

    m.settings['identity.notifyOldPhoneOnChange'] = true;
    m.tx.user.findUnique.mockResolvedValue({ ...student, phone: null });
    await changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context);
    expect(m.notice).not.toHaveBeenCalled();
  });

  it('does not fail the change when the notice cannot be sent', async () => {
    m.notice.mockRejectedValue(new Error('queue down'));
    await expect(changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context)).resolves.toMatchObject({ changed: ['phone'] });
  });

  it('recomputes the profile flag after the change commits (a cleared number can make a profile incomplete)', async () => {
    await changeContact('s1', { phone: null, identityCheck: 'IN_PERSON_CARD' }, desk, context);
    expect(m.tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { phone: null } }));
    expect(m.refresh).toHaveBeenCalledWith('s1');
    expect(m.refresh.mock.invocationCallOrder[0]).toBeGreaterThan(m.tx.auditLog.create.mock.invocationCallOrder[0]!);
  });

  it.each([
    ['an unknown account', null, 'USER_NOT_FOUND', 404],
    ['a staff account', { ...student, role: Role.TEACHER }, 'FORBIDDEN', 403],
    ['a deactivated student', { ...student, deletedAt: new Date() }, 'ACCOUNT_DEACTIVATED', 409],
  ])('refuses %s and changes nothing', async (_label, row, code, status) => {
    m.tx.user.findUnique.mockResolvedValue(row);
    await expect(changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context)).rejects.toMatchObject({ code, statusCode: status });
    expect(m.tx.user.update).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
    expect(m.notice).not.toHaveBeenCalled();
  });

  it('counts the same number in the older 07x spelling as unchanged: no audit row, no notice to the person it belongs to', async () => {
    m.tx.user.findUnique.mockResolvedValue({ ...student, phone: '0771110001' });
    await expect(changeContact('s1', { phone: '+94771110001', identityCheck: 'IN_PERSON_CARD' }, desk, context)).rejects.toMatchObject({ code: 'CONTACT_UNCHANGED' });
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
    expect(m.notice).not.toHaveBeenCalled();
  });

  it('does not report a saved change as failed when the profile flag recompute fails', async () => {
    m.refresh.mockRejectedValue(new Error('db blip'));
    await expect(changeContact('s1', { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, desk, context)).resolves.toMatchObject({ changed: ['phone'] });
  });

  it('refuses a request that changes nothing, so the audit trail only holds real changes', async () => {
    await expect(changeContact('s1', { phone: '+94771110001', identityCheck: 'IN_PERSON_CARD' }, desk, context)).rejects.toMatchObject({ code: 'CONTACT_UNCHANGED', statusCode: 409 });
    expect(m.tx.user.update).not.toHaveBeenCalled();
    expect(m.tx.auditLog.create).not.toHaveBeenCalled();
  });
});
