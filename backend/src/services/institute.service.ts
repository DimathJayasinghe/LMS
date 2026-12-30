import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/config/database';
import { retire } from '@/services/archive-guard.service';
import { getNow } from '@/services/clock.service';
import { AppError } from '@/utils/app-error';
import type { AuthenticatedUser } from '@/types/auth.types';
import type {
  CreateInstituteInput,
  ListInstitutesQuery,
  UpdateInstituteInput,
} from '@/schemas/institute.schema';

interface InstituteSummary {
  id: string;
  name: string;
  code: string;
  city: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const instituteSelect = {
  id: true,
  name: true,
  code: true,
  city: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.InstituteSelect;

/** Rejects if another institute already uses the given name or code. */
const assertNameCodeFree = async (
  name: string | undefined,
  code: string | undefined,
  excludeId?: string,
): Promise<void> => {
  if (!name && !code) return;
  const clash = await prisma.institute.findFirst({
    where: {
      OR: [...(name ? [{ name }] : []), ...(code ? [{ code }] : [])],
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (clash) {
    throw new AppError('INSTITUTE_ALREADY_EXISTS', 409, 'An institute with this name or code already exists.');
  }
};

export const createInstitute = async (input: CreateInstituteInput): Promise<InstituteSummary> => {
  await assertNameCodeFree(input.name, input.code);

  return prisma.institute.create({
    data: {
      name: input.name,
      code: input.code,
      city: input.city ?? null,
      isActive: input.isActive ?? true,
    },
    select: instituteSelect,
  });
};

export const listInstitutes = async (
  query: ListInstitutesQuery,
  actor: AuthenticatedUser,
): Promise<InstituteSummary[]> => {
  const where: Prisma.InstituteWhereInput = {
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
    // Students/staff only pick from active institutes; the owner sees all.
    ...(actor.role === Role.SUPER_ADMIN ? {} : { isActive: true }),
  };

  return prisma.institute.findMany({ where, select: instituteSelect, orderBy: { name: 'asc' } });
};

export const getInstituteById = async (
  id: string,
  actor: AuthenticatedUser,
): Promise<InstituteSummary> => {
  const institute = await prisma.institute.findFirst({
    where: {
      id,
      ...(actor.role === Role.SUPER_ADMIN ? {} : { isActive: true }),
    },
    select: instituteSelect,
  });

  if (!institute) {
    throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found.');
  }

  return institute;
};

export const updateInstitute = async (
  id: string,
  input: UpdateInstituteInput,
): Promise<InstituteSummary> => {
  const existing = await prisma.institute.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('INSTITUTE_NOT_FOUND', 404, 'Institute not found.');
  }

  await assertNameCodeFree(
    input.name && input.name !== existing.name ? input.name : undefined,
    input.code && input.code !== existing.code ? input.code : undefined,
    id,
  );

  const write = (db: Prisma.TransactionClient) => db.institute.update({
    where: { id },
    data: {
      name: input.name,
      code: input.code,
      city: input.city ?? undefined,
      isActive: input.isActive,
    },
    select: instituteSelect,
  });
  if (input.isActive !== false) return write(prisma);
  const now = await getNow();
  return retire('institute', id, (tx) => branchStillInUse(tx, id, now), write);
};

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

const branchStillInUse = async (tx: Prisma.TransactionClient, instituteId: string, now: Date): Promise<AppError | null> => {
  const [slots, sittings] = await Promise.all([
    tx.timetableSlot.count({ where: { instituteId, isActive: true } }),
    tx.examAudience.count({ where: { instituteId, exam: { deletedAt: null, endTime: { gt: now }, course: { isActive: true } } } }),
  ]);
  if (slots === 0 && sittings === 0) return null;
  const uses = [slots && counted(slots, 'timetable slot'), sittings && counted(sittings, 'upcoming exam sitting')].filter(Boolean);
  return new AppError('INSTITUTE_IN_USE', 409, `This branch is still used by ${uses.join(' and ')}. Move or remove them first.`);
};
