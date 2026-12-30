import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SubmissionsPage from "./page";
import type { Exam } from "@/lib/types";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "" }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), unstable_rethrow: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "t1", role: "TEACHER" }),
  guard401: <T,>(promise: Promise<T>) => promise,
}));

const exam = (id: string, title: string, startTime: string) =>
  ({ id, title, courseId: "phys", type: "WRITTEN", startTime, endTime: startTime, totalMarks: 100, isPublished: false }) as Exam;
let exams: Exam[] = [];

beforeEach(() => {
  exams = [exam("e1", "Mechanics", "2020-01-01T00:00:00.000Z"), exam("e2", "Waves", "2020-02-01T00:00:00.000Z"), exam("e3", "Optics", "2999-01-01T00:00:00.000Z")];
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve(path === "/classes?includeInactive=true" ? { data: [{ id: "phys", name: "Physics" }] } : { data: exams }),
  );
});

const show = async (params: { search?: string }) => render(await SubmissionsPage({ searchParams: Promise.resolve(params) }));
const titles = () => screen.queryAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

describe("SubmissionsPage search", () => {
  it("narrows the gradable exams and leaves upcoming ones out even when they match", async () => {
    await show({ search: "physics" });
    expect(titles()).toEqual(["Waves", "Mechanics"]);
    expect(screen.getByRole("status")).toHaveTextContent("2 of 2 exams");
  });

  it("tells 'no match' apart from 'nothing to grade'", async () => {
    await show({ search: "optics" });
    expect(screen.getByText("No exams match “optics”.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", "/submissions");
    expect(screen.queryByText("No exams are ready for grading yet.")).toBeNull();
  });

  it("offers no search box when nothing is ready for grading", async () => {
    exams = [];
    await show({});
    expect(screen.getByText("No exams are ready for grading yet.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
