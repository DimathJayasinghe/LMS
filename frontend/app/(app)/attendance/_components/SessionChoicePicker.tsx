import { Button } from "@/components/ui/button";
import type { ScanSessionCandidate } from "@/lib/types";

const timeFmt = new Intl.DateTimeFormat("en-LK", { timeStyle: "short", timeZone: "Asia/Colombo" });

interface Props {
  candidates: ScanSessionCandidate[];
  onPick: (sessionId: string) => void;
  onCancel: () => void;
}

/** Two classes are open for this student at the branch: the clerk picks one of their own, nothing is guessed. */
export function SessionChoicePicker({ candidates, onPick, onCancel }: Props) {
  return (
    <div role="group" aria-label="Choose the class" className="mt-3 space-y-2 rounded-xl border border-amber-500/50 bg-amber-50 p-3 text-amber-900">
      <p className="text-sm font-medium">This student has more than one class open here. Which one are they joining?</p>
      <ul className="space-y-1.5">
        {candidates.map((c) => (
          <li key={c.id}>
            <Button type="button" variant="outline" className="h-auto w-full justify-between gap-3 bg-background py-2 text-left" onClick={() => onPick(c.id)}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{c.courseName}</span>
                <span className="block truncate text-xs text-muted-foreground">{c.title}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {timeFmt.format(new Date(c.startsAt))} to {timeFmt.format(new Date(c.endsAt))}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
