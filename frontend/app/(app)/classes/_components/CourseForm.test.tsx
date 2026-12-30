import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CourseForm } from "./CourseForm";
import { Notices } from "@/components/custom/Notices";
import { dismissNotice } from "@/lib/notices";
import { ApiError } from "@/lib/api";

const { post, patch, push, refresh } = vi.hoisted(() => ({
  post: vi.fn(),
  patch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { post, patch } };
});

const subject = {
  id: "subject-1",
  name: "Physics",
  isActive: true,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { id: "course-1" } });
});

describe("CourseForm teacher creation", () => {
  it("creates inside an assigned subject without allowing client-side owner selection", async () => {
    const user = userEvent.setup();
    render(
      <CourseForm
        viewerRole="TEACHER"
        subjects={[subject]}
        teachers={[]}
        allowedTeacherIdsBySubject={{}}
      />,
    );

    expect(screen.queryByLabelText("Assigned teacher")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Class name"), "2026 Theory");
    await user.clear(screen.getByLabelText("Monthly fee (LKR)"));
    await user.type(screen.getByLabelText("Monthly fee (LKR)"), "2500");
    await user.click(screen.getByRole("button", { name: "Create class" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/classes",
      expect.objectContaining({
        name: "2026 Theory",
        subjectId: "subject-1",
        monthlyFee: 2500,
      }),
      { headers: { "Idempotency-Key": expect.any(String) } },
    ));
    expect(post.mock.calls[0]![1]).not.toHaveProperty("teacherId");
    expect(post.mock.calls[0]![1]).not.toHaveProperty("bannerUrl");
    expect(post.mock.calls[0]![1]).not.toHaveProperty("backdropUrl");
    expect(push).toHaveBeenCalledWith("/classes/course-1");
  });

  it("disables creation when no subjects have been assigned", () => {
    render(
      <CourseForm
        viewerRole="TEACHER"
        subjects={[]}
        teachers={[]}
        allowedTeacherIdsBySubject={{}}
      />,
    );

    expect(screen.getByRole("button", { name: "Create class" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Subject" })).toHaveTextContent("No assigned subjects");
  });
});

describe("CourseForm archiving", () => {
  const course = { id: "course-9", name: "Physics", year: 2026, subjectId: "subject-1", teacherId: "t1", monthlyFee: "1500", isActive: true } as never;
  const edit = () => render(<CourseForm viewerRole="TEACHER" subjects={[subject]} teachers={[]} allowedTeacherIdsBySubject={{}} course={course} />);
  afterEach(() => act(() => dismissNotice()));

  it("says what turning a class off does", () => {
    edit();
    expect(screen.getByRole("checkbox", { name: /class is active/i })).toHaveAccessibleDescription(/students no longer see it.*removed from the student list.*owner or front desk/i);
  });

  it("offers to take an archive back", async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({ data: { id: "course-9" } });
    render(<Notices />);
    edit();

    await user.click(screen.getByRole("checkbox", { name: /class is active/i }));
    await user.click(screen.getByRole("button", { name: /save class/i }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));

    expect(patch).toHaveBeenLastCalledWith("/classes/course-9", { isActive: true }, expect.anything());
    expect(await screen.findByText("Class restored.")).toBeInTheDocument();
  });

  it("offers nothing after an ordinary save", async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({ data: { id: "course-9" } });
    render(<Notices />);
    edit();

    await user.click(screen.getByRole("button", { name: /save class/i }));

    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("CourseForm archiving a class with students", () => {
  const course = { id: "course-9", name: "Physics", year: 2026, subjectId: "subject-1", teacherId: "t1", monthlyFee: "1500", isActive: true } as never;

  it("links to the list the refusal points at", async () => {
    const user = userEvent.setup();
    patch.mockRejectedValue(new ApiError(409, "This class still has 2 enrolled students.", "COURSE_HAS_ACTIVE_ENROLLMENTS"));
    render(<CourseForm viewerRole="TEACHER" subjects={[subject]} teachers={[]} allowedTeacherIdsBySubject={{}} course={course} />);

    await user.click(screen.getByRole("checkbox", { name: /class is active/i }));
    await user.click(screen.getByRole("button", { name: /save class/i }));

    expect(await screen.findByRole("link", { name: "Open student list" })).toHaveAttribute("href", "/classes/course-9/students");
  });
});

describe("CourseForm undo that fails", () => {
  afterEach(() => act(() => dismissNotice()));

  it("says why the class could not be restored", async () => {
    const user = userEvent.setup();
    patch.mockResolvedValueOnce({ data: { id: "course-9" } }).mockRejectedValueOnce(new ApiError(409, "This subject is inactive. Activate it first."));
    render(<Notices />);
    render(<CourseForm viewerRole="TEACHER" subjects={[subject]} teachers={[]} allowedTeacherIdsBySubject={{}}
      course={{ id: "course-9", name: "Physics", year: 2026, subjectId: "subject-1", monthlyFee: "1500", isActive: true } as never} />);

    await user.click(screen.getByRole("checkbox", { name: /class is active/i }));
    await user.click(screen.getByRole("button", { name: /save class/i }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));

    expect(await screen.findByText("This subject is inactive. Activate it first.")).toBeInTheDocument();
  });
});
