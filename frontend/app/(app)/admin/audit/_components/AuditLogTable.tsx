"use client";

import { useState } from "react";
import type { AuditLogEntry } from "@/lib/types";
import { AuditRow } from "./AuditRow";

interface Props {
  entries: AuditLogEntry[];
}

const heading = "px-4 py-3 font-medium";

export function AuditLogTable({ entries }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
        No audit events match these filters.
      </div>
    );
  }

  return (
    <div className="@container">
      <div className="relative overflow-hidden rounded-2xl border border-border @4xl:overflow-x-auto">
        <table role="table" className="block w-full text-sm @4xl:table">
          <thead role="rowgroup" className="hidden bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground @4xl:table-header-group">
            <tr role="row">
              <th role="columnheader" className="w-8 px-2 py-3"><span className="sr-only">Details</span></th>
              <th role="columnheader" className={heading}>When</th>
              <th role="columnheader" className={heading}>Actor</th>
              <th role="columnheader" className={heading}>Action</th>
              <th role="columnheader" className={heading}>Target</th>
              <th role="columnheader" className={heading}>Description</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-border @4xl:table-row-group">
            {entries.map((entry) => (
              <AuditRow key={entry.id} entry={entry} expanded={expandedId === entry.id} onToggle={() => setExpandedId(expandedId === entry.id ? null : entry.id)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
