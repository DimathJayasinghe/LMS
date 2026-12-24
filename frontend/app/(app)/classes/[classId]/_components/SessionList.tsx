import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { canGoLive, classModeLabel } from "@/lib/class-mode";
import type { ClassSession } from "@/lib/types";
import { LiveClassAction } from "./LiveClassAction";
import { SessionEditDialog } from "./SessionEditDialog";

/** A session instant in Asia/Colombo, e.g. "Wed, 13 May · 4:00 PM". */
function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString("en-LK", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Colombo" });
  const time = date.toLocaleTimeString("en-LK", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Colombo" });
  return `${day} · ${time}`;
}

/** Sessions of a class with what can be done on each. A removed one (only the owner is sent those) offers nothing. */
export function SessionList({ classId, sessions, isStaff }: { classId: string; sessions: ClassSession[]; isStaff: boolean }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {sessions.map((session) => (
        <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 bg-card p-4">
          <div>
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
              {session.title ?? "Class session"}
              {session.deletedAt ? (
                <Badge variant="outline" className="border-destructive/40 text-destructive">Removed</Badge>
              ) : (
                <Badge variant="outline" className="font-normal">{classModeLabel(session.classType)}</Badge>
              )}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" aria-hidden />
              {formatSessionDate(session.date)} · {session.durationMinutes} min
            </p>
          </div>
          {!session.deletedAt && (
            <div className="flex flex-wrap items-center gap-2">
              {isStaff && <SessionEditDialog classId={classId} session={session} />}
              {canGoLive(session.classType) && (
                <LiveClassAction classId={classId} sessionId={session.id} scheduled={session.liveScheduled} isStaff={isStaff} />
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
