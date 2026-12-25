import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AttendanceReportsPage from "./page";

const { get, redirect } = vi.hoisted(() => ({ get: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirected to ${to}`); }) }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "cookie" }) }));
vi.mock("next/navigation", () => ({ redirect, unstable_rethrow: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { get } }));
vi.mock("../_components/AttendanceReport", () => ({
  AttendanceReport: (props: { classes: { name: string }[]; initialClassId: string; initialSessionId: string }) => (
    <div data-testid="report">{[props.classes.map((c) => c.name).join(","), props.initialClassId, props.initialSessionId].join("|")}</div>
  ),
}));

const classes = [{ id: "c1", name: "Physics", teacherId: "me" }, { id: "c2", name: "Biology", teacherId: "other" }];
const as = (role: string, list: () => Promise<unknown> = () => Promise.resolve({ data: classes, count: 2 })) =>
  get.mockImplementation((path: string) => (path === "/auth/me" ? Promise.resolve({ data: { id: "me", role } }) : list()));
const show = async (params: Record<string, string> = {}) => render(await AttendanceReportsPage({ searchParams: Promise.resolve(params) }));

describe("attendance reports page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("gives the owner every class, the choice from the address and the way back", async () => {
    as("SUPER_ADMIN");
    await show({ class: "c2", session: "s9" });
    expect(screen.getByRole("heading", { level: 1, name: "Attendance reports" })).toBeInTheDocument();
    expect(screen.getByTestId("report")).toHaveTextContent("Physics,Biology|c2|s9");
    expect(screen.getByRole("link", { name: "Back to attendance" })).toHaveAttribute("href", "/attendance");
  });

  it("gives a teacher their own classes and no link that would bounce back here", async () => {
    as("TEACHER");
    await show();
    expect(screen.getByTestId("report")).toHaveTextContent("Physics||");
    expect(screen.getByTestId("report")).not.toHaveTextContent("Biology");
    expect(screen.queryByRole("link", { name: "Back to attendance" })).not.toBeInTheDocument();
  });

  it("says when the classes could not be loaded", async () => {
    as("SUPER_ADMIN", () => Promise.reject(new Error("boom")));
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Your classes could not be loaded.");
    expect(screen.queryByTestId("report")).not.toBeInTheDocument();
  });

  it.each(["ADMIN", "STUDENT", "MARKER"])("sends a %s to their attendance page", async (role) => {
    as(role);
    await expect(AttendanceReportsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirected to /attendance");
  });
});
