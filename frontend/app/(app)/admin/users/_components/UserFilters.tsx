"use client";

import { useRouter } from "next/navigation";
import { SearchBox, useAddressTerm } from "@/components/custom/SearchBox";
import { roleLabel } from "@/lib/roles";
import type { Role } from "@/lib/types";

interface Props {
  search: string;
  role: Role | "all";
  status: string;
  /** Only students with no birth date or nobody to reach: the list the front desk finishes. */
  missingDetails: boolean;
  roles: Role[];
  /** Decides what the search box promises: the owner may search email, NIC and card code; the front desk name, index number and phone. */
  viewerRole: Role;
}

const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

export function UserFilters({ search, role, status, missingDetails, roles, viewerRole }: Props) {
  const router = useRouter();
  const [term, setTerm] = useAddressTerm(search);

  // Rebuild the query from the current controls; any filter change resets page.
  const go = (next: { search?: string; role?: string; status?: string; missingDetails?: boolean }): void => {
    const q = new URLSearchParams();
    const s = next.search ?? term;
    const r = next.role ?? role;
    const st = next.status ?? status;
    if (s) q.set("search", s);
    if (r && r !== "all") q.set("role", r);
    if (st && st !== "active") q.set("status", st);
    if (next.missingDetails ?? missingDetails) q.set("missingDetails", "true");
    const qs = q.toString();
    router.push(qs ? `/admin/users?${qs}` : "/admin/users");
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <SearchBox
        term={term}
        onTermChange={setTerm}
        onSubmit={(next) => go({ search: next })}
        applied={search}
        label="Search users"
        placeholder={viewerRole === "SUPER_ADMIN" ? "Search name, email, NIC, barcode…" : "Search name, index number or phone…"}
      />

      <select
        value={role}
        onChange={(e) => go({ role: e.target.value })}
        aria-label="Filter by role"
        className={inputClass}
      >
        <option value="all">All roles</option>
        {roles.map((r) => (
          <option key={r} value={r}>
            {roleLabel(r)}
          </option>
        ))}
      </select>

      <select
        value={status}
        onChange={(e) => go({ status: e.target.value })}
        aria-label="Filter by status"
        className={inputClass}
      >
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
        <option value="all">All</option>
      </select>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={missingDetails}
          onChange={(e) => go({ missingDetails: e.target.checked })}
          className="size-4 rounded border-border"
        />
        Missing details
      </label>
    </div>
  );
}
