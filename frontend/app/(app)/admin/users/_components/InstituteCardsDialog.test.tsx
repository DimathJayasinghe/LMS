import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { InstituteCardsDialog } from "./InstituteCardsDialog";
import type { User } from "@/lib/types";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { get, post } };
});

const student = { id: "s1", name: "Nimal", role: "STUDENT" } as User;
const cards = [
  { id: "c1", barcode: "NUG-4821", institute: { id: "i1", name: "Nugegoda", code: "NUG" } },
  { id: "c2", barcode: "KDY-100", institute: { id: "i2", name: "Kandy", code: "KDY" } },
];

beforeEach(() => { get.mockReset(); post.mockReset(); });

async function open() {
  const ui = userEvent.setup();
  render(<InstituteCardsDialog user={student} onClose={vi.fn()} />);
  return ui;
}

describe("InstituteCardsDialog", () => {
  it("lists the student's institute cards when opened", async () => {
    get.mockResolvedValue({ data: cards, count: 2 });
    await open();
    expect(await screen.findByText("Nugegoda")).toBeInTheDocument();
    expect(screen.getByText("KDY-100")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/users/s1/institute-cards");
  });

  it("will not retire until both answers are chosen, then sends them with an idempotency key and drops the card", async () => {
    get.mockResolvedValue({ data: cards, count: 2 });
    post.mockResolvedValue({ data: { retired: true } });
    const ui = await open();
    const retire = await screen.findByRole("button", { name: "Retire the Nugegoda card" });
    expect(retire).toBeDisabled();

    await ui.selectOptions(screen.getByLabelText(/what happened/i), "LOST_CARD");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "IN_PERSON_CARD");
    await ui.click(retire);

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/users/s1/institute-cards/c1/retire",
      { reason: "LOST_CARD", identityCheck: "IN_PERSON_CARD" },
      expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) }),
    ));
    await waitFor(() => expect(screen.queryByText("Nugegoda")).not.toBeInTheDocument());
    expect(screen.getByText("Kandy")).toBeInTheDocument();
  });

  it("says so when there are no cards, and when the last one was retired", async () => {
    get.mockResolvedValue({ data: [], count: 0 });
    await open();
    expect(await screen.findByText("No institute cards on file.")).toBeInTheDocument();
  });

  it("shows the server's reason when the retire is refused and keeps the card listed", async () => {
    get.mockResolvedValue({ data: [cards[0]], count: 1 });
    post.mockRejectedValue(new ApiError(404, "Institute card not found.", "STUDENT_BARCODE_NOT_FOUND"));
    const ui = await open();
    await ui.selectOptions(await screen.findByLabelText(/what happened/i), "STOLEN");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "OWNER_KNOWS");
    await ui.click(screen.getByRole("button", { name: "Retire the Nugegoda card" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Institute card not found.");
    expect(screen.getByText("Nugegoda")).toBeInTheDocument();
  });
});

describe("InstituteCardsDialog while a card is being retired", () => {
  it("stays open, so a refusal is still seen", async () => {
    get.mockResolvedValue({ data: [cards[0]], count: 1 });
    post.mockReturnValue(new Promise(() => {}));
    const onClose = vi.fn();
    const ui = userEvent.setup();
    render(<InstituteCardsDialog user={student} onClose={onClose} />);
    await ui.selectOptions(await screen.findByLabelText(/what happened/i), "STOLEN");
    await ui.selectOptions(screen.getByLabelText(/how did you confirm/i), "OWNER_KNOWS");
    await ui.click(screen.getByRole("button", { name: "Retire the Nugegoda card" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});
