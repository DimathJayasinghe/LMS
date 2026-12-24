"use client";

import { useRouter } from "next/navigation";
import { DateFilter } from "@/components/custom/DateFilter";
import { filterControlClass } from "@/components/custom/filter-control";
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

const labelClass = "flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:gap-2";

export function PaymentFilters({ month, status, search, statuses }: Filters & { statuses: PaymentStatus[] }) {
  const router = useRouter();
  const [term, setTerm] = useAddressTerm(search);

  // Text typed but not yet entered still applies when another filter changes.
  const go = (next: Partial<Filters>) => router.push(paymentsHref({ month, status, search: term.trim(), ...next }), { scroll: false });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <SearchBox term={term} onTermChange={setTerm} onSubmit={(next) => go({ search: next })} applied={search} label="Search payments" placeholder="Search name or index number…" />
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
        <label className={labelClass}>
          Month
          <DateFilter type="month" value={month} onApply={(next) => next && go({ month: next })} label="Filter by month" className="min-w-0" />
        </label>
        <label className={labelClass}>
          Status
          <select value={status} onChange={(e) => go({ status: e.target.value as Filters["status"] })} aria-label="Filter by status" className={filterControlClass}>
            <option value="all">All statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
