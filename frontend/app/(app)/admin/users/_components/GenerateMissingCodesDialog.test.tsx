import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { GenerateMissingCodesDialog } from "./GenerateMissingCodesDialog";

const { post, refresh } = vi.hoisted(() => ({ post: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { post } };
});

beforeEach(() => { post.mockReset(); refresh.mockReset(); });

async function open() {
  const ui = userEvent.setup();
  render(<GenerateMissingCodesDialog />);
  await ui.click(screen.getByRole("button", { name: "Generate missing codes" }));
  return ui;
}

describe("GenerateMissingCodesDialog", () => {
  it("generates with an idempotency key, lists who got which code, and offers to print them", async () => {
    post.mockResolvedValue({ data: [{ id: "s1", name: "Kasun", indexNumber: 12, barcode: "7Q2M9XK4TD" }], count: 1, remaining: false });
    const ui = await open();
    await ui.click(screen.getByRole("button", { name: "Generate codes" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/users/generate-missing-codes",
      undefined,
      expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) }),
    ));
    expect(await screen.findByTestId("generated-codes")).toHaveTextContent("7Q2M9XK4TD");
    expect(screen.getByRole("button", { name: "Print cards" })).toBeInTheDocument();
    expect(document.querySelector(".print-slip-root")).toHaveTextContent("#12");
  });

  it("says so when nobody needs a code, with nothing to print", async () => {
    post.mockResolvedValue({ data: [], count: 0, remaining: false });
    const ui = await open();
    await ui.click(screen.getByRole("button", { name: "Generate codes" }));
    expect(await screen.findByText("Every active student already has a code.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print cards" })).not.toBeInTheDocument();
  });

  it("tells the owner to run it again when there were more students than one batch", async () => {
    post.mockResolvedValue({ data: [{ id: "s1", name: "Kasun", indexNumber: 12, barcode: "7Q2M9XK4TD" }], count: 1, remaining: true });
    const ui = await open();
    await ui.click(screen.getByRole("button", { name: "Generate codes" }));
    expect(await screen.findByText(/run it again/)).toBeInTheDocument();
  });

  it("shows the server's reason on failure and keeps the dialog usable", async () => {
    post.mockRejectedValue(new ApiError(403, "Only the owner can generate missing codes.", "FORBIDDEN"));
    const ui = await open();
    await ui.click(screen.getByRole("button", { name: "Generate codes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the owner");
    expect(screen.getByRole("button", { name: "Generate codes" })).toBeEnabled();
  });

  it("refreshes the list when closed after codes were generated, and drops the codes from state", async () => {
    post.mockResolvedValue({ data: [{ id: "s1", name: "Kasun", indexNumber: 12, barcode: "7Q2M9XK4TD" }], count: 1, remaining: false });
    const ui = await open();
    await ui.click(screen.getByRole("button", { name: "Generate codes" }));
    await screen.findByTestId("generated-codes");
    await ui.click(screen.getByRole("button", { name: "Done" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("7Q2M9XK4TD")).not.toBeInTheDocument();
  });
});
