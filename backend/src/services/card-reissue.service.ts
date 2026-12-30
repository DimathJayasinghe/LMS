import { Role, type Prisma, type RetiredBarcodeReason } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { AUDIT_ACTION } from '@/utils/constants';
import { logInTransaction } from '@/services/audit.service';
import { organizationClockForUser } from '@/services/organization-clock.service';
import { generateFreeScanCode } from '@/services/scan-code.service';
import { createSettingsReader } from '@/services/settings.service';
import type { ReportLostInput } from '@/schemas/user.schema';
import type { AuditContext } from '@/types/audit.types';
import type { AuthenticatedUser } from '@/types/auth.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * Taking a scan code out of use and giving a student a new one. A card or phone is lost every month at this size, and a static
 * code is a proxy-attendance and fee-fraud risk, so a reissue kills the old code and the old sessions at once. A retired code is
 * never issued again, and scanning one tells staff "reported lost" instead of "not found".
 */

interface CodeHolder {
  id: string;
  barcode: string | null;
  organizationId: string | null;
}

/** Records the account's current code as retired (once: retiring it again is a no-op). Call inside the caller's transaction. */
export const retireScanCode = async (tx: Prisma.TransactionClient, holder: CodeHolder, reason: RetiredBarcodeReason): Promise<void> => {
  if (!holder.barcode) return;
  const organizationId = holder.organizationId ?? currentOrganizationId();
  const barcode = holder.barcode.trim().toUpperCase();
  await tx.retiredBarcode.upsert({
    where: { organizationId_barcode: { organizationId, barcode } },
    create: { barcode, reason, userId: holder.id, organizationId },
    update: {},
  });
  // A student's own institute card with the same value would keep the retired code alive (a live holder wins over a retired code).
  // Exact, case-insensitive match on the value: no wildcard matching, and only this student's rows.
  await tx.$executeRaw`DELETE FROM "StudentBarcode" WHERE "organizationId" = ${organizationId} AND "userId" = ${holder.id} AND upper("barcode") = ${barcode}`;
};

/** The next request with an old access token fails (`tokenVersion`), and every refresh token is deleted. */
export const revokeSessions = async (tx: Prisma.TransactionClient, userId: string): Promise<void> => {
  await tx.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  await tx.refreshToken.deleteMany({ where: { userId } });
};

const assertDesk = (actor: AuthenticatedUser): void => {
  if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only the front desk or the owner can reissue a card.');
  }
};

export interface ReissuedCard {
  user: { id: string; name: string; indexNumber: number };
  barcode: string;
}

/**
 * The single reissue action: a student reported a lost card or phone. In one transaction the new random code is drawn, the old
 * one is retired, the student's sessions end and one audit row says who asked and how identity was confirmed. A reissue fee is a
 * counter matter (no ledger entry here).
 */
export const reportLost = async (targetId: string, input: ReportLostInput, actor: AuthenticatedUser, context: AuditContext): Promise<ReissuedCard> => {
  assertDesk(actor);
  const { organizationId } = await organizationClockForUser(actor.userId);
  const length = await createSettingsReader(organizationId)('attendance.code.length');

  return prisma.$transaction(async (tx) => {
    // Two desks reissuing the same student at once would both retire the old code and draw different new ones. Keyed like the
    // lock `assignBarcode` and the code locks take (one organization until M3), so a hand-assigned code serializes with a reissue.
    await withAdvisoryLock(tx, 'card-reissue', currentOrganizationId(), targetId);

    const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, role: true, deletedAt: true, barcode: true, organizationId: true } });
    if (!target) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
    if (target.role !== Role.STUDENT) throw new AppError('FORBIDDEN', 403, 'Only a student card is reissued here.');
    if (target.deletedAt) throw new AppError('ACCOUNT_DEACTIVATED', 409, 'Activate the account before reissuing its card.');

    const barcode = await generateFreeScanCode(tx, length);
    await retireScanCode(tx, target, input.reason);
    const updated = await tx.user.update({
      where: { id: targetId },
      data: { barcode, tokenVersion: { increment: 1 } },
      select: { id: true, name: true, indexNumber: true, barcode: true },
    });
    await tx.refreshToken.deleteMany({ where: { userId: targetId } });
    await logInTransaction(tx, {
      action: AUDIT_ACTION.CARD_REPORTED_LOST,
      description: 'Card reported lost and reissued',
      targetType: 'User',
      targetId,
      organizationId,
      // Codes are credentials: the row says a code existed, never what it was.
      metadata: { reason: input.reason, identityCheck: input.identityCheck, hadCode: Boolean(target.barcode) },
      context,
    });
    return { user: { id: updated.id, name: updated.name, indexNumber: updated.indexNumber }, barcode };
  });
};

export interface GeneratedCode {
  id: string;
  name: string;
  indexNumber: number;
  barcode: string;
}

/** Each code takes a transaction-scoped lock, and they all stay held until commit: a modest batch keeps the lock table small. */
const MAX_GENERATED_PER_RUN = 200;

/**
 * Owner action: every active student with no card code gets a random one, and the list comes back so the cards can be printed.
 * Idempotent (a second run finds nobody) and serialized (two owners at once cannot both generate).
 */
export const generateMissingCodes = async (actor: AuthenticatedUser, context: AuditContext): Promise<{ generated: GeneratedCode[]; remaining: boolean }> => {
  if (actor.role !== Role.SUPER_ADMIN) throw new AppError('FORBIDDEN', 403, 'Only the owner can generate missing codes.');
  const { organizationId } = await organizationClockForUser(actor.userId);
  const length = await createSettingsReader(organizationId)('attendance.code.length');

  return prisma.$transaction(async (tx) => {
    await withAdvisoryLock(tx, 'generate-missing-codes', organizationId, 'all');
    const lacking = await tx.user.findMany({
      where: { organizationId, role: Role.STUDENT, deletedAt: null, barcode: null },
      select: { id: true, name: true, indexNumber: true },
      orderBy: { indexNumber: 'asc' },
      take: MAX_GENERATED_PER_RUN + 1,
    });
    const batch = lacking.slice(0, MAX_GENERATED_PER_RUN);

    const generated: GeneratedCode[] = [];
    for (const student of batch) {
      const barcode = await generateFreeScanCode(tx, length);
      await tx.user.update({ where: { id: student.id }, data: { barcode }, select: { id: true } });
      generated.push({ ...student, barcode });
    }
    if (generated.length > 0) {
      await logInTransaction(tx, {
        action: AUDIT_ACTION.MISSING_CODES_GENERATED,
        description: 'Card codes generated for students without one',
        targetType: 'User',
        organizationId,
        metadata: { count: generated.length },
        context,
      });
    }
    return { generated, remaining: lacking.length > MAX_GENERATED_PER_RUN };
  });
};
