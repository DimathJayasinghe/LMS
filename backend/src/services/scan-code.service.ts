import type { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { generateScanCode, isLegacyLmsCode, LEGACY_LMS_CODE } from '@/utils/scan-code';
import { createSettingsReader } from '@/services/settings.service';
import { currentOrganizationId } from '@/utils/tenant-context';

// ─── Scan identity ───────────────────────────────────────────
// A scan code identifies exactly one student, whichever kind of code it is
// (the LMS card in `User.barcode` or an institute card in `StudentBarcode`).
// This is the only place that reads or guards those two tables for that purpose.

/** The first cards' format (`LMS-<index>`). No writer may issue it any more; existing cards are accepted while the owner allows it. */
export const LMS_CODE_PATTERN = LEGACY_LMS_CODE;

const SCAN_CODE_LOCK_NAMESPACE = 'scan-code';

export const normalizeScanCode = (raw: string): string => raw.trim();

const unavailable = (): AppError => new AppError('CODE_UNAVAILABLE', 409, 'This code is unavailable.');

export interface ScanStudent {
  id: string;
  name: string;
  indexNumber: number;
  role: Role;
  deletedAt: Date | null;
}

export interface ResolvedScanStudent {
  student: ScanStudent;
  /** Set only when exactly one institute card of this student matched. */
  instituteId: string | null;
  matchedBarcode: string;
}

/**
 * Resolves a scanned code to one student. Several holders is an error, never a guess:
 * the caller falls back to searching by index number or name. A deactivated or non-student
 * holder still counts as a holder, and a lone one is returned so each caller keeps its own refusal.
 */
export const resolveStudentByCode = async (rawCode: string): Promise<ResolvedScanStudent> => {
  const code = normalizeScanCode(rawCode);

  // Before any account is read: once the owner switches the old cards off they are refused whoever holds them.
  if (isLegacyLmsCode(code) && !(await createSettingsReader(currentOrganizationId())('attendance.code.acceptLegacyFormat'))) {
    throw new AppError('LEGACY_CODE_NOT_ACCEPTED', 409, 'This older card is no longer accepted. Ask for ID and issue a new card.');
  }

  const organizationId = currentOrganizationId();
  const matches = await prisma.$queryRaw<(ScanStudent & { kind: 'USER' | 'CARD'; instituteId: string | null })[]>`
    SELECT 'USER' AS "kind", NULL::text AS "instituteId",
      u."id", u."name", u."indexNumber", u."role"::text AS "role", u."deletedAt"
    FROM "User" u WHERE u."organizationId" = ${organizationId} AND upper(u."barcode") = upper(${code})
    UNION ALL
    SELECT 'CARD' AS "kind", b."instituteId"::text AS "instituteId",
      u."id", u."name", u."indexNumber", u."role"::text AS "role", u."deletedAt"
    FROM "StudentBarcode" b JOIN "User" u ON u."id" = b."userId"
    WHERE b."organizationId" = ${organizationId} AND upper(b."barcode") = upper(${code})
  `;

  const holders = new Map<string, ScanStudent>();
  for (const { id, name, indexNumber, role, deletedAt } of matches) {
    holders.set(id, { id, name, indexNumber, role, deletedAt });
  }

  if (holders.size === 0) {
    // A retired code (reported lost, or replaced) tells staff to ask for ID. It never says who held it.
    if (await prisma.retiredBarcode.findFirst({ where: { organizationId: currentOrganizationId(), barcode: code.toUpperCase() }, select: { id: true } })) {
      throw new AppError('CARD_REPORTED_LOST', 409, 'This card was reported lost or replaced. Ask for ID.');
    }
    throw new AppError(
      'BARCODE_NOT_FOUND',
      404,
      'No student found with this barcode. Please verify the barcode is assigned.',
    );
  }

  if (holders.size > 1) {
    throw new AppError(
      'AMBIGUOUS_CODE',
      409,
      'This code matches more than one student. Search by index number or name instead.',
    );
  }

  const student = [...holders.values()][0]!;
  const ownCards = matches.filter((match) => match.kind === 'CARD' && match.id === student.id);

  return {
    student,
    instituteId: ownCards.length === 1 ? ownCards[0]!.instituteId : null,
    matchedBarcode: code,
  };
};

export interface AssertScanCodeFreeOptions {
  /** The user the code is being written for; their own rows never count as a collision. */
  exceptUserId?: string;
}

/**
 * Write-time guard for every code writer. Call it inside the writer's transaction, before the write:
 * it takes the per-code lock, so a concurrent writer of the same code waits and then sees this row.
 * The message never names the other holder.
 */
export const assertScanCodeFree = async (
  tx: Prisma.TransactionClient,
  rawCode: string,
  options: AssertScanCodeFreeOptions,
): Promise<void> => {
  const code = normalizeScanCode(rawCode);

  // Printable ASCII codes use the same uppercase folding in JavaScript and supported PostgreSQL collations.
  await withAdvisoryLock(tx, SCAN_CODE_LOCK_NAMESPACE, currentOrganizationId(), code.toUpperCase());

  // `LMS-<number>` is the closed first-card format: no writer issues it any more, including staff typing a code by hand.
  if (LMS_CODE_PATTERN.test(code)) {
    throw unavailable();
  }

  const exceptUserId = options.exceptUserId ?? '';
  const organizationId = currentOrganizationId();
  // A retired code is never issued again, not even to the student who held it.
  if (await tx.retiredBarcode.findFirst({ where: { organizationId: currentOrganizationId(), barcode: code.toUpperCase() }, select: { id: true } })) {
    throw unavailable();
  }
  const [heldAsCard, heldAsInstituteCard] = await Promise.all([
    tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User" WHERE "organizationId" = ${organizationId} AND upper("barcode") = upper(${code}) AND (${exceptUserId} = '' OR "id"::text <> ${exceptUserId})`,
    tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "StudentBarcode" WHERE "organizationId" = ${organizationId} AND upper("barcode") = upper(${code}) AND (${exceptUserId} = '' OR "userId"::text <> ${exceptUserId})`,
  ]);

  if (heldAsCard.length || heldAsInstituteCard.length) {
    throw unavailable();
  }
};

const MAX_CODE_ATTEMPTS = 5;

/**
 * A new random card code that no student holds and that was never retired, checked under the per-code lock inside the caller's
 * transaction. A collision at 10 characters is a one-in-a-trillion event; the loop exists so one is retried, never returned.
 */
export const generateFreeScanCode = async (tx: Prisma.TransactionClient, length: number): Promise<string> => {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const code = generateScanCode(length);
    try {
      await assertScanCodeFree(tx, code, {});
      return code;
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'CODE_UNAVAILABLE')) throw error;
    }
  }
  throw new AppError('CODE_GENERATION_FAILED', 503, 'Could not generate a free code. Try again.');
};
