import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExamsPage from "./page";
import type { Exam } from "@/lib/types";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "" }) }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api-server", () => ({ api: { get } }));
vi.mock("@/lib/session", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "t1", role: "TEACHER" }),
  guard401: <T,>(promise: Promise<T>) => promise,
}));
vi.mock("./_components/ExamCard", () => ({ default: ({ exam }: { exam: Exam }) => <p data-testid="exam">{exam.title}</p> }));

const exam = (id: string, title: string, courseId: string) => ({ id, title, courseId }) as Exam;
let exams: Exam[] = [];

beforeEach(() => {
  exams = [exam("e1", "Paper 1", "phys"), exam("e2", "Paper 2", "chem"), exam("e3", "Organic quiz", "chem")];
  get.mockReset().mockImplementation((path: string) =>
    Promise.resolve(path.startsWith("/classes") ? { data: [{ id: "phys", name: "Physics" }, { id: "chem", name: "Chemistry" }] } : { data: exams }),
  );
});

const show = async (params: { status?: string; search?: string }) => render(await ExamsPage({ searchParams: Promise.resolve(params) }));
const titles = () => screen.queryAllByTestId("exam").map((card) => card.textContent);

describe("ExamsPage search", () => {
  it("narrows the list by title or class name and says how many matched", async () => {
    await show({ search: "chemistry" });
    expect(titles()).toEqual(["Paper 2", "Organic quiz"]);
    expect(screen.getByRole("status")).toHaveTextContent("2 of 3 exams");
  });

  it("keeps the search when another status is chosen", async () => {
    await show({ search: "paper", status: "ended" });
    expect(screen.getByRole("link", { name: "Open now" })).toHaveAttribute("href", "/exams?status=active&search=paper");
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("href", "/exams?search=paper");
  });

  it("says nothing matched, and offers to clear the search but keep the status", async () => {
    await show({ search: "zzz", status: "ended" });
    expect(screen.getByText("No exams match “zzz”.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", "/exams?status=ended");
    expect(screen.queryByText("No exams yet.")).toBeNull();
  });

  it("keeps the search box when a status has no exams, so the chips do not jump", async () => {
    exams = [];
    await show({ status: "active" });
    expect(screen.getByRole("searchbox", { name: "Search exams" })).toBeInTheDocument();
    expect(screen.getByText("No exams match this filter.")).toBeInTheDocument();
  });

  it("offers no search box when there is nothing to search", async () => {
    exams = [];
    await show({});
    expect(screen.getByText("No exams yet.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
