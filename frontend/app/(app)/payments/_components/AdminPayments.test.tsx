import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPayments } from "./AdminPayments";
import type { Payment, PaymentStatus, PaymentSummary } from "@/lib/types";

const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const { upload, patch } = vi.hoisted(() => ({ upload: vi.fn(), patch: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { upload, get: vi.fn(() => Promise.resolve({ data: [] })), post: vi.fn(), patch, del: vi.fn() } };
});

const MONTH = "2026-07";
const STATUSES: PaymentStatus[] = ["PENDING", "SUCCESS", "FAILED", "REFUNDED"];

const summary: PaymentSummary = {
  month: MONTH,
  collectedTotal: "5000.00",
  paidCount: 2,
  pendingCount: 1,
  failedCount: 0,
  refundedCount: 0,
};

const payment = (id: string, name: string, status: PaymentStatus): Payment => ({
  id,
  amount: "2500",
  refundedAmount: "0",
  status,
  method: "ONLINE",
  paymentMonth: MONTH,
  createdAt: "",
  updatedAt: "",
  enrollment: {
    id: `e-${id}`,
    classType: "ONLINE",
    userId: `u-${id}`,
    user: { id: `u-${id}`, name, indexNumber: 42 },
    course: { id: "c1", name: "Physics", year: 2026, monthlyFee: "2500" },
  },
});

const baseProps = {
  timezone: "Asia/Colombo",
  payments: [payment("p1", "Nimal", "SUCCESS")],
  total: 1,
  pageSize: 20,
  page: 1,
  month: MONTH,
  status: "all" as PaymentStatus | "all",
  statuses: STATUSES,
  summary,
  canOverride: false,
};

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  upload.mockReset();
  patch.mockReset();
});

describe("AdminPayments — super-admin override", () => {
  it("does not expose financial overrides to front-desk admins", () => {
    render(<AdminPayments {...baseProps} />);
    expect(screen.queryByRole("button", { name: "Override Nimal's payment" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refund or view ledger for Nimal" })).not.toBeInTheDocument();
  });

  it("submits reviewed values with an idempotency key and refreshes the records", async () => {
    patch.mockResolvedValue({ data: payment("p1", "Nimal", "FAILED") });
    const user = userEvent.setup();
    render(<AdminPayments {...baseProps} canOverride />);

    await user.click(screen.getByRole("button", { name: "Override Nimal's payment" }));
    await user.selectOptions(screen.getByLabelText("Override status"), "FAILED");
    await user.clear(screen.getByLabelText("Override amount"));
    await user.type(screen.getByLabelText("Override amount"), "1800");
    await user.type(screen.getByLabelText("Override note"), "Approved correction");
    await user.click(screen.getByRole("button", { name: "Apply override" }));

    await waitFor(() => expect(patch).toHaveBeenCalledWith(
      "/payments/p1/override",
      { status: "FAILED", amount: 1800, note: "Approved correction" },
      { headers: { "Idempotency-Key": expect.any(String) } },
    ));
    expect(refresh).toHaveBeenCalled();
    expect(await screen.findByText("Payment override saved.")).toBeInTheDocument();
  });

  it("rejects a non-positive amount before calling the API", async () => {
    const user = userEvent.setup();
    render(<AdminPayments {...baseProps} canOverride />);

    await user.click(screen.getByRole("button", { name: "Override Nimal's payment" }));
    await user.clear(screen.getByLabelText("Override amount"));
    await user.type(screen.getByLabelText("Override amount"), "0");
    await user.click(screen.getByRole("button", { name: "Apply override" }));

    expect(await screen.findByText("Amount must be greater than zero.")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("AdminPayments — summary + table", () => {
  it("renders the month summary (formatted total + counts) and a record row", () => {
    render(<AdminPayments {...baseProps} />);
    expect(screen.getByText("Rs 5,000")).toBeInTheDocument();
    expect(screen.getByText("Nimal")).toBeInTheDocument();
    expect(screen.getByText("#42")).toBeInTheDocument();
  });

  it("shows the empty state when there are no payments", () => {
    render(<AdminPayments {...baseProps} payments={[]} total={0} />);
    expect(screen.getByText("No payments for these filters.")).toBeInTheDocument();
  });
});

describe("AdminPayments — cash", () => {
  it("shows the user's cash today above the collect form when it is available", () => {
    render(<AdminPayments {...baseProps} todaysCash={{ amount: 7500, payments: 3, needCount: 1 }} />);
    expect(screen.getByText("Your cash today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Count the day" })).toBeInTheDocument();
  });

  it("leaves the strip out when the count is off or unavailable", () => {
    render(<AdminPayments {...baseProps} todaysCash={null} />);
    expect(screen.queryByText("Your cash today")).not.toBeInTheDocument();
    expect(screen.queryByText("No cash taken yet today.")).not.toBeInTheDocument();
  });

  it("offers the branch choice to the collect form only when there are branches", () => {
    const { unmount } = render(<AdminPayments {...baseProps} institutes={[{ id: "i1", name: "Kandy" }]} />);
    expect(screen.getByLabelText("Collecting at")).toBeInTheDocument();
    unmount();
    render(<AdminPayments {...baseProps} />);
    expect(screen.queryByLabelText("Collecting at")).not.toBeInTheDocument();
  });
});

describe("AdminPayments — filters", () => {
  it("pushes month + status on status change", async () => {
    const user = userEvent.setup();
    render(<AdminPayments {...baseProps} />);
    await user.selectOptions(screen.getByLabelText("Filter by status"), "SUCCESS");
    expect(push).toHaveBeenCalledWith("/payments?month=2026-07&status=SUCCESS", { scroll: false });
  });

  it("pushes the new month on month change", () => {
    render(<AdminPayments {...baseProps} />);
    fireEvent.change(screen.getByLabelText("Filter by month"), { target: { value: "2026-06" } });
    expect(push).toHaveBeenCalledWith("/payments?month=2026-06", { scroll: false });
  });
});

describe("AdminPayments — bulk upload", () => {
  it("shows the bulk upload tool to the owner only", () => {
    const { rerender } = render(<AdminPayments {...baseProps} canBulkUpload />);
    expect(screen.getByLabelText("Bulk payment file")).toBeInTheDocument();

    rerender(<AdminPayments {...baseProps} />);
    expect(screen.queryByLabelText("Bulk payment file")).not.toBeInTheDocument();
    expect(screen.queryByText("Bulk upload")).not.toBeInTheDocument();
  });
});

describe("AdminPayments — search", () => {
  const box = () => screen.getByRole("searchbox", { name: "Search payments" });

  it("searches within the month and status on screen, from page one", async () => {
    render(<AdminPayments {...baseProps} status="SUCCESS" page={3} total={90} />);
    await userEvent.type(box(), "  nimal {Enter}");
    expect(push).toHaveBeenCalledWith(`/payments?month=${MONTH}&status=SUCCESS&search=nimal`, { scroll: false });
  });

  it("keeps what was typed when another filter is changed", async () => {
    render(<AdminPayments {...baseProps} />);
    await userEvent.type(box(), "nimal");
    await userEvent.selectOptions(screen.getByLabelText("Filter by status"), "FAILED");
    expect(push).toHaveBeenCalledWith(`/payments?month=${MONTH}&status=FAILED&search=nimal`, { scroll: false });
  });

  it("keeps the search on the next page", () => {
    render(<AdminPayments {...baseProps} search="nimal" total={45} />);
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", `/payments?month=${MONTH}&search=nimal&page=2#payment-list`);
  });

  it("names the month that was searched and offers the way back", () => {
    render(<AdminPayments {...baseProps} search="zzz" status="FAILED" payments={[]} total={0} />);
    expect(screen.getByText("No payments in July 2026 match “zzz” with these filters.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", `/payments?month=${MONTH}&status=FAILED`);
  });
});

describe("AdminPayments — the panels under the list", () => {
  const two = {
    ...baseProps,
    canOverride: true,
    total: 2,
    payments: [payment("p1", "Nimal", "SUCCESS"), { ...payment("p2", "Kamal", "PENDING"), amount: "1800" }],
  };
  const override = (name: string) => screen.getByRole("button", { name: `Override ${name}'s payment` });

  it("moves focus to the override form, which scrolls it into view, and back to the button on cancel", async () => {
    const user = userEvent.setup();
    render(<AdminPayments {...two} />);
    await user.click(override("Nimal"));
    expect(screen.getByRole("heading", { name: "Review payment override" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(override("Nimal")).toHaveFocus();
  });

  it("starts a new form for another payment, so one student's amount is never applied to another", async () => {
    const user = userEvent.setup();
    render(<AdminPayments {...two} />);
    await user.click(override("Nimal"));
    await user.click(override("Kamal"));
    expect(screen.getByLabelText("Override amount")).toHaveValue(1800);
    expect(screen.getByLabelText("Override status")).toHaveValue("PENDING");
    expect(screen.getByRole("heading", { name: "Review payment override" })).toHaveFocus();
  });

  it("closes the panel when the list moves to another page", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<AdminPayments {...two} />);
    await user.click(override("Nimal"));
    rerender(<AdminPayments {...two} page={2} total={40} payments={[payment("p3", "Sunil", "SUCCESS")]} />);
    expect(screen.queryByRole("heading", { name: "Review payment override" })).not.toBeInTheDocument();
  });

  it("moves focus to the ledger and back when it is closed", async () => {
    const user = userEvent.setup();
    render(<AdminPayments {...two} />);
    const trigger = screen.getByRole("button", { name: "Refund or view ledger for Kamal" });
    await user.click(trigger);
    expect(screen.getByRole("heading", { name: "Refunds and adjustment ledger" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Close payment ledger" }));
    expect(trigger).toHaveFocus();
  });
});
