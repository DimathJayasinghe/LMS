import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCourse, loadRecordings, loadRoster, loadSessions } from "./class-data";
import { ApiError } from "@/lib/api";

const { get, notFound } = vi.hoisted(() => ({ get: vi.fn(), notFound: vi.fn(() => { throw new Error("NOT_FOUND"); }) }));
vi.mock("next/navigation", () => ({ notFound, unstable_rethrow: vi.fn() }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({ guard401: <T,>(value: T) => value }));

beforeEach(() => vi.clearAllMocks());

describe("class lists", () => {
  it("tells a refusal apart from a failure, so neither reads as an empty class", async () => {
    get.mockRejectedValueOnce(new ApiError(403, "Not enrolled", "NOT_ENROLLED"));
    expect(await loadSessions("c1", "")).toEqual({ data: [], count: 0, gated: true, failed: false });
    get.mockRejectedValueOnce(new ApiError(500, "Broke"));
    expect(await loadSessions("c1", "")).toEqual({ data: [], count: 0, gated: false, failed: true });
  });

  it("asks for one page of recordings and keeps the total", async () => {
    get.mockResolvedValue({ data: [{ id: "v1" }], count: 71 });
    expect(await loadRecordings("c1", "", 2, 20)).toMatchObject({ count: 71, gated: false, failed: false });
    expect(get).toHaveBeenCalledWith("/videos/class/c1?page=2&limit=20", { cookie: "" });
  });

  it("shows no student list for another teacher's class and reports a failure", async () => {
    get.mockRejectedValueOnce(new ApiError(403, "Not your course"));
    expect(await loadRoster("c1", "", 1, "")).toEqual({ roster: null, failed: false });
    get.mockRejectedValueOnce(new ApiError(500, "Broke"));
    expect(await loadRoster("c1", "", 1, "")).toEqual({ roster: null, failed: true });
    get.mockResolvedValue({ data: [] });
    await loadRoster("c1", "", 3, "nimal");
    expect(get).toHaveBeenLastCalledWith("/classes/c1/roster?page=3&search=nimal", { cookie: "" });
  });

  it.each([404, 403])("answers not found for a class that does not exist or is not theirs (%i)", async (status) => {
    get.mockRejectedValue(new ApiError(status, "No class"));
    await expect(loadCourse("c1", "")).rejects.toThrow("NOT_FOUND");
  });
});
