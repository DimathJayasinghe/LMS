import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { MobileSection } from "./MobileSection";

const { patch } = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { patch } };
});

beforeEach(() => vi.clearAllMocks());

describe("MobileSection", () => {
  it("saves the number and passes on the flag the server computed", async () => {
    patch.mockResolvedValue({ data: { setupCompleted: true } });
    const onCompleteChange = vi.fn();
    render(<MobileSection initialPhone="" onCompleteChange={onCompleteChange} />);

    await userEvent.type(screen.getByLabelText("Mobile number"), "077 123 4567");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onCompleteChange).toHaveBeenCalledWith(true));
    expect(patch).toHaveBeenCalledWith("/users/me/profile", { phone: "077 123 4567" });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("sends null when the box is emptied, so the profile can be judged by the guardian", async () => {
    patch.mockResolvedValue({ data: { setupCompleted: false } });
    const onCompleteChange = vi.fn();
    render(<MobileSection initialPhone="+94771234567" onCompleteChange={onCompleteChange} />);

    await userEvent.clear(screen.getByLabelText("Mobile number"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/profile", { phone: null }));
    expect(onCompleteChange).toHaveBeenCalledWith(false);
  });

  it("shows the server's message for a number that is not a mobile, and reports nothing as complete", async () => {
    patch.mockRejectedValue(new ApiError(400, "Validation failed", undefined, [{ field: "phone", message: "Mobile number must be a Sri Lankan mobile such as 077 123 4567" }]));
    const onCompleteChange = vi.fn();
    render(<MobileSection initialPhone="" onCompleteChange={onCompleteChange} />);

    await userEvent.type(screen.getByLabelText("Mobile number"), "123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Sri Lankan mobile/);
    expect(onCompleteChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });
});
