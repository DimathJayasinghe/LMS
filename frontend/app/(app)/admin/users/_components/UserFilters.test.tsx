import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { UserFilters } from "./UserFilters";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const props = { search: "", role: "all" as const, status: "active", roles: ["STUDENT" as const] };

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
});
