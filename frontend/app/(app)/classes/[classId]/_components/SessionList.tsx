import { Clock } from "lucide-react";
import { SessionCancelButton } from "@/components/custom/SessionCancelButton";
import { Badge } from "@/components/ui/badge";
import { canGoLive, classModeLabel } from "@/lib/class-mode";
import { hasEnded, type CancelAs } from "@/lib/sessions";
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
export function SessionList({
  classId,
  sessions,
  isStaff,
  cancelAs,
}: {
  classId: string;
  sessions: ClassSession[];
  isStaff: boolean;
  cancelAs?: CancelAs;
}) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {sessions.map((session) => (
        <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 bg-card p-4">
          <div>
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
              {session.title ?? "Class session"}
              {session.deletedAt ? (
                <Badge variant="outline" className="border-destructive/40 text-destructive">Removed</Badge>
              ) : session.cancelledAt ? (
                <Badge variant="outline" className="border-destructive/40 text-destructive">Cancelled</Badge>
              ) : (
                <Badge variant="outline" className="font-normal">{classModeLabel(session.classType)}</Badge>
              )}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" aria-hidden />
              {formatSessionDate(session.date)} · {session.durationMinutes} min
            </p>
            {session.cancelReason && <p className="mt-1 text-xs text-muted-foreground wrap-break-word">Reason: {session.cancelReason}</p>}
          </div>
          {!session.deletedAt && (
            <div className="flex flex-wrap items-center gap-2">
              {isStaff && <SessionEditDialog classId={classId} session={session} />}
              {(cancelAs === "owner" || (cancelAs === "staff" && !hasEnded(session))) && (
                <SessionCancelButton
                  classId={classId}
                  sessionId={session.id}
                  title={session.title ?? "Class session"}
                  when={formatSessionDate(session.date)}
                  cancelled={Boolean(session.cancelledAt)}
                />
              )}
              {!session.cancelledAt && canGoLive(session.classType) && (
                <LiveClassAction classId={classId} sessionId={session.id} scheduled={session.liveScheduled} isStaff={isStaff} />
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
