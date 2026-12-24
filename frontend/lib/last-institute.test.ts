import { afterEach, describe, expect, it, vi } from "vitest";
import { readLastInstituteId, rememberInstituteId } from "./last-institute";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("last-used institute", () => {
  it("remembers the branch and reads it back", () => {
    rememberInstituteId("inst-1");
    expect(readLastInstituteId()).toBe("inst-1");
  });

  it("reads an empty string when nothing was saved, and forgets on an empty id", () => {
    expect(readLastInstituteId()).toBe("");
    rememberInstituteId("inst-1");
    rememberInstituteId("");
    expect(readLastInstituteId()).toBe("");
  });

  it("does not throw when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLastInstituteId()).toBe("");
    expect(() => rememberInstituteId("inst-1")).not.toThrow();
  });
});
