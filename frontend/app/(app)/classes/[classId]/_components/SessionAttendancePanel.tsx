"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { Pager } from "@/components/custom/Pager";
import { api, ApiError } from "@/lib/api";
import { matchesStudent } from "@/lib/search";
import type { ApiList, AttendanceRecord, ClassSession, RosterList } from "@/lib/types";
import { AttendanceRows, type Mark } from "./AttendanceRows";
import { Picker } from "@/components/custom/Picker";

const dayFmt = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo" });

interface Props {
  classId: string;
  sessions: ClassSession[];
  /** One page of the student list. */
  roster: RosterList;
  search?: string;
  /** The session named in the address, if any. */
  initialSessionId?: string;
}

/**
 * Staff mark or undo attendance for one session of a class: one page of the student list, with anyone else already
 * checked in folded below it. The server decides what each role may still change, so every button is offered and a
 * refusal is shown as it was answered.
 */
export function SessionAttendancePanel({ classId, sessions, roster, search = "", initialSessionId = "" }: Props) {
  const router = useRouter();
  const newestFirst = sessions.filter((s) => !s.deletedAt).sort((a, b) => b.date.localeCompare(a.date));
  // A reload or a shared link opens on the session in the address; anything that is not one of these is ignored.
  const [sessionId, setSessionId] = useState(() => (newestFirst.some((s) => s.id === initialSessionId) ? initialSessionId : ""));
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The session on screen, so a slow answer for a session the user has left is dropped.
  const current = useRef(sessionId);

  const load = useCallback(async (id: string) => {
    try {
      const res = await api.get<ApiList<AttendanceRecord>>(`/attendance/session/${id}`);
      if (current.current === id) setRecords(res.data);
    } catch (cause) {
      if (current.current === id) setError(cause instanceof ApiError ? cause.message : "Could not load the attendance.");
    }
  }, []);

  useEffect(() => {
    if (current.current) void load(current.current);
  }, [load]);

  const address = (page: number, session: string): string => {
    const query = new URLSearchParams();
    if (session) query.set("session", session);
    if (search) query.set("search", search);
    if (page > 1) query.set("page", String(page));
    return `/classes/${classId}/attendance${query.size ? `?${query}` : ""}`;
  };

  // After a write: this list, and the server-rendered counts.
  async function reload() {
    router.refresh();
    await load(sessionId);
  }

  function pick(id: string) {
    current.current = id;
    setSessionId(id);
    setRecords(null);
    setError(null);
    router.replace(address(roster.page, id), { scroll: false });
    if (id) void load(id);
  }

  async function mark(userId: string, status: Mark) {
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
  const people = roster.data.map((s) => ({ userId: s.studentId, name: s.name, indexNumber: s.indexNumber }));
  const others = (records ?? [])
    .filter((r) => !listed.has(r.userId) && matchesStudent(search, r.user?.name ?? "Student", r.user?.indexNumber))
    .map((r) => ({ userId: r.userId, name: r.user?.name ?? "Student", indexNumber: r.user?.indexNumber }));
  const pages = Math.max(1, Math.ceil(roster.count / roster.pageSize));
  const cancelled = Boolean(newestFirst.find((s) => s.id === sessionId)?.cancelledAt);
  const rowProps = { records: byStudent, busy: busyId !== null, canMark: !cancelled, onMark: (id: string, status: Mark) => void mark(id, status), onVoided: () => void reload() };

  return (
    <section aria-label="Attendance">
      <div className="text-sm">
        <label htmlFor="attendance-session">Session</label>
        <Picker id="attendance-session" label="Session" value={sessionId} onValueChange={pick} placeholder="Choose a session"
          options={newestFirst.map((s) => ({ value: s.id, label: `${dayFmt.format(new Date(s.date))} · ${s.title ?? "Class session"}${s.cancelledAt ? " · Cancelled" : ""}` }))}
          className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      {sessionId && records === null && !error && <p className="mt-3 text-sm text-muted-foreground">Loading attendance…</p>}
      {records !== null && (
        <div id="attendance-list" className="mt-3 scroll-mt-20">
          {cancelled && <p className="mb-2 text-sm text-muted-foreground">This class was cancelled, so attendance cannot be marked.</p>}
          {people.length > 0 ? (
            <AttendanceRows people={people} {...rowProps} />
          ) : (
            !(search && others.length) && (
              <p className="text-sm text-muted-foreground">
                {search ? "No students match your search." : roster.count === 0 ? "No students are enrolled in this class yet." : "This page has no students."}
              </p>
            )
          )}
          {pages > 1 && (
            <Pager label="Attendance pages" page={roster.page} pages={pages} count={`${roster.count} students`} href={(to) => address(to, sessionId)} anchor="attendance-list" />
          )}
          {others.length > 0 && (
            <details className="group mt-3" open={pages === 1}>
              <summary className="mb-2 flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 shrink-0 text-muted-foreground group-open:rotate-90 motion-safe:transition-transform" aria-hidden />
                {pages > 1 ? `Also checked in, not on this page (${others.length})` : `Checked in, not on the student list (${others.length})`}
              </summary>
              <AttendanceRows people={others} {...rowProps} />
            </details>
          )}
        </div>
      )}
    </section>
  );
}
