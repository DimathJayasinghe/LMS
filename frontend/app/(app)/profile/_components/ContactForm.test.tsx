import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContactForm } from "./ContactForm";
import type { User } from "@/lib/types";

const { patch, refresh } = vi.hoisted(() => ({ patch: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { patch } };
});

const user = { id: "u1", phone: "0112345678", address: "12 Main St", city: "Colombo" } as User;

beforeEach(() => {
  vi.clearAllMocks();
  patch.mockResolvedValue({ data: user });
});

describe("ContactForm", () => {
  it("does not resend an unchanged number, so an older number that is not a mobile cannot block saving the address", async () => {
    render(<ContactForm user={user} />);
    await userEvent.clear(screen.getByLabelText(/address/i));
    await userEvent.type(screen.getByLabelText(/address/i), "14 New Rd");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(patch).toHaveBeenCalled());
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty("phone");
    expect(body).toMatchObject({ address: "14 New Rd", city: "Colombo" });
  });

  it("sends the number when it was changed, and null when it was cleared", async () => {
    render(<ContactForm user={user} />);
    await userEvent.clear(screen.getByLabelText(/mobile|phone/i));
    await userEvent.type(screen.getByLabelText(/mobile|phone/i), "077 123 4567");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0]![1]).toMatchObject({ phone: "077 123 4567" });

    await userEvent.clear(screen.getByLabelText(/mobile|phone/i));
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls[1]![1]).toMatchObject({ phone: null });
  });

  it("locks a student's number once one is on file, and says who changes it", () => {
    render(<ContactForm user={{ ...user, role: "STUDENT", phone: "+94771110001" } as User} />);
    expect(screen.getByLabelText(/mobile|phone/i)).toBeDisabled();
    expect(screen.getByText("To change your mobile number, ask the front desk.")).toBeInTheDocument();
  });

  it("lets a student with no number add one, and leaves staff free to edit theirs", () => {
    const { unmount } = render(<ContactForm user={{ ...user, role: "STUDENT", phone: null } as User} />);
    expect(screen.getByLabelText(/mobile|phone/i)).toBeEnabled();
    unmount();
    render(<ContactForm user={{ ...user, role: "TEACHER", phone: "+94771110001" } as User} />);
    expect(screen.getByLabelText(/mobile|phone/i)).toBeEnabled();
  });
});
