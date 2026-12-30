import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pick } from "@/test-utils/pick";
import type { AcademicStaff, Course } from "@/lib/types";
import { ReportFilters } from "./ReportFilters";

const teachers = [{ id: "t1", name: "Ms Perera" }, { id: "t2", name: "Mr Silva" }] as AcademicStaff[];
const courses = [{ id: "c1", name: "Chemistry", year: 2027 }, { id: "c2", name: "Chemistry", year: 2028 }] as Course[];
const show = (owner = true) => render(<ReportFilters filters={{ courseId: "c1" }} month="2026-12" owner={owner} teachers={teachers} courses={courses} />);
const sent = () => Object.fromEntries(new FormData(screen.getByRole("button", { name: "Apply filters" }).closest("form")!));

describe("ReportFilters", () => {
  it("sends what is shown, under the names the page reads", async () => {
    show();
    await pick(userEvent, "Teacher", "Mr Silva");
    expect(sent()).toEqual({ month: "2026-12", teacherId: "t2", courseId: "c1" });
  });

  it("tells two classes of one name apart by year, and picks by id", async () => {
    show();
    await pick(userEvent, "Class", /Chemistry.*2028/);
    expect(sent()).toMatchObject({ courseId: "c2" });
  });

  it("has no teacher choice for a teacher", () => {
    show(false);
    expect(screen.queryByRole("combobox", { name: "Teacher" })).not.toBeInTheDocument();
    expect(sent()).not.toHaveProperty("teacherId");
  });
});
