import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import PaymentsPage from "./page";

const { get, redirectSignal, redirect } = vi.hoisted(() => {
  const redirectSignal = new Error("redirected");
  return { get: vi.fn(), redirectSignal, redirect: vi.fn(() => { throw redirectSignal; }) };
});
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "cookie" }) }));
vi.mock("next/navigation", () => ({
  redirect,
  unstable_rethrow: (error: unknown) => { if (error === redirectSignal) throw error; },
}));
vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return { ...original, api: { get } };
});

describe("payments session", () => {
  it("preserves redirects through optional data fallbacks", async () => {
    get.mockImplementation((path: string) => {
      if (path === "/auth/me") return Promise.resolve({ data: { role: "STUDENT" } });
      if (path === "/enrollments/my") return Promise.reject(new ApiError(401, "unauthorized"));
      return Promise.resolve({ data: [] });
    });
    await expect(PaymentsPage({ searchParams: Promise.resolve({}) })).rejects.toBe(redirectSignal);
    expect(redirect).toHaveBeenCalledWith("/auth/login");
  });
});

describe("payments search", () => {
  it("asks the API for the search, trimmed, and hands it to the screen", async () => {
    get.mockImplementation((path: string) => path === "/auth/me"
      ? Promise.resolve({ data: { id: "clerk", role: "ADMIN", organization: { timezone: "Asia/Colombo" } } })
      : Promise.resolve({ status: "success", data: [], count: 0 }));
    const page = await PaymentsPage({ searchParams: Promise.resolve({ search: ` ${"a".repeat(120)}`, month: "2026-07" }) }) as { props: { children: { props: Record<string, unknown> }[] } };
    const term = "a".repeat(100);
    expect(get).toHaveBeenCalledWith(`/payments?page=1&limit=20&paymentMonth=2026-07&search=${term}`, expect.anything());
    expect(page.props.children[1]!.props.search).toBe(term);
  });
});

describe("payments page header", () => {
  const asDesk = (role = "ADMIN") => get.mockImplementation((path: string) => path === "/auth/me"
    ? Promise.resolve({ data: { id: "clerk", role, organization: { timezone: "Asia/Colombo" } } })
    : Promise.resolve({ status: "success", data: [], count: 0 }));
  type Page = { props: { children: { props: Record<string, unknown> }[] } };
  const load = async (params: Record<string, string>) => (await PaymentsPage({ searchParams: Promise.resolve(params) })) as unknown as Page;

  it("puts collecting first and keeps the other payment pages beside it", async () => {
    asDesk();
    const page = await load({ month: "2026-07" });
    render(<>{page.props.children[0]!.props.action as ReactNode}</>);
    expect(screen.getByRole("link", { name: "Collect payment" })).toHaveAttribute("href", "/payments/collect");
    expect(screen.getByRole("link", { name: "Who owes" })).toHaveAttribute("href", "/payments/owing?month=2026-07");
    expect(screen.getByRole("link", { name: "Cash" })).toHaveAttribute("href", "/payments/cash");
  });

  it("offers bulk upload to the owner and not to the front desk", async () => {
    asDesk("SUPER_ADMIN");
    const owner = render(<>{(await load({})).props.children[0]!.props.action as ReactNode}</>);
    expect(screen.getByRole("link", { name: "Bulk upload" })).toHaveAttribute("href", "/payments/bulk-upload");
    owner.unmount();
    asDesk();
    render(<>{(await load({})).props.children[0]!.props.action as ReactNode}</>);
    expect(screen.queryByRole("link", { name: "Bulk upload" })).not.toBeInTheDocument();
  });

  it("falls back to this month when the address names a month that does not exist", async () => {
    vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));
    asDesk();
    const page = await load({ month: "2026-13" });
    expect(page.props.children[1]!.props.month).toBe("2026-12");
    vi.useRealTimers();
  });
});
