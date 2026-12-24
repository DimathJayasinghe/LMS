import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UserFilters } from "./UserFilters";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const props = { search: "", role: "all" as const, status: "active", missingDetails: false, roles: ["STUDENT" as const] };

describe("UserFilters — what the search box promises", () => {
  it("tells the owner they can search email, NIC and card code", () => {
    render(<UserFilters {...props} viewerRole="SUPER_ADMIN" />);
    expect(screen.getByPlaceholderText(/email, NIC, barcode/i)).toBeInTheDocument();
  });

  it("tells the front desk only what it can search: name, index number and phone", () => {
    render(<UserFilters {...props} viewerRole="ADMIN" />);
    expect(screen.getByPlaceholderText("Search name, index number or phone…")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/email|NIC|barcode/i)).not.toBeInTheDocument();
  });

  it("turns the missing-details list on and keeps the other filters", async () => {
    push.mockClear();
    render(<UserFilters {...props} status="all" viewerRole="ADMIN" />);
    await userEvent.click(screen.getByLabelText("Missing details"));
    expect(push).toHaveBeenCalledWith("/admin/users?status=all&missingDetails=true");
  });

  it("turns it off again and drops the parameter", async () => {
    push.mockClear();
    render(<UserFilters {...props} missingDetails viewerRole="ADMIN" />);
    expect(screen.getByLabelText("Missing details")).toBeChecked();
    await userEvent.click(screen.getByLabelText("Missing details"));
    expect(push).toHaveBeenCalledWith("/admin/users");
  });
});

describe("UserFilters — the search box follows the address", () => {
  it("empties when the search is cleared from outside, such as by 'Clear filters' or Back", () => {
    const { rerender } = render(<UserFilters {...props} search="zzz" viewerRole="ADMIN" />);
    expect(screen.getByLabelText("Search users")).toHaveValue("zzz");
    rerender(<UserFilters {...props} search="" viewerRole="ADMIN" />);
    expect(screen.getByLabelText("Search users")).toHaveValue("");
  });
});
