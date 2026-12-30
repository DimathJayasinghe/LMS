import { Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { AUDIT_ACTION } from '@/utils/constants';
import { logInTransaction } from '@/services/audit.service';
import type { HomeBranchInput } from '@/schemas/user.schema';
import type { AuditContext } from '@/types/audit.types';
import type { AuthenticatedUser } from '@/types/auth.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/** The accounts that work the desk, so the only ones a default branch means anything for. */
const DESK_ROLES: Role[] = [Role.ADMIN, Role.SUPER_ADMIN];

/**
 * The branch a desk account starts on (D-STRUCTURE-2). It only fills in the scanner and cash desk; nothing is restricted by it.
 * Clearing works on any account, so a role change or a deactivation leaves nothing that cannot be removed.
 */
export const setHomeBranch = async (
  targetId: string,
  { instituteId }: HomeBranchInput,
  actor: AuthenticatedUser,
  context: AuditContext,
): Promise<{ id: string; homeInstituteId: string | null }> => {
  if (actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only the owner can set a home branch.');
  }

  return prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, deletedAt: true, homeInstituteId: true, organizationId: true } });
    if (!target) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
    const organizationId = target.organizationId ?? currentOrganizationId();

    if (instituteId !== null) {
      if (!DESK_ROLES.includes(target.role) || target.deletedAt) {
        throw new AppError('HOME_BRANCH_NOT_APPLICABLE', 400, 'Only an active front desk or owner account has a home branch.');
      }
      const institute = await tx.institute.findFirst({ where: { id: instituteId, isActive: true, organizationId }, select: { id: true } });
      if (!institute) throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found or inactive.');
    }

    if (instituteId !== target.homeInstituteId) {
      await tx.user.update({ where: { id: targetId }, data: { homeInstituteId: instituteId }, select: { id: true } });
      await logInTransaction(tx, {
        action: AUDIT_ACTION.HOME_BRANCH_CHANGED,
        description: 'Home branch changed',
        targetType: 'User',
        targetId,
        organizationId,
        metadata: { from: target.homeInstituteId, to: instituteId },
        context,
      });
    }
    return { id: targetId, homeInstituteId: instituteId };
  });
};
