import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import type { ScanSession } from '@/services/scan-session-resolver.service';
import { currentOrganizationId } from '@/utils/tenant-context';

/** A live class session with what every attendance write needs: its course, organization, start and length, and its branch (via the slot). */
export type AttendanceSession = ScanSession & { deletedAt: Date | null; cancelledAt: Date | null; timetableSlot: { instituteId: string | null } | null };

export const ensureClassSessionExists = async (sessionId: string): Promise<AttendanceSession> => {
  const found = await prisma.classSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      title: true,
      courseId: true,
      date: true,
      durationMinutes: true,
      deletedAt: true,
      cancelledAt: true,
      timetableSlot: { select: { instituteId: true } },
      course: { select: { name: true, organizationId: true } },
    },
  });

  if (!found || found.deletedAt) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found or has been deleted.');
  }

  const { course, ...rest } = found;
  return { ...rest, courseName: course.name, organizationId: course.organizationId ?? currentOrganizationId() };
};

/** For every write and live-class action. Reading what was already recorded stays possible. */
export const assertSessionNotCancelled = (session: { cancelledAt: Date | null }): void => {
  if (session.cancelledAt) {
    throw new AppError('SESSION_CANCELLED', 409, 'This class was cancelled. Restore it first.');
  }
};

/** A branch is checked the same way at the door and for a mark by hand: open, of the session's organization, and the slot's own if it names one. */
export const assertSessionAtBranch = async (instituteId: string, session: AttendanceSession | null): Promise<{ organizationId: string | null }> => {
  const institute = await prisma.institute.findUnique({ where: { id: instituteId }, select: { id: true, isActive: true, organizationId: true } });
  const otherOrganization = Boolean(session && institute?.organizationId && institute.organizationId !== session.organizationId);
  if (!institute || !institute.isActive || otherOrganization) {
    throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found or inactive.');
  }
  if (session?.timetableSlot?.instituteId && session.timetableSlot.instituteId !== instituteId) {
    throw new AppError('SESSION_INSTITUTE_MISMATCH', 409, 'This class session is scheduled at a different institute.');
  }
  return institute;
};
