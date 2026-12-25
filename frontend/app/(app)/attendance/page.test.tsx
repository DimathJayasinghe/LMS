import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AttendancePage from "./page";
import type { User } from "@/lib/types";

const { get, redirect } = vi.hoisted(() => ({ get: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirected to ${to}`); }) }));

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({ toString: () => "access_token=test" }),
}));
vi.mock("next/navigation", () => ({ redirect, unstable_rethrow: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { get } }));
vi.mock("./_components/StaffScanner", () => ({ StaffScanner: () => <div /> }));
vi.mock("./_components/AttendanceQr", () => ({ AttendanceQr: () => <div /> }));

const teacher: User = {
  id: "teacher-1",
  name: "Teacher",
  email: "teacher@example.com",
  role: "TEACHER",
  indexNumber: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const record = (n: number) => ({
  id: `a${n}`, source: "BARCODE", scannedAt: "2026-12-01T03:00:00.000Z", lastSeenAt: "2026-12-01T03:00:00.000Z",
  userId: "student-1", classSessionId: "s1", createdAt: "2026-12-01T03:00:00.000Z",
  classSession: { id: "s1", title: `Lesson ${n}` },
});

const as = (role: User["role"], history: () => Promise<unknown> = () => Promise.resolve({ data: [], count: 0 })) =>
  get.mockReset().mockImplementation((path: string) => {
    if (path === "/auth/me") return Promise.resolve({ data: { ...teacher, role } });
    if (path.startsWith("/attendance/student/")) return history();
    return Promise.resolve({ data: [], count: 0 });
  });
const show = async (params: Record<string, string> = {}) => render(await AttendancePage({ searchParams: Promise.resolve(params) }));

describe("AttendancePage by role", () => {
  beforeEach(() => { redirect.mockClear(); });

  it("sends a teacher to the report page", async () => {
    as("TEACHER");
    await expect(AttendancePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirected to /attendance/reports");
  });

  it("gives the owner the scanner and a link to the reports, with no report under it", async () => {
    as("SUPER_ADMIN");
    await show();
    expect(screen.getByRole("link", { name: "Attendance reports" })).toHaveAttribute("href", "/attendance/reports");
    expect(screen.queryByRole("heading", { name: "Attendance reports" })).not.toBeInTheDocument();
  });

  it("gives the front desk the scanner alone", async () => {
    as("ADMIN");
    await show();
    expect(screen.queryByRole("link", { name: "Attendance reports" })).not.toBeInTheDocument();
  });
});

describe("AttendancePage student history", () => {
  it("shows twenty check-ins a page and the way to the next one", async () => {
    as("STUDENT", () => Promise.resolve({ data: [record(1)], count: 45 }));
    await show({ page: "2" });
    expect(get).toHaveBeenCalledWith("/attendance/student/teacher-1?page=2&limit=20", expect.anything());
    expect(screen.getByText("Lesson 1")).toBeInTheDocument();
    expect(screen.getByText("45 check-ins · page 2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/attendance?page=3#attendance-history");
    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute("href", "/attendance#attendance-history");
  });

  it("says when the history could not be loaded, instead of that there is none", async () => {
    as("STUDENT", () => Promise.reject(new Error("boom")));
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Your attendance history could not be loaded.");
    expect(screen.queryByText(/No attendance recorded yet/)).not.toBeInTheDocument();
  });

  it("says there is none when there is none", async () => {
    as("STUDENT");
    await show();
    expect(screen.getByText(/No attendance recorded yet/)).toBeInTheDocument();
  });
});
