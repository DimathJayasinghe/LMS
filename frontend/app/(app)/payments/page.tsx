import { guard401, requireUser } from "@/lib/session";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { PageHeader } from "@/components/custom/PageHeader";
import { Button } from "@/components/ui/button";
import { StudentPayments } from "./_components/StudentPayments";
import { AdminPayments } from "./_components/AdminPayments";
import { api } from "@/lib/api-server";
import { currentPaymentMonth } from "@/lib/payhere";
import { searchTerm } from "@/lib/search";
import type {
  ApiList,
  ApiSuccess,
  Enrollment,
  Payment,
  PaymentStatus,
  PaymentSummary,
} from "@/lib/types";

export const metadata = { title: "Payments · LMS" };

const PAGE_SIZE = 20;
const STATUSES: PaymentStatus[] = ["PENDING", "SUCCESS", "FAILED", "REFUNDED"];
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; month?: string; page?: string; search?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const sp = await searchParams;

  const viewer = await requireUser(cookie);
  const timezone = viewer.organization?.timezone ?? "Asia/Colombo";

  // ── Student view ─────────────────────────────────────────
  if (viewer.role === "STUDENT") {
    const [enrollments, payments] = await Promise.all([
      guard401(api
        .get<ApiList<Enrollment>>("/enrollments/my", { cookie }))
        .then((r) => r.data)
        .catch((error) => { unstable_rethrow(error); return [] as Enrollment[]; }),
      guard401(api
        .get<ApiList<Payment>>("/payments/my", { cookie }))
        .then((r) => r.data)
        .catch((error) => { unstable_rethrow(error); return [] as Payment[]; }),
    ]);

    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Payments" description="Pay your monthly fees and review your history." />
        <StudentPayments
          enrollments={enrollments.filter((e) => e.isActive)}
          payments={payments}
          currentMonth={currentPaymentMonth(timezone)}
        />
      </div>
    );
  }

  // ── Admin / front-desk view ──────────────────────────────
  if (viewer.role !== "SUPER_ADMIN" && viewer.role !== "ADMIN") redirect("/dashboard");

  const page = Math.max(1, Number(sp.page) || 1);
  const status = STATUSES.includes(sp.status as PaymentStatus)
    ? (sp.status as PaymentStatus)
    : undefined;
  const month = MONTH_RE.test(sp.month ?? "") ? (sp.month as string) : currentPaymentMonth(timezone);

  const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (status) query.set("status", status);
  query.set("paymentMonth", month);
  const term = searchTerm(sp.search);
  if (term) query.set("search", term);

  const [list, summary] = await Promise.all([
    guard401(api
      .get<ApiList<Payment>>(`/payments?${query.toString()}`, { cookie }))
      .catch((error) => { unstable_rethrow(error); return ({ data: [] as Payment[], count: 0 }) as ApiList<Payment>; }),
    guard401(api
      .get<ApiSuccess<PaymentSummary>>(`/payments/summary?month=${month}`, { cookie }))
      .then((r) => r.data)
      .catch((error) => { unstable_rethrow(error); return null; }),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Payments"
        description="Payment records for one month."
        action={
          // On a phone the main action takes a whole row and the others share the next one.
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button asChild variant="outline" className="flex-1 sm:flex-none">
              <Link href={`/payments/owing?month=${month}`}>Who owes</Link>
            </Button>
            <Button asChild variant="outline" className="flex-1 sm:flex-none">
              <Link href="/payments/cash">Cash</Link>
            </Button>
            {viewer.role === "SUPER_ADMIN" && (
              <Button asChild variant="outline" className="flex-1 sm:flex-none">
                <Link href="/payments/bulk-upload">Bulk upload</Link>
              </Button>
            )}
            <Button asChild className="order-first w-full sm:order-none sm:w-auto">
              <Link href="/payments/collect">Collect payment</Link>
            </Button>
          </div>
        }
      />
      <AdminPayments
        payments={list.data}
        total={list.count ?? 0}
        pageSize={PAGE_SIZE}
        page={page}
        month={month}
        status={status ?? "all"}
        search={term}
        statuses={STATUSES}
        summary={summary}
        canOverride={viewer.role === "SUPER_ADMIN"}
      />
    </div>
  );
}
