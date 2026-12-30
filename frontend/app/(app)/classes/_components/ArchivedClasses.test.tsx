import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Course } from "@/lib/types";
import { ClassHero } from "../[classId]/_components/ClassHero";
import ClassCard from "./ClassCard";
import { ArchivedToggle } from "./ArchivedToggle";

const { replace, params } = vi.hoisted(() => ({ replace: vi.fn(), params: { current: "" } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/classes",
  useSearchParams: () => new URLSearchParams(params.current),
}));

const course = { id: "c1", name: "Physics", year: 2026, isActive: false } as Course;

beforeEach(() => {
  vi.clearAllMocks();
  params.current = "";
});

describe("an archived class", () => {
  it.each([["card", <ClassCard key="card" course={course} />], ["banner", <ClassHero key="hero" course={course} />]])("says so on its %s", (_where, view) => {
    render(view);
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("is not labelled while active", () => {
    render(<ClassCard course={{ ...course, isActive: true }} />);
    expect(screen.queryByText("Archived")).toBeNull();
  });
});

describe("ArchivedToggle", () => {
  it("asks for archived classes and keeps the search", () => {
    params.current = "search=phy";
    render(<ArchivedToggle checked={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(replace).toHaveBeenCalledWith("/classes?search=phy&archived=1", { scroll: false });
  });

  it("goes back to current classes", () => {
    params.current = "archived=1";
    render(<ArchivedToggle checked />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(replace).toHaveBeenCalledWith("/classes", { scroll: false });
  });
});
