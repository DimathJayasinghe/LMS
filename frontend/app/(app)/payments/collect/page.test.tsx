import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import CollectPage from "./page";

const { get, redirect } = vi.hoisted(() => ({ get: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirected to ${to}`); }) }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "cookie" }) }));
vi.mock("next/navigation", () => ({ redirect, unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get } }));

const answer = (over: { role?: string; cash?: () => Promise<unknown>; branches?: unknown[] } = {}) =>
  get.mockImplementation((path: string) => {
    if (path === "/auth/me") return Promise.resolve({ data: { id: "clerk", role: over.role ?? "ADMIN", organization: { timezone: "Asia/Colombo" } } });
    if (path.startsWith("/payments/cash")) return over.cash ? over.cash() : Promise.resolve({ data: [], tallyEnabled: true });
    return Promise.resolve({ status: "success", data: over.branches ?? [], count: 0 });
  });
const show = async () => render(await CollectPage());

describe("collect payment page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the viewer's own cash for today above the collect form, with the branches", async () => {
    vi.setSystemTime(new Date("2026-11-20T18:40:00Z"));
    answer({ cash: () => Promise.resolve({ data: [{ amount: "2500.00", paymentCount: 1, tally: null }], tallyEnabled: true }), branches: [{ id: "i1", name: "Kandy" }] });
    await show();
    expect(get).toHaveBeenCalledWith("/payments/cash?from=2026-11-21&to=2026-11-21&collectorId=clerk", expect.objectContaining({ cookie: "cookie" }));
    expect(screen.getByRole("heading", { level: 1, name: "Collect payment" })).toBeInTheDocument();
    expect(screen.getByText("Your cash today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Count the day" })).toBeInTheDocument();
    expect(screen.getByLabelText("Collecting at")).toBeInTheDocument();
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All payments" })).toHaveAttribute("href", "/payments");
    vi.useRealTimers();
  });

  it.each([
    ["the owner turned the count off", () => Promise.resolve({ data: [], tallyEnabled: false })],
    ["the cash cannot be read", () => Promise.reject(new ApiError(500, "boom"))],
  ])("still takes payments, without the strip, when %s", async (_why, cash) => {
    answer({ cash });
    await show();
    expect(screen.queryByText("Your cash today")).not.toBeInTheDocument();
    expect(screen.queryByText("No cash taken yet today.")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Collecting at")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
  });

  it.each(["STUDENT", "TEACHER", "MARKER"])("sends a %s away", async (role) => {
    answer({ role });
    await expect(CollectPage()).rejects.toThrow("redirected to /dashboard");
  });
});
