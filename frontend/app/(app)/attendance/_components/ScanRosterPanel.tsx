import { Badge } from "@/components/ui/badge";
import { ViewAll } from "@/components/custom/ViewAll";
import { VoidAttendanceButton } from "@/components/custom/VoidAttendanceButton";
import { attendanceSourceLabel, newestCheckInsFirst } from "@/lib/attendance";
import type { AttendanceRecord } from "@/lib/types";

const timeFmt = new Intl.DateTimeFormat("en-LK", { timeStyle: "short", timeZone: "Asia/Colombo" });

/** A door list needs the latest arrivals; the rest are one tap away. */
const SHOWN = 20;

/** One scan this device has taken, shown in auto mode where no single session is open on screen. */
export interface RecentScan {
  id: string;
  name: string;
  indexNumber: number | string;
  at: string;
  courseName: string;
  late: boolean;
}

interface Props {
  /** A session is open on screen (manual mode): list its check-ins. Otherwise list what this device just scanned. */
  sessionPicked: boolean;
  ready: boolean;
  roster: AttendanceRecord[];
  recent: RecentScan[];
  onVoided: (attendanceId: string) => void;
  /** The class and session on screen in manual mode, for the link to the whole list. */
  classId?: string;
  sessionId?: string;
}

export function ScanRosterPanel({ sessionPicked, ready, roster, recent, onVoided, classId, sessionId }: Props) {
  const count = sessionPicked ? roster.length : recent.length;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">{sessionPicked ? "Checked in" : "Recent scans"}</h2>
        <Badge variant="outline" className="tabular-nums">
          {count}
        </Badge>
      </div>
      {!ready ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{sessionPicked ? "Pick a session to begin." : "Pick an institute to begin."}</p>
      ) : count === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{sessionPicked ? "No check-ins yet." : "No scans yet."}</p>
      ) : sessionPicked ? (
        <ul className="space-y-2">
          {newestCheckInsFirst(roster).slice(0, SHOWN).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{r.user?.name ?? "Student"}</p>
                <p className="text-xs text-muted-foreground">
                  #{r.user?.indexNumber ?? "?"} · {timeFmt.format(new Date(r.lastSeenAt))}
                </p>
              </div>
              <Badge variant="outline" className="shrink-0 font-normal">
                {attendanceSourceLabel(r.source)}
              </Badge>
              <VoidAttendanceButton attendanceId={r.id} studentName={r.user?.name ?? "Student"} onVoided={() => onVoided(r.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {recent.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{r.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  #{r.indexNumber} · {r.courseName} · {timeFmt.format(new Date(r.at))}
                </p>
              </div>
              {r.late && (
                <Badge variant="outline" className="shrink-0 font-normal">
                  Late
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {/* A new tab, so the desk keeps the class and session it is scanning into. */}
      {sessionPicked && ready && roster.length > SHOWN && (
        <ViewAll href={`/classes/${classId}/attendance?session=${sessionId}`} newTab>View all check-ins ({roster.length})</ViewAll>
      )}
    </div>
  );
}
