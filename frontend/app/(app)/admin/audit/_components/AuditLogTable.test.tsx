import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuditLogTable } from "./AuditLogTable";
import type { AuditLogEntry } from "@/lib/types";

const entry = (id: string, ip: string | null): AuditLogEntry => ({
  id,
  action: "USER_STATUS_CHANGED",
  description: `Event ${id}`,
  targetType: "User",
  targetId: "12345678-1111-4111-8111-111111111111",
  metadata: null,
  ip,
  userAgent: null,
  actorId: "owner",
  actorRole: "SUPER_ADMIN",
  createdAt: "2026-12-24T10:00:00.000Z",
  actor: { id: "owner", name: "Asha", email: "owner@example.test", role: "SUPER_ADMIN" },
});

describe("AuditLogTable", () => {
  it("opens and closes the details of one event at a time, and says which state the button is in", () => {
    render(<AuditLogTable entries={[entry("a1", "10.0.0.1"), entry("a2", "10.0.0.2")]} />);
    const [first, second] = screen.getAllByRole("button", { name: "Show details" });
    expect(first).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(first!);
    expect(screen.getByRole("button", { name: "Hide details" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("10.0.0.1")).toBeInTheDocument();
    fireEvent.click(second!);
    expect(screen.queryByText("10.0.0.1")).not.toBeInTheDocument();
    expect(screen.getByText("10.0.0.2")).toBeInTheDocument();
  });

  it("offers no details button for an event that has none", () => {
    render(<AuditLogTable entries={[entry("a1", null)]} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
