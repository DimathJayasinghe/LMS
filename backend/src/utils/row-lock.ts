import { Prisma } from '@prisma/client';
import { currentOrganizationId } from '@/utils/tenant-context';

const TABLES = { course: Prisma.sql`"Course"`, subject: Prisma.sql`"Subject"`, institute: Prisma.sql`"Institute"` } as const;
const STRENGTHS = { SHARE: Prisma.sql`SHARE`, UPDATE: Prisma.sql`UPDATE` } as const;

export type LockableParent = keyof typeof TABLES;

/**
 * Locks one row until the surrounding transaction ends and returns its `isActive`, or null when there is no such row.
 * `UPDATE` is for the writer that switches the row off; `SHARE` is for writers that need it to stay on while they add
 * something under it, so they do not queue behind each other.
 */
export const lockActiveFlag = async (
  tx: Prisma.TransactionClient,
  parent: LockableParent,
  id: string,
  strength: keyof typeof STRENGTHS,
): Promise<boolean | null> => {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>(
    Prisma.sql`SELECT "isActive" FROM ${TABLES[parent]} WHERE "id" = ${id} AND "organizationId" = ${currentOrganizationId()} FOR ${STRENGTHS[strength]}`,
  );
  return rows[0]?.isActive ?? null;
};
