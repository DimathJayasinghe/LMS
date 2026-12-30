import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TimetablePage from "./page";
import type { UpcomingTimetableSession, User } from "@/lib/types";

const { get, requireUser } = vi.hoisted(() => ({ get: vi.fn(), requireUser: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "access_token=test" }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({ guard401: <T,>(p: Promise<T>) => p, requireUser }));
vi.mock("./_components/TimetableManager", () => ({ TimetableManager: () => <div>manager</div> }));

const NOW = new Date("2026-12-30T10:00:00.000Z");
const row = (id: string, date: string, over: Partial<UpcomingTimetableSession> = {}): UpcomingTimetableSession => ({
  id, title: id, date, durationMinutes: 60, classType: "PHYSICAL", courseId: "c1", liveScheduled: false, cancelledAt: null, cancelReason: null, course: { name: "Physics", year: 2026 }, ...over,
});

const show = async (role: User["role"], upcoming: UpcomingTimetableSession[] = []) => {
  requireUser.mockResolvedValue({ id: "u1", role });
  get.mockImplementation((path: string) => Promise.resolve({ data: path.startsWith("/timetable/sessions") ? upcoming : [] }));
  render(await TimetablePage());
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("TimetablePage", () => {
  it.each([["SUPER_ADMIN", true], ["TEACHER", true], ["ADMIN", false], ["STUDENT", false]] as const)("%s can edit the recurring timetable: %s", async (role, can) => {
    await show(role);
    expect(screen.queryByText("manager") !== null).toBe(can);
  });

  it("lists a class that has started and not ended, and drops one that has ended", async () => {
    await show("ADMIN", [row("Running", "2026-12-30T09:30:00.000Z"), row("Over", "2026-12-30T08:00:00.000Z"), row("Later", "2026-12-31T09:00:00.000Z")]);
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.queryByText("Over")).not.toBeInTheDocument();
    expect(screen.getByText("Later")).toBeInTheDocument();
    // Ten hours is the longest a session can be, so this reaches every one still running.
    expect(get).toHaveBeenCalledWith(expect.stringContaining(`from=${encodeURIComponent("2026-12-30T00:00:00.000Z")}`), expect.anything());
  });

  it("lets the front desk cancel one and restore a cancelled one, with the reason shown", async () => {
    await show("ADMIN", [row("On", "2026-12-31T09:00:00.000Z"), row("Off", "2026-12-31T11:00:00.000Z", { cancelledAt: "2026-12-30T00:00:00.000Z", cancelReason: "Teacher is ill", liveScheduled: true, classType: "ONLINE" })]);
    expect(screen.getByRole("button", { name: /^Cancel On,/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Restore Off,/ })).toBeInTheDocument();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByText(/Teacher is ill/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
  });

  it("names the class on a row whose title does not", async () => {
    await show("ADMIN", [row("Revision", "2026-12-31T09:00:00.000Z"), row("Physics 2026", "2026-12-31T11:00:00.000Z")]);
    expect(screen.getByText("Revision").closest("li")).toHaveTextContent(/· Physics/);
    expect(screen.getByText("Physics 2026").closest("li")).not.toHaveTextContent(/· Physics/);
  });

  it("offers a student neither", async () => {
    await show("STUDENT", [row("On", "2026-12-31T09:00:00.000Z")]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
