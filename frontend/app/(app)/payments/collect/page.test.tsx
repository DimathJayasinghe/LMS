import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import CollectPage from "./page";

const { get, redirect } = vi.hoisted(() => ({ get: vi.fn(), redirect: vi.fn((to: string) => { throw new Error(`redirected to ${to}`); }) }));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ toString: () => "cookie" }) }));
vi.mock("next/navigation", () => ({ redirect, unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), api: { get } }));

const answer = (over: { role?: string; cash?: () => Promise<unknown>; branches?: () => Promise<unknown> } = {}) =>
  get.mockImplementation((path: string) => {
    if (path === "/auth/me") return Promise.resolve({ data: { id: "clerk", role: over.role ?? "ADMIN", organization: { timezone: "Asia/Colombo" } } });
    if (path.startsWith("/payments/cash")) return over.cash ? over.cash() : Promise.resolve({ data: [], tallyEnabled: true });
    return over.branches ? over.branches() : Promise.resolve({ status: "success", data: [], count: 0 });
  });
const page = (params: Record<string, string> = {}) => CollectPage({ searchParams: Promise.resolve(params) });
const show = async (params?: Record<string, string>) => render(await page(params));

const STUDENT = "00000000-0000-4000-8000-000000000d01";
/** The student the scan named, with one class. */
const scanned = () => {
  answer();
  const base = get.getMockImplementation()!;
  get.mockImplementation((path: string) =>
    path.startsWith("/enrollments")
      ? Promise.resolve({ data: [{ id: "e1", courseId: "c1", classType: "PHYSICAL", course: { name: "Physics" }, user: { id: STUDENT, name: "Kasun Perera", indexNumber: 7 } }] })
      : base(path),
  );
};

describe("collect payment page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the viewer's own cash for today above the collect form, with the branches", async () => {
    vi.setSystemTime(new Date("2026-11-20T18:40:00Z"));
    answer({ cash: () => Promise.resolve({ data: [{ amount: "2500.00", paymentCount: 1, tally: null }], tallyEnabled: true }), branches: () => Promise.resolve({ data: [{ id: "i1", name: "Kandy", isActive: true }, { id: "i2", name: "Closed", isActive: false }] }) });
    await show();
    expect(get).toHaveBeenCalledWith("/payments/cash?from=2026-11-21&to=2026-11-21&collectorId=clerk", expect.objectContaining({ cookie: "cookie" }));
    expect(screen.getByRole("heading", { level: 1, name: "Collect payment" })).toBeInTheDocument();
    expect(screen.getByText("Your cash today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Count the day" })).toBeInTheDocument();
    expect(screen.getByLabelText("Collecting at")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Closed" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All payments" })).toHaveAttribute("href", "/payments");
    vi.useRealTimers();
  });

  it("leaves the cash strip out, without a warning, when the owner turned the count off", async () => {
    answer({ cash: () => Promise.resolve({ data: [], tallyEnabled: false }) });
    await show();
    expect(screen.queryByText("Your cash today")).not.toBeInTheDocument();
    expect(screen.queryByText("No cash taken yet today.")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Collecting at")).not.toBeInTheDocument();
  });

  it("says so when the cash total cannot be read, and still takes payments", async () => {
    answer({ cash: () => Promise.reject(new ApiError(500, "boom")) });
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Your cash total for today could not be loaded.");
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
  });

  it("says so when the branches cannot be loaded, so cash is not quietly taken without one", async () => {
    answer({ branches: () => Promise.reject(new ApiError(500, "boom")) });
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Branches could not be loaded. Reload to choose where this cash is counted.");
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
  });

  it.each(["STUDENT", "TEACHER", "MARKER"])("sends a %s away", async (role) => {
    answer({ role });
    await expect(page({ student: STUDENT })).rejects.toThrow("redirected to /dashboard");
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("opens with the student the scan named", async () => {
    scanned();
    await show({ student: STUDENT });
    expect(screen.getByText("Kasun Perera")).toBeInTheDocument();
    expect(screen.queryByLabelText("Search student")).not.toBeInTheDocument();
  });

  // Collecting refreshes the page, and by then the clerk may have moved on to someone else.
  it("keeps what the clerk is doing when a refresh arrives without the ids in the address", async () => {
    scanned();
    const view = await show({ student: STUDENT });
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByLabelText("Search student"), { target: { value: "Ni" } });

    view.rerender(await page());

    expect(screen.getByLabelText("Search student")).toHaveValue("Ni");
  });

  it("says so, and offers the search, when the named student cannot be opened", async () => {
    answer();
    await show({ student: STUDENT });
    expect(screen.getByRole("alert")).toHaveTextContent("The scanned student could not be opened here.");
    expect(screen.getByLabelText("Search student")).toBeInTheDocument();
  });
});
