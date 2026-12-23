import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn(), update: vi.fn() } }));
const settings = vi.hoisted(() => ({ minorAgeYears: 18 }));
vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/services/organization-clock.service', () => ({ organizationClockForUser: vi.fn().mockResolvedValue({ organizationId: 'org-1', timezone: 'Asia/Colombo' }) }));
vi.mock('@/services/clock.service', () => ({ getNow: vi.fn().mockResolvedValue(new Date('2026-12-22T19:00:00Z')) }));
vi.mock('@/services/settings.service', () => ({ createSettingsReader: () => async () => settings.minorAgeYears }));

import { refreshSetupCompleted } from './profile-completeness.service';

const student = {
  role: Role.STUDENT, setupCompleted: true, phone: '+94771110001', guardianName: null, guardianMobile: null, guardianConsentAt: null,
  dateOfBirth: new Date('2000-01-01'),
};

beforeEach(() => {
  vi.clearAllMocks();
  settings.minorAgeYears = 18;
  db.user.update.mockResolvedValue({});
});

describe('refreshSetupCompleted', () => {
  it('leaves a complete student complete without writing', async () => {
    db.user.findUnique.mockResolvedValue(student);
    await expect(refreshSetupCompleted('u1')).resolves.toBe(true);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('turns the flag off when the last way to reach the family is removed', async () => {
    db.user.findUnique.mockResolvedValue({ ...student, phone: null });
    await expect(refreshSetupCompleted('u1')).resolves.toBe(false);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { setupCompleted: false } });
  });

  it('turns the flag back on once a mobile is added', async () => {
    db.user.findUnique.mockResolvedValue({ ...student, setupCompleted: false });
    await expect(refreshSetupCompleted('u1')).resolves.toBe(true);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { setupCompleted: true } });
  });

  it('judges a minor by the organization day, which is already the 23rd in Colombo when UTC says the 22nd', async () => {
    db.user.findUnique.mockResolvedValue({ ...student, phone: null, guardianMobile: '+94719876543', dateOfBirth: new Date('2008-12-23') });
    await expect(refreshSetupCompleted('u1')).resolves.toBe(true);
  });

  it('keeps asking a minor for a guardian who consented', async () => {
    db.user.findUnique.mockResolvedValue({ ...student, dateOfBirth: new Date('2012-03-14') });
    await expect(refreshSetupCompleted('u1')).resolves.toBe(false);
  });

  it('does not touch staff accounts, whose flag is not a gate', async () => {
    db.user.findUnique.mockResolvedValue({ ...student, role: Role.TEACHER, phone: null });
    await expect(refreshSetupCompleted('u1')).resolves.toBe(true);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('fails for an account that does not exist', async () => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(refreshSetupCompleted('u1')).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
  });
});
