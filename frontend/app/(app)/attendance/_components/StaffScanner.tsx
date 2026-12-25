"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Check, Loader2, ScanLine, Search, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { QrCamera } from "@/components/custom/QrCamera";
import { rememberInstituteId, useLastInstituteId } from "@/lib/last-institute";
import { useStudentLookup } from "@/lib/student-lookup";
import { ScanResultCard } from "./ScanResultCard";
import { ScanRosterPanel, type RecentScan } from "./ScanRosterPanel";
import { SessionChoicePicker } from "./SessionChoicePicker";
import { WindowOverrideForm } from "./WindowOverrideForm";
import { scanErrorMessage } from "./scan-errors";
import type {
  ApiList,
  ApiSuccess,
  AttendanceRecord,
  AttendanceSource,
  ClassSession,
  Course,
  Institute,
  ScanAttendanceRecord,
  ScanContext,
  ScanSessionCandidate,
  ScanWindowDetails,
  StudentLookupRow,
} from "@/lib/types";

interface Props {
  classes: Course[];
  institutes: Institute[];
}

const inputClass =
  "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

const dayFmt = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeZone: "Asia/Colombo" });

const isToday = (iso: string): boolean =>
  new Date(iso).toDateString() === new Date().toDateString();

type Mode = "auto" | "manual";
type Tone = "ok" | "warn" | "error";

/** A scan that needs the clerk (or the owner) to decide before it can be written; the code is held, never re-typed. */
type Pending =
  | { kind: "choice"; barcode: string; source: AttendanceSource; candidates: ScanSessionCandidate[] }
  | { kind: "override"; barcode: string; source: AttendanceSource; sessionId: string; window: ScanWindowDetails };

const RECENT_LIMIT = 20;

export function StaffScanner({ classes, institutes }: Props) {
  const savedInstituteId = useLastInstituteId();
  const [pickedInstituteId, setPickedInstituteId] = useState<string | null>(null);
  // The branch picked on screen, else the one this desk scanned at last (if it is still on the list).
  const instituteId = pickedInstituteId ?? (institutes.some((i) => i.id === savedInstituteId) ? savedInstituteId : "");
  const [classId, setClassId] = useState("");
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [roster, setRoster] = useState<AttendanceRecord[]>([]);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [mode, setMode] = useState<Mode>("auto");
  const [pending, setPending] = useState<Pending | null>(null);

  const [scanValue, setScanValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: Tone; msg: string; alert?: boolean } | null>(null);
  const [scanContext, setScanContext] = useState<ScanContext | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualTerm, setManualTerm] = useState("");

  const scanInputRef = useRef<HTMLInputElement>(null);
  const lastDecoded = useRef<{ value: string; at: number }>({ value: "", at: 0 });

  const selectInstitute = (id: string): void => {
    rememberInstituteId(id);
    setPickedInstituteId(id);
    setPending(null);
    setClassId("");
    setSessionId("");
    setSessions([]);
    setRoster([]);
    setResult(null);
    setScanContext(null);
    setCameraOn(false);
  };

  const switchMode = (next: Mode): void => {
    setMode(next);
    setPending(null);
    setResult(null);
    setScanContext(null);
  };

  // Load sessions when a class is chosen (resets happen in selectClass).
  useEffect(() => {
    if (!classId) return;
    let active = true;
    api
      .get<ApiList<ClassSession>>(`/classes/${classId}/sessions`)
      .then((r) => {
        if (!active) return;
        const sorted = [...r.data].sort((a, b) => +new Date(b.date) - +new Date(a.date));
        setSessions(sorted);
      })
      .catch(() => active && setSessions([]));
    return () => {
      active = false;
    };
  }, [classId]);

  // Seed the roster when a session is chosen.
  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    api
      .get<ApiList<AttendanceRecord>>(`/attendance/session/${sessionId}`)
      .then((r) => active && setRoster(r.data))
      .catch(() => active && setRoster([]));
    return () => {
      active = false;
    };
  }, [sessionId]);

  // The desk's slim student search (name, index or phone): no contact details come back, only enough to pick the right child.
  const manualResults = useStudentLookup(manualTerm);

  const selectClass = (id: string): void => {
    setClassId(id);
    setSessionId("");
    setSessions([]);
    setRoster([]);
    setResult(null);
    setScanContext(null);
  };

  const selectSession = (id: string): void => {
    setSessionId(id);
    setRoster([]); // the effect refills it for a non-empty id
    setResult(null);
    setScanContext(null);
  };

  const addToRoster = (rec: AttendanceRecord): void =>
    setRoster((prev) => [rec, ...prev.filter((r) => r.userId !== rec.userId)]);

  const noteRecent = (rec: ScanAttendanceRecord): void =>
    setRecent((prev) =>
      [
        {
          id: rec.id,
          name: rec.user?.name ?? rec.context.student.name,
          indexNumber: rec.user?.indexNumber ?? rec.context.student.indexNumber,
          at: rec.lastSeenAt,
          courseName: rec.context.session.courseName,
          late: rec.context.late,
        },
        ...prev.filter((r) => r.id !== rec.id),
      ].slice(0, RECENT_LIMIT),
    );

  const scanOutcomeResult = (rec: ScanAttendanceRecord): { tone: Tone; msg: string } => {
    const who = `${rec.user?.name ?? "Student"} #${rec.user?.indexNumber ?? "?"}`;
    if (rec.outcome === "VOIDED") return { tone: "warn", msg: `${who} has a voided record for this class. It was not restored: use Mark by name if it was voided by mistake, or ask the teacher or the owner.` };
    if (rec.outcome === "REFRESHED") return { tone: "ok", msg: `${who} was already checked in` };
    return { tone: "ok", msg: `${who} checked in${rec.context.late ? " (late)" : ""}` };
  };

  const submitScan = async (
    raw: string,
    source: AttendanceSource,
    extra: { classSessionId?: string; overrideReason?: string } = {},
  ): Promise<void> => {
    const barcode = raw.trim();
    const chosenSession = extra.classSessionId ?? (mode === "manual" ? sessionId : undefined);
    if (!barcode || !instituteId || busy || (mode === "manual" && !chosenSession)) return;
    setBusy(true);
    setPending(null);
    try {
      const res = await api.post<ApiSuccess<ScanAttendanceRecord>>("/attendance/scan", {
        barcode,
        instituteId,
        source,
        ...(chosenSession ? { classSessionId: chosenSession } : {}),
        ...(extra.overrideReason ? { overrideReason: extra.overrideReason } : {}),
      });
      if (res.data.classSessionId === sessionId) addToRoster(res.data);
      noteRecent(res.data);
      setScanContext(res.data.context);
      setResult(scanOutcomeResult(res.data));
    } catch (e) {
      setScanContext(null);
      if (e instanceof ApiError && e.code === "SESSION_CHOICE_REQUIRED") {
        const candidates = (e.details as { candidates?: ScanSessionCandidate[] } | undefined)?.candidates ?? [];
        setPending({ kind: "choice", barcode, source, candidates });
        setResult(null);
      } else if (e instanceof ApiError && e.code === "SCAN_WINDOW_CLOSED" && chosenSession && (e.details as ScanWindowDetails | undefined)?.canOverride) {
        setPending({ kind: "override", barcode, source, sessionId: chosenSession, window: e.details as ScanWindowDetails });
        setResult(null);
      } else {
        if (e instanceof ApiError && e.code === "SESSION_REQUIRED") setMode("manual");
        setResult({ tone: "error", msg: scanErrorMessage(e), alert: e instanceof ApiError && e.code === "CARD_REPORTED_LOST" });
      }
    } finally {
      setBusy(false);
      setScanValue("");
      scanInputRef.current?.focus();
    }
  };

  const onCameraDecode = (text: string): void => {
    const now = Date.now();
    if (lastDecoded.current.value === text && now - lastDecoded.current.at < 2500) return;
    lastDecoded.current = { value: text, at: now };
    void submitScan(text, "QR");
  };

  const markManual = async (u: StudentLookupRow): Promise<void> => {
    if (!sessionId) return;
    try {
      const res = await api.post<ApiSuccess<AttendanceRecord>>("/attendance/manual", {
        userId: u.id,
        classSessionId: sessionId,
      });
      addToRoster(res.data);
      setScanContext(null);
      setResult({ tone: "ok", msg: `${res.data.user?.name ?? u.name} checked in (manual)` });
      setManualTerm("");
    } catch (e) {
      setResult({ tone: "error", msg: e instanceof ApiError ? e.message : "Couldn't mark attendance." });
    }
  };

  const toggleCamera = (): void => {
    setCameraError(null);
    setCameraOn((on) => !on);
  };

  const ready = Boolean(instituteId && (mode === "auto" || sessionId));
  const sessionPicked = mode === "manual";

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        {/* Institute, and the class and session when chosen by hand */}
        {/* Session picker */}
        <div className={`grid gap-3 ${mode === "manual" ? "sm:grid-cols-3" : "sm:grid-cols-[1fr_auto] sm:items-end"}`}>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Institute</span>
            <select
              value={instituteId}
              onChange={(e) => selectInstitute(e.target.value)}
              aria-label="Select institute"
              className={`${inputClass} w-full`}
            >
              <option value="">Select an institute...</option>
              {institutes.map((institute) => (
                <option key={institute.id} value={institute.id}>
                  {institute.name}
                  {institute.city ? ` · ${institute.city}` : ""}
                </option>
              ))}
            </select>
          </label>
          {mode === "manual" ? (
            <>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Class</span>
              <select
                value={classId}
                onChange={(e) => selectClass(e.target.value)}
                disabled={!instituteId}
                aria-label="Select class"
                className={`${inputClass} w-full disabled:opacity-50`}
              >
                <option value="">{instituteId ? "Select a class..." : "Pick an institute first"}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.year ? ` · ${c.year}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Session</span>
              <select
                value={sessionId}
                onChange={(e) => selectSession(e.target.value)}
                disabled={!classId || sessions.length === 0}
                aria-label="Select session"
                className={`${inputClass} w-full disabled:opacity-50`}
              >
                <option value="">
                  {!classId
                    ? "Pick a class first"
                    : sessions.length === 0
                      ? "No sessions"
                      : "Select a session…"}
                </option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {dayFmt.format(new Date(s.date))}
                    {isToday(s.date) ? " · Today" : ""}
                    {s.title ? ` · ${s.title}` : ""}
                  </option>
                ))}
              </select>
            </label>
            </>
          ) : (
            <p className="text-xs text-muted-foreground sm:pb-2">The student&apos;s own class at this institute is found automatically.</p>
          )}
        </div>
        <div role="group" aria-label="How to find the class" className="inline-flex rounded-lg border border-border p-0.5 text-sm">
          {(["auto", "manual"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => switchMode(m)}
              className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {m === "auto" ? "Find class automatically" : "Choose class and session"}
            </button>
          ))}
        </div>

        {/* Scan field + camera toggle */}
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <ScanLine
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                ref={scanInputRef}
                value={scanValue}
                onChange={(e) => setScanValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submitScan(scanValue, "BARCODE");
                  }
                }}
                disabled={!ready || busy}
                autoFocus
                placeholder={ready ? "Scan or type a code, then Enter" : mode === "auto" ? "Pick an institute first" : "Pick a session first"}
                aria-label="Scan code"
                className={`${inputClass} w-full pl-9 disabled:opacity-50`}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!ready}
              onClick={toggleCamera}
              aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
            >
              {cameraOn ? <CameraOff className="size-4" aria-hidden /> : <Camera className="size-4" aria-hidden />}
            </Button>
            {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
          </div>

          {result && (
            <p
              role={result.alert ? "alert" : undefined}
              className={`mt-2 flex items-center gap-1.5 text-sm ${
                result.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : result.tone === "warn" ? "text-amber-700" : "text-destructive"
              } ${result.alert ? "rounded-lg bg-destructive/10 px-3 py-2 text-base font-semibold" : ""}`}
            >
              {result.tone === "error" ? <X className="size-4" aria-hidden /> : <Check className="size-4" aria-hidden />}
              {result.msg}
            </p>
          )}

          {pending?.kind === "choice" && (
            <SessionChoicePicker
              candidates={pending.candidates}
              onPick={(id) => void submitScan(pending.barcode, pending.source, { classSessionId: id })}
              onCancel={() => setPending(null)}
            />
          )}
          {pending?.kind === "override" && (
            <WindowOverrideForm
              window={pending.window}
              busy={busy}
              onConfirm={(reason) => void submitScan(pending.barcode, pending.source, { classSessionId: pending.sessionId, overrideReason: reason })}
              onCancel={() => setPending(null)}
            />
          )}

          {scanContext && <ScanResultCard context={scanContext} classId={mode === "manual" ? classId : undefined} />}

          {cameraOn && (
            <div className="mt-3">
              {cameraError ? (
                <p className="text-sm text-destructive">{cameraError}</p>
              ) : (
                <QrCamera
                  onDecode={onCameraDecode}
                  onError={(m) => {
                    setCameraError(m);
                    setCameraOn(false);
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Manual mark fallback */}
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <UserPlus className="size-4" aria-hidden />
            Mark by name
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            For students who forgot their code.
            {mode === "auto" && (
              <>
                {" "}
                It needs a class and session:{" "}
                <button type="button" data-inline className="underline" onClick={() => switchMode("manual")}>
                  choose them
                </button>
                .
              </>
            )}
          </p>
          <div className="relative mt-3">
            <Search
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              value={manualTerm}
              onChange={(e) => setManualTerm(e.target.value)}
              disabled={!ready || mode === "auto"}
              placeholder="Search student name or index…"
              aria-label="Search student"
              className={`${inputClass} w-full pl-9 disabled:opacity-50`}
            />
          </div>
          {manualTerm.trim().length >= 2 && manualResults.length > 0 && (
            <ul className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border">
              {manualResults.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2 bg-background p-2 text-sm">
                  <span>
                    {u.name} <span className="text-xs text-muted-foreground">#{u.indexNumber}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => markManual(u)}>
                    Mark
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ScanRosterPanel sessionPicked={sessionPicked} ready={ready} classId={classId} sessionId={sessionId} roster={roster} recent={recent} onVoided={(id) => setRoster((prev) => prev.filter((r) => r.id !== id))} />
    </div>
  );
}
