import { Badge } from "@/components/ui/badge";
import { ViewAll } from "@/components/custom/ViewAll";
import { attendanceSourceLabel, newestCheckInsFirst } from "@/lib/attendance";
import type { AttendanceRecord } from "@/lib/types";

const PREVIEW = 5;

/** The latest check-ins of a session. The whole list, with marking, is on the class's attendance page. */
export function SessionRosterPreview({ records, href }: { records: AttendanceRecord[]; href: string }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Check-ins</h2>
        <Badge variant="outline" className="tabular-nums">{records.length}</Badge>
      </div>
      {records.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No attendance recorded for this session.</p>
      ) : (
        <ul aria-label="Latest check-ins" className="space-y-2">
          {newestCheckInsFirst(records).slice(0, PREVIEW).map((record) => (
            <li key={record.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
              <span className="min-w-0 truncate text-sm">{record.user?.name ?? "Student"} · #{record.user?.indexNumber ?? "?"}</span>
              <Badge variant="outline">{attendanceSourceLabel(record.source)}</Badge>
            </li>
          ))}
        </ul>
      )}
      <ViewAll href={href}>{records.length ? `View all check-ins (${records.length})` : "Mark attendance"}</ViewAll>
    </section>
  );
}
