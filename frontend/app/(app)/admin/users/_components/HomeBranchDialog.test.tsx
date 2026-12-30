import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import type { UserListRow } from "@/lib/types";
import { HomeBranchDialog } from "./HomeBranchDialog";

const { get, patch } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get, patch } }));

const desk = { id: "d1", name: "Front Desk", role: "ADMIN", homeInstituteId: null, deletedAt: null } as unknown as UserListRow;
const branches = [
  { id: "a", name: "Kandy", isActive: true },
  { id: "b", name: "Galle", isActive: true },
  { id: "c", name: "Closed", isActive: false },
];
const done = vi.fn();
const show = (user: UserListRow = desk) => render(<HomeBranchDialog user={user} onDone={done} onClose={vi.fn()} onCloseAutoFocus={vi.fn()} />);

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ data: branches });
  patch.mockResolvedValue({ data: {} });
});

describe("HomeBranchDialog", () => {
  it("offers the open branches and saves the pick", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByRole("option", { name: "Galle" });
    expect(screen.queryByRole("option", { name: "Closed" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Home branch"), "b");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(patch).toHaveBeenCalledWith("/users/d1/home-branch", { instituteId: "b" }, expect.objectContaining({ headers: expect.anything() }));
    expect(await screen.findByText(/Saved/)).toBeInTheDocument();
  });

  it("opens with the branch box focused, not Cancel", async () => {
    show();
    await screen.findByRole("option", { name: "Galle" });
    expect(screen.getByLabelText("Home branch")).toHaveFocus();
  });

  it("shows the current branch and clears it", async () => {
    const user = userEvent.setup();
    show({ ...desk, homeInstituteId: "a" });
    await screen.findByRole("option", { name: "Kandy" });
    expect(screen.getByLabelText("Home branch")).toHaveValue("a");
    await user.selectOptions(screen.getByLabelText("Home branch"), "");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(patch).toHaveBeenCalledWith("/users/d1/home-branch", { instituteId: null }, expect.anything());
  });

  it("says so and blocks saving when the branches cannot be loaded", async () => {
    get.mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Branches could not be loaded");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps the dialog open with the server's reason when saving fails", async () => {
    patch.mockRejectedValue(new ApiError(404, "Institute not found or inactive.", "INSTITUTE_NOT_FOUND"));
    const user = userEvent.setup();
    show();
    await screen.findByRole("option", { name: "Galle" });
    await user.selectOptions(screen.getByLabelText("Home branch"), "b");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Institute not found or inactive.");
  });
});
