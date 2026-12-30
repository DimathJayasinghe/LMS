import { AttendanceSource, AttendanceStatus, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { getNow } from '@/services/clock.service';
import { assertCourseAccess } from '@/services/class.service';
import { createSettingsReader } from '@/services/settings.service';
import { evaluateScan } from '@/services/scan-context.service';
import { readScanPolicy } from '@/services/scan-window.service';
import { assertSessionAtBranch, assertSessionNotCancelled, ensureClassSessionExists } from '@/services/attendance-session.service';
import { attendanceWithRelationsSelect, type AttendanceRecord } from '@/services/attendance.service';
import { lastDeciderRole, recordAttendance, voidAttendanceRow, type ExistingDecision } from '@/services/attendance-writer.service';
import { checkLateExcuse, checkMark, checkVoid, mayOverrideDecision, type CorrectionPolicy, type PolicyRefusal } from '@/utils/attendance-correction-policy';
import { scanWindowOf } from '@/utils/scan-window';
import type { AuthenticatedUser } from '@/types/auth.types';
import type { AuditContext } from '@/types/audit.types';
import type { ManualAttendanceInput, VoidAttendanceInput } from '@/schemas/attendance.schema';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * Staff writes to attendance after the fact: marking a student present, late or excused, and voiding a wrong row (D-EXAMS-8,
 * D-ACCESS-5). The role, status and time rules live in `attendance-correction-policy.ts`; this file loads what they need, orders
 * the checks, and writes through the one attendance writer. Check order (a teacher of another class learns nothing at any step):
 * role, row or session exists, course access, cancelled, branch, the owner's teacher switch, the target student, the time window, the reason.
 */
const STAFF_ROLES: Role[] = [Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER];

const refuse = (refusal: PolicyRefusal): never => {
  throw new AppError(refusal.code, refusal.statusCode, refusal.message);
};

const assertStaff = (actor: AuthenticatedUser): void => {
  if (!STAFF_ROLES.includes(actor.role)) throw new AppError('FORBIDDEN', 403, 'You do not have permission to change attendance.');
};

const readPolicy = async (organizationId: string): Promise<CorrectionPolicy & { teacherMayMark: boolean; voidReasonMinLength: number }> => {
  const read = createSettingsReader(organizationId);
  const [correctionWindowHours, frontDeskWindowHours, excuseWindowDays, frontDeskMayExcuse, teacherMayMark, voidReasonMinLength] = await Promise.all([
    read('attendance.correctionWindowHours'),
    read('attendance.frontDeskWindowHours'),
    read('attendance.excuseWindowDays'),
    read('attendance.excuse.frontDeskMay'),
    read('attendance.teacherMayMark'),
    read('attendance.voidReasonMinLength'),
  ]);
  return { correctionWindowHours, frontDeskWindowHours, excuseWindowDays, frontDeskMayExcuse, teacherMayMark, voidReasonMinLength };
};

/** The owner's switch back to "teachers cannot write attendance"; it blocks marking and voiding alike. */
const assertTeacherMayWrite = (actor: AuthenticatedUser, teacherMayMark: boolean): void => {
  if (actor.role === Role.TEACHER && !teacherMayMark) {
    throw new AppError('TEACHER_MARKING_DISABLED', 403, 'Teachers cannot change attendance. Ask the owner or the front desk.');
  }
};

/** A row last decided by a higher role is not for a lower one to change (owner over teacher over front desk). */
const decisionGuard = (actor: AuthenticatedUser) => (row: ExistingDecision): void => {
  if (!mayOverrideDecision(actor.role, lastDeciderRole(row))) {
    throw new AppError('ATTENDANCE_DECIDED_BY_HIGHER_ROLE', 403, 'This attendance was decided by someone with more authority. Ask them.');
  }
};

// ─── Mark ────────────────────────────────────────────────────

export const markManualAttendance = async (input: ManualAttendanceInput, actor: AuthenticatedUser, auditContext: AuditContext): Promise<AttendanceRecord> => {
  assertStaff(actor);
  const session = await ensureClassSessionExists(input.classSessionId);
  if (actor.role === Role.TEACHER) await assertCourseAccess(session.courseId, actor);
  assertSessionNotCancelled(session);
  if (input.instituteId) await assertSessionAtBranch(input.instituteId, session);
  const policy = await readPolicy(session.organizationId);
  assertTeacherMayWrite(actor, policy.teacherMayMark);

  // A teacher gets one answer for every way the target can be wrong (unknown, not a student, deactivated, not in this class), so
  // they cannot use this to tell a staff id from a student id. The owner and the front desk keep the specific reasons.
  if (actor.role === Role.TEACHER) {
    const inClass = await prisma.user.findFirst({
      where: { id: input.userId, role: Role.STUDENT, deletedAt: null, enrollments: { some: { courseId: session.courseId, isActive: true } } },
      select: { id: true },
    });
    if (!inClass) throw new AppError('STUDENT_NOT_IN_CLASS', 404, 'That student is not in this class.');
  } else {
    const student = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true, deletedAt: true, role: true } });
    if (!student) throw new AppError('USER_NOT_FOUND', 404, 'Student not found.');
    if (student.deletedAt) throw new AppError('STUDENT_DEACTIVATED', 403, 'This student account has been deactivated.');
    if (student.role !== Role.STUDENT) throw new AppError('INVALID_ROLE_FOR_ATTENDANCE', 400, 'Attendance can only be marked for students.');
  }

  const status = input.status ?? AttendanceStatus.PRESENT;
  const now = await getNow(session.organizationId);
  const { opensBeforeStartMinutes, lateAfterStartMinutes, closesAfterEndMinutes } = await readScanPolicy(session.organizationId);
  const { opensAt } = scanWindowOf(session.date, session.durationMinutes, { opensBeforeStartMinutes, lateAfterStartMinutes, closesAfterEndMinutes });
  const refusal = checkMark(actor.role, status, { start: session.date, scanOpensAt: opensAt }, now, policy);
  if (refusal) refuse(refusal);

  // A staff mark is never refused for enrollment or fees; the state is only recorded, as at the door.
  const { context } = await evaluateScan({ studentId: input.userId, courseId: session.courseId, organizationId: session.organizationId, now });

  const guard = (row: ExistingDecision): void => {
    decisionGuard(actor)(row);
    const late = checkLateExcuse(actor.role, status, session.date, now, policy, row);
    if (late) refuse(late);
  };

  // Where the student was: what the desk says, else (for a new row only) the class's own branch. Someone excused was not there.
  const branch = status === AttendanceStatus.EXCUSED ? {} : { instituteId: input.instituteId, fallbackInstituteId: session.timetableSlot?.instituteId ?? undefined };

  return prisma.$transaction(async (tx) => {
    const { id } = await recordAttendance(tx, {
      ...branch,
      userId: input.userId,
      classSessionId: input.classSessionId,
      organizationId: session.organizationId,
      source: AttendanceSource.MANUAL,
      at: now,
      context: auditContext,
      staff: { markedById: actor.userId, status, guard },
      snapshot: { enrollmentStateAtScan: context.enrollmentState, paidAtScan: context.paidThisMonth },
    });
    return tx.attendance.findUniqueOrThrow({ where: { id }, select: attendanceWithRelationsSelect });
  });
};

// ─── Void ────────────────────────────────────────────────────

export type VoidResult = AttendanceRecord & { voidedAt: Date | null; voidReason: string | null; outcome: 'VOIDED' | 'ALREADY_VOIDED' };

export const voidAttendance = async (attendanceId: string, input: VoidAttendanceInput, actor: AuthenticatedUser, auditContext: AuditContext): Promise<VoidResult> => {
  assertStaff(actor);
  const row = await prisma.attendance.findUnique({
    where: { id: attendanceId },
    select: { id: true, classSession: { select: { date: true, courseId: true, course: { select: { organizationId: true } } } } },
  });
  if (!row) throw new AppError('ATTENDANCE_NOT_FOUND', 404, 'Attendance record not found.');
  const { date, courseId, course } = row.classSession;
  if (actor.role === Role.TEACHER) await assertCourseAccess(courseId, actor);
  const organizationId = course.organizationId ?? currentOrganizationId();
  const policy = await readPolicy(organizationId);
  assertTeacherMayWrite(actor, policy.teacherMayMark);

  const now = await getNow(organizationId);
  const refusal = checkVoid(actor.role, date, now, policy);
  if (refusal) refuse(refusal);

  // The minimum length is the owner's setting, so it is judged here (422) rather than in the request schema (400).
  const reason = input.reason.trim();
  if (reason.length < policy.voidReasonMinLength) {
    throw new AppError('VOID_REASON_TOO_SHORT', 422, `Give a reason of at least ${policy.voidReasonMinLength} characters.`);
  }

  return prisma.$transaction(async (tx) => {
    const { id, outcome } = await voidAttendanceRow(tx, { attendanceId, actorId: actor.userId, reason, context: auditContext, guard: decisionGuard(actor) });
    const record = await tx.attendance.findUniqueOrThrow({ where: { id }, select: { ...attendanceWithRelationsSelect, voidedAt: true, voidReason: true } });
    return { ...record, outcome };
  });
};
