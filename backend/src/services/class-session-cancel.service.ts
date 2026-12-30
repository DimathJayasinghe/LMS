import { Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { assertCourseAccess } from '@/services/class.service';
import { classSessionSelect, presentSession } from '@/services/class-session.service';
import { getNow } from '@/services/clock.service';
import { logInTransaction } from '@/services/audit.service';
import * as StreamService from '@/services/stream.service';
import { AppError } from '@/utils/app-error';
import { AUDIT_ACTION } from '@/utils/constants';
import type { AuditContext } from '@/types/audit.types';
import type { AuthenticatedUser } from '@/types/auth.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * Cancelling and restoring one session: the only schedule change the front desk may make. A repeated request changes
 * nothing. After the session has ended it is the owner's call, because it rewrites who was absent.
 */
const setCancelled = async (cancel: boolean, classId: string, sessionId: string, reason: string, actor: AuthenticatedUser, auditContext: AuditContext) => {
  await assertCourseAccess(classId, actor);
  const session = await prisma.classSession.findUnique({
    where: { id: sessionId },
    select: { courseId: true, date: true, durationMinutes: true, deletedAt: true, cancelledAt: true, organizationId: true },
  });
  if (!session || session.courseId !== classId || session.deletedAt) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found.');
  }
  const current = async () =>
    presentSession(await prisma.classSession.findUniqueOrThrow({ where: { id: sessionId }, select: classSessionSelect }), actor);
  if (Boolean(session.cancelledAt) === cancel) return current();

  const organizationId = session.organizationId ?? currentOrganizationId();
  const now = await getNow(organizationId);
  if (actor.role !== Role.SUPER_ADMIN && now.getTime() > session.date.getTime() + session.durationMinutes * 60_000) {
    throw new AppError('SESSION_ENDED', 409, 'This class has ended, so only the owner can change it.');
  }

  const changed = await prisma.$transaction(async (tx) => {
    // The state travels with the write, so two requests at once are recorded once.
    const { count } = await tx.classSession.updateMany({
      where: { id: sessionId, deletedAt: null, cancelledAt: cancel ? null : { not: null } },
      data: cancel
        ? { cancelledAt: now, cancelReason: reason, cancelledById: actor.userId }
        : { cancelledAt: null, cancelReason: null, cancelledById: null },
    });
    if (count === 0) return false;
    await logInTransaction(tx, {
      action: cancel ? AUDIT_ACTION.SESSION_CANCELLED : AUDIT_ACTION.SESSION_RESTORED,
      description: cancel ? 'Class session cancelled' : 'Class session restored',
      targetType: 'ClassSession',
      targetId: sessionId,
      organizationId,
      metadata: { reason },
      context: auditContext,
    });
    return true;
  });
  if (changed) await StreamService.broadcastTimetableUpdated({ courseId: classId, sessionId, action: 'updated' });
  return current();
};

export const cancelClassSession = (classId: string, sessionId: string, reason: string, actor: AuthenticatedUser, auditContext: AuditContext) =>
  setCancelled(true, classId, sessionId, reason, actor, auditContext);

export const restoreClassSession = (classId: string, sessionId: string, reason: string, actor: AuthenticatedUser, auditContext: AuditContext) =>
  setCancelled(false, classId, sessionId, reason, actor, auditContext);
