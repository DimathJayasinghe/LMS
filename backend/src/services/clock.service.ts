import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { CLOCK_OFFSET_KEY, isUsableClockOffset } from '@/utils/clock-offset';
import { currentOrganizationId } from '@/utils/tenant-context';

/**
 * The offset of the settable test clock (`CLOCK_DRIVER=offset`) lives in one organization settings row, not in the
 * settings registry: the owner's settings screen and API cannot see or change it, and only `dev-set-clock.ts` writes it.
 * The API and the worker read the same row, so they always agree on the moment.
 */
const readOffsetMs = async (organizationId: string): Promise<number> => {
  const row = await prisma.organizationSetting.findUnique({
    where: { organizationId_key: { organizationId, key: CLOCK_OFFSET_KEY } },
    select: { value: true },
  });
  return isUsableClockOffset(row?.value) ? row.value : 0;
};

/**
 * "Now" for every decision that depends on the date: the billing month, the grace days, the scan day, session generation.
 * Real time unless the local test clock is on (`CLOCK_DRIVER=offset`, refused in production). Time that is only recorded
 * (audit rows, token lifetimes, rate-limit windows) stays on the real clock and does not come through here.
 */
export const getNow = async (organizationId: string = currentOrganizationId()): Promise<Date> => {
  const real = new Date();
  if (env.CLOCK_DRIVER !== 'offset') return real;
  return new Date(real.getTime() + await readOffsetMs(organizationId));
};
