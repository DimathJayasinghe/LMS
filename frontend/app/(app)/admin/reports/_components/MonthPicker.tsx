"use client";

import { useRouter } from "next/navigation";
import { DateFilter } from "@/components/custom/DateFilter";

/**
 * Month selector for the report. Pushes `?month=YYYY-MM` so the page
 * re-fetches server-side; the current month clears the query entirely.
 */
export function MonthPicker({ month, current }: { month: string; current: string }) {
  const router = useRouter();

  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      Month
      <DateFilter
        type="month"
        value={month}
        label="Report month"
        className="text-foreground"
        onApply={(next) => router.push(next && next !== current ? `/admin/reports?month=${next}` : "/admin/reports")}
      />
    </label>
  );
}
