import { courseLabel, formatLkr, METHOD_LABELS } from "@/lib/reports";
import type { FinancialReport } from "@/lib/types";

export interface EarningsRow {
  key: string;
  label: string;
  paidCount: number;
  collected: string;
}

export const teacherRows = (rows: FinancialReport["byTeacher"]): EarningsRow[] =>
  rows.map((t) => ({ key: t.teacherId, label: t.name, paidCount: t.paidCount, collected: t.collected }));

export const classRows = (rows: FinancialReport["byCourse"]): EarningsRow[] =>
  rows.map((c) => ({ key: c.courseId, label: courseLabel(c.name, c.year), paidCount: c.paidCount, collected: c.collected }));

export const methodRows = (rows: FinancialReport["byMethod"]): EarningsRow[] =>
  rows.map((m) => ({ key: m.method, label: METHOD_LABELS[m.method], paidCount: m.paidCount, collected: m.collected }));

/** Name, number of payments and money collected. `caption` names the table for screen readers. */
export function EarningsTable({ caption, heading, rows, empty }: { caption: string; heading: string; rows: EarningsRow[]; empty: string }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1 pr-4 font-medium">{heading}</th>
            <th className="py-1 pr-4 font-medium">Payments</th>
            <th className="py-1 text-right font-medium">Collected</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3} className="py-2 text-muted-foreground">{empty}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key} className="border-t border-border">
                <td className="break-words py-2 pr-4 text-foreground">{row.label}</td>
                <td className="py-2 pr-4 tabular-nums text-muted-foreground">{row.paidCount}</td>
                <td className="whitespace-nowrap py-2 text-right tabular-nums text-foreground">{formatLkr(row.collected)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
