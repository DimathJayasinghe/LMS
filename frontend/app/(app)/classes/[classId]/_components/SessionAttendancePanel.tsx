"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VoidAttendanceButton } from "@/components/custom/VoidAttendanceButton";
import { api, ApiError } from "@/lib/api";
import { attendanceSourceLabel } from "@/lib/attendance";
import { matchesStudent } from "@/lib/search";
import type { ApiList, AttendanceRecord, ClassSession, RosterList } from "@/lib/types";

const MARKS = [
  { status: "PRESENT", label: "Present" },
  { status: "LATE", label: "Late" },
  { status: "EXCUSED", label: "Excused" },
] as const;

const STATUS_LABEL = { PRESENT: "Present", LATE: "Late", PARTIAL: "Partial", EXCUSED: "Excused" };

const dayFmt = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo" });

/**
 * Staff mark or undo attendance for one session of a class: this page of the student list, plus anyone else already checked in.
 * The server decides what each role may still change, so every button is offered and a refusal is shown as it was answered.
 */
export function SessionAttendancePanel({ sessions, roster, search = "" }: { sessions: ClassSession[]; roster: RosterList; search?: string }) {
  const router = useRouter();
  const [sessionId, setSessionId] = useState("");
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The session on screen, so a slow answer for a session the user has left is dropped.
  const current = useRef("");

  const newestFirst = sessions.filter((s) => !s.deletedAt).sort((a, b) => b.date.localeCompare(a.date));

  async function load(id: string) {
    try {
      const res = await api.get<ApiList<AttendanceRecord>>(`/attendance/session/${id}`);
      if (current.current === id) setRecords(res.data);
    } catch (cause) {
      if (current.current === id) setError(cause instanceof ApiError ? cause.message : "Could not load the attendance.");
    }
  }

  // After a write: this list, and the server-rendered student table that counts attendance.
  async function reload() {
    router.refresh();
    await load(sessionId);
  }

  function pick(id: string) {
    current.current = id;
    setSessionId(id);
    setRecords(null);
    setError(null);
    if (id) void load(id);
  }

  async function mark(userId: string, status: (typeof MARKS)[number]["status"]) {
    setBusyId(userId);
    setError(null);
    try {
      await api.post("/attendance/manual", { userId, classSessionId: sessionId, status }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      await reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not mark the attendance. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  const byStudent = new Map((records ?? []).map((r) => [r.userId, r]));
  const listed = new Set(roster.data.map((s) => s.studentId));
  const rows = [
    ...roster.data.map((s) => ({ userId: s.studentId, name: s.name, indexNumber: s.indexNumber })),
    ...(records ?? []).filter((r) => !listed.has(r.userId) && matchesStudent(search, r.user?.name ?? "Student", r.user?.indexNumber)).map((r) => ({ userId: r.userId, name: r.user?.name ?? "Student", indexNumber: r.user?.indexNumber })),
  ];

  return (
    <section>
      <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted-foreground">Attendance</h2>
      <label className="block text-sm">
        Session
        <select value={sessionId} onChange={(e) => pick(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
          <option value="">Choose a session</option>
          {newestFirst.map((s) => (
            <option key={s.id} value={s.id}>{`${dayFmt.format(new Date(s.date))} · ${s.title ?? "Class session"}`}</option>
          ))}
        </select>
      </label>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      {sessionId && records === null && !error && <p className="mt-3 text-sm text-muted-foreground">Loading attendance…</p>}
      {records !== null && (
        <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border">
          {rows.map((row) => {
            const record = byStudent.get(row.userId);
            return (
              <li key={row.userId} className="flex flex-wrap items-center justify-between gap-2 bg-card p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
                  <p className="text-xs text-muted-foreground">#{row.indexNumber ?? "?"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline" className="font-normal">
                    {record ? `${STATUS_LABEL[record.status ?? "PRESENT"]} · ${attendanceSourceLabel(record.source)}` : "Not marked"}
                  </Badge>
                  {MARKS.filter((m) => m.status !== record?.status).map((m) => (
                    <Button key={m.status} type="button" size="sm" variant="outline" disabled={busyId !== null} aria-label={`Mark ${row.name} ${m.label}`} onClick={() => void mark(row.userId, m.status)}>
                      {m.label}
                    </Button>
                  ))}
                  {record && <VoidAttendanceButton key={record.id} attendanceId={record.id} studentName={row.name} onVoided={() => void reload()} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {records !== null && rows.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{search ? "No students match your search." : "No students are enrolled in this class yet."}</p>}
      {roster.count > roster.pageSize && <p className="mt-2 text-xs text-muted-foreground">Shows the students on this page of the student list.</p>}
    </section>
  );
}
