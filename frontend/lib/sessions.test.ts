import { describe, expect, it } from "vitest";
import { splitSessions } from "./sessions";
import type { ClassSession } from "./types";

const now = Date.parse("2026-12-10T12:00:00.000Z");
const session = (id: string, date: string, durationMinutes = 60) => ({ id, date, durationMinutes }) as ClassSession;
const ids = (list: ClassSession[]) => list.map((s) => s.id);

describe("splitSessions", () => {
  it("puts the next class first and the latest finished class first", () => {
    const { upcoming, past } = splitSessions(
      [session("old", "2026-12-01T04:00:00.000Z"), session("recent", "2026-12-08T04:00:00.000Z"), session("later", "2026-12-20T04:00:00.000Z"), session("next", "2026-12-12T04:00:00.000Z")],
      now,
    );
    expect(ids(upcoming)).toEqual(["next", "later"]);
    expect(ids(past)).toEqual(["recent", "old"]);
  });

  it("keeps a class that is running now, or running long, as upcoming", () => {
    const { upcoming, past } = splitSessions(
      [session("running", "2026-12-10T11:30:00.000Z"), session("over-time", "2026-12-10T10:30:00.000Z"), session("done", "2026-12-10T09:59:00.000Z")],
      now,
    );
    expect(ids(upcoming)).toEqual(["over-time", "running"]);
    expect(ids(past)).toEqual(["done"]);
  });
});
