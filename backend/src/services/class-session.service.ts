import { ClassType, Prisma, Role, VideoStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { hasPrismaCode } from '@/utils/prisma-error';
import type { AuthenticatedUser } from '@/types/auth.types';
import type {
  CreateClassSessionInput,
  ListClassSessionsQuery,
  UpdateClassSessionInput,
} from '@/schemas/class-session.schema';
import { assertCourseAccess } from '@/services/class.service';
import { assertStudentContentAccess } from '@/services/access.service';
import { getNow } from '@/services/clock.service';
import { logInTransaction } from '@/services/audit.service';
import { AUDIT_ACTION } from '@/utils/constants';
import type { AuditContext } from '@/types/audit.types';
import * as StreamService from '@/services/stream.service';
import { currentOrganizationId } from '@/utils/tenant-context';

export interface ClassSessionSummary {
  id: string;
  title: string;
  description: string | null;
  classType: ClassType | null;
  date: Date;
  durationMinutes: number;
  zoomMeetingId: string | null;
  liveScheduled: boolean;
  hasRecording: boolean;
  courseId: string;
  instituteId: string | null;
  deletedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const classSessionSelect = {
  id: true,
  title: true,
  description: true,
  classType: true,
  date: true,
  durationMinutes: true,
  zoomMeetingId: true,
  courseId: true,
  // The session's branch is its slot's until Wave 2 puts one on the session itself.
  timetableSlot: { select: { instituteId: true } },
  deletedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
  // Only a boolean leaves the service: staff who cannot open recordings still see
  // whether one exists without learning anything about it.
  _count: { select: { videoRecordings: { where: { status: VideoStatus.READY } } } },
} satisfies Prisma.ClassSessionSelect;

type ClassSessionRow = Prisma.ClassSessionGetPayload<{ select: typeof classSessionSelect }>;

export const presentSession = (
  { _count, timetableSlot, ...session }: ClassSessionRow,
  actor: AuthenticatedUser,
): ClassSessionSummary => ({
  ...session,
  instituteId: timetableSlot?.instituteId ?? null,
  liveScheduled: Boolean(session.zoomMeetingId),
  hasRecording: _count.videoRecordings > 0,
  // Operational staff need the provider meeting number for attendance reconciliation.
  // Students only need the boolean state; the token endpoint supplies credentials after
  // its enrolled + paid check. Markers are denied session reads below.
  zoomMeetingId: actor.role === Role.STUDENT ? null : session.zoomMeetingId,
  // Why a class was cancelled is written by staff for staff.
  cancelReason: actor.role === Role.STUDENT ? null : session.cancelReason,
});

const assertSessionViewer = (actor: AuthenticatedUser): void => {
  if (actor.role === Role.MARKER) {
    throw new AppError('FORBIDDEN', 403, 'Markers can access only their assigned exam work.');
  }
};

const ensureClassExists = async (classId: string): Promise<void> => {
  const course = await prisma.course.findUnique({ where: { id: classId } });
  if (!course) {
    throw new AppError('CLASS_NOT_FOUND', 404, 'Class not found.');
  }
};

export const createClassSession = async (
  classId: string,
  input: CreateClassSessionInput,
  actor: AuthenticatedUser,
): Promise<ClassSessionSummary> => {
  await assertCourseAccess(classId, actor);

  const session = await prisma.classSession.create({
    data: {
      title: input.title,
      description: input.description ?? null,
      classType: input.classType ?? null,
      date: input.date,
      durationMinutes: input.durationMinutes,
      courseId: classId,
    },
    select: classSessionSelect,
  });

  await StreamService.broadcastTimetableUpdated({
    courseId: classId,
    sessionId: session.id,
    action: 'created',
  });

  return presentSession(session, actor);
};

export const listClassSessions = async (
  classId: string,
  query: ListClassSessionsQuery,
  actor: AuthenticatedUser,
): Promise<ClassSessionSummary[]> => {
  const role = actor.role;
  assertSessionViewer(actor);
  await ensureClassExists(classId);
  // Students may only see the schedule of courses they are enrolled in.
  await assertStudentContentAccess(actor, classId, { requirePaid: false });

  // Teachers may only see the schedule of courses they teach.
  await assertCourseAccess(classId, actor);

  const where: Prisma.ClassSessionWhereInput = {
    courseId: classId,
    ...(query.classType ? { classType: query.classType } : {}),
    ...(role === Role.SUPER_ADMIN ? {} : { deletedAt: null }),
  };

  const sessions = await prisma.classSession.findMany({
    where,
    select: classSessionSelect,
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });
  return sessions.map((session) => presentSession(session, actor));
};

export const getClassSessionById = async (
  classId: string,
  sessionId: string,
  actor: AuthenticatedUser,
): Promise<ClassSessionSummary> => {
  const role = actor.role;
  assertSessionViewer(actor);
  await ensureClassExists(classId);
  await assertStudentContentAccess(actor, classId, { requirePaid: false });

  // Teachers may only see the schedule of courses they teach.
  await assertCourseAccess(classId, actor);

  const session = await prisma.classSession.findUnique({
    where: { id: sessionId },
    select: classSessionSelect,
  });

  if (!session || session.courseId !== classId || (session.deletedAt && role !== Role.SUPER_ADMIN)) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found.');
  }

  return presentSession(session, actor);
};

export const updateClassSession = async (
  classId: string,
  sessionId: string,
  input: UpdateClassSessionInput,
  actor: AuthenticatedUser,
  auditContext: AuditContext,
): Promise<ClassSessionSummary> => {
  await assertCourseAccess(classId, actor);

  const session = await prisma.classSession.findUnique({ where: { id: sessionId } });

  if (!session || session.courseId !== classId) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found.');
  }

  // Attendance rules count from the session's date (correction windows) and its end (door scanning closes after start plus
  // duration). Moving or lengthening a class that has started, or already has attendance as the door opens early, would reopen
  // them. Only the owner may do that, and it is recorded.
  const movesDate = input.date !== undefined && input.date.getTime() !== session.date.getTime();
  const lengthens = input.durationMinutes !== undefined && input.durationMinutes > session.durationMinutes;
  const organizationId = session.organizationId ?? currentOrganizationId();
  const now = movesDate || lengthens ? await getNow(organizationId) : undefined;
  const locked =
    now !== undefined &&
    (session.date <= now || (await prisma.attendance.count({ where: { classSessionId: sessionId } })) > 0);
  if (locked && actor.role !== Role.SUPER_ADMIN) {
    throw movesDate
      ? new AppError('SESSION_DATE_LOCKED', 409, 'This class has started or has attendance, so only the owner can move it.')
      : new AppError('SESSION_DURATION_LOCKED', 409, 'This class has started or has attendance, so only the owner can make it longer.');
  }
  // For everyone else the same conditions travel with the write, so a class that starts or is scanned meanwhile is not changed.
  const unstarted: { date?: Prisma.DateTimeFilter<"ClassSession">; attendance?: Prisma.AttendanceListRelationFilter } =
    now !== undefined && actor.role !== Role.SUPER_ADMIN ? { date: { equals: session.date, gt: now }, attendance: { none: {} } } : {};

  if (input.classType === ClassType.PHYSICAL && session.zoomMeetingId) {
    throw new AppError('SESSION_HAS_LIVE_CLASS', 409, 'A session with a live class cannot be changed to hall only.');
  }

  // A hall-only change only commits while no meeting exists, so a live class scheduled since the read above cannot end up on a hall-only session.
  const where: Prisma.ClassSessionWhereUniqueInput = {
    id: sessionId,
    ...(input.classType === ClassType.PHYSICAL ? { zoomMeetingId: null } : {}),
    ...unstarted,
  };
  // Generation keys a session by (slot, original date). Moving a generated session frees that key, so the original
  // occurrence stays reserved by a deleted marker; otherwise the next generation run would add the lesson again.
  const movesGeneratedOccurrence =
    Boolean(session.timetableSlotId) && input.date !== undefined && input.date.getTime() !== session.date.getTime();

  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const row = await tx.classSession.update({
        where,
        data: {
          title: input.title,
          description: input.description ?? undefined,
          classType: input.classType === undefined ? undefined : input.classType,
          date: input.date,
          durationMinutes: input.durationMinutes,
        },
        select: classSessionSelect,
      });
      if (locked) {
        await logInTransaction(tx, {
          action: AUDIT_ACTION.SESSION_RESCHEDULED,
          description: 'The owner moved or lengthened a started or attended class session',
          targetType: 'ClassSession',
          targetId: sessionId,
          organizationId,
          metadata: {
            from: session.date.toISOString(),
            to: (input.date ?? session.date).toISOString(),
            durationFrom: String(session.durationMinutes),
            durationTo: String(input.durationMinutes ?? session.durationMinutes),
          },
          context: auditContext,
        });
      }
      if (movesGeneratedOccurrence) {
        await tx.classSession.create({
          data: {
            title: session.title,
            classType: session.classType,
            date: session.date,
            durationMinutes: session.durationMinutes,
            courseId: session.courseId,
            timetableSlotId: session.timetableSlotId,
            deletedAt: new Date(),
          },
        });
      }
      return row;
    });
  } catch (error) {
    if (unstarted.date && hasPrismaCode(error, 'P2025')) {
      throw new AppError('SESSION_CHANGED', 409, 'The session changed while you were saving. Reload and try again.');
    }
    if (input.classType === ClassType.PHYSICAL && hasPrismaCode(error, 'P2025')) {
      throw new AppError('SESSION_HAS_LIVE_CLASS', 409, 'A session with a live class cannot be changed to hall only.');
    }
    if (hasPrismaCode(error, 'P2002')) {
      throw new AppError('SESSION_DATE_TAKEN', 409, 'This lesson already has a session on that date.');
    }
    throw error;
  }

  await StreamService.broadcastTimetableUpdated({
    courseId: classId,
    sessionId,
    action: 'updated',
  });

  return presentSession(updated, actor);
};

export const deleteClassSession = async (
  classId: string,
  sessionId: string,
  actor: AuthenticatedUser,
): Promise<ClassSessionSummary> => {
  await assertCourseAccess(classId, actor);

  const session = await prisma.classSession.findUnique({ where: { id: sessionId } });

  if (!session || session.courseId !== classId) {
    throw new AppError('CLASS_SESSION_NOT_FOUND', 404, 'Class session not found.');
  }

  if (session.deletedAt) {
    const existing = await prisma.classSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: classSessionSelect,
    });
    return presentSession(existing, actor);
  }

  const deleted = await prisma.classSession.update({
    where: { id: sessionId },
    data: { deletedAt: new Date() },
    select: classSessionSelect,
  });

  await StreamService.broadcastTimetableUpdated({
    courseId: classId,
    sessionId,
    action: 'deleted',
  });

  return presentSession(deleted, actor);
};
