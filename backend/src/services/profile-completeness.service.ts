import { Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { colomboDayOf } from '@/utils/org-time';
import { isProfileComplete } from '@/utils/profile-completeness';
import { getNow } from '@/services/clock.service';
import { organizationClockForUser } from '@/services/organization-clock.service';
import { createSettingsReader } from '@/services/settings.service';

/**
 * Recomputes a student's `setupCompleted` flag from what is stored and writes it only when it changed. Call after anything that
 * can change a way of reaching the family or a guardian's consent. The flag is read on every request by `requireSetupCompleted`,
 * so a change applies at once. Staff accounts are never gated and are left alone.
 */
export const refreshSetupCompleted = async (userId: string): Promise<boolean> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, setupCompleted: true, phone: true, guardianName: true, guardianMobile: true, guardianConsentAt: true, dateOfBirth: true },
  });
  if (!user) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
  if (user.role !== Role.STUDENT) return user.setupCompleted;

  const { organizationId, timezone } = await organizationClockForUser(userId);
  const [minorAgeYears, now] = await Promise.all([createSettingsReader(organizationId)('identity.minorAgeYears'), getNow(organizationId)]);
  const complete = isProfileComplete(user, { minorAgeYears, today: colomboDayOf(now, timezone) });

  if (complete !== user.setupCompleted) await prisma.user.update({ where: { id: userId }, data: { setupCompleted: complete } });
  return complete;
};
