"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { SearchBox, useAddressTerm } from "@/components/custom/SearchBox";
import type { PaymentStatus } from "@/lib/types";

interface Filters {
  month: string;
  status: PaymentStatus | "all";
  search: string;
}

/** The payments address for these filters; a changed filter starts again at page one. */
export function paymentsHref({ month, status, search }: Filters, page = 1): string {
  const query = new URLSearchParams({ month });
  if (status !== "all") query.set("status", status);
  if (search) query.set("search", search);
  if (page > 1) query.set("page", String(page));
  return `/payments?${query}`;
}

const inputClass = "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const linkClass = "inline-flex items-center rounded-lg border border-border px-3 py-2 text-sm transition-colors pointer-coarse:min-h-11 hover:bg-muted";

export function PaymentFilters({ month, status, search, statuses }: Filters & { statuses: PaymentStatus[] }) {
  const router = useRouter();
  const [term, setTerm] = useAddressTerm(search);

  // Text typed but not yet entered still applies when another filter changes.
  const go = (next: Partial<Filters>) => router.push(paymentsHref({ month, status, search: term.trim(), ...next }), { scroll: false });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <SearchBox term={term} onTermChange={setTerm} onSubmit={(next) => go({ search: next })} applied={search} label="Search payments" placeholder="Search name or index number…" />
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Month
        <input type="month" value={month} onChange={(e) => e.target.value && go({ month: e.target.value })} aria-label="Filter by month" className={inputClass} />
      </label>
      <select value={status} onChange={(e) => go({ status: e.target.value as Filters["status"] })} aria-label="Filter by status" className={inputClass}>
        <option value="all">All statuses</option>
        {statuses.map((s) => (
          <option key={s} value={s}>
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </option>
        ))}
      </select>
      <Link href={`/payments/owing?month=${month}`} className={linkClass}>Who owes</Link>
      <Link href="/payments/cash" className={linkClass}>Cash</Link>
    </div>
  );
}
