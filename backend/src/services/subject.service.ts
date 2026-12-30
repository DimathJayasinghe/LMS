import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { retire } from '@/services/archive-guard.service';
import { AppError } from '@/utils/app-error';
import type { AuthenticatedUser } from '@/types/auth.types';
import type {
  CreateSubjectInput,
  ListSubjectsQuery,
  ReplaceSubjectTeachersInput,
  UpdateSubjectInput,
} from '@/schemas/subject.schema';

interface SubjectSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const subjectSelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SubjectSelect;

export const createSubject = async (input: CreateSubjectInput): Promise<SubjectSummary> => {
  const existing = await prisma.subject.findUnique({ where: { name: input.name } });
  if (existing) {
    throw new AppError('SUBJECT_ALREADY_EXISTS', 409, 'A subject with this name already exists.');
  }

  return prisma.subject.create({
    data: {
      name: input.name,
      description: input.description ?? null,
      isActive: input.isActive ?? true,
    },
    select: subjectSelect,
  });
};

export const listSubjects = async (
  query: ListSubjectsQuery,
  actor: AuthenticatedUser,
): Promise<SubjectSummary[]> => {
  const where: Prisma.SubjectWhereInput = {
    ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    // Only the owner sees inactive subjects; everyone else sees active only.
    ...(actor.role === Role.SUPER_ADMIN ? {} : { isActive: true }),
  };

  return prisma.subject.findMany({ where, select: subjectSelect, orderBy: { name: 'asc' } });
};

export const getSubjectById = async (
  id: string,
  actor: AuthenticatedUser,
): Promise<SubjectSummary> => {
  const subject = await prisma.subject.findFirst({
    where: {
      id,
      ...(actor.role === Role.SUPER_ADMIN ? {} : { isActive: true }),
    },
    select: subjectSelect,
  });

  if (!subject) {
    throw new AppError('SUBJECT_NOT_FOUND', 404, 'Subject not found.');
  }

  return subject;
};

export const updateSubject = async (
  id: string,
  input: UpdateSubjectInput,
): Promise<SubjectSummary> => {
  const existing = await prisma.subject.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('SUBJECT_NOT_FOUND', 404, 'Subject not found.');
  }

  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.subject.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw new AppError('SUBJECT_ALREADY_EXISTS', 409, 'A subject with this name already exists.');
    }
  }

  const write = (db: Prisma.TransactionClient) => db.subject.update({
    where: { id },
    data: {
      name: input.name,
      description: input.description ?? undefined,
      isActive: input.isActive,
    },
    select: subjectSelect,
  });
  if (input.isActive !== false) return write(prisma);
  return retire('subject', id, async (tx) => {
    const count = await tx.course.count({ where: { subjectId: id, isActive: true } });
    if (count === 0) return null;
    const classes = count === 1 ? '1 active class' : `${count} active classes`;
    return new AppError('SUBJECT_HAS_ACTIVE_COURSES', 409, `This subject still has ${classes}. Archive or move them first.`);
  }, write);
};

const subjectTeacherSelect = {
  teacherId: true,
  assignedAt: true,
  teacher: { select: { id: true, name: true, role: true } },
} satisfies Prisma.SubjectTeacherSelect;

export const listMyAssignedSubjects = async (teacherId: string): Promise<SubjectSummary[]> => {
  return prisma.subject.findMany({
    where: {
      isActive: true,
      teacherAssignments: { some: { teacherId } },
    },
    select: subjectSelect,
    orderBy: { name: 'asc' },
  });
};

export const listSubjectTeachers = async (subjectId: string) => {
  const subject = await prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true } });
  if (!subject) {
    throw new AppError('SUBJECT_NOT_FOUND', 404, 'Subject not found.');
  }

  return prisma.subjectTeacher.findMany({
    where: { subjectId },
    select: subjectTeacherSelect,
    orderBy: { teacher: { name: 'asc' } },
  });
};

export const replaceSubjectTeachers = async (
  subjectId: string,
  input: ReplaceSubjectTeachersInput,
) => {
  const subject = await prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true } });
  if (!subject) {
    throw new AppError('SUBJECT_NOT_FOUND', 404, 'Subject not found.');
  }

  const teacherIds = Array.from(new Set(input.teacherIds));
  // Teachers already on the subject stay listable even after they are deactivated: a leaver's link must not stop the
  // owner from freeing their classes (F-82). Only a teacher being added has to be an active TEACHER.
  const current = await prisma.subjectTeacher.findMany({ where: { subjectId }, select: { teacherId: true } });
  const alreadyAssigned = new Set(current.map((assignment) => assignment.teacherId));
  const additions = teacherIds.filter((id) => !alreadyAssigned.has(id));
  const teachers = additions.length === 0
    ? []
    : await prisma.user.findMany({
        where: { id: { in: additions }, role: Role.TEACHER, deletedAt: null },
        select: { id: true },
      });
  if (teachers.length !== additions.length) {
    throw new AppError(
      'INVALID_TEACHER_IDS',
      400,
      'Some teachers are missing, inactive, or do not have the TEACHER role.',
    );
  }

  const ownedCourse = await prisma.course.findFirst({
    where: {
      subjectId,
      ...(teacherIds.length > 0 ? { teacherId: { notIn: teacherIds } } : {}),
    },
    select: { id: true, name: true, teacherId: true },
  });
  if (ownedCourse) {
    throw new AppError(
      'TEACHER_OWNS_SUBJECT_COURSE',
      409,
      `Reassign or deactivate class "${ownedCourse.name}" before removing its teacher from this subject.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.subjectTeacher.deleteMany({
      where: {
        subjectId,
        ...(teacherIds.length > 0 ? { teacherId: { notIn: teacherIds } } : {}),
      },
    });
    if (teacherIds.length > 0) {
      await tx.subjectTeacher.createMany({
        data: teacherIds.map((teacherId) => ({ subjectId, teacherId })),
        skipDuplicates: true,
      });
    }
  });

  return listSubjectTeachers(subjectId);
};
