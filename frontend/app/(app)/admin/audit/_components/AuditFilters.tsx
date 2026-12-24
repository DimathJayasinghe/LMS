"use client";

import { useRouter } from "next/navigation";
import { SearchBox, useAddressTerm } from "@/components/custom/SearchBox";
import { AUDIT_ACTIONS, actionLabel } from "./audit-actions";

interface Props {
  action: string;
  from: string;
  to: string;
  search: string;
}

const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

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
        className={inputClass}
      >
        <option value="">All actions</option>
        {AUDIT_ACTIONS.map((a) => (
          <option key={a} value={a}>
            {actionLabel(a)}
          </option>
        ))}
      </select>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        From
        <input
          type="date"
          value={from}
          onChange={(e) => go({ from: e.target.value })}
          aria-label="From date"
          className={inputClass}
        />
      </label>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        To
        <input
          type="date"
          value={to}
          onChange={(e) => go({ to: e.target.value })}
          aria-label="To date"
          className={inputClass}
        />
      </label>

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
