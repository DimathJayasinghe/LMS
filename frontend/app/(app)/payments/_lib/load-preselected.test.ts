import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPreselected } from "./load-preselected";
import { ApiError } from "@/lib/api";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({ guard401: <T,>(value: T) => value }));

const STUDENT = "00000000-0000-4000-8000-000000000d01";
const COURSE = "00000000-0000-4000-8000-0000000d0101";
const user = { id: STUDENT, name: "Kasun Perera", indexNumber: 7 };
const enrollments = [{ id: "e9", courseId: "other", user }, { id: "e1", courseId: COURSE, user }];
const history = [{ id: "p1" }];

beforeEach(() => {
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve({ data: path.startsWith("/enrollments") ? enrollments : history }),
  );
});

describe("loadPreselected", () => {
  it("returns the student, their classes, the matching enrollment and its payments", async () => {
    expect(await loadPreselected({ student: STUDENT, course: COURSE }, "c=1")).toEqual({
      student: user, enrollments, enrollmentId: "e1", history,
    });
    expect(get).toHaveBeenCalledWith(`/enrollments?userId=${STUDENT}&isActive=true&limit=50`, { cookie: "c=1" });
    expect(get).toHaveBeenCalledWith("/payments?enrollmentId=e1&limit=12", { cookie: "c=1" });
  });

  it.each([
    ["no student", {}],
    ["a repeated student", { student: [STUDENT, STUDENT] }],
    ["something that is not an id", { student: `${STUDENT}&isActive=false` }],
  ])("asks the server nothing for %s", async (_label, params) => {
    expect(await loadPreselected(params, "")).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ["no course was named", undefined],
    ["the student is not in that class", "00000000-0000-4000-8000-0000000d0999"],
    ["the course is not an id", "c1&limit=1"],
  ])("selects only the student when %s", async (_label, course) => {
    expect(await loadPreselected({ student: STUDENT, course }, "")).toEqual({ student: user, enrollments, enrollmentId: "", history: [] });
    expect(get).toHaveBeenCalledTimes(1);
  });

  // Without the payments, every month would look unpaid.
  it("selects only the student when the payments cannot be read", async () => {
    get.mockImplementation((path: string) =>
      path.startsWith("/enrollments") ? Promise.resolve({ data: enrollments }) : Promise.reject(new ApiError(500, "Broke")),
    );
    expect(await loadPreselected({ student: STUDENT, course: COURSE }, "")).toEqual({ student: user, enrollments, enrollmentId: "", history: [] });
  });

  it("gives nothing for a student with no active class or one that cannot be read", async () => {
    get.mockResolvedValueOnce({ data: [] });
    expect(await loadPreselected({ student: STUDENT }, "")).toBeNull();
    get.mockRejectedValueOnce(new ApiError(500, "Broke"));
    expect(await loadPreselected({ student: STUDENT }, "")).toBeNull();
  });
});
