import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { ChangeContactDialog } from "./ChangeContactDialog";
import type { UserListRow } from "@/lib/types";

const { patch } = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { patch } };
});

const student = { id: "s1", name: "Nimal", role: "STUDENT", phone: "+94771110001", guardianMobile: "+94719876543" } as UserListRow;

beforeEach(() => { patch.mockReset(); });

async function open(onDone = vi.fn()) {
  const ui = userEvent.setup();
  render(<ChangeContactDialog user={student} onDone={onDone} onClose={vi.fn()} />);
  return { ui, onDone };
}

describe("ChangeContactDialog", () => {
  it("sends only the number that changed, with the identity check and an idempotency key", async () => {
    patch.mockResolvedValue({ data: {} });
    const { ui } = await open();
    const phone = screen.getByLabelText(/student's mobile/i);
    await ui.clear(phone);
    await ui.type(phone, "077 222 0002");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "GUARDIAN_PHONE");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));

    await waitFor(() => expect(patch).toHaveBeenCalledWith(
      "/users/s1/contact",
      { identityCheck: "GUARDIAN_PHONE", phone: "077 222 0002" },
      expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) }),
    ));
    expect(await screen.findByText(/old number was sent a notice/)).toBeInTheDocument();
  });

  it("sends null to remove a number whose box was emptied", async () => {
    patch.mockResolvedValue({ data: {} });
    const { ui } = await open();
    await ui.clear(screen.getByLabelText(/guardian's mobile/i));
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));
    await waitFor(() => expect(patch.mock.calls[0]![1]).toEqual({ identityCheck: "IN_PERSON_CARD", guardianMobile: null }));
  });

  it("does not call the API when nothing changed", async () => {
    const { ui } = await open();
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));
    expect(patch).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Change at least one number first.");
  });

  it("shows the server's reason for a number that is not a mobile", async () => {
    patch.mockRejectedValue(new ApiError(400, "Validation failed", undefined, [{ field: "phone", message: "Mobile number must be a Sri Lankan mobile number such as 077 123 4567" }]));
    const { ui } = await open();
    const phone = screen.getByLabelText(/student's mobile/i);
    await ui.clear(phone);
    await ui.type(phone, "123");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sri Lankan mobile");
  });

  it("refreshes the list when closed after a change", async () => {
    patch.mockResolvedValue({ data: {} });
    const { ui, onDone } = await open();
    const phone = screen.getByLabelText(/student's mobile/i);
    await ui.clear(phone);
    await ui.type(phone, "077 222 0002");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "OWNER_KNOWS");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));
    await screen.findByText(/old number was sent a notice/);
    await ui.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("ChangeContactDialog while the number is being saved", () => {
  it("stays open, so the list is still refreshed afterwards", async () => {
    let finish!: (value: unknown) => void;
    patch.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const onClose = vi.fn();
    const ui = userEvent.setup();
    render(<ChangeContactDialog user={student} onClose={onClose} />);
    await ui.clear(screen.getByLabelText(/student's mobile/i));
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Save numbers" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    finish({ data: {} });
    expect(await screen.findByText(/old number was sent a notice/)).toBeInTheDocument();
  });
});
