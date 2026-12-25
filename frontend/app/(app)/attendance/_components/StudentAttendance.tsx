import { unstable_rethrow } from "next/navigation";
import { CalendarDays, QrCode } from "lucide-react";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { Pager } from "@/components/custom/Pager";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api-server";
import { attendanceSourceLabel } from "@/lib/attendance";
import { guard401 } from "@/lib/session";
import type { ApiList, AttendanceRecord } from "@/lib/types";
import { AttendanceQr } from "./AttendanceQr";

const PAGE_SIZE = 20;
const dateFmt = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo" });

export interface History {
  records: AttendanceRecord[];
  total: number;
  page: number;
  failed: boolean;
}

/** One page of a student's own check-ins. A failure still lets the code show. */
export async function loadHistory(userId: string, cookie: string, page: number): Promise<History> {
  try {
    const res = await guard401(api.get<ApiList<AttendanceRecord>>(`/attendance/student/${userId}?page=${page}&limit=${PAGE_SIZE}`, { cookie }));
    return { records: res.data, total: res.count ?? res.data.length, page, failed: false };
  } catch (error) {
    unstable_rethrow(error);
    return { records: [], total: 0, page, failed: true };
  }
}

/** The student's check-in code beside their history, newest first. */
export function StudentAttendance({ barcode, indexNumber, history }: { barcode?: string | null; indexNumber: number; history: History }) {
  const { records, total, page, failed } = history;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr]">
      <section className="flex flex-col items-center self-start rounded-2xl border border-border bg-card p-6 text-center">
        {barcode ? (
          <>
            <AttendanceQr value={barcode} />
            <p className="mt-4 max-w-[15rem] text-xs text-muted-foreground">
              Show this to the front desk to mark your attendance. Index #{indexNumber}.
            </p>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-6">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <QrCode className="size-6" aria-hidden />
            </span>
            <p className="text-sm font-medium text-foreground">No check-in code yet</p>
            <p className="max-w-[16rem] text-xs text-muted-foreground">
              Your attendance code is assigned by the front desk. Ask staff to set it up on your next visit.
            </p>
          </div>
        )}
      </section>

      <section id="attendance-history" className="scroll-mt-20">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
          <CalendarDays className="size-4" aria-hidden />
          Recent attendance
        </h2>

        {failed ? (
          <EmptyNote alert>Your attendance history could not be loaded. Reload the page to try again.</EmptyNote>
        ) : records.length === 0 ? (
          <EmptyNote>{total > 0 ? "This page has no check-ins." : "No attendance recorded yet. Your check-ins will appear here."}</EmptyNote>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
            {records.map((record) => (
              <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 bg-card p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{record.classSession?.title ?? "Class session"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{dateFmt.format(new Date(record.scannedAt))}</p>
                </div>
                <Badge variant="outline" className="font-normal">
                  {attendanceSourceLabel(record.source)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <Pager label="Attendance history pages" page={page} pages={pages} count={`${total} check-ins`} href={(to) => (to > 1 ? `/attendance?page=${to}` : "/attendance")} anchor="attendance-history" />
        )}
      </section>
    </div>
  );
}
