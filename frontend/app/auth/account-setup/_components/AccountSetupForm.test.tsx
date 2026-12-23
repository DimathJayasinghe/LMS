import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AccountSetupForm } from "./AccountSetupForm";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
const { patch } = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { patch, post: vi.fn(), del: vi.fn(), get: vi.fn() } };
});

const renderForm = (complete: boolean) =>
  render(<AccountSetupForm institutes={[]} initialBarcodes={[]} initialSetupCompleted={complete} initialPhone="" />);

beforeEach(() => vi.clearAllMocks());

describe("AccountSetupForm", () => {
  it("no longer asks for any identity document", () => {
    const { container } = renderForm(false);
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(screen.queryByText(/NIC/)).not.toBeInTheDocument();
  });

  it("explains what is missing and offers no way on while the profile is incomplete", () => {
    renderForm(false);
    expect(screen.getByText(/We need a mobile number/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue to dashboard/ })).not.toBeInTheDocument();
  });

  it("offers the dashboard once the server says the profile is complete", async () => {
    patch.mockResolvedValue({ data: { setupCompleted: true } });
    renderForm(false);
    await userEvent.type(screen.getByLabelText("Mobile number"), "0771234567");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    const next = await screen.findByRole("button", { name: /Continue to dashboard/ });
    await userEvent.click(next);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(screen.getByText(/Your profile is complete/)).toBeInTheDocument();
  });

  it("shows a complete profile as done", () => {
    renderForm(true);
    expect(screen.getByText(/Your profile is complete/)).toBeInTheDocument();
    expect(screen.queryByText(/We need a mobile number/)).not.toBeInTheDocument();
  });
});
