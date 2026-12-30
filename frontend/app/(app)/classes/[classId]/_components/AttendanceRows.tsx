import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VoidAttendanceButton } from "@/components/custom/VoidAttendanceButton";
import { attendanceSourceLabel } from "@/lib/attendance";
import type { AttendanceRecord } from "@/lib/types";

const MARKS = [
  { status: "PRESENT", label: "Present" },
  { status: "LATE", label: "Late" },
  { status: "EXCUSED", label: "Excused" },
] as const;

const STATUS_LABEL = { PRESENT: "Present", LATE: "Late", PARTIAL: "Partial", EXCUSED: "Excused" };

export type Mark = (typeof MARKS)[number]["status"];

export interface AttendancePerson {
  userId: string;
  name: string;
  indexNumber?: number | null;
}

interface Props {
  people: AttendancePerson[];
  records: Map<string, AttendanceRecord>;
  busy: boolean;
  /** False for a cancelled session: what was recorded can still be voided. */
  canMark?: boolean;
  onMark: (userId: string, status: Mark) => void;
  onVoided: () => void;
}

/** One person a line: their state for the session and what it can be changed to. */
export function AttendanceRows({ people, records, busy, canMark = true, onMark, onVoided }: Props) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {people.map((person) => {
        const record = records.get(person.userId);
        return (
          <li key={person.userId} className="flex flex-wrap items-center justify-between gap-2 bg-card p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{person.name}</p>
              <p className="text-xs text-muted-foreground">#{person.indexNumber ?? "?"}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Badge variant="outline" className="font-normal">
                {record ? `${STATUS_LABEL[record.status ?? "PRESENT"]} · ${attendanceSourceLabel(record.source)}` : "Not marked"}
              </Badge>
              {canMark && MARKS.filter((m) => m.status !== record?.status).map((m) => (
                <Button key={m.status} type="button" size="sm" variant="outline" disabled={busy} aria-label={`Mark ${person.name} ${m.label}`} onClick={() => onMark(person.userId, m.status)}>
                  {m.label}
                </Button>
              ))}
              {record && <VoidAttendanceButton key={record.id} attendanceId={record.id} studentName={person.name} onVoided={onVoided} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
