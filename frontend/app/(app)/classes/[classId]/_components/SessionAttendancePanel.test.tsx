import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SessionAttendancePanel } from "./SessionAttendancePanel";
import { ApiError } from "@/lib/api";
import type { ClassSession, RosterList } from "@/lib/types";
import { pick } from "@/test-utils/pick";

const { get, post, refresh, replace } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get, post } }));

const session = (id: string, date: string, over: Partial<ClassSession> = {}) => ({ id, date, title: id, deletedAt: null, ...over }) as ClassSession;
const sessions = [session("older", "2026-12-01T04:00:00.000Z"), session("newer", "2026-12-08T04:00:00.000Z"), session("removed", "2026-12-09T04:00:00.000Z", { deletedAt: "2026-12-09T00:00:00.000Z" })];
const roster = { status: "success", count: 2, page: 1, pageSize: 100, data: [{ studentId: "s1", name: "Amal", indexNumber: 1 }, { studentId: "s2", name: "Bimal", indexNumber: 2 }] } as unknown as RosterList;
const record = { id: "att-1", userId: "s1", source: "BARCODE", status: "PRESENT" };
const answer = (data: unknown[]) => ({ status: "success", data, count: data.length });

const open = async () => {
  render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={roster} />);
  await pick(userEvent, "Session", /newer/);
};

describe("SessionAttendancePanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue(answer([record]));
    post.mockResolvedValue({ status: "success" });
  });

  it("offers live sessions newest first and loads nothing until one is chosen", async () => {
    render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={roster} />);
    expect(get).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("combobox", { name: "Session" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent?.split(" · ").at(-1))).toEqual(["newer", "older"]);
    expect(get).not.toHaveBeenCalled();
  });

  it("shows each student's state and marks one with the chosen status, then reloads", async () => {
    await open();
    expect(await screen.findByText(/Present ·/)).toBeInTheDocument();
    expect(screen.getByText("Not marked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark Amal Present" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark Bimal Excused" }));
    expect(post).toHaveBeenCalledWith("/attendance/manual", { userId: "s2", classSessionId: "newer", status: "EXCUSED" }, { headers: { "Idempotency-Key": expect.any(String) } });
    expect(get).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalled();
  });

  it("shows someone who checked in without being on the student list", async () => {
    get.mockResolvedValue(answer([{ id: "att-9", userId: "s9", source: "QR", status: "LATE", user: { id: "s9", name: "Walk In", indexNumber: 9 } }]));
    await open();
    expect(await screen.findByText("Walk In")).toBeVisible();
    expect(screen.getByText("Checked in, not on the student list (1)").closest("details")).toHaveAttribute("open");
  });

  it("keeps the chosen session in the address", async () => {
    await open();
    expect(replace).toHaveBeenCalledWith("/classes/c1/attendance?session=newer", { scroll: false });
  });

  it("opens on the session named in the address and ignores one that is not in the list", async () => {
    const { unmount } = render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={roster} initialSessionId="older" />);
    expect(await screen.findByText(/Present ·/)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/attendance/session/older");
    unmount();
    get.mockClear();
    render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={roster} initialSessionId="../users" />);
    expect(screen.getByLabelText("Session")).toHaveTextContent("Choose a session");
    expect(get).not.toHaveBeenCalled();
  });

  it("stays folded under a search that still spans pages", async () => {
    const paged = { ...roster, count: 45, page: 1, pageSize: 2 } as RosterList;
    get.mockResolvedValue(answer([{ id: "att-3", userId: "other-3", source: "BARCODE", status: "PRESENT", user: { id: "other-3", name: "Amara", indexNumber: 3 } }]));
    render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={paged} search="ama" initialSessionId="newer" />);
    expect((await screen.findByText("Also checked in, not on this page (1)")).closest("details")).not.toHaveAttribute("open");
  });

  it("folds away people who are on other pages, so the list stays one page long", async () => {
    const paged = { ...roster, count: 45, page: 2, pageSize: 2 } as RosterList;
    const present = [3, 4, 5].map((n) => ({ id: `att-${n}`, userId: `other-${n}`, source: "BARCODE", status: "PRESENT", user: { id: `other-${n}`, name: `Other ${n}`, indexNumber: n } }));
    get.mockResolvedValue(answer(present));
    render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={paged} initialSessionId="newer" />);
    const summary = await screen.findByText("Also checked in, not on this page (3)");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/classes/c1/attendance?session=newer&page=3#attendance-list");
    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute("href", "/classes/c1/attendance?session=newer#attendance-list");
  });

  it("shows the server's refusal as it was answered", async () => {
    post.mockRejectedValue(new ApiError(403, "The time allowed to change this attendance has passed. Ask the owner."));
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Mark Bimal Late" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ask the owner");
  });

  it("undoes a row with a reason and reloads", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Undo attendance for Amal" }));
    expect(screen.getByRole("button", { name: "Confirm undo" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "  wrong student ");
    await userEvent.click(screen.getByRole("button", { name: "Confirm undo" }));
    expect(post).toHaveBeenCalledWith("/attendance/att-1/void", { reason: "wrong student" }, { headers: { "Idempotency-Key": expect.any(String) } });
    expect(get).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps the undo form open with the reason when the server refuses", async () => {
    post.mockRejectedValue(new ApiError(422, "Give a reason of at least 3 characters."));
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Undo attendance for Amal" }));
    await userEvent.type(screen.getByRole("textbox"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Confirm undo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("at least 3");
    expect(screen.getByRole("textbox")).toHaveValue("x");
  });
});

describe("SessionAttendancePanel with a search", () => {
  const walkIn = (id: string, name: string, indexNumber: number) => ({ id: `att-${id}`, userId: id, source: "QR", status: "PRESENT", user: { id, name, indexNumber } });
  const found = { ...roster, count: 0, data: [] } as unknown as RosterList;
  const openWith = async (search: string) => {
    render(<SessionAttendancePanel classId="c1" sessions={sessions} roster={found} search={search} />);
    await pick(userEvent, "Session", /newer/);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue(answer([walkIn("s9", "Walk In", 9), walkIn("s90", "Kamala", 90)]));
  });

  it("does not let people already checked in leak past the search", async () => {
    await openWith("9");
    expect(await screen.findByText("Walk In")).toBeInTheDocument();
    expect(screen.queryByText("Kamala")).not.toBeInTheDocument();
  });

  it("says the search found nobody rather than that the class is empty", async () => {
    await openWith("zzz");
    expect(await screen.findByText("No students match your search.")).toBeInTheDocument();
    expect(screen.queryByText("No students are enrolled in this class yet.")).not.toBeInTheDocument();
  });
});

describe("SessionAttendancePanel on a cancelled session", () => {
  const withCancelled = [session("off", "2026-12-10T04:00:00.000Z", { cancelledAt: "2026-12-10T00:00:00.000Z" }), ...sessions];

  it("labels it, keeps what was recorded and offers no marking", async () => {
    vi.clearAllMocks();
    get.mockResolvedValue(answer([record]));
    render(<SessionAttendancePanel classId="c1" sessions={withCancelled} roster={roster} />);
    await pick(userEvent, "Session", /off · Cancelled/);

    expect(await screen.findByText(/Present ·/)).toBeInTheDocument();
    expect(screen.getByText("This class was cancelled, so attendance cannot be marked.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mark / })).not.toBeInTheDocument();
  });
});
