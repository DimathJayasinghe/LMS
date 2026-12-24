import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { ReportLostDialog } from "./ReportLostDialog";
import type { User } from "@/lib/types";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { post } };
});

const student = { id: "s1", name: "Nimal", role: "STUDENT" } as User;

beforeEach(() => { post.mockReset(); });

/** Mounts the dialog the way the row does: it is unmounted as soon as it asks to close. */
function Harness({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(true);
  return open ? <ReportLostDialog user={student} onDone={onDone} onClose={() => setOpen(false)} /> : null;
}

async function open(onDone = vi.fn()) {
  const ui = userEvent.setup();
  render(<Harness onDone={onDone} />);
  return { ui, onDone };
}

describe("ReportLostDialog", () => {
  it("sends the reason, the identity check and an idempotency key, then shows the new code with a print button", async () => {
    post.mockResolvedValue({ data: { user: { id: "s1", name: "Nimal", indexNumber: 7 }, barcode: "7Q2M9XK4TD" } });
    const { ui } = await open();
    await ui.selectOptions(screen.getByLabelText(/what happened/i), "LOST_PHONE");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "GUARDIAN_PHONE");
    await ui.click(screen.getByRole("button", { name: "Reissue card" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/users/s1/report-lost",
      { reason: "LOST_PHONE", identityCheck: "GUARDIAN_PHONE" },
      expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) }),
    ));
    expect(await screen.findByTestId("new-code")).toHaveTextContent("7Q2M9XK4TD");
    expect(screen.getByRole("button", { name: "Print card" })).toBeInTheDocument();
    // The printable card is on the page for the print stylesheet, with the index number beside the QR.
    expect(document.querySelector(".print-slip-root")).toHaveTextContent("#7");
  });

  it("does not let the form go without both answers", async () => {
    const { ui } = await open();
    await ui.click(screen.getByRole("button", { name: "Reissue card" }));
    expect(post).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the reissue is refused, and keeps the form", async () => {
    post.mockRejectedValue(new ApiError(409, "Activate the account before reissuing its card.", "ACCOUNT_DEACTIVATED"));
    const { ui } = await open();
    await ui.selectOptions(screen.getByLabelText(/what happened/i), "LOST_CARD");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Reissue card" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Activate the account");
    expect(screen.getByRole("button", { name: "Reissue card" })).toBeInTheDocument();
  });

  it("refreshes the list when the dialog is closed after a reissue, and drops the code from state", async () => {
    post.mockResolvedValue({ data: { user: { id: "s1", name: "Nimal", indexNumber: 7 }, barcode: "7Q2M9XK4TD" } });
    const { ui, onDone } = await open();
    await ui.selectOptions(screen.getByLabelText(/what happened/i), "STOLEN");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "OWNER_KNOWS");
    await ui.click(screen.getByRole("button", { name: "Reissue card" }));
    await screen.findByTestId("new-code");

    await ui.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("7Q2M9XK4TD")).not.toBeInTheDocument();
  });
});

describe("ReportLostDialog while the request is running", () => {
  it("stays open, so the new code cannot be lost", async () => {
    let finish!: (value: unknown) => void;
    post.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { ui } = await open();
    await ui.selectOptions(screen.getByLabelText(/what happened/i), "LOST_CARD");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(screen.getByRole("button", { name: "Reissue card" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    finish({ data: { user: { id: "s1", name: "Nimal", indexNumber: 7 }, barcode: "7Q2M9XK4TD" } });
    expect(await screen.findByTestId("new-code")).toHaveTextContent("7Q2M9XK4TD");
  });
});
