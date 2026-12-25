"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { api } from "@/lib/api";
import { SessionRosterPreview } from "./SessionRosterPreview";
import { ZoomReconciliationPanel } from "./ZoomReconciliationPanel";
import type { ApiList, AttendanceRecord, ClassSession, Course } from "@/lib/types";

const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const dateFmt = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo" });

interface Props {
  classes: Course[];
  /** The class and session named in the address, if any. */
  initialClassId?: string;
  initialSessionId?: string;
}

export function AttendanceReport({ classes, initialClassId = "", initialSessionId = "" }: Props) {
  const router = useRouter();
  // Anything in the address that is not one of the viewer's own is ignored.
  const known = classes.some((course) => course.id === initialClassId) ? initialClassId : "";
  const [classId, setClassId] = useState(known);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [roster, setRoster] = useState<AttendanceRecord[] | null>(null);
  const [loading, setLoading] = useState(Boolean(known));
  const [error, setError] = useState<string | null>(null);
  // What is on screen, so a slow answer for a choice the user has left is dropped.
  const current = useRef({ classId: known, sessionId: initialSessionId });
  const session = sessions.find((item) => item.id === sessionId) ?? null;

  const loadRoster = useCallback(async (id: string): Promise<void> => {
    const result = await api.get<ApiList<AttendanceRecord>>(`/attendance/session/${id}`);
    if (current.current.sessionId === id) setRoster(result.data);
  }, []);

  const openSession = useCallback(async (id: string): Promise<void> => {
    current.current.sessionId = id;
    setSessionId(id);
    setRoster(null);
    setError(null);
    if (!id) return;
    setLoading(true);
    try {
      await loadRoster(id);
    } catch {
      if (current.current.sessionId === id) setError("Couldn't load attendance for this session. Try again.");
    } finally {
      if (current.current.sessionId === id) setLoading(false);
    }
  }, [loadRoster]);

  const openClass = useCallback(async (id: string, wanted: string): Promise<void> => {
    try {
      const result = await api.get<ApiList<ClassSession>>(`/classes/${id}/sessions`);
      if (current.current.classId !== id) return;
      const list = result.data.filter((item) => !item.deletedAt).sort((a, b) => +new Date(b.date) - +new Date(a.date));
      setSessions(list);
      if (list.some((item) => item.id === wanted)) await openSession(wanted);
      else setLoading(false);
    } catch {
      if (current.current.classId !== id) return;
      setError("Couldn't load class sessions. Try again.");
      setLoading(false);
    }
  }, [openSession]);

  // A reload, a shared link or the browser's Back opens on what the address names. Once only: each later pick also
  // changes the address, and following that would load everything a second time.
  useEffect(() => {
    if (current.current.classId) void openClass(current.current.classId, current.current.sessionId);
  }, [openClass]);

  const remember = (nextClass: string, nextSession: string): void => {
    const query = new URLSearchParams();
    if (nextClass) query.set("class", nextClass);
    if (nextSession) query.set("session", nextSession);
    router.replace(`/attendance/reports${query.size ? `?${query}` : ""}`, { scroll: false });
  };

  const selectClass = (id: string): void => {
    current.current = { classId: id, sessionId: "" };
    setClassId(id);
    setSessionId("");
    setSessions([]);
    setRoster(null);
    setError(null);
    setLoading(Boolean(id));
    remember(id, "");
    if (id) void openClass(id, "");
  };

  const selectSession = (id: string): void => {
    remember(classId, id);
    void openSession(id);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2">
        <label className="space-y-1.5"><span className="text-xs font-medium text-muted-foreground">Class</span>
          <select value={classId} onChange={(event) => selectClass(event.target.value)} aria-label="Report class" className={`${inputClass} w-full`}>
            <option value="">Select a class…</option>
            {classes.map((course) => <option key={course.id} value={course.id}>{course.name}{course.year ? ` · ${course.year}` : ""}</option>)}
          </select>
        </label>
        <label className="space-y-1.5"><span className="text-xs font-medium text-muted-foreground">Session</span>
          <select value={sessionId} onChange={(event) => selectSession(event.target.value)} disabled={!classId || sessions.length === 0} aria-label="Report session" className={`${inputClass} w-full disabled:opacity-50`}>
            <option value="">{loading ? "Loading…" : sessions.length === 0 ? "No sessions" : "Select a session…"}</option>
            {sessions.map((item) => <option key={item.id} value={item.id}>{dateFmt.format(new Date(item.date))} · {item.title}</option>)}
          </select>
        </label>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {loading && <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading attendance" />}

      {session && !loading && (
        <div className="space-y-4">
          {/* Above the list: the action stays in reach however many checked in. */}
          <ZoomReconciliationPanel key={session.id} session={session} onSynced={() => loadRoster(session.id)} />
          {roster && <SessionRosterPreview records={roster} href={`/classes/${classId}/attendance?session=${session.id}`} />}
        </div>
      )}

      {classes.length === 0 && <EmptyNote>No classes are available for attendance reporting.</EmptyNote>}
    </div>
  );
}
