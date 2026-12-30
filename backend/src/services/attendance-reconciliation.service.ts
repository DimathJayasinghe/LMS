import { AttendanceSource, Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { assertCourseAccess } from '@/services/class.service';
import { recordAttendance } from '@/services/attendance-writer.service';
import { assertSessionNotCancelled } from '@/services/attendance-session.service';
import { AppError } from '@/utils/app-error';
import {
  buildReconciliationPreview,
  collectParticipantIdentifiers,
  type ReconciledParticipant,
  type UnmatchedParticipant,
} from '@/utils/attendance-reconciliation';
import { listPastMeetingParticipants } from '@/utils/zoom-attendance';
import type { AuthenticatedUser } from '@/types/auth.types';

export interface AttendanceReconciliation {
  sessionId: string;
  zoomMeetingId: string;
  summary: {
    zoomRows: number;
    matchedStudents: number;
    alreadyRecorded: number;
    missing: number;
    unmatched: number;
    ignored: number;
  };
  participants: ReconciledParticipant[];
  unmatched: UnmatchedParticipant[];
}

/** Students written per transaction when applying a Zoom reconciliation. */
const RECONCILE_CHUNK_SIZE = 50;
/** Each chunk is about 4 queries per student; the Prisma default of 5 s is too tight on a loaded database. */
const RECONCILE_TX_TIMEOUT_MS = 30_000;

const loadPreview = async (
  sessionId: string,
  actor: AuthenticatedUser,
): Promise<{ preview: AttendanceReconciliation; organizationId: string | null }> => {
  if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.TEACHER) {
    throw new AppError('FORBIDDEN', 403, 'Only course teachers can reconcile Zoom attendance.');
  }

  const session = await prisma.classSession.findUnique({
    where: { id: sessionId },
    select: { id: true, courseId: true, zoomMeetingId: true, deletedAt: true, cancelledAt: true, course: { select: { organizationId: true } } },
  });
  if (!session || session.deletedAt) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found or has been deleted.');
  }
  await assertCourseAccess(session.courseId, actor);
  assertSessionNotCancelled(session);
  if (!session.zoomMeetingId) {
    throw new AppError('LIVE_CLASS_NOT_SCHEDULED', 409, 'This session has no Zoom meeting to reconcile.');
  }

  const zoomRows = await listPastMeetingParticipants(session.zoomMeetingId);
  const { emails, indexNumbers } = collectParticipantIdentifiers(zoomRows);
  const identityFilters: Prisma.UserWhereInput[] = [
    ...(emails.length > 0 ? [{ email: { in: emails, mode: 'insensitive' as const } }] : []),
    ...(indexNumbers.length > 0 ? [{ indexNumber: { in: indexNumbers } }] : []),
  ];

  const [users, recorded] = await Promise.all([
    identityFilters.length > 0
      ? prisma.user.findMany({
          where: { deletedAt: null, OR: identityFilters },
          select: {
            id: true,
            name: true,
            email: true,
            indexNumber: true,
            role: true,
            enrollments: {
              where: { courseId: session.courseId, isActive: true },
              select: { id: true },
              take: 1,
            },
          },
        })
      : [],
    // Voided rows count as recorded on purpose: a staff member decided that row, and reconciliation never brings it back.
    prisma.attendance.findMany({ where: { classSessionId: sessionId }, select: { userId: true } }),
  ]);
  const preview = buildReconciliationPreview(
    zoomRows,
    users.map(({ enrollments, ...user }) => ({
      ...user,
      isEnrolled: enrollments.length > 0,
    })),
    new Set(recorded.map((row) => row.userId)),
  );
  const alreadyRecorded = preview.participants.filter((row) => row.status === 'RECORDED').length;

  const reconciliation: AttendanceReconciliation = {
    sessionId,
    zoomMeetingId: session.zoomMeetingId,
    summary: {
      zoomRows: zoomRows.length,
      matchedStudents: preview.participants.length,
      alreadyRecorded,
      missing: preview.participants.length - alreadyRecorded,
      unmatched: preview.unmatched.length,
      ignored: preview.ignored,
    },
    participants: preview.participants,
    unmatched: preview.unmatched,
  };
  return { preview: reconciliation, organizationId: session.course?.organizationId ?? null };
};

export const previewZoomAttendance = async (sessionId: string, actor: AuthenticatedUser): Promise<AttendanceReconciliation> => (await loadPreview(sessionId, actor)).preview;

export const reconcileZoomAttendance = async (
  sessionId: string,
  actor: AuthenticatedUser,
): Promise<AttendanceReconciliation & { applied: number }> => {
  const { preview, organizationId } = await loadPreview(sessionId, actor);
  const missing = preview.participants.filter((row) => row.status === 'MISSING');

  // Through the one writer, a chunk per transaction: a student who scanned in meanwhile keeps the stronger source, a row staff
  // touched stays locked, and only rows that did not exist count as applied. Chunks keep each transaction (and the advisory locks
  // it holds) short for a big class; a failed chunk leaves the earlier ones applied and a repeat run finishes the rest.
  let applied = 0;
  for (let from = 0; from < missing.length; from += RECONCILE_CHUNK_SIZE) {
    const chunk = missing.slice(from, from + RECONCILE_CHUNK_SIZE);
    applied += await prisma.$transaction(async (tx) => {
      let created = 0;
      for (const row of chunk) {
        const result = await recordAttendance(tx, {
          userId: row.userId,
          classSessionId: sessionId,
          organizationId,
          source: AttendanceSource.ZOOM_WEBHOOK,
          at: row.lastLeaveAt,
          scannedAt: row.firstJoinAt,
          context: { actorId: actor.userId, actorRole: actor.role },
        });
        if (result.outcome === 'CREATED') created += 1;
      }
      return created;
    }, { timeout: RECONCILE_TX_TIMEOUT_MS });
  }

  return { ...preview, applied };
};
