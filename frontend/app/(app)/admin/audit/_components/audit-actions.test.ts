import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, AUDIT_GROUPS } from "./audit-actions";

/** The names inside the server's `AUDIT_ACTION` object. */
function serverActions(): string[] {
  const source = readFileSync(resolve(process.cwd(), "../backend/src/utils/constants.ts"), "utf8");
  const block = source.split("AUDIT_ACTION = {")[1]?.split("} as const")[0] ?? "";
  return [...block.matchAll(/^\s*([A-Z0-9_]+):/gm)].map((match) => match[1]!);
}

describe("audit actions", () => {
  it("offers every action the server records, and no other", () => {
    expect(serverActions().length).toBeGreaterThan(50);
    expect([...AUDIT_ACTIONS].sort()).toEqual(serverActions().sort());
  });

  it("puts each action in exactly one named area", () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    expect(new Set(AUDIT_GROUPS.map((area) => area.group)).size).toBe(AUDIT_GROUPS.length);
  });
});
