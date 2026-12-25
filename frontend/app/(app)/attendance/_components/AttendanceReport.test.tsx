import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AttendanceReport } from "./AttendanceReport";
import type { Course } from "@/lib/types";

const { get, replace } = vi.hoisted(() => ({ get: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get, post: vi.fn() } }));

const classes = [{ id: "c1", name: "Physics", year: 2026 }] as Course[];
const sessions = [{ id: "s1", title: "Waves", date: "2026-12-01T03:00:00.000Z", zoomMeetingId: "1" }];
const checkIn = (n: number) => ({
  id: `a${n}`, source: "BARCODE", userId: `u${n}`, user: { name: `Student ${n}`, indexNumber: n },
  lastSeenAt: `2026-12-01T03:${String(n).padStart(2, "0")}:00.000Z`,
});
const answer = (count: number) => get.mockImplementation((path: string) =>
  Promise.resolve({ data: path.startsWith("/classes/") ? sessions : Array.from({ length: count }, (_, i) => checkIn(i + 1)) }));
const rows = () => within(screen.getByRole("list", { name: "Latest check-ins" })).getAllByRole("listitem");

describe("AttendanceReport", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the chosen class and session in the address", async () => {
    answer(1);
    const user = userEvent.setup();
    render(<AttendanceReport classes={classes} />);
    await user.selectOptions(screen.getByLabelText("Report class"), "c1");
    expect(replace).toHaveBeenLastCalledWith("/attendance/reports?class=c1", { scroll: false });
    await user.selectOptions(screen.getByLabelText("Report session"), "s1");
    expect(replace).toHaveBeenLastCalledWith("/attendance/reports?class=c1&session=s1", { scroll: false });
  });

  it("opens on the session named in the address, previewing the latest five check-ins", async () => {
    answer(8);
    render(<AttendanceReport classes={classes} initialClassId="c1" initialSessionId="s1" />);
    expect(await screen.findByText("Student 8 · #8")).toBeInTheDocument();
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toHaveTextContent("Student 8");
    expect(screen.queryByText("Student 3 · #3")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View all check-ins (8)" })).toHaveAttribute("href", "/classes/c1/attendance?session=s1");
  });

  it("does not load again when the address catches up with a pick", async () => {
    answer(1);
    const user = userEvent.setup();
    const { rerender } = render(<AttendanceReport classes={classes} initialClassId="c1" />);
    await user.selectOptions(await screen.findByLabelText("Report session"), "s1");
    await screen.findByRole("heading", { name: "Check-ins" });
    const calls = get.mock.calls.length;

    // What the server render hands down after router.replace.
    rerender(<AttendanceReport classes={classes} initialClassId="c1" initialSessionId="s1" />);

    expect(screen.getByRole("heading", { name: "Zoom reconciliation" })).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(calls);
  });

  it("puts Zoom sync above the check-ins", async () => {
    answer(1);
    render(<AttendanceReport classes={classes} initialClassId="c1" initialSessionId="s1" />);
    const zoom = await screen.findByRole("heading", { name: "Zoom reconciliation" });
    const list = await screen.findByRole("heading", { name: "Check-ins" });
    expect(zoom.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers marking when nobody has checked in", async () => {
    answer(0);
    render(<AttendanceReport classes={classes} initialClassId="c1" initialSessionId="s1" />);
    expect(await screen.findByRole("link", { name: "Mark attendance" })).toHaveAttribute("href", "/classes/c1/attendance?session=s1");
    expect(screen.getByText("No attendance recorded for this session.")).toBeInTheDocument();
  });

  it("ignores a class or session in the address that is not one of the viewer's", async () => {
    answer(1);
    render(<AttendanceReport classes={classes} initialClassId="zz" initialSessionId="s1" />);
    expect(screen.getByLabelText("Report class")).toHaveValue("");
    expect(get).not.toHaveBeenCalled();
  });

  it("says when the check-ins cannot be loaded, without calling the session empty", async () => {
    get.mockImplementation((path: string) => (path.startsWith("/classes/") ? Promise.resolve({ data: sessions }) : Promise.reject(new Error("boom"))));
    render(<AttendanceReport classes={classes} initialClassId="c1" initialSessionId="s1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load attendance for this session.");
    expect(screen.queryByText("No attendance recorded for this session.")).not.toBeInTheDocument();
  });
});
