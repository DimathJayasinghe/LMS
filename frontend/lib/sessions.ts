import type { ClassSession, Role } from "./types";

/** A class that runs long still counts as "now" for this long after its scheduled end. */
const OVERRUN_MINUTES = 60;

/** Upcoming sessions soonest first (one running now leads), finished ones latest first. */
export function splitSessions(sessions: ClassSession[], now = Date.now()): { upcoming: ClassSession[]; past: ClassSession[] } {
  const over = (s: ClassSession) => Date.parse(s.date) + (s.durationMinutes + OVERRUN_MINUTES) * 60_000 <= now;
  const byDate = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
  return { upcoming: byDate.filter((s) => !over(s)), past: byDate.filter(over).reverse() };
}

/** Over once its scheduled time has run out; no allowance for running long. */
export function hasEnded(session: { date: string; durationMinutes: number }, now = Date.now()): boolean {
  return Date.parse(session.date) + session.durationMinutes * 60_000 < now;
}

/** Who may cancel or restore a session: the owner always, staff only until it has ended. */
export type CancelAs = "owner" | "staff";

export function cancelRole(role: Role): CancelAs | undefined {
  if (role === "SUPER_ADMIN") return "owner";
  return role === "ADMIN" || role === "TEACHER" ? "staff" : undefined;
}
