import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UsersTable } from "./UsersTable";
import type { Role, User, UserListRow } from "@/lib/types";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
const { patch, get } = vi.hoisted(() => ({ patch: vi.fn(), get: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { patch, get, post: vi.fn(), upload: vi.fn(), del: vi.fn() } };
});

const nimal = {
  id: "u1",
  name: "Nimal",
  email: "nimal@x.lk",
  role: "STUDENT",
  indexNumber: 42,
  barcode: "A-0001",
  deletedAt: null,
} as User;
const kamal = { ...nimal, id: "u2", name: "Kamal", role: "TEACHER", indexNumber: 7 } as User;
const owner = { ...nimal, id: "owner-1", name: "Owner", role: "SUPER_ADMIN", indexNumber: 1 } as User;

const baseProps = { users: [nimal], viewerId: "admin-1", viewerRole: "SUPER_ADMIN" as Role };

// Every mutation must carry a UUID Idempotency-Key in the request options.
const IDEM = expect.objectContaining({
  headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
});

beforeEach(() => {
  patch.mockReset().mockResolvedValue({});
  get.mockReset().mockResolvedValue({ data: [], count: 0 });
  refresh.mockReset();
});

const more = (name: string) => screen.queryByRole("button", { name: `More actions for ${name}` });

/** Opens a row's menu and returns the names on offer, then closes it, so absence is checked against an open menu. */
async function menuOf(name: string): Promise<string[]> {
  const user = userEvent.setup();
  await user.click(more(name)!);
  const names = screen.getAllByRole("menuitem").map((item) => item.getAttribute("aria-label") ?? item.textContent ?? "");
  await user.keyboard("{Escape}");
  return names;
}

describe("UsersTable — Idempotency-Key on mutations", () => {
  it("sends an Idempotency-Key on activate", async () => {
    const user = userEvent.setup();
    render(<UsersTable {...baseProps} users={[{ ...nimal, deletedAt: "2026-11-01T00:00:00Z" } as User]} />);
    await user.click(screen.getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/u1/status", { isActive: true }, IDEM));
  });

  it("sends an Idempotency-Key on barcode save", async () => {
    const user = userEvent.setup();
    render(<UsersTable {...baseProps} />);
    await user.click(screen.getByRole("button", { name: "A-0001" })); // enter edit mode
    await user.clear(screen.getByPlaceholderText("A-0001"));
    await user.type(screen.getByPlaceholderText("A-0001"), "A-0002");
    await user.click(screen.getByRole("button", { name: "Save code" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/u1/barcode", { barcode: "A-0002" }, IDEM));
  });
});

describe("UsersTable — the actions each viewer is offered", () => {
  it("keeps one action visible and puts the rest behind More, with no role dropdown", async () => {
    render(<UsersTable {...baseProps} users={[kamal]} />);
    expect(screen.getByRole("button", { name: "Reset password for Kamal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deactivate Kamal" })).toBeNull();
    expect(await menuOf("Kamal")).toEqual(["Change role for Kamal", "Deactivate Kamal"]);
    expect(screen.queryByLabelText("Role for Kamal")).toBeNull();
  });

  it("offers the owner no role change on a student or on an owner account, but can deactivate them", async () => {
    render(<UsersTable {...baseProps} users={[nimal, owner]} />);
    expect(await menuOf("Nimal")).not.toContain("Change role for Nimal");
    expect(await menuOf("Nimal")).toContain("Deactivate Nimal");
    expect(await menuOf("Owner")).toEqual(["Set home branch for Owner", "Deactivate Owner"]);
  });

  it("offers the front desk a deactivate on a student only, and nothing at all on staff", async () => {
    render(<UsersTable {...baseProps} users={[nimal, kamal]} viewerRole="ADMIN" />);
    expect(await menuOf("Nimal")).toContain("Deactivate Nimal");
    expect(more("Kamal")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change role for|Deactivate/ })).toBeNull();
  });

  it("offers nobody anything on their own row", () => {
    render(<UsersTable {...baseProps} users={[{ ...kamal, id: "admin-1" } as User]} />);
    expect(more("Kamal")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change role for|Deactivate|Activate|Reset password/ })).toBeNull();
  });

  it("shows the role as a plain badge", () => {
    render(<UsersTable {...baseProps} users={[kamal]} />);
    expect(screen.getByText("Teacher")).toBeInTheDocument();
  });
});

describe("UsersTable — reset password action", () => {
  it("shows the action where the backend would accept it", () => {
    render(<UsersTable {...baseProps} viewerRole="ADMIN" />);
    expect(screen.getByRole("button", { name: "Reset password for Nimal" })).toBeInTheDocument();
  });

  it("hides it for staff targets when the viewer is front desk, and on the viewer's own row", () => {
    const self = { ...nimal, id: "admin-1", name: "Me" } as User;
    render(<UsersTable {...baseProps} users={[kamal, self]} viewerRole="ADMIN" />);
    expect(screen.queryByRole("button", { name: /Reset password for/ })).toBeNull();
  });
});

describe("UsersTable — shows only what the API returned", () => {
  const deskStudent = { id: "u3", name: "Kasun", role: "STUDENT", indexNumber: 6, phone: "0771110001", barcode: "LMS-DEMO-01", isMinor: true, guardianName: "Nimal", guardianMobile: "+94771110009", deletedAt: null } as UserListRow;
  const deskStaff = { id: "u4", name: "Physics Teacher", role: "TEACHER", indexNumber: 3, deletedAt: null } as UserListRow;

  it("shows a student's mobile, a minor chip and the guardian when the desk view carries them, and no email", () => {
    render(<UsersTable users={[deskStudent]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(screen.getByText("0771110001")).toBeInTheDocument();
    expect(screen.getByText("Minor")).toBeInTheDocument();
    expect(screen.getByText(/Guardian: Nimal · \+94771110009/)).toBeInTheDocument();
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it("shows a staff account as a name, index and role only", () => {
    render(<UsersTable users={[deskStaff]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(screen.getByText("Physics Teacher")).toBeInTheDocument();
    expect(screen.queryByText("Minor")).not.toBeInTheDocument();
    expect(screen.queryByText(/Guardian/)).not.toBeInTheDocument();
  });

  it("shows the owner the email, as before", () => {
    render(<UsersTable {...baseProps} users={[nimal]} />);
    expect(screen.getByText("nimal@x.lk")).toBeInTheDocument();
    expect(screen.queryByText("Minor")).not.toBeInTheDocument();
  });

  it("neither shows nor lets the desk edit an entrance code the API did not send (a staff account's)", () => {
    render(<UsersTable users={[deskStaff]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(screen.queryByRole("button", { name: /—/ })).not.toBeInTheDocument();
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });

  it("still shows and lets the desk edit a student's code", () => {
    render(<UsersTable users={[deskStudent]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(screen.getByText("LMS-DEMO-01")).toBeInTheDocument();
  });

  it("offers 'Report lost card' for an active student only: not for staff, not for a deactivated student", async () => {
    const { rerender } = render(<UsersTable users={[deskStudent]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(await menuOf("Kasun")).toEqual(["Report lost card or phone for Kasun", "Change mobile numbers for Kasun", "Institute cards for Kasun", "Deactivate Kasun"]);

    rerender(<UsersTable users={[deskStaff]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(more("Physics Teacher")).toBeNull();

    rerender(<UsersTable users={[{ ...deskStudent, deletedAt: "2026-11-01T00:00:00Z" } as UserListRow]} viewerId="desk-1" viewerRole="ADMIN" />);
    expect(screen.getByRole("button", { name: "Activate" })).toBeInTheDocument();
    expect(await menuOf("Kasun")).toEqual(["Institute cards for Kasun"]);
  });

  it("warns before a different code is saved over an existing one: the old card is retired and the student signed out", async () => {
    render(<UsersTable users={[deskStudent]} viewerId="desk-1" viewerRole="ADMIN" />);
    await userEvent.click(screen.getByRole("button", { name: /LMS-DEMO-01/ }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText("A-0001");
    await userEvent.clear(input);
    await userEvent.type(input, "NEW-CARD-9");
    expect(screen.getByRole("note")).toHaveTextContent(/retires the old card/);

    await userEvent.clear(input);
    await userEvent.type(input, "lms-demo-01");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

describe("UsersTable — dialogs opened from the More menu", () => {
  async function choose(item: string) {
    const user = userEvent.setup();
    render(<UsersTable {...baseProps} />);
    await user.click(more("Nimal")!);
    await user.click(screen.getByRole("menuitem", { name: item }));
    return user;
  }

  it("opens the chosen dialog, and gives focus back to More when it is cancelled", async () => {
    const user = await choose("Deactivate Nimal");
    expect(screen.getByRole("dialog", { name: "Deactivate Nimal" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(more("Nimal")).toHaveFocus());
  });

  it("keeps the page inert while a menu is open, so a tap outside only closes it", async () => {
    const user = userEvent.setup();
    render(<UsersTable {...baseProps} />);
    await user.click(more("Nimal")!);
    expect(document.body.style.pointerEvents).toBe("none");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.body.style.pointerEvents).not.toBe("none"));
  });

  it("loads the institute cards when the dialog is opened from the menu", async () => {
    await choose("Institute cards for Nimal");
    await waitFor(() => expect(get).toHaveBeenCalledWith("/users/u1/institute-cards"));
  });
});
