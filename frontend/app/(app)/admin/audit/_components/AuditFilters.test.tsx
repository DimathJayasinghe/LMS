import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuditFilters } from "./AuditFilters";
import { pick } from "@/test-utils/pick";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => push.mockReset());

const box = () => screen.getByRole("searchbox", { name: "Search the audit log" });

describe("AuditFilters search", () => {
  it("adds the search to the filters already chosen", async () => {
    render(<AuditFilters action="ROLE_CHANGED" from="2026-12-01" to="" search="" />);
    await userEvent.type(box(), "nimal{Enter}");
    expect(push).toHaveBeenCalledWith("/admin/audit?action=ROLE_CHANGED&from=2026-12-01&search=nimal");
  });

  it("offers to clear every filter when only a search is on", async () => {
    render(<AuditFilters action="" from="" to="" search="nimal" />);
    expect(box()).toHaveValue("nimal");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(push).toHaveBeenCalledWith("/admin/audit");
  });
});

describe("AuditFilters action", () => {
  const action = () => screen.getByRole("combobox", { name: "Filter by action" });

  it("finds an action by typing and filters by it", async () => {
    render(<AuditFilters action="" from="" to="" search="" />);
    await userEvent.click(action());
    await userEvent.keyboard("hall marks{Enter}");
    expect(push).toHaveBeenCalledWith("/admin/audit?action=HALL_MARKS_ENTERED");
  });

  it("goes back to every action", async () => {
    render(<AuditFilters action="ROLE_CHANGED" from="" to="" search="" />);
    await pick(userEvent, "Filter by action", "All actions");
    expect(push).toHaveBeenCalledWith("/admin/audit");
  });

  it("shows an applied action the list does not know, not All actions", () => {
    render(<AuditFilters action="SOMETHING_NEW" from="" to="" search="" />);
    expect(action()).toHaveTextContent("Something New");
  });
});
