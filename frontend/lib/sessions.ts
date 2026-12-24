import type { ClassSession } from "./types";

/** A class that runs long still counts as "now" for this long after its scheduled end. */
const OVERRUN_MINUTES = 60;

/** Upcoming sessions soonest first (one running now leads), finished ones latest first. */
export function splitSessions(sessions: ClassSession[], now = Date.now()): { upcoming: ClassSession[]; past: ClassSession[] } {
  const over = (s: ClassSession) => Date.parse(s.date) + (s.durationMinutes + OVERRUN_MINUTES) * 60_000 <= now;
  const byDate = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
  return { upcoming: byDate.filter((s) => !over(s)), past: byDate.filter(over).reverse() };
}
