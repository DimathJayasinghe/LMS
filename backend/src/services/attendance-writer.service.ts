import { AttendanceSource, AttendanceStatus, type EnrollmentScanState, type Prisma } from '@prisma/client';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { AUDIT_ACTION, DEFAULT_ORGANIZATION_ID } from '@/utils/constants';
import { logInTransaction } from '@/services/audit.service';
import type { AuditContext } from '@/types/audit.types';

/**
 * The one place an attendance row is written (decision D-ACCESS-5). Exactly one row per student per session. Among the automatic
 * sources the entrance scan beats the live join, which beats a recording watch: a weaker source never replaces a stronger one and
 * only refreshes `lastSeenAt`. A row staff have touched (`markedById`) is locked against every automatic writer, and a staff edit
 * changes the status and the marker but never the original source (the audit row holds the history). An automatic write onto a
 * voided row never reinstates it. A record is written under a per-student-and-session lock with its audit row, so a race between a
 * scan and a Zoom join settles to one row and a failed audit write undoes the attendance write.
 */
export const SOURCE_RANK: Record<AttendanceSource, number> = {
  [AttendanceSource.QR]: 3,
  [AttendanceSource.BARCODE]: 3,
  [AttendanceSource.ZOOM_WEBHOOK]: 2,
  [AttendanceSource.VIDEO]: 1,
  [AttendanceSource.MANUAL]: 0,
};

export interface RecordAttendanceInput {
  userId: string;
  classSessionId: string;
  organizationId: string | null;
  /** What wrote it. `MANUAL` is a staff mark and needs `staff`. */
  source: AttendanceSource;
  /** When the student was last seen: the time of this event. */
  at: Date;
  /** When the first evidence was, if earlier than `at` (a Zoom reconcile passes the first join). */
  scannedAt?: Date;
  /** Who is credited in the audit row: the scanning clerk, the reconciling teacher, or the student for their own join. */
  context: AuditContext;
  /**
   * The status an automatic write implies (a late door scan is LATE). Used when the row is created, and when a stronger source
   * replaces a weaker one: the door scan is the authority on physical arrival, so an earlier remote join cannot mask a late arrival.
   * A refresh never changes the status.
   */
  status?: AttendanceStatus;
  /** Present only for a staff mark: who marked it and the status they chose. */
  staff?: { markedById: string; status: AttendanceStatus };
  instituteId?: string;
  /** The enrollment and fee state at the first scan; kept on later writes. */
  snapshot?: { enrollmentStateAtScan: EnrollmentScanState; paidAtScan: boolean };
}

export type RecordOutcome = 'CREATED' | 'REPLACED' | 'REFRESHED' | 'STAFF_EDITED';

const later = (a: Date, b: Date): Date => (a.getTime() >= b.getTime() ? a : b);

export const recordAttendance = async (tx: Prisma.TransactionClient, input: RecordAttendanceInput): Promise<{ id: string; outcome: RecordOutcome }> => {
  if (input.source === AttendanceSource.MANUAL && !input.staff) {
    throw new Error('A MANUAL attendance write needs the staff member who made it.');
  }
  const organizationId = input.organizationId ?? DEFAULT_ORGANIZATION_ID;
  await withAdvisoryLock(tx, 'attendance', organizationId, `${input.userId}:${input.classSessionId}`);

  const key = { userId_classSessionId: { userId: input.userId, classSessionId: input.classSessionId } };
  const existing = await tx.attendance.findUnique({
    where: key,
    select: { id: true, source: true, markedById: true, voidedAt: true, status: true, lastSeenAt: true },
  });

  const audit = (id: string, action: string, description: string, metadata: Record<string, string>): Promise<void> =>
    logInTransaction(tx, {
      action,
      description,
      targetType: 'Attendance',
      targetId: id,
      organizationId,
      metadata: { userId: input.userId, classSessionId: input.classSessionId, ...metadata },
      context: input.context,
    });

  if (!existing) {
    const status = input.staff?.status ?? input.status ?? AttendanceStatus.PRESENT;
    const created = await tx.attendance.create({
      data: {
        userId: input.userId,
        classSessionId: input.classSessionId,
        organizationId,
        source: input.source,
        status,
        markedById: input.staff?.markedById ?? null,
        scannedAt: input.scannedAt ?? input.at,
        lastSeenAt: input.at,
        ...(input.instituteId ? { instituteId: input.instituteId } : {}),
        ...(input.snapshot ?? {}),
      },
      select: { id: true },
    });
    await audit(created.id, AUDIT_ACTION.ATTENDANCE_RECORDED, 'Attendance recorded', { source: input.source, status });
    return { id: created.id, outcome: 'CREATED' };
  }

  const lastSeenAt = later(input.at, existing.lastSeenAt);

  if (input.staff) {
    await tx.attendance.update({
      where: { id: existing.id },
      data: { status: input.staff.status, markedById: input.staff.markedById, lastSeenAt },
    });
    await audit(existing.id, AUDIT_ACTION.ATTENDANCE_STAFF_MARKED, 'Attendance marked by staff', { source: existing.source, previousStatus: existing.status, status: input.staff.status });
    return { id: existing.id, outcome: 'STAFF_EDITED' };
  }

  // A MANUAL row is staff-owned even when the marker is missing: rows made before `markedById` existed carry only the source.
  const staffOwned = existing.markedById !== null || existing.source === AttendanceSource.MANUAL;
  const stronger = SOURCE_RANK[input.source] > SOURCE_RANK[existing.source];
  if (staffOwned || existing.voidedAt || !stronger) {
    await tx.attendance.update({ where: { id: existing.id }, data: { lastSeenAt } });
    return { id: existing.id, outcome: 'REFRESHED' };
  }

  await tx.attendance.update({
    where: { id: existing.id },
    data: {
      source: input.source,
      scannedAt: input.scannedAt ?? input.at,
      lastSeenAt,
      ...(input.status ? { status: input.status } : {}),
      ...(input.instituteId ? { instituteId: input.instituteId } : {}),
      ...(input.snapshot ?? {}),
    },
  });
  await audit(existing.id, AUDIT_ACTION.ATTENDANCE_SOURCE_UPGRADED, 'Attendance source upgraded to a stronger one', {
    source: input.source,
    previousSource: existing.source,
    previousStatus: existing.status,
    status: input.status ?? existing.status,
  });
  return { id: existing.id, outcome: 'REPLACED' };
};
