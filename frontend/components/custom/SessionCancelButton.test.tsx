import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { SessionCancelButton } from "./SessionCancelButton";

const { post, refresh } = vi.hoisted(() => ({ post: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { post } }));

const props = { classId: "c1", sessionId: "s1", title: "Waves", when: "Sat, 12 Dec · 4:00 PM" };
const reason = () => screen.getByRole("textbox", { name: "Reason" });

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ status: "success" });
});

describe("SessionCancelButton", () => {
  it("names the class and will not cancel until a reason is typed", async () => {
    render(<SessionCancelButton {...props} cancelled={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel Waves, Sat, 12 Dec · 4:00 PM" }));

    expect(screen.getByRole("alertdialog", { name: "Cancel Waves on Sat, 12 Dec · 4:00 PM?" })).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Cancel class" });
    expect(screen.getByRole("button", { name: "Keep class" })).toHaveFocus();
    expect(confirm).toBeDisabled();
    await userEvent.type(reason(), "   ");
    expect(confirm).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  it("sends the trimmed reason once and refreshes the list", async () => {
    render(<SessionCancelButton {...props} cancelled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /^Cancel Waves/ }));
    await userEvent.type(reason(), "  Teacher is ill  ");
    await userEvent.click(screen.getByRole("button", { name: "Cancel class" }));

    expect(post).toHaveBeenCalledWith("/classes/c1/sessions/s1/cancel", { reason: "Teacher is ill" }, { headers: { "Idempotency-Key": expect.any(String) } });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("restores a cancelled class the same way", async () => {
    render(<SessionCancelButton {...props} cancelled />);
    await userEvent.click(screen.getByRole("button", { name: "Restore Waves, Sat, 12 Dec · 4:00 PM" }));
    await userEvent.type(reason(), "Teacher arrived");
    await userEvent.click(screen.getByRole("button", { name: "Restore class" }));

    expect(post).toHaveBeenCalledWith("/classes/c1/sessions/s1/restore", { reason: "Teacher arrived" }, { headers: { "Idempotency-Key": expect.any(String) } });
  });

  it("stays open with the server's message when it is refused", async () => {
    post.mockRejectedValue(new ApiError(409, "This class has ended, so only the owner can change it.", "SESSION_ENDED"));
    render(<SessionCancelButton {...props} cancelled={false} />);
    await userEvent.click(screen.getByRole("button", { name: /^Cancel Waves/ }));
    await userEvent.type(reason(), "x");
    await userEvent.click(screen.getByRole("button", { name: "Cancel class" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("only the owner");
    expect(reason()).toHaveValue("x");
    expect(refresh).not.toHaveBeenCalled();
  });
});
