import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { ApiError } from "@/lib/api";
import { Notices } from "@/components/custom/Notices";
import { dismissNotice } from "@/lib/notices";
import type { TimetableSlot } from "@/lib/types";
import type { Course, Institute } from "@/lib/types";
import { TimetableManager } from "./TimetableManager";
import { pick } from "@/test-utils/pick";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return { ...original, api: { post: mocks.post, patch: mocks.patch, del: mocks.del } };
});

const courses = [{ id: "course-1", name: "Physics", year: 2026 }] as Course[];
const institutes = [{ id: "institute-1", name: "Colombo", isActive: true }] as Institute[];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.post.mockResolvedValue({ status: "success", data: {} });
});

describe("TimetableManager", () => {
  it("requires an explicit mode and sends simulcast as null", async () => {
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);
    await pick(user, "Class", /Physics/);
    await user.type(screen.getByLabelText("Start time"), "10:00");
    await user.click(screen.getByRole("button", { name: /add slot/i }));
    expect(mocks.post).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("Mode"), "SIMULCAST");
    await user.click(screen.getByRole("button", { name: /add slot/i }));
    expect(mocks.post).toHaveBeenCalledWith("/timetable/slots", expect.objectContaining({ classType: null }), expect.anything());
  });

  it("adds no slot without a class, and says which choice is missing", async () => {
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);
    await user.type(screen.getByLabelText("Start time"), "10:00");
    await user.selectOptions(screen.getByLabelText("Mode"), "ONLINE");
    await user.click(screen.getByRole("button", { name: /add slot/i }));
    expect(mocks.post).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose an option to continue.");
    await vi.waitFor(() => expect(screen.getByRole("combobox", { name: "Class" })).toHaveFocus());
  });

  it("empties the class choice once the slot is added", async () => {
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);
    await pick(user, "Class", /Physics/);
    await user.type(screen.getByLabelText("Start time"), "10:00");
    await user.selectOptions(screen.getByLabelText("Mode"), "ONLINE");
    await user.click(screen.getByRole("button", { name: /add slot/i }));
    await vi.waitFor(() => expect(screen.getByRole("combobox", { name: "Class" })).toHaveTextContent("Select a class"));
  });

  it("creates a recurring slot with an idempotency key", async () => {
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);

    await pick(user, "Class", /Physics/);
    await user.type(screen.getByLabelText("Optional title"), "Monday revision");
    await user.type(screen.getByLabelText("Start time"), "10:00");
    await user.selectOptions(screen.getByLabelText("Mode"), "ONLINE");
    await user.click(screen.getByRole("button", { name: /add slot/i }));

    expect(mocks.post).toHaveBeenCalledWith(
      "/timetable/slots",
      expect.objectContaining({
        courseId: "course-1",
        title: "Monday revision",
        dayOfWeek: 1,
        startTime: "10:00",
        durationMinutes: 60,
        classType: "ONLINE",
      }),
      { headers: { "Idempotency-Key": expect.any(String) } },
    );
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("shows a conflict response inline and keeps the form available", async () => {
    mocks.post.mockRejectedValueOnce(new ApiError(409, "This time overlaps an active slot.", "TIMETABLE_CONFLICT"));
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);

    await pick(user, "Class", /Physics/);
    await user.type(screen.getByLabelText("Start time"), "10:00");
    await user.selectOptions(screen.getByLabelText("Mode"), "ONLINE");
    await user.click(screen.getByRole("button", { name: /add slot/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("This time overlaps an active slot.");
    expect(screen.getByRole("button", { name: /add slot/i })).toBeEnabled();
  });

  it("previews before generation and idempotently generates only missing sessions", async () => {
    mocks.post
      .mockResolvedValueOnce({
        status: "success",
        data: { rows: [], createCount: 2, existingCount: 1 },
      })
      .mockResolvedValueOnce({ status: "success", data: { created: 2, skipped: 1 } });
    const user = userEvent.setup();
    render(<TimetableManager courses={courses} institutes={institutes} slots={[]} />);

    await user.click(screen.getByRole("button", { name: /preview generation/i }));
    expect(await screen.findByText("2 new; 1 already generated.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /generate 2 sessions/i }));

    expect(mocks.post.mock.calls[0]?.[0]).toBe("/timetable/generate/preview");
    expect(mocks.post.mock.calls[1]?.[0]).toBe("/timetable/generate");
    expect(mocks.post.mock.calls[1]?.[2]).toEqual({
      headers: { "Idempotency-Key": expect.any(String) },
    });
  });
});

describe("TimetableManager: disabling a slot", () => {
  const slot = { id: "s1", courseId: "c1", title: "Monday theory", dayOfWeek: 1, startTime: "10:00", durationMinutes: 60,
    classType: null, instituteId: null, isActive: true } as unknown as TimetableSlot;
  const page = () => render(
    <main>
      <h1>Timetable</h1>
      <TimetableManager courses={courses} institutes={institutes} slots={[slot]} />
      <Notices />
    </main>,
  );
  const disable = () => userEvent.click(screen.getByRole("button", { name: "Disable Monday theory" }));
  afterEach(() => act(() => dismissNotice()));

  it("says it worked and moves focus to the heading, since the button leaves", async () => {
    mocks.del.mockResolvedValueOnce({});
    page();
    await disable();
    expect(await screen.findByText("Slot disabled.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Timetable" })).toHaveFocus();
  });

  it("announces nothing when it fails", async () => {
    mocks.del.mockRejectedValueOnce(new Error("offline"));
    page();
    await disable();
    expect(await screen.findByText("The timetable could not be updated.")).toBeInTheDocument();
    expect(screen.queryByText("Slot disabled.")).toBeNull();
  });
});


describe("TimetableManager branches", () => {
  const branches = [{ id: "institute-1", name: "Colombo", isActive: true }, { id: "institute-2", name: "Old hall", isActive: false }] as Institute[];
  const slotAt = (instituteId: string) => ({ id: "slot-1", title: null, dayOfWeek: 1, startTime: "09:00", durationMinutes: 60,
    classType: null, instituteId, isActive: true, course: { name: "Physics" } } as unknown as TimetableSlot);
  const offered = (select: HTMLElement) => Array.from(select.querySelectorAll("option")).map((o) => o.textContent);

  it("offers no inactive branch for a new slot", () => {
    render(<TimetableManager courses={courses} institutes={branches} slots={[]} />);
    expect(offered(screen.getByLabelText("Institute (physical location)"))).toEqual(["No institute", "Colombo"]);
  });

  it("keeps showing the branch a slot is already at", () => {
    render(<TimetableManager courses={courses} institutes={branches} slots={[slotAt("institute-2")]} />);
    const select = screen.getByLabelText("Institute");
    expect(select).toHaveValue("institute-2");
    expect(offered(select)).toEqual(["No institute", "Colombo", "Old hall (inactive)"]);
  });
});
