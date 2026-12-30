import type { Prisma } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import { lockActiveFlag, type LockableParent } from '@/utils/row-lock';

// D-STRUCTURE-5: the two halves of "nothing live hangs under something switched off". Both lock the parent row, so a
// child cannot appear between the check and the write.

type Write<T> = (tx: Prisma.TransactionClient) => Promise<T>;

const INACTIVE = {
  subject: ['SUBJECT_INACTIVE', 'This subject is inactive. Activate it first.'],
  institute: ['INSTITUTE_INACTIVE', 'This branch is inactive. Choose an active branch.'],
} as const;

export const assertParentOpen = async (tx: Prisma.TransactionClient, parent: keyof typeof INACTIVE, id: string): Promise<void> => {
  if ((await lockActiveFlag(tx, parent, id, 'SHARE')) !== false) return;
  const [code, message] = INACTIVE[parent];
  throw new AppError(code, 409, message);
};

/** Writes something under a parent that must be active. With no parent to check, the write runs on its own. */
export const writeUnder = <T>(parent: keyof typeof INACTIVE, id: string | null, write: Write<T>): Promise<T> => {
  if (id === null) return write(prisma);
  return prisma.$transaction(async (tx) => {
    await assertParentOpen(tx, parent, id);
    return write(tx);
  });
};

/**
 * Switches a parent off. `refusal` says what still depends on it; it is asked only while the parent is still on, so
 * editing something already switched off is never refused.
 */
export const retire = <T>(parent: LockableParent, id: string, refusal: Write<AppError | null>, write: Write<T>): Promise<T> =>
  prisma.$transaction(async (tx) => {
    if (await lockActiveFlag(tx, parent, id, 'UPDATE')) {
      const error = await refusal(tx);
      if (error) throw error;
    }
    return write(tx);
  });
