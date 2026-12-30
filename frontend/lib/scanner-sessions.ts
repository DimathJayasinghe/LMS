import { dayInTimezone } from "./cash";
import type { ClassSession } from "./types";

/**
 * The sessions a clerk picks from at one branch: those at it and those with no branch, never a cancelled one. Today's come
 * first in time order, then the rest newest first; `defaultId` is today's when there is only one, so nothing is guessed.
 */
export function sessionsForBranch(
  sessions: ClassSession[],
  instituteId: string,
  timeZone: string,
  now: Date = new Date(),
): { list: (ClassSession & { today: boolean })[]; defaultId: string } {
  const day = dayInTimezone(timeZone, now);
  const at = (session: ClassSession): number => new Date(session.date).getTime();
  const rows = sessions
    .filter((s) => !s.cancelledAt && (!s.instituteId || s.instituteId === instituteId))
    .map((s) => ({ ...s, today: dayInTimezone(timeZone, new Date(s.date)) === day }));
  const todays = rows.filter((s) => s.today).sort((a, b) => at(a) - at(b));
  const others = rows.filter((s) => !s.today).sort((a, b) => at(b) - at(a));
  return { list: [...todays, ...others], defaultId: todays.length === 1 ? todays[0]!.id : "" };
}
