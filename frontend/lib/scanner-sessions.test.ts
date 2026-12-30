import { describe, expect, it } from "vitest";
import { sessionsForBranch } from "./scanner-sessions";
import type { ClassSession } from "./types";

const NOW = new Date("2026-12-30T06:00:00Z"); // 11:30 on the 30th in Colombo
const s = (id: string, date: string, over: Partial<ClassSession> = {}) => ({ id, date, instituteId: null, ...over }) as ClassSession;
const run = (sessions: ClassSession[]) => sessionsForBranch(sessions, "a", "Asia/Colombo", NOW);
const ids = (sessions: ClassSession[]) => run(sessions).list.map((row) => row.id);

describe("sessionsForBranch", () => {
  it("keeps this branch and sessions with no branch, and drops other branches and cancelled ones", () => {
    expect(ids([
      s("here", "2026-12-20T03:00:00Z", { instituteId: "a" }),
      s("there", "2026-12-21T03:00:00Z", { instituteId: "b" }),
      s("anywhere", "2026-12-19T03:00:00Z"),
      s("off", "2026-12-22T03:00:00Z", { instituteId: "a", cancelledAt: "2026-12-01T00:00:00Z" }),
    ])).toEqual(["here", "anywhere"]);
  });

  it("puts today's first in time order, then the rest newest first", () => {
    expect(ids([
      s("old", "2026-12-23T03:00:00Z"),
      s("today-late", "2026-12-30T12:00:00Z"),
      s("next", "2027-01-06T03:00:00Z"),
      s("today-early", "2026-12-30T03:00:00Z"),
    ])).toEqual(["today-early", "today-late", "next", "old"]);
  });

  it("judges today in the organization's time zone, not the browser's", () => {
    // 19:00 UTC on the 29th is 00:30 on the 30th in Colombo.
    expect(run([s("just-after-midnight", "2026-12-29T19:00:00Z")]).list[0]!.today).toBe(true);
    expect(run([s("yesterday", "2026-12-29T18:00:00Z")]).list[0]!.today).toBe(false);
  });

  it("preselects today's session only when there is exactly one", () => {
    expect(run([s("one", "2026-12-30T03:00:00Z"), s("old", "2026-12-23T03:00:00Z")]).defaultId).toBe("one");
    expect(run([s("one", "2026-12-30T03:00:00Z"), s("two", "2026-12-30T09:00:00Z")]).defaultId).toBe("");
    expect(run([s("old", "2026-12-23T03:00:00Z")]).defaultId).toBe("");
  });
});
