import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage from "./page";
import ClassEarningsPage from "./classes/page";
import TeacherEarningsPage from "./teachers/page";
import type { FinancialReport, User } from "@/lib/types";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({ toString: () => "access_token=test" }),
}));
// Real redirects stop rendering, so the mock has to throw as well.
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));
vi.mock("@/lib/api", () => ({ api: { get } }));
vi.mock("./_components/ReportCharts", () => ({
  RevenueTrendChart: () => null,
  CourseBreakdownChart: ({ byCourse }: { byCourse: unknown[] }) => <div data-testid="course-chart">{byCourse.length}</div>,
  MethodDonut: () => null,
}));

const TEACHER_ID = "teacher-1";
const report = (size: number): FinancialReport => ({
  month: "2026-08",
  trend: [{ month: "2026-08", collected: "5000.00", paidCount: 2 }],
  byCourse: Array.from({ length: size }, (_, i) => ({ courseId: `course-${i + 1}`, name: `Class ${i + 1}`, year: i === 0 ? null : 2026, collected: "100.00", paidCount: 1 })),
  byTeacher: Array.from({ length: size }, (_, i) => ({ teacherId: `teacher-${i + 1}`, name: `Teacher ${i + 1}`, collected: "100.00", paidCount: 1 })),
  byMethod: [{ method: "ONLINE", collected: "100.00", paidCount: 1 }],
  outstanding: { count: 0, expected: "0.00" },
});

const serve = (role: User["role"], size: number) =>
  get.mockImplementation((path: string) => {
    if (path === "/auth/me") return Promise.resolve({ data: { id: role === "TEACHER" ? TEACHER_ID : "owner-1", name: "Viewer", role } });
    if (path === "/classes?includeInactive=true") return Promise.resolve({ data: [{ id: "course-1", name: "Class 1", year: null, teacherId: TEACHER_ID }], count: 1 });
    if (path.startsWith("/users/academic-staff")) return Promise.resolve({ data: [{ id: TEACHER_ID, name: "Teacher 1", role: "TEACHER" }], count: 1 });
    if (path.startsWith("/payments/reports")) return Promise.resolve({ data: report(size) });
    throw new Error(`Unexpected API path: ${path}`);
  });

const asked = () => get.mock.calls.map(([path]) => String(path));
const params = (value: Record<string, string | string[]>) => ({ searchParams: Promise.resolve(value) });
const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");
const rowsOf = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);

// Braces matter: a returned mock would be run again as the cleanup step.
beforeEach(() => {
  get.mockReset();
});

/** What the report's filter form would send under one name. */
const filterSent = (name: string) => new FormData(screen.getByRole("button", { name: "Apply filters" }).closest("form")!).get(name);

describe("report summary", () => {
  it("shows five of each and links to the full lists with the same filters", async () => {
    serve("SUPER_ADMIN", 7);
    render(await ReportsPage(params({ month: "2026-08", teacherId: TEACHER_ID })));

    expect(screen.getByTestId("course-chart")).toHaveTextContent("5");
    expect(rowsOf("Teachers by amount collected")).toHaveLength(5);
    expect(rowsOf("Classes by amount collected")).toHaveLength(5);
    expect(hrefOf(/view all teachers \(7\)/i)).toBe(`/admin/reports/teachers?month=2026-08&teacherId=${TEACHER_ID}`);
    for (const link of screen.getAllByRole("link", { name: /view all classes \(7\)/i })) {
      expect(link).toHaveAttribute("href", `/admin/reports/classes?month=2026-08&teacherId=${TEACHER_ID}`);
    }
    // the count tile speaks of every class, not the five shown
    expect(screen.getByText("Classes earning").parentElement).toHaveTextContent("7");
  });

  it("offers no full list when everything is already on screen", async () => {
    serve("SUPER_ADMIN", 5);
    render(await ReportsPage(params({ month: "2026-08" })));
    expect(screen.queryByRole("link", { name: /view all/i })).not.toBeInTheDocument();
  });
});

describe("full lists", () => {
  it("pages the teachers twenty at a time, keeping the filters", async () => {
    serve("SUPER_ADMIN", 25);
    render(await TeacherEarningsPage(params({ month: "2026-08", teacherId: TEACHER_ID, page: "2" })));

    expect(rowsOf("Teachers by amount collected")).toHaveLength(5);
    expect(screen.getByText("25 teachers · page 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("August 2026 · Teacher: Teacher 1")).toBeInTheDocument();
    expect(hrefOf(/previous/i)).toBe(`/admin/reports/teachers?month=2026-08&teacherId=${TEACHER_ID}#earnings`);
    expect(hrefOf(/back to reports/i)).toBe(`/admin/reports?month=2026-08&teacherId=${TEACHER_ID}`);
  });

  it("keeps the teacher list from a teacher", async () => {
    serve("TEACHER", 3);
    await expect(TeacherEarningsPage(params({}))).rejects.toThrow("redirect:/admin/reports");
  });

  it("never sends or repeats another teacher's id for a teacher, and drops a class that is not theirs", async () => {
    serve("TEACHER", 25);
    render(await ClassEarningsPage(params({ month: ["2026-08", "2026-01"], teacherId: "teacher-2", courseId: "course-9" })));

    expect(rowsOf("Classes by amount collected")).toHaveLength(20);
    expect(asked().every((path) => !path.includes("teacher-2") && !path.includes("course-9"))).toBe(true);
    expect(hrefOf(/next/i)).toBe("/admin/reports/classes?month=2026-08&page=2#earnings");
  });

  it("keeps the filter for a real teacher the capped teacher list does not hold", async () => {
    const unlisted = "00000000-0000-4000-8000-000000000101";
    serve("SUPER_ADMIN", 7);
    render(await ReportsPage(params({ month: "2026-08", teacherId: unlisted })));

    expect(asked()).toContain(`/payments/reports?month=2026-08&teacherId=${unlisted}`);
    expect(filterSent("teacherId")).toBe(unlisted);
    // The button names that teacher; it must not fall back to "All teachers" over their figures.
    expect(screen.getByRole("combobox", { name: "Teacher" })).not.toHaveTextContent("All teachers");
    expect(hrefOf(/view all teachers/i)).toBe(`/admin/reports/teachers?month=2026-08&teacherId=${unlisted}`);
  });

  it("drops a teacher id that is not on the teacher list instead of asking the API for it", async () => {
    serve("SUPER_ADMIN", 25);
    render(await ClassEarningsPage(params({ month: "2026-08", teacherId: "junk" })));

    expect(asked()).toContain("/payments/reports?month=2026-08");
    expect(hrefOf(/next/i)).toBe("/admin/reports/classes?month=2026-08&page=2#earnings");
  });

  it("ignores a month it cannot read and names a class without a year cleanly", async () => {
    serve("SUPER_ADMIN", 1);
    render(await ClassEarningsPage(params({ month: "junk", page: "9" })));

    expect(asked()).toContain("/payments/reports");
    expect(screen.getByRole("link", { name: /back to the first page/i })).toHaveAttribute("href", "/admin/reports/classes");
  });

  it("turns a student away", async () => {
    serve("STUDENT", 1);
    await expect(ClassEarningsPage(params({}))).rejects.toThrow("redirect:/dashboard");
  });
});
