"use client";

import { useRouter } from "next/navigation";
import { DateFilter } from "@/components/custom/DateFilter";
import { filterControlClass } from "@/components/custom/filter-control";
import { SearchBox, useAddressTerm } from "@/components/custom/SearchBox";
import { cn } from "@/lib/utils";
import { AUDIT_ACTIONS, actionLabel } from "./audit-actions";

interface Props {
  action: string;
  from: string;
  to: string;
  search: string;
}

const labelClass = "flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:gap-2";

export function AuditFilters({ action, from, to, search }: Props) {
  const router = useRouter();
  const [term, setTerm] = useAddressTerm(search);

  const go = (next: { action?: string; from?: string; to?: string; search?: string }): void => {
    const q = new URLSearchParams();
    const a = next.action ?? action;
    const f = next.from ?? from;
    const t = next.to ?? to;
    if (a) q.set("action", a);
    if (f) q.set("from", f);
    if (t) q.set("to", t);
    // Text typed but not yet entered still applies when another filter changes.
    const s = next.search ?? term.trim();
    if (s) q.set("search", s);
    const qs = q.toString();
    router.push(qs ? `/admin/audit?${qs}` : "/admin/audit");
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <SearchBox term={term} onTermChange={setTerm} onSubmit={(next) => go({ search: next })} applied={search} label="Search the audit log" placeholder="Search who or what…" />
      <select
        value={action}
        onChange={(e) => go({ action: e.target.value })}
        aria-label="Filter by action"
        className={cn(filterControlClass, "w-full sm:w-auto")}
      >
        <option value="">All actions</option>
        {AUDIT_ACTIONS.map((a) => (
          <option key={a} value={a}>
            {actionLabel(a)}
          </option>
        ))}
      </select>

      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
        <label className={labelClass}>
          From
          <DateFilter type="date" value={from} onApply={(next) => go({ from: next })} label="From date" className="min-w-0" />
        </label>
        <label className={labelClass}>
          To
          <DateFilter type="date" value={to} onApply={(next) => go({ to: next })} label="To date" className="min-w-0" />
        </label>
      </div>

      {(action || from || to || search) && (
        <button
          type="button"
          onClick={() => router.push("/admin/audit")}
          className="text-sm text-muted-foreground underline-offset-2 hover:underline"
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
