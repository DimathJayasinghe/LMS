import { AttendanceSource, AttendanceStatus, Prisma, Role } from '@prisma/client';
import { getNow } from '@/services/clock.service';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { logger } from '@/config/logger';
import { assertCourseAccess } from '@/services/class.service';
import { assertStudentContentAccess } from '@/services/access.service';
import { resolveStudentByCode } from '@/services/scan-code.service';
import { recordAttendance } from '@/services/attendance-writer.service';
import { assertScanAllowed, evaluateScan, type ScanContext } from '@/services/scan-context.service';
import { assertMayOverrideWindow, gateScanWindow, readScanPolicy } from '@/services/scan-window.service';
import { resolveOpenSessionForStudent, type ScanSession } from '@/services/scan-session-resolver.service';
import { logInTransaction } from '@/services/audit.service';
import { AUDIT_ACTION, DEFAULT_ORGANIZATION_ID } from '@/utils/constants';
import type { AuthenticatedUser } from '@/types/auth.types';
import type { AuditContext } from '@/types/audit.types';
import type { ScanBarcodeInput, ManualAttendanceInput, AttendanceQuery } from '@/schemas/attendance.schema';

// ─── Return type for attendance records ──────────────────────
interface AttendanceRecord {
  id: string;
  source: AttendanceSource;
  scannedAt: Date;
  lastSeenAt: Date;
  userId: string;
  classSessionId: string;
  createdAt: Date;
  updatedAt: Date;
  user?: { id: string; name: string; indexNumber: number; profileImage?: string | null };
  classSession?: { id: string; title: string; date: Date; courseId: string };
}

/** A history row as served to the reader of one student's attendance. */
type AttendanceHistoryRecord = Omit<AttendanceRecord, 'user'> & {
  user?: { id: string; name: string; indexNumber: number };
};

const attendanceSelect = {
  id: true,
  source: true,
  scannedAt: true,
  lastSeenAt: true,
  userId: true,
  classSessionId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AttendanceSelect;

// Per-student history: only the identity fields the reader needs (no email or barcode).
const attendanceStudentViewSelect = {
  ...attendanceSelect,
  user: { select: { id: true, name: true, indexNumber: true } },
  classSession: { select: { id: true, title: true, date: true, courseId: true } },
} satisfies Prisma.AttendanceSelect;

const attendanceWithRelationsSelect = {
  ...attendanceSelect,
  // Whose attendance it is, nothing more: contact details and the card code are not part of an attendance list.
  user: { select: { id: true, name: true, indexNumber: true } },
  classSession: { select: { id: true, title: true, date: true, courseId: true } },
} satisfies Prisma.AttendanceSelect;

// The scanner also shows the student's photo so the clerk can compare faces at the door.
const scanSelect = {
  ...attendanceWithRelationsSelect,
  status: true,
  voidedAt: true,
  user: { select: { ...attendanceWithRelationsSelect.user.select, profileImage: true } },
} satisfies Prisma.AttendanceSelect;

/** What happened to the row: written, refreshed (already there), or left voided by staff. */
export type ScanOutcome = 'CREATED' | 'REPLACED' | 'REFRESHED' | 'VOIDED';

/** What the scanner shows after a scan: the enrollment and fee state, the session credited, and the face to compare. */
export type ScanResult = {
  attendance: AttendanceRecord;
  outcome: ScanOutcome;
  context: ScanContext & {
    late: boolean;
    session: { id: string; title: string; courseName: string; courseId: string };
    student: { name: string; indexNumber: number; profileImage: string | null };
  };
};

// ─── Helpers ─────────────────────────────────────────────────

const ensureClassSessionExists = async (
  sessionId: string,
): Promise<ScanSession & { deletedAt: Date | null; timetableSlot: { instituteId: string | null } | null }> => {
  const found = await prisma.classSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      title: true,
      courseId: true,
      date: true,
      durationMinutes: true,
      deletedAt: true,
      timetableSlot: { select: { instituteId: true } },
      course: { select: { name: true, organizationId: true } },
    },
  });

  if (!found || found.deletedAt) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found or has been deleted.');
  }

  const { course, ...rest } = found;
  return { ...rest, courseName: course.name, organizationId: course.organizationId ?? DEFAULT_ORGANIZATION_ID };
};

// ─── Barcode Scan ────────────────────────────────────────────
// The front desk or the owner scans a student's code at the physical entrance. Without a chosen session (auto mode, D-OPS-3)
// the student's own open session at the branch is credited. Check order: structural refusals, then the scan window, then
// session resolution, then the warnings (D-ACCESS-3). Anything refused writes nothing.

export const scanBarcode = async (input: ScanBarcodeInput, actor: AuthenticatedUser, auditContext: AuditContext): Promise<ScanResult> => {
  assertMayOverrideWindow(actor, input.overrideReason);
  const chosen = input.classSessionId ? await ensureClassSessionExists(input.classSessionId) : null;

  const institute = await prisma.institute.findUnique({
    where: { id: input.instituteId },
    select: { id: true, isActive: true, organizationId: true },
  });

  if (!institute || !institute.isActive) {
    throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found or inactive.');
  }

  if (chosen?.timetableSlot?.instituteId && chosen.timetableSlot.instituteId !== input.instituteId) {
    throw new AppError(
      'SESSION_INSTITUTE_MISMATCH',
      409,
      'This class session is scheduled at a different institute.',
    );
  }

  // One resolver for both code kinds: a code held by several students is refused, never guessed.
  const { student } = await resolveStudentByCode(input.barcode);

  if (student.deletedAt) {
    throw new AppError('STUDENT_DEACTIVATED', 403, 'This student account has been deactivated.');
  }

  if (student.role !== Role.STUDENT) {
    throw new AppError('INVALID_ROLE_FOR_ATTENDANCE', 400, 'Attendance can only be marked for students.');
  }

  const organizationId = chosen?.organizationId ?? institute.organizationId ?? DEFAULT_ORGANIZATION_ID;
  const now = await getNow(organizationId);
  const policy = await readScanPolicy(organizationId);
  const session: ScanSession = chosen ?? (await resolveOpenSessionForStudent({ studentId: student.id, instituteId: input.instituteId, organizationId, now, policy }));
  const gate = gateScanWindow(session, now, policy, actor, input.overrideReason);

  // The door warns about enrollment and fees and records them; only the organization's policies refuse.
  const { context, block } = await evaluateScan({ studentId: student.id, courseId: session.courseId, organizationId: session.organizationId, now });
  assertScanAllowed(block);

  // One writer for every source: rapid scans settle to one row, the snapshot is taken on the first scan only, and a scan is the
  // strongest automatic source (it replaces a live join or a recording watch, never a row staff touched).
  const { record, written } = await prisma.$transaction(async (tx) => {
    if (gate.overridden) {
      await logInTransaction(tx, {
        action: AUDIT_ACTION.SCAN_WINDOW_OVERRIDDEN,
        description: 'Scan accepted outside the scan window by the owner',
        targetType: 'ClassSession',
        targetId: session.id,
        organizationId: session.organizationId,
        metadata: { userId: student.id, reason: input.overrideReason ?? '', opensAt: gate.window.opensAt.toISOString(), closesAt: gate.window.closesAt.toISOString() },
        context: auditContext,
      });
    }
    const result = await recordAttendance(tx, {
      userId: student.id,
      classSessionId: session.id,
      organizationId: session.organizationId,
      source: input.source,
      at: now,
      status: gate.late ? AttendanceStatus.LATE : AttendanceStatus.PRESENT,
      context: auditContext,
      instituteId: input.instituteId,
      snapshot: { enrollmentStateAtScan: context.enrollmentState, paidAtScan: context.paidThisMonth },
    });
    return { record: await tx.attendance.findUniqueOrThrow({ where: { id: result.id }, select: scanSelect }), written: result.outcome };
  });

  const { voidedAt, ...attendance } = record;
  const { profileImage, name, indexNumber } = attendance.user;
  return {
    attendance,
    // A voided row is not reinstated by a scan, so the door must not say it was recorded.
    outcome: voidedAt ? 'VOIDED' : written === 'STAFF_EDITED' ? 'REFRESHED' : written,
    context: {
      ...context,
      // The row's own status, not this scan's time: a repeat scan after the late mark must not make an on-time row look late.
      late: attendance.status === AttendanceStatus.LATE,
      session: { id: session.id, title: session.title, courseName: session.courseName, courseId: session.courseId },
      student: { name, indexNumber, profileImage },
    },
  };
};

// ─── Zoom Webhook ────────────────────────────────────────────
// Zoom fires a webhook when a participant joins a meeting.
// A student may reconnect 45+ times — upsert keeps it to 1 record.

export const handleZoomWebhook = async (
  meetingId: string,
  participantEmail: string | undefined,
  joinTime: Date | undefined,
): Promise<AttendanceRecord | null> => {
  // Match the Zoom meeting ID to a class session
  const classSession = await prisma.classSession.findFirst({
    where: { zoomMeetingId: meetingId, deletedAt: null },
    select: { id: true, course: { select: { organizationId: true } } },
  });

  if (!classSession) {
    // Not an error — Zoom may fire webhooks for meetings we don't track
    logger.warn({ meetingId }, 'Zoom webhook received for unknown meeting ID — ignoring.');
    return null;
  }

  // Identify the student by their email
  if (!participantEmail) {
    logger.warn({ meetingId }, 'Zoom webhook missing participant email — cannot match student.');
    return null;
  }

  const student = await prisma.user.findFirst({
    where: { email: participantEmail, deletedAt: null, role: Role.STUDENT },
    select: { id: true },
  });

  if (!student) {
    // Non-student participants (admins, guests) — silently ignore
    logger.info({ meetingId, participantEmail }, 'Zoom participant is not a registered student — skipping.');
    return null;
  }

  const now = joinTime ?? new Date();

  // 45 rapid reconnects still settle to one row: the writer only refreshes lastSeenAt after the first, and never lowers a stronger
  // source (a door scan) or touches a row staff marked. The student is the actor of their own join.
  return prisma.$transaction(async (tx) => {
    const { id } = await recordAttendance(tx, {
      userId: student.id,
      classSessionId: classSession.id,
      organizationId: classSession.course?.organizationId ?? null,
      source: AttendanceSource.ZOOM_WEBHOOK,
      at: now,
      context: { actorId: student.id, actorRole: Role.STUDENT },
    });
    return tx.attendance.findUniqueOrThrow({ where: { id }, select: attendanceSelect });
  });
};

// ─── Manual Attendance ───────────────────────────────────────
// Admin can manually mark a student as present (e.g., reconciliation)

export const markManualAttendance = async (input: ManualAttendanceInput, actor: AuthenticatedUser, auditContext: AuditContext): Promise<AttendanceRecord> => {
  // Re-checked here as well as at the route: who may write what is decided where the row is written.
  if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only the front desk or the owner can mark attendance by hand.');
  }
  const session = await ensureClassSessionExists(input.classSessionId);

  const student = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, deletedAt: true, role: true },
  });

  if (!student) {
    throw new AppError('USER_NOT_FOUND', 404, 'Student not found.');
  }

  if (student.deletedAt) {
    throw new AppError('STUDENT_DEACTIVATED', 403, 'This student account has been deactivated.');
  }

  if (student.role !== Role.STUDENT) {
    throw new AppError('INVALID_ROLE_FOR_ATTENDANCE', 400, 'Attendance can only be marked for students.');
  }

  // A staff mark is never refused for enrollment or fees; the state is only recorded, as at the door.
  const now = await getNow(session.organizationId);
  const { context } = await evaluateScan({ studentId: input.userId, courseId: session.courseId, organizationId: session.organizationId, now });

  return prisma.$transaction(async (tx) => {
    const { id } = await recordAttendance(tx, {
      userId: input.userId,
      classSessionId: input.classSessionId,
      organizationId: session.organizationId,
      source: AttendanceSource.MANUAL,
      at: now,
      context: auditContext,
      staff: { markedById: actor.userId, status: AttendanceStatus.PRESENT },
      snapshot: { enrollmentStateAtScan: context.enrollmentState, paidAtScan: context.paidThisMonth },
    });
    return tx.attendance.findUniqueOrThrow({ where: { id }, select: attendanceWithRelationsSelect });
  });
};

// ─── Video Attendance ────────────────────────────────────────
// Mark attendance when a student watches a recorded class video.
// Source is MANUAL since it's triggered by the system on video watch.

export const markVideoAttendance = async (
  actor: AuthenticatedUser,
  classSessionId: string,
): Promise<AttendanceRecord> => {
  const session = await ensureClassSessionExists(classSessionId);

  // A student can only mark video-attendance for a course they're enrolled in.
  // (Payment is already enforced when the stream token is issued, so enrollment
  // is the right gate here.) Non-students fall through the assertion.
  await assertStudentContentAccess(actor, session.courseId, { requirePaid: false });

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const { id } = await recordAttendance(tx, {
      userId: actor.userId,
      classSessionId,
      organizationId: session.organizationId,
      source: AttendanceSource.ZOOM_WEBHOOK, // Video attendance uses the same source as online until the VIDEO source is switched on (Wave 2 T25)
      at: now,
      context: { actorId: actor.userId, actorRole: actor.role },
    });
    return tx.attendance.findUniqueOrThrow({ where: { id }, select: attendanceSelect });
  });
};

// ─── Get Attendance for a Class Session ──────────────────────

export const getAttendanceBySession = async (
  sessionId: string,
  actor: AuthenticatedUser,
): Promise<AttendanceRecord[]> => {
  const session = await ensureClassSessionExists(sessionId);
  await assertCourseAccess(session.courseId, actor);

  return prisma.attendance.findMany({
    where: { classSessionId: sessionId, voidedAt: null },
    select: attendanceWithRelationsSelect,
    orderBy: { scannedAt: 'asc' },
  });
};

// ─── Get Attendance for All Sessions in a Course ─────────────

export const getAttendanceByCourse = async (
  courseId: string,
  query: AttendanceQuery,
  actor: AuthenticatedUser,
): Promise<{ records: AttendanceRecord[]; total: number }> => {
  // Throws CLASS_NOT_FOUND (404) if missing, FORBIDDEN_COURSE (403) if a
  // TEACHER doesn't own it. SUPER_ADMIN/ADMIN pass through unchecked.
  await assertCourseAccess(courseId, actor);

  const where: Prisma.AttendanceWhereInput = {
    voidedAt: null,
    classSession: { courseId, deletedAt: null },
  };

  const [records, total] = await Promise.all([
    prisma.attendance.findMany({
      where,
      select: attendanceWithRelationsSelect,
      orderBy: { scannedAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.attendance.count({ where }),
  ]);

  return { records, total };
};

// ─── Get Attendance History for a Student ────────────────────

export const getStudentAttendance = async (
  userId: string,
  actor: AuthenticatedUser,
  query: AttendanceQuery,
): Promise<{ records: AttendanceHistoryRecord[]; total: number }> => {
  // Role gate first, before any lookup. Markers have no use for attendance history.
  if (actor.role === Role.MARKER) {
    throw new AppError('FORBIDDEN_ROLE', 403, 'You do not have permission to view attendance history.');
  }
  // Students can only view their own attendance.
  if (actor.role === Role.STUDENT && actor.userId !== userId) {
    throw new AppError('FORBIDDEN', 403, 'You can only view your own attendance history.');
  }

  const student = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, deletedAt: true },
  });

  // A staff id is indistinguishable from a missing one. Owner and front desk may
  // still read a deactivated student's history (it survives deactivation).
  const readsDeleted = actor.role === Role.SUPER_ADMIN || actor.role === Role.ADMIN;
  if (!student || student.role !== Role.STUDENT || (student.deletedAt && !readsDeleted)) {
    throw new AppError('USER_NOT_FOUND', 404, 'Student not found.');
  }

  const where: Prisma.AttendanceWhereInput = {
    userId,
    voidedAt: null,
    classSession: {
      deletedAt: null,
      // A teacher sees only rows from the courses they teach.
      ...(actor.role === Role.TEACHER ? { course: { teacherId: actor.userId } } : {}),
    },
  };

  const [records, total] = await Promise.all([
    prisma.attendance.findMany({
      where,
      select: attendanceStudentViewSelect,
      orderBy: { scannedAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.attendance.count({ where }),
  ]);

  return { records, total };
};
