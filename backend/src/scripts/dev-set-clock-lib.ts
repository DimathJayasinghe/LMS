import type { PrismaClient } from '@prisma/client';
import { CLOCK_OFFSET_KEY, isUsableClockOffset } from '../utils/clock-offset';
import { isRealCalendarDay } from '../utils/org-time';

export type ClockCommand = { kind: 'set'; offsetMs: number } | { kind: 'reset' };

/** How far the real clock has to move to read `target` right now (negative to go back). */
export const offsetToReach = (target: Date, now: Date): number => target.getTime() - now.getTime();

// A zone is mandatory: "2026-12-10T08:00:00" would mean the machine's own zone, so the same command would set different clocks.
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const USAGE = 'Use: dev:set-clock -- <moment with a zone, e.g. 2026-12-10T08:00:00+05:30> | --reset';

export const parseClockArgs = (args: string[], now: Date): ClockCommand => {
  if (args.length !== 1) throw new Error(USAGE);
  const [arg] = args as [string];
  if (arg === '--reset') return { kind: 'reset' };
  if (!MOMENT.test(arg) || !isRealCalendarDay(arg.slice(0, 10)) || Number.isNaN(Date.parse(arg))) throw new Error(USAGE);
  const offsetMs = offsetToReach(new Date(arg), now);
  if (!isUsableClockOffset(offsetMs)) throw new Error('That moment is more than ten years from now.');
  return { kind: 'set', offsetMs };
};

/** The settable clock is for the local stack only: refuse anywhere it could not work, or must never be. */
export const assertClockScriptAllowed = (env: { NODE_ENV?: string; CLOCK_DRIVER?: string }): void => {
  if (env.NODE_ENV === 'production') throw new Error('The test clock is not available in production.');
  if (env.CLOCK_DRIVER !== 'offset') throw new Error('CLOCK_DRIVER=offset is not set here, so setting the clock would change nothing.');
};

/** `null` removes the offset. The row needs an owner to credit (`updatedById`), so a database without one is refused. */
export const writeClockOffset = async (db: PrismaClient, organizationId: string, offsetMs: number | null): Promise<void> => {
  if (offsetMs === null) {
    await db.organizationSetting.deleteMany({ where: { organizationId, key: CLOCK_OFFSET_KEY } });
    return;
  }
  const owner = await db.user.findFirst({ where: { organizationId, role: 'SUPER_ADMIN', deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!owner) throw new Error('This organization has no active owner to record the change against. Create an owner first.');
  await db.organizationSetting.upsert({
    where: { organizationId_key: { organizationId, key: CLOCK_OFFSET_KEY } },
    create: { organizationId, key: CLOCK_OFFSET_KEY, value: offsetMs, updatedById: owner.id },
    update: { value: offsetMs, updatedById: owner.id },
  });
};
