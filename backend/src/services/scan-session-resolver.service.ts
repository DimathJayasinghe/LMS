import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { positionInWindow, scanWindowOf } from '@/utils/scan-window';
import type { ScanPolicy } from '@/services/scan-window.service';

/**
 * Student-centric session resolution (D-OPS-3). With the student known and a branch chosen, the session to credit is one of
 * the student's own: a session of a course they are actively enrolled in, scheduled at this branch, whose scan window is open
 * now. A session is "at the branch" when its timetable slot names the institute, whatever the class type (an online class run
 * from a centre is offered there). A session with no timetable slot, or a slot with no institute (ad hoc and branch-less online
 * sessions), has no known location and is only reachable by a manual pick; Wave 2 gives the session its own branch.
 */
export interface ScanSession {
  id: string;
  title: string;
  courseName: string;
  courseId: string;
  organizationId: string;
  date: Date;
  durationMinutes: number;
}

/** Longest a session can have been running and still be inside its window; keeps the lookup to a day or two of rows. */
const LOOKBACK_HOURS = 48;
const HOUR_MS = 3_600_000;

export interface ResolveAutoInput {
  studentId: string;
  instituteId: string;
  organizationId: string;
  now: Date;
  policy: ScanPolicy;
}

export const resolveOpenSessionForStudent = async ({ studentId, instituteId, organizationId, now, policy }: ResolveAutoInput): Promise<ScanSession> => {
  if (!policy.autoMode) {
    throw new AppError('SESSION_REQUIRED', 400, 'Choose the class session to scan into.');
  }

  const rows = await prisma.classSession.findMany({
    where: {
      deletedAt: null,
      cancelledAt: null,
      date: {
        gte: new Date(now.getTime() - LOOKBACK_HOURS * HOUR_MS),
        lte: new Date(now.getTime() + policy.opensBeforeStartMinutes * 60_000),
      },
      timetableSlot: { instituteId },
      course: { isActive: true, enrollments: { some: { userId: studentId, isActive: true } } },
    },
    select: { id: true, title: true, date: true, durationMinutes: true, courseId: true, course: { select: { name: true, organizationId: true } } },
    orderBy: { date: 'asc' },
  });

  const open: ScanSession[] = rows
    .filter((row) => positionInWindow(scanWindowOf(row.date, row.durationMinutes, policy), now) === 'OPEN')
    .map((row) => ({
      id: row.id,
      title: row.title,
      courseName: row.course.name,
      courseId: row.courseId,
      organizationId: row.course.organizationId ?? organizationId,
      date: row.date,
      durationMinutes: row.durationMinutes,
    }));

  if (open.length === 1) return open[0]!;

  if (open.length === 0) {
    throw new AppError('NO_OPEN_SESSION_HERE', 404, 'This student is not enrolled in any class open at this branch right now.');
  }

  throw new AppError('SESSION_CHOICE_REQUIRED', 409, 'This student has more than one class open here. Choose one.', {
    candidates: open.map((s) => ({
      id: s.id,
      title: s.title,
      courseName: s.courseName,
      startsAt: s.date,
      endsAt: new Date(s.date.getTime() + s.durationMinutes * 60_000),
    })),
  });
};
