import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { readDeskBranch, rememberDeskBranch, resolveDeskBranch, useDeskBranch } from "./desk-branch";

const branches = [{ id: "a" }, { id: "b" }];

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("resolveDeskBranch", () => {
  it.each([
    ["nothing picked, home set", null, "a", false, "a"],
    ["nothing picked, no home", null, null, false, ""],
    ["a pick beats home", "b", "a", false, "b"],
    ["a pick that is gone falls back to home", "gone", "a", false, "a"],
    ["a home that is gone is ignored", null, "gone", false, ""],
    ["No branch at the cash desk beats home", "", "a", true, ""],
    ["No branch means nothing to the scanner", "", "a", false, "a"],
  ])("%s", (_case, pick, home, allowNone, expected) => {
    expect(resolveDeskBranch(pick, home, branches, allowNone)).toBe(expected);
  });
});

describe("the remembered pick", () => {
  it("tells never picked (null) from picked none, and keeps each user's own", () => {
    expect(readDeskBranch("u1")).toBeNull();
    rememberDeskBranch("u1", "");
    expect(readDeskBranch("u1")).toBe("");
    rememberDeskBranch("u1", "b");
    expect(readDeskBranch("u1")).toBe("b");
    expect(readDeskBranch("u2")).toBeNull();
  });
});

describe("useDeskBranch", () => {
  it("starts on the home branch and shares a pick with the other desk screen", () => {
    const cash = renderHook(() => useDeskBranch("u1", "a", branches, true));
    expect(cash.result.current[0]).toBe("a");
    act(() => cash.result.current[1]("b"));
    expect(cash.result.current[0]).toBe("b");
    expect(renderHook(() => useDeskBranch("u1", "a", branches, false)).result.current[0]).toBe("b");
  });

  it("gives the next user on a shared browser their own home branch", () => {
    rememberDeskBranch("u1", "b");
    expect(renderHook(() => useDeskBranch("u2", "a", branches, true)).result.current[0]).toBe("a");
  });

  it("does not let the scanner save No branch", () => {
    const scanner = renderHook(() => useDeskBranch("u1", "a", branches, false));
    act(() => scanner.result.current[1](""));
    expect(readDeskBranch("u1")).toBeNull();
    expect(scanner.result.current[0]).toBe("a");
  });

  it("still works when the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const { result } = renderHook(() => useDeskBranch("u1", "a", branches, true));
    expect(result.current[0]).toBe("a");
    act(() => result.current[1]("b"));
    expect(result.current[0]).toBe("b");
  });
});
