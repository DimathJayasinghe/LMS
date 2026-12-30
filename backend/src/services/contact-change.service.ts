import { Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { logger } from '@/config/logger';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { AUDIT_ACTION } from '@/utils/constants';
import { sameMobile } from '@/utils/sri-lanka-mobile';
import { logInTransaction } from '@/services/audit.service';
import { organizationClockForUser } from '@/services/organization-clock.service';
import { refreshSetupCompleted } from '@/services/profile-completeness.service';
import { sendNotice } from '@/services/sms-notification.service';
import { createSettingsReader } from '@/services/settings.service';
import type { ChangeContactInput } from '@/schemas/user.schema';
import type { AuditContext } from '@/types/audit.types';
import type { AuthenticatedUser } from '@/types/auth.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * A student's or guardian's mobile number is changed by the front desk or the owner, in person or after calling the number on
 * file (decision D-IDENTITY-10). Numbers decide who is told about fees, results and attendance, so a stolen session must not be
 * able to redirect them. The old number gets an SMS notice, one audit row names who changed what and how identity was checked,
 * and the student's profile-complete flag is recomputed.
 */
const NOTICE = 'A mobile number linked to an LMS account was changed by our staff. If this was not expected, please contact the institute.';

type ContactField = 'phone' | 'guardianMobile';

export const changeContact = async (
  targetId: string,
  input: ChangeContactInput,
  actor: AuthenticatedUser,
  context: AuditContext,
): Promise<{ user: { id: string; name: string; indexNumber: number }; changed: ContactField[] }> => {
  if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only the front desk or the owner can change a mobile number.');
  }
  const { organizationId } = await organizationClockForUser(actor.userId);
  const notifyOldNumber = await createSettingsReader(organizationId)('identity.notifyOldPhoneOnChange');

  const { user, changed, oldNumbers } = await prisma.$transaction(async (tx) => {
    // Keyed like the lock a student's own first-number write takes (one organization until M3), so the two cannot interleave.
    await withAdvisoryLock(tx, 'contact-change', currentOrganizationId(), targetId);

    const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, deletedAt: true, phone: true, guardianMobile: true, organizationId: true } });
    if (!target) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
    if (target.role !== Role.STUDENT) throw new AppError('FORBIDDEN', 403, 'Only a student\'s or guardian\'s number is changed here.');
    if (target.deletedAt) throw new AppError('ACCOUNT_DEACTIVATED', 409, 'Activate the account before changing its contact details.');

    const data: Partial<Record<ContactField, string | null>> = {};
    const fields: ContactField[] = [];
    for (const field of ['phone', 'guardianMobile'] as const) {
      const next = input[field];
      if (next !== undefined && !sameMobile(next, target[field])) {
        data[field] = next;
        fields.push(field);
      }
    }
    if (fields.length === 0) throw new AppError('CONTACT_UNCHANGED', 409, 'That is already the number on file.');

    const updated = await tx.user.update({ where: { id: targetId }, data, select: { id: true, name: true, indexNumber: true } });
    // Numbers are personal data: the row says which fields changed, never the numbers.
    await logInTransaction(tx, {
      action: AUDIT_ACTION.CONTACT_CHANGED_BY_STAFF,
      description: 'Contact number changed by staff',
      targetType: 'User',
      targetId,
      organizationId,
      metadata: { fields, identityCheck: input.identityCheck },
      context,
    });
    return { user: updated, changed: fields, oldNumbers: fields.flatMap((field) => (target[field] ? [target[field] as string] : [])) };
  });

  // After the change is saved: a failed notice or recompute never undoes or hides it.
  if (notifyOldNumber) {
    for (const phoneNumber of oldNumbers) {
      await sendNotice({ phoneNumber, message: NOTICE, userId: targetId }).catch((error: unknown) => logger.error({ err: error, userId: targetId }, 'Contact change notice failed'));
    }
  }
  // The change is already saved: a failed recompute is logged, not reported as a failed change (the next read of the profile recomputes it).
  await refreshSetupCompleted(targetId).catch((error: unknown) => logger.error({ err: error, userId: targetId }, 'Profile flag recompute failed after a contact change'));

  return { user: { id: user.id, name: user.name, indexNumber: user.indexNumber }, changed };
};
