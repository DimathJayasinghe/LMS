import { AttendanceSource, AttendanceStatus, type EnrollmentScanState, type Prisma, type Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';
import { withAdvisoryLock } from '@/utils/advisory-lock';
import { AUDIT_ACTION } from '@/utils/constants';
import { logInTransaction } from '@/services/audit.service';
import type { AuditContext } from '@/types/audit.types';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * The one place an attendance row is written (decision D-ACCESS-5). Exactly one row per student per session. Among the automatic
 * sources the entrance scan beats the live join, which beats a recording watch: a weaker source never replaces a stronger one and
 * only refreshes `lastSeenAt`. A row staff have touched (`markedById`) is locked against every automatic writer, and a staff edit
 * changes the status and the marker but never the original source (the audit row holds the history). An automatic write onto a
 * voided row never reinstates it; a staff mark does, with its own audit row, and a void is a write too (`voidAttendanceRow`), so
 * this module is the only one that changes an Attendance row. A record is written under a per-student-and-session lock with its audit row, so a race between a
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
  /**
   * Present only for a staff mark: who marked it and the status they chose. `guard` runs on the row that is already there, under
   * the lock and in the same transaction, so a rule about the previous decision cannot be raced; it throws to refuse.
   */
  staff?: { markedById: string; status: AttendanceStatus; guard?: (row: ExistingDecision) => void };
  instituteId?: string;
  /** Used only when this write creates the row and no branch was sent. */
  fallbackInstituteId?: string;
  /** The enrollment and fee state at the first scan; kept on later writes. */
  snapshot?: { enrollmentStateAtScan: EnrollmentScanState; paidAtScan: boolean };
}

export type RecordOutcome = 'CREATED' | 'REPLACED' | 'REFRESHED' | 'STAFF_EDITED' | 'REINSTATED';

/** What an existing row says about who last decided it, for a guard to judge. */
export interface ExistingDecision {
  id: string;
  voided: boolean;
  status: AttendanceStatus;
  /** The role of whoever marked it, or null for an automatic row or a marker who is gone. */
  markedByRole: Role | null;
  /** The role of whoever voided it, or null. */
  voidedByRole: Role | null;
}

/** The last staff decision on the row: the void if it is voided, else the mark. */
export const lastDeciderRole = (row: Omit<ExistingDecision, 'status'>): Role | null => (row.voided ? row.voidedByRole : row.markedByRole);

const later = (a: Date, b: Date): Date => (a.getTime() >= b.getTime() ? a : b);

export const recordAttendance = async (tx: Prisma.TransactionClient, input: RecordAttendanceInput): Promise<{ id: string; outcome: RecordOutcome }> => {
  if (input.source === AttendanceSource.MANUAL && !input.staff) {
    throw new Error('A MANUAL attendance write needs the staff member who made it.');
  }
  const organizationId = input.organizationId ?? currentOrganizationId();
  await withAdvisoryLock(tx, 'attendance', organizationId, `${input.userId}:${input.classSessionId}`);

  const key = { userId_classSessionId: { userId: input.userId, classSessionId: input.classSessionId } };
  const existing = await tx.attendance.findUnique({
    where: key,
    select: {
      id: true, source: true, markedById: true, voidedAt: true, status: true, lastSeenAt: true, instituteId: true,
      markedBy: { select: { role: true } }, voidedBy: { select: { role: true } },
    },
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
    const instituteId = input.instituteId ?? input.fallbackInstituteId;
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
        ...(instituteId ? { instituteId } : {}),
        ...(input.snapshot ?? {}),
      },
      select: { id: true },
    });
    await audit(created.id, AUDIT_ACTION.ATTENDANCE_RECORDED, 'Attendance recorded', { source: input.source, status });
    return { id: created.id, outcome: 'CREATED' };
  }

  const lastSeenAt = later(input.at, existing.lastSeenAt);

  if (input.staff) {
    input.staff.guard?.({ id: existing.id, voided: existing.voidedAt !== null, status: existing.status, markedByRole: existing.markedBy?.role ?? null, voidedByRole: existing.voidedBy?.role ?? null });
    // A staff mark on a voided row brings it back; the original source is kept either way.
    const reinstating = existing.voidedAt !== null;
    await tx.attendance.update({
      where: { id: existing.id },
      data: {
        status: input.staff.status,
        markedById: input.staff.markedById,
        lastSeenAt,
        // A staff edit may fill in where it happened, never move what was recorded.
        ...(input.instituteId && !existing.instituteId ? { instituteId: input.instituteId } : {}),
        ...(reinstating ? { voidedAt: null, voidedById: null, voidReason: null } : {}),
      },
    });
    await audit(
      existing.id,
      reinstating ? AUDIT_ACTION.ATTENDANCE_REINSTATED : AUDIT_ACTION.ATTENDANCE_STAFF_MARKED,
      reinstating ? 'Voided attendance reinstated by staff' : 'Attendance marked by staff',
      { source: existing.source, previousStatus: existing.status, status: input.staff.status },
    );
    return { id: existing.id, outcome: reinstating ? 'REINSTATED' : 'STAFF_EDITED' };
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

export interface VoidAttendanceInput {
  attendanceId: string;
  actorId: string;
  /** Why the row is being voided (already checked against the owner's minimum length). */
  reason: string;
  context: AuditContext;
  /** Runs on the row under the lock, before anything changes; throws to refuse (a lower role may not undo a higher one). */
  guard?: (row: ExistingDecision) => void;
}

/**
 * Voids a row: it stays in the table with who, when and why, and drops out of every list, count and reconciliation. Taken under
 * the same per-student-and-session lock as every other write, so a void cannot race a scan or a mark. Voiding twice changes
 * nothing and says so (`ALREADY_VOIDED`), keeping the first reason.
 */
export const voidAttendanceRow = async (tx: Prisma.TransactionClient, input: VoidAttendanceInput): Promise<{ id: string; outcome: 'VOIDED' | 'ALREADY_VOIDED' }> => {
  const peek = await tx.attendance.findUnique({ where: { id: input.attendanceId }, select: { userId: true, classSessionId: true, organizationId: true } });
  if (!peek) throw new AppError('ATTENDANCE_NOT_FOUND', 404, 'Attendance record not found.');
  const organizationId = peek.organizationId ?? currentOrganizationId();
  await withAdvisoryLock(tx, 'attendance', organizationId, `${peek.userId}:${peek.classSessionId}`);

  const row = await tx.attendance.findUnique({
    where: { id: input.attendanceId },
    select: { id: true, status: true, source: true, voidedAt: true, markedBy: { select: { role: true } }, voidedBy: { select: { role: true } } },
  });
  if (!row) throw new AppError('ATTENDANCE_NOT_FOUND', 404, 'Attendance record not found.');
  input.guard?.({ id: row.id, voided: row.voidedAt !== null, status: row.status, markedByRole: row.markedBy?.role ?? null, voidedByRole: row.voidedBy?.role ?? null });
  if (row.voidedAt) return { id: row.id, outcome: 'ALREADY_VOIDED' };

  await tx.attendance.update({ where: { id: row.id }, data: { voidedAt: new Date(), voidedById: input.actorId, voidReason: input.reason } });
  await logInTransaction(tx, {
    action: AUDIT_ACTION.ATTENDANCE_VOIDED,
    description: 'Attendance voided by staff',
    targetType: 'Attendance',
    targetId: row.id,
    organizationId,
    metadata: { userId: peek.userId, classSessionId: peek.classSessionId, reason: input.reason, source: row.source, status: row.status },
    context: input.context,
  });
  return { id: row.id, outcome: 'VOIDED' };
};
