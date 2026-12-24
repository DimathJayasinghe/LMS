"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { NoMatches } from "@/components/custom/NoMatches";
import { formatCurrency } from "@/lib/utils";
import { BulkUpload } from "./BulkUpload";
import { CollectPayment } from "./CollectPayment";
import { PaymentOverrideForm } from "./PaymentOverrideForm";
import { PaymentAdjustmentPanel } from "./PaymentAdjustmentPanel";
import { PaymentFilters, paymentsHref } from "./PaymentFilters";
import { PaymentsTable, type PaymentPanel } from "./PaymentsTable";
import { TodaysCash } from "./TodaysCash";
import type { CashSummary } from "@/lib/cash";
import type { Payment, PaymentStatus, PaymentSummary } from "@/lib/types";

interface Props {
  payments: Payment[];
  total: number;
  pageSize: number;
  page: number;
  month: string;
  status: PaymentStatus | "all";
  /** A student name or index number the list was narrowed by. */
  search?: string;
  statuses: PaymentStatus[];
  summary: PaymentSummary | null;
  canOverride: boolean;
  /** The owner-only bulk upload tool. Front desk collects one payment at a time. */
  canBulkUpload?: boolean;
  timezone: string;
  /** Branches the desk can record cash against; empty hides the branch choice. */
  institutes?: { id: string; name: string }[];
  /** This user's cash today; null when the end-of-day count is off or could not be read. */
  todaysCash?: CashSummary | null;
}

export function AdminPayments({
  payments,
  total,
  pageSize,
  page,
  month,
  status,
  search = "",
  statuses,
  summary,
  canOverride,
  canBulkUpload = false,
  timezone,
  institutes = [],
  todaysCash = null,
}: Props) {
  const [open, setOpen] = useState<{ panel: PaymentPanel; payment: Payment } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);

  const openPanel = (panel: PaymentPanel, payment: Payment, button: HTMLElement): void => {
    trigger.current = button;
    setOpen({ panel, payment });
  };
  const closePanel = (): void => {
    setOpen(null);
    trigger.current?.focus();
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const filters = { month, status, search };
  const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

  const stats = [
    { label: "Collected", value: summary ? formatCurrency(summary.collectedTotal) : "—" },
    { label: "Paid", value: summary?.paidCount ?? "—" },
    { label: "Pending", value: summary?.pendingCount ?? "—" },
    { label: "Failed", value: summary?.failedCount ?? "—" },
    { label: "Refunded", value: summary?.refundedCount ?? "—" },
  ];

  return (
    <div className="space-y-6">
      {/* Month summary */}
      <div className="grid grid-cols-6 gap-3 sm:grid-cols-5">
        {stats.map((s) => (
          // A phone shows two rows: the money with the paid count, then the three exceptions.
          <div key={s.label} className="col-span-2 rounded-2xl border border-border bg-card p-3 first:col-span-4 sm:col-span-1 sm:p-4 sm:first:col-span-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{s.value}</p>
          </div>
        ))}
      </div>

      <PaymentFilters {...filters} statuses={statuses} />

      {/* Records */}
      {payments.length === 0 && search ? (
        <NoMatches
          message={`No payments in ${monthName} match “${search}”${status === "all" ? "" : " with these filters"}.`}
          label="Clear search"
          href={paymentsHref({ ...filters, search: "" })}
        />
      ) : payments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
          No payments for these filters.
        </div>
      ) : (
        <PaymentsTable payments={payments} canOverride={canOverride} onOpen={openPanel} />
      )}

      {/* Keyed by payment: another row's button must start a new form, never keep the last row's amount. */}
      {open?.panel === "override" && <PaymentOverrideForm key={open.payment.id} payment={open.payment} onClose={closePanel} />}
      {open?.panel === "ledger" && <PaymentAdjustmentPanel key={open.payment.id} payment={open.payment} onClose={closePanel} />}

      {total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} payment{total === 1 ? "" : "s"} · page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <a
                href={paymentsHref(filters, page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 transition-colors pointer-coarse:min-h-11 hover:bg-muted"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Prev
              </a>
            )}
            {page < totalPages && (
              <a
                href={paymentsHref(filters, page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 transition-colors pointer-coarse:min-h-11 hover:bg-muted"
              >
                Next
                <ChevronRight className="size-4" aria-hidden />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Collect at entrance */}
      {todaysCash && <TodaysCash summary={todaysCash} />}
      {/* The header's "Collect payment" jumps here; the margin clears the sticky top bar. */}
      <div id="collect-payment" className="scroll-mt-20">
        <CollectPayment timezone={timezone} institutes={institutes} />
      </div>

      {canBulkUpload && <BulkUpload />}
    </div>
  );
}
