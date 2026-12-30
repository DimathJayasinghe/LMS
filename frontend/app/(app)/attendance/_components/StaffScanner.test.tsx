import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StaffScanner } from "./StaffScanner";
import { ApiError } from "@/lib/api";
import type { AttendanceRecord, ClassSession, Course, Institute, ScanContext, StudentLookupRow } from "@/lib/types";
import { pick } from "@/test-utils/pick";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { get, post, patch: vi.fn(), upload: vi.fn(), del: vi.fn() } };
});
// Isolate the webcam (getUserMedia/zxing can't run in jsdom).
vi.mock("@/components/custom/QrCamera", () => ({
  QrCamera: ({ onDecode }: { onDecode: (value: string) => void }) => (
    <button type="button" onClick={() => onDecode("LMS-QR-042")}>Decode QR</button>
  ),
}));

const classes: Course[] = [
  {
    id: "c1",
    name: "Physics",
    year: 2026,
    monthlyFee: "2500",
    isActive: true,
    subjectId: "s",
    teacherId: "t",
    createdAt: "",
    updatedAt: "",
  },
];

const institutes: Institute[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Nugegoda Centre",
    code: "NUG",
    city: "Nugegoda",
    isActive: true,
    createdAt: "",
    updatedAt: "",
  },
];

const sessions: ClassSession[] = [
  {
    id: "s1",
    hasRecording: false,
    title: "Lecture 1",
    classType: "PHYSICAL",
    date: new Date().toISOString(),
    durationMinutes: 60,
    liveScheduled: false,
    courseId: "c1",
    createdAt: "",
    updatedAt: "",
  },
];

const students: StudentLookupRow[] = [{ id: "u9", name: "Kamal", indexNumber: 99, profileImage: null }];

const rec = (id: string, userId: string, name: string, index: number): AttendanceRecord => ({
  id,
  source: "BARCODE",
  scannedAt: new Date().toISOString(),
  lastSeenAt: new Date().toISOString(),
  userId,
  classSessionId: "s1",
  createdAt: "",
  updatedAt: "",
  user: { id: userId, name, email: "x@y.lk", indexNumber: index },
});

const contextFor = (name: string, index: number, patch: Partial<ScanContext> = {}): ScanContext => ({
  enrollmentState: "ENROLLED",
  paidThisMonth: true,
  covered: "PAID",
  month: "2026-11",
  graceUntil: "2026-11-10",
  warnings: [],
  late: false,
  session: { id: "s1", title: "Lecture 1", courseName: "Physics", courseId: "c1" },
  student: { name, indexNumber: index, profileImage: null },
  ...patch,
});
const scanned = (id: string, userId: string, name: string, index: number, patch: Partial<ScanContext> = {}) => ({
  data: { ...rec(id, userId, name, index), outcome: "CREATED" as const, context: contextFor(name, index, patch) },
});

beforeEach(() => {
  window.localStorage.clear();
  get.mockReset().mockImplementation((path: string) => {
    if (path.startsWith("/classes/c1/sessions"))
      return Promise.resolve({ data: sessions, count: 1 });
    if (path.startsWith("/attendance/session/")) return Promise.resolve({ data: [], count: 0 });
    if (path.startsWith("/users/lookup?")) return Promise.resolve({ data: students, count: 1 });
    return Promise.resolve({ data: [], count: 0 });
  });
  post.mockReset();
});

async function pickSession(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Choose class and session" }));
  await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
  await pick(user, "Select class", /Physics/);
  await pick(user, "Select session", /Lecture 1/);
}

describe("StaffScanner — session gating", () => {
  it("disables the scan field until a session is picked, then enables it", async () => {
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.click(screen.getByRole("button", { name: "Choose class and session" }));
    expect(screen.getByLabelText("Scan code")).toBeDisabled();
    expect(screen.getByLabelText("Select class")).toBeDisabled();
    await pickSession(user);
    expect(screen.getByLabelText("Scan code")).toBeEnabled();
  });
});

describe("StaffScanner — wedge scan", () => {
  it("POSTs the scan on Enter and adds the student to the roster", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    expect(post).toHaveBeenCalledWith("/attendance/scan", {
      barcode: "LMS-042",
      classSessionId: "s1",
      instituteId: institutes[0]!.id,
      source: "BARCODE",
    });
    // The roster row and the result card both name the student.
    expect(await screen.findAllByText("Nimal")).toHaveLength(2);
    expect(screen.getByText(/checked in/)).toBeInTheDocument();
  });

  it("maps BARCODE_NOT_FOUND to an inline error and leaves the roster empty", async () => {
    post.mockRejectedValueOnce(new ApiError(404, "nope", "BARCODE_NOT_FOUND"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "BAD{Enter}");
    expect(await screen.findByText("No student found for this code.")).toBeInTheDocument();
  });

  it("shows a prominent red alert for a code that was reported lost, and says nothing about who held it", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "This card was reported lost or replaced. Ask for ID.", "CARD_REPORTED_LOST"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "OLD0CODE12{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Card reported lost, ask for ID.");
    expect(alert.className).toMatch(/font-semibold/);
  });

  it("tells the desk a legacy card is no longer accepted once the owner switched them off", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "legacy", "LEGACY_CODE_NOT_ACCEPTED"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "LMS-000012{Enter}");
    expect(await screen.findByText(/no longer accepted/)).toBeInTheDocument();
  });

  it("maps AMBIGUOUS_CODE to a message that sends the desk to name or index search", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "dup", "AMBIGUOUS_CODE"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "DUP{Enter}");
    expect(
      await screen.findByText("This code matches more than one student. Search by name or index number instead."),
    ).toBeInTheDocument();
  });

  it("dedupes the roster when the same student is scanned twice", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    const scan = screen.getByLabelText("Scan code");
    await user.type(scan, "LMS-042{Enter}");
    await screen.findAllByText("Nimal");
    await user.type(scan, "LMS-042{Enter}");

    const roster = screen.getByText("Checked in").closest("div")!.parentElement!;
    expect(within(roster).getAllByText("Nimal")).toHaveLength(1);
  });

  it("shows the face-and-state card with the warnings from the scan", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42, { enrollmentState: "NOT_ENROLLED", paidThisMonth: false, covered: "UNPAID", warnings: ["NOT_ENROLLED"] }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    expect(await screen.findByText("Not enrolled in this class")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Enrol" })).toHaveAttribute("href", "/classes/c1");
    expect(screen.getByText("No photo on file")).toBeInTheDocument();
  });

  it.each([
    ["SCAN_BLOCKED_NOT_ENROLLED", 403, /not enrolled in this class, so nothing was recorded/i],
    ["SCAN_BLOCKED_UNPAID", 402, /fee is not covered, so nothing was recorded/i],
  ])("maps %s to a refusal that says nothing was recorded, and clears the previous card", async (code, status, message) => {
    post.mockResolvedValueOnce(scanned("a1", "u1", "Nimal", 42, { paidThisMonth: false, covered: "UNPAID", warnings: ["FEE_UNPAID"] }));
    post.mockRejectedValueOnce(new ApiError(status, "refused", code));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/2026-11 fee is not paid/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Scan code"), "LMS-043{Enter}");

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/2026-11 fee is not paid/)).not.toBeInTheDocument();
  });

  it("links Collect payment to the student who was just scanned", async () => {
    post.mockResolvedValue(scanned("a1", "u7", "Nimal", 42, { paidThisMonth: false, covered: "UNPAID", warnings: ["FEE_UNPAID"] }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    expect(await screen.findByRole("link", { name: "Collect payment" })).toHaveAttribute("href", "/payments/collect?student=u7&course=c1");
  });

  it("puts the cursor in the code box once a session is chosen, ready to scan", async () => {
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);
    await vi.waitFor(() => expect(screen.getByLabelText("Scan code")).toHaveFocus());
  });

  it("drops the card when another session is picked", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42, { paidThisMonth: false, covered: "UNPAID", warnings: ["FEE_UNPAID"] }));
    const fallback = get.getMockImplementation()!;
    get.mockImplementation((path: string) => path.startsWith("/classes/c1/sessions")
      ? Promise.resolve({ data: [...sessions, { ...sessions[0]!, id: "s2", title: "Lecture 2" }], count: 2 })
      : fallback(path));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    await screen.findByText(/2026-11 fee is not paid/);

    await pick(user, "Select session", /Lecture 2/);

    expect(screen.queryByText(/2026-11 fee is not paid/)).not.toBeInTheDocument();
  });
});

describe("StaffScanner - camera scan", () => {
  it("tags a camera decode as QR", async () => {
    post.mockResolvedValue({ data: { ...scanned("a1", "u1", "Nimal", 42).data, source: "QR" } });
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.click(screen.getByRole("button", { name: "Turn camera on" }));
    await user.click(screen.getByRole("button", { name: "Decode QR" }));

    expect(post).toHaveBeenCalledWith("/attendance/scan", {
      barcode: "LMS-QR-042",
      classSessionId: "s1",
      instituteId: institutes[0]!.id,
      source: "QR",
    });
    expect(await screen.findByText("QR scan")).toBeInTheDocument();
  });

  it("shows a session/institute mismatch as an actionable error", async () => {
    post.mockRejectedValueOnce(
      new ApiError(409, "mismatch", "SESSION_INSTITUTE_MISMATCH"),
    );
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Scan code"), "INST-001{Enter}");

    expect(
      await screen.findByText("This session is scheduled at a different institute."),
    ).toBeInTheDocument();
  });
});

describe("StaffScanner — manual mark", () => {
  it("searches students and marks the chosen one via /attendance/manual", async () => {
    post.mockResolvedValue({ data: rec("a2", "u9", "Kamal", 99) });
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.type(screen.getByLabelText("Search student"), "Kamal");
    const markBtn = await screen.findByRole("button", { name: "Mark" });
    // The name search goes to the slim lookup, not the user list.
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/^\/users\/lookup\?q=Kamal/));
    expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/users\?/));
    await user.click(markBtn);

    expect(post).toHaveBeenCalledWith("/attendance/manual", {
      userId: "u9",
      classSessionId: "s1",
      instituteId: institutes[0]!.id,
    });
    const roster = screen.getByText("Checked in").closest("div")!.parentElement!;
    expect(await within(roster).findByText("Kamal")).toBeInTheDocument();
  });
});

const autoPost = (body: Record<string, unknown>) => ({ barcode: "LMS-042", instituteId: institutes[0]!.id, source: "BARCODE", ...body });

describe("StaffScanner - auto mode (the default)", () => {
  it("needs only an institute: no class or session pickers, and the scan sends no session", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);

    expect(screen.queryByLabelText("Select class")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Scan code")).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    expect(post).toHaveBeenCalledWith("/attendance/scan", autoPost({}));
    expect(post.mock.calls[0]![1]).not.toHaveProperty("classSessionId");
    expect(await screen.findByText(/Nimal #42 checked in/)).toBeInTheDocument();
  });

  it("lists what this device scanned under Recent scans, with the class credited", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42, { late: true }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    const panel = (await screen.findByText("Recent scans")).closest("div")!.parentElement!;
    expect(within(panel).getByText("Nimal")).toBeInTheDocument();
    expect(within(panel).getByText(/Physics/)).toBeInTheDocument();
    expect(within(panel).getByText("Late")).toBeInTheDocument();
  });

  it("says a late scan was late", async () => {
    post.mockResolvedValue(scanned("a1", "u1", "Nimal", 42, { late: true }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/checked in \(late\)/)).toBeInTheDocument();
  });

  it("asks which class when the student has two open, and re-sends the same code with the chosen session", async () => {
    post.mockRejectedValueOnce(
      new ApiError(409, "choose", "SESSION_CHOICE_REQUIRED", undefined, undefined, {
        candidates: [
          { id: "s1", title: "Mechanics 1", courseName: "Physics", startsAt: "2026-12-24T09:30:00Z", endsAt: "2026-12-24T10:30:00Z" },
          { id: "s2", title: "Organic 1", courseName: "Chemistry", startsAt: "2026-12-24T09:30:00Z", endsAt: "2026-12-24T10:30:00Z" },
        ],
      }),
    );
    post.mockResolvedValueOnce(scanned("a1", "u1", "Nimal", 42));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    const picker = await screen.findByRole("group", { name: "Choose the class" });
    expect(within(picker).getByText("Physics")).toBeInTheDocument();
    expect(within(picker).getByText("Chemistry")).toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: /Chemistry/ }));

    expect(post).toHaveBeenLastCalledWith("/attendance/scan", autoPost({ classSessionId: "s2" }));
    expect(await screen.findByText(/Nimal #42 checked in/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Choose the class" })).not.toBeInTheDocument();
  });

  it("can cancel the class choice, which writes nothing", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "choose", "SESSION_CHOICE_REQUIRED", undefined, undefined, { candidates: [] }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Choose the class" })).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("says plainly when the student has no class open here", async () => {
    post.mockRejectedValueOnce(new ApiError(404, "none", "NO_OPEN_SESSION_HERE"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/not enrolled in any class open here right now, so nothing was recorded/i)).toBeInTheDocument();
  });

  it("falls back to choosing by hand when the owner has switched auto mode off", async () => {
    post.mockRejectedValueOnce(new ApiError(400, "off", "SESSION_REQUIRED"));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/automatic class matching is switched off/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Select class")).toBeInTheDocument();
  });

  it("points Mark by name at manual mode, since marking needs a session", async () => {
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    expect(screen.getByLabelText("Search student")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "choose them" }));
    expect(screen.getByLabelText("Select class")).toBeInTheDocument();
  });

  it("tells the clerk a voided record was not restored, and that a repeat scan was already in", async () => {
    post.mockResolvedValueOnce({ data: { ...scanned("a1", "u1", "Nimal", 42).data, outcome: "VOIDED" } });
    post.mockResolvedValueOnce({ data: { ...scanned("a1", "u1", "Nimal", 42).data, outcome: "REFRESHED" } });
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await user.selectOptions(screen.getByLabelText("Select institute"), institutes[0]!.id);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/voided record for this class. It was not restored/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    expect(await screen.findByText(/already checked in/)).toBeInTheDocument();
  });
});

describe("StaffScanner - the scan window", () => {
  const windowDetails = (canOverride: boolean) => ({ position: "AFTER", opensAt: "2026-12-24T08:30:00Z", closesAt: "2026-12-24T11:00:00Z", canOverride });

  it("tells the front desk the window is closed, with the times, and offers no override", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "closed", "SCAN_WINDOW_CLOSED", undefined, undefined, windowDetails(false)));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    expect(await screen.findByText(/Outside the scan window for this class, so nothing was recorded. It is open from 2:00 pm to 4:30 pm/i)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Scan outside the window" })).not.toBeInTheDocument();
  });

  it("lets the owner record it anyway with a reason, and re-sends the same code and session with that reason", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "closed", "SCAN_WINDOW_CLOSED", undefined, undefined, windowDetails(true)));
    post.mockResolvedValueOnce(scanned("a1", "u1", "Nimal", 42, { late: true }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");

    const form = await screen.findByRole("form", { name: "Scan outside the window" });
    const record = within(form).getByRole("button", { name: "Record anyway" });
    expect(record).toBeDisabled();
    await user.type(within(form).getByLabelText("Override reason"), "Power cut delayed the door");
    await user.click(record);

    expect(post).toHaveBeenLastCalledWith("/attendance/scan", {
      barcode: "LMS-042",
      classSessionId: "s1",
      instituteId: institutes[0]!.id,
      source: "BARCODE",
      overrideReason: "Power cut delayed the door",
    });
    expect(await screen.findByText(/checked in \(late\)/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Scan outside the window" })).not.toBeInTheDocument();
  });

  it("asks for a real reason: a blank or two-letter reason keeps the button off", async () => {
    post.mockRejectedValueOnce(new ApiError(409, "closed", "SCAN_WINDOW_CLOSED", undefined, undefined, windowDetails(true)));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);
    await user.type(screen.getByLabelText("Scan code"), "LMS-042{Enter}");
    const form = await screen.findByRole("form", { name: "Scan outside the window" });
    await user.type(within(form).getByLabelText("Override reason"), "  ok ");
    expect(within(form).getByRole("button", { name: "Record anyway" })).toBeDisabled();
  });
});

describe("StaffScanner - the remembered branch", () => {
  it("opens on this user's last pick, and the placeholder forgets nothing", async () => {
    window.localStorage.setItem("lms.deskBranch:desk-1", institutes[0]!.id);
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    expect(await screen.findByLabelText("Scan code")).toBeEnabled();
    expect(screen.getByLabelText("Select institute")).toHaveValue(institutes[0]!.id);

    await user.selectOptions(screen.getByLabelText("Select institute"), "");
    expect(screen.getByLabelText("Select institute")).toHaveValue(institutes[0]!.id);
    expect(window.localStorage.getItem("lms.deskBranch:desk-1")).toBe(institutes[0]!.id);
  });

  it("ignores a remembered branch that is no longer on the list", () => {
    window.localStorage.setItem("lms.deskBranch:desk-1", "gone");
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    expect(screen.getByLabelText("Select institute")).toHaveValue("");
  });
});

describe("StaffScanner and cancelled classes", () => {
  it("does not offer one to scan into", async () => {
    const off = { ...sessions[0]!, id: "s2", title: "Called off", cancelledAt: "2026-12-01T00:00:00.000Z" };
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith("/classes/c1/sessions") ? { data: [...sessions, off], count: 2 } : { data: [], count: 0 }));
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" classes={classes} institutes={institutes} />);
    await pickSession(user);

    await user.click(screen.getByRole("combobox", { name: "Select session" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByRole("option", { name: /Called off/ })).not.toBeInTheDocument();
  });
});

describe("StaffScanner - the desk's branch", () => {
  const other: Institute = { ...institutes[0]!, id: "33333333-3333-4333-8333-333333333333", name: "Galle Centre", city: "Galle" };

  it("starts on the home branch, so a code can be scanned at once", () => {
    render(<StaffScanner userId="desk-1" homeInstituteId={other.id} classes={classes} institutes={[...institutes, other]} />);
    expect(screen.getByLabelText("Select institute")).toHaveValue(other.id);
  });

  it("lists this branch's sessions and picks today's when it is the only one", async () => {
    const today = sessions[0]!;
    get.mockImplementation((path: string) => {
      if (path.startsWith("/classes/c1/sessions"))
        return Promise.resolve({
          data: [
            { ...today, instituteId: institutes[0]!.id },
            { ...today, id: "s2", title: "Galle lecture", instituteId: other.id },
          ],
          count: 2,
        });
      return Promise.resolve({ data: [], count: 0 });
    });
    const user = userEvent.setup();
    render(<StaffScanner userId="desk-1" homeInstituteId={institutes[0]!.id} classes={classes} institutes={[...institutes, other]} />);
    await user.click(screen.getByRole("button", { name: "Choose class and session" }));
    await pick(user, "Select class", /Physics/);

    await vi.waitFor(() => expect(screen.getByRole("combobox", { name: "Select session" })).toHaveTextContent(/^Today · Lecture 1/));
    await user.click(screen.getByRole("combobox", { name: "Select session" }));
    expect(screen.queryByRole("option", { name: /Galle lecture/ })).not.toBeInTheDocument();
  });
});
