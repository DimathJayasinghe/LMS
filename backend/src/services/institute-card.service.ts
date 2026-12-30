import { Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { AUDIT_ACTION } from '@/utils/constants';
import { logInTransaction } from '@/services/audit.service';
import { retireScanCode } from '@/services/card-reissue.service';
import type { RetireInstituteCardInput } from '@/schemas/user.schema';
import type { AuditContext } from '@/types/audit.types';
import type { AuthenticatedUser } from '@/types/auth.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * A student's institute cards (`StudentBarcode`) as the front desk sees them, and taking one out of use. A lost wallet loses these
 * as well as the LMS card, and only the student could remove their own. Retiring puts the code on the retired list (never issued
 * again, and a scan answers "reported lost") and removes the card row.
 */
const assertDesk = (actor: AuthenticatedUser): void => {
  if (actor.role !== Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only the front desk or the owner can manage institute cards.');
  }
};

export interface InstituteCardView {
  id: string;
  barcode: string;
  institute: { id: string; name: string; code: string };
}

const loadStudent = async (db: Pick<typeof prisma, 'user'>, studentId: string): Promise<{ id: string; role: Role; organizationId: string | null; barcode: string | null }> => {
  const student = await db.user.findUnique({ where: { id: studentId }, select: { id: true, role: true, organizationId: true, barcode: true } });
  if (!student) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
  if (student.role !== Role.STUDENT) throw new AppError('FORBIDDEN', 403, 'Only a student has institute cards.');
  return student;
};

export const listInstituteCards = async (studentId: string, actor: AuthenticatedUser): Promise<InstituteCardView[]> => {
  assertDesk(actor);
  await loadStudent(prisma, studentId);
  return prisma.studentBarcode.findMany({
    where: { userId: studentId },
    select: { id: true, barcode: true, institute: { select: { id: true, name: true, code: true } } },
    orderBy: { createdAt: 'asc' },
  });
};

export const retireInstituteCard = async (
  studentId: string,
  cardId: string,
  input: RetireInstituteCardInput,
  actor: AuthenticatedUser,
  context: AuditContext,
): Promise<void> => {
  assertDesk(actor);
  await prisma.$transaction(async (tx) => {
    // The lock a reissue and a hand-assigned code take, so a card cannot be retired while the student's cards are being replaced.
    await withAdvisoryLock(tx, 'card-reissue', currentOrganizationId(), studentId);
    const student = await loadStudent(tx, studentId);
    // By card id AND student: another student's card id is simply not found.
    const card = await tx.studentBarcode.findFirst({ where: { id: cardId, userId: studentId }, select: { id: true, barcode: true, instituteId: true } });
    if (!card) throw new AppError('STUDENT_BARCODE_NOT_FOUND', 404, 'Institute card not found.');

    // The same value as the student's LMS card code would stay alive through that card: that is a reissue, not this.
    if (student.barcode && student.barcode.trim().toUpperCase() === card.barcode.trim().toUpperCase()) {
      throw new AppError('CARD_CODE_SHARED', 409, 'This is also the student\'s LMS card code. Use "Report lost card" instead.');
    }

    await retireScanCode(tx, { id: studentId, barcode: card.barcode, organizationId: student.organizationId }, input.reason);
    await logInTransaction(tx, {
      action: AUDIT_ACTION.INSTITUTE_CARD_RETIRED,
      description: 'Institute card retired',
      targetType: 'User',
      targetId: studentId,
      ...(student.organizationId ? { organizationId: student.organizationId } : {}),
      // Codes are credentials: the row names the institute, never the code.
      metadata: { reason: input.reason, identityCheck: input.identityCheck, instituteId: card.instituteId },
      context,
    });
  });
};
