import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Notices } from "@/components/custom/Notices";
import { dismissNotice } from "@/lib/notices";
import type { UserListRow } from "@/lib/types";
import { UserRow } from "./UserRow";

const { patch, refresh } = vi.hoisted(() => ({ patch: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { patch, get: vi.fn() },
}));

const nimal = {
  id: "u1", name: "Nimal", email: "nimal@x.lk", role: "STUDENT", indexNumber: 42, barcode: "A-0001", deletedAt: null,
} as unknown as UserListRow;
const viewer = { id: "owner-1", role: "SUPER_ADMIN" as const };
const page = (users: UserListRow[]) => (
  <main>
    <h1>Users</h1>
    <button type="button">Elsewhere</button>
    <table>
      <tbody>
        {users.map((user) => <UserRow key={user.id} user={user} viewer={viewer} />)}
      </tbody>
    </table>
    <Notices />
  </main>
);
const heading = () => screen.getByRole("heading", { name: "Users" });

beforeEach(() => vi.clearAllMocks());
afterEach(() => act(() => dismissNotice()));

describe("UserRow", () => {
  it("hands focus to the page heading when a refresh removes the row that had it", () => {
    const { rerender } = render(page([nimal]));
    screen.getByRole("button", { name: "More actions for Nimal" }).focus();
    rerender(page([]));
    expect(heading()).toHaveFocus();
  });

  it("leaves focus alone when it was somewhere else", () => {
    const { rerender } = render(page([nimal]));
    screen.getByRole("button", { name: "Elsewhere" }).focus();
    rerender(page([]));
    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus();
  });

  it("says who was activated", async () => {
    patch.mockResolvedValueOnce({});
    render(page([{ ...nimal, deletedAt: "2026-12-01T00:00:00Z" }]));
    await userEvent.click(screen.getByRole("button", { name: "Activate" }));
    expect(await screen.findByText("Nimal activated.")).toBeInTheDocument();
    expect(heading()).toHaveFocus();
  });
});
