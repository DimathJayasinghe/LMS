import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { roleLabel } from "@/lib/roles";
import type { AuditLogEntry } from "@/lib/types";
import { actionLabel } from "./audit-actions";

const dateFmt = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

/** Below the table width each event is a card (placed on a grid); at that width the same elements are table cells. */
const cell = "@4xl:table-cell @4xl:px-4 @4xl:py-3 @4xl:align-top";
/** Words a card needs because it has no column headings. */
const cardLabel = "@4xl:hidden";

export function AuditRow({ entry, expanded, onToggle }: { entry: AuditLogEntry; expanded: boolean; onToggle: () => void }) {
  const hasMetadata = Boolean(entry.metadata && Object.keys(entry.metadata).length > 0);
  const hasDetails = Boolean(entry.ip || entry.userAgent || hasMetadata);
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <>
      <tr role="row" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 bg-card p-4 @4xl:table-row @4xl:p-0">
        {/* `empty:table-cell` keeps the column at table width when an event has nothing to open. */}
        <td role="cell" className="col-span-2 row-start-5 empty:hidden @4xl:table-cell @4xl:px-2 @4xl:py-3 @4xl:align-top @4xl:empty:table-cell">
          {hasDetails && (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-border py-1.5 text-muted-foreground transition-colors hover:text-foreground @4xl:-my-1.5 @4xl:size-8 @4xl:border-0 @4xl:py-0 @4xl:pointer-coarse:-my-3 @4xl:pointer-coarse:size-11"
            >
              <span className="@4xl:sr-only">{expanded ? "Hide details" : "Show details"}</span>
              <Chevron className="size-4" aria-hidden />
            </button>
          )}
        </td>
        <td role="cell" className={`col-start-2 row-start-1 justify-self-end whitespace-nowrap text-xs text-muted-foreground @4xl:text-sm ${cell}`}>
          {dateFmt.format(new Date(entry.createdAt))}
        </td>
        <td role="cell" className={`col-span-2 row-start-3 min-w-0 ${cell}`}>
          <p className="font-medium text-foreground">{entry.actor.name}</p>
          <p className="break-all text-xs text-muted-foreground @4xl:break-normal">
            {entry.actor.email} · {roleLabel(entry.actorRole)}
          </p>
        </td>
        <td role="cell" className={`col-start-1 row-start-1 ${cell}`}>
          <Badge variant="outline">{actionLabel(entry.action)}</Badge>
        </td>
        <td role="cell" className={`col-span-2 row-start-4 text-muted-foreground ${entry.targetType ? "" : "hidden"} ${cell}`}>
          {entry.targetType ? (
            <>
              <span className={cardLabel}>Target: </span>
              <span className="text-foreground">{entry.targetType}</span>
              {entry.targetId && <span className="ml-1 font-mono text-xs">{entry.targetId.slice(0, 8)}…</span>}
            </>
          ) : (
            "—"
          )}
        </td>
        <td role="cell" className={`col-span-2 row-start-2 min-w-0 break-words text-foreground @4xl:max-w-xs @4xl:text-muted-foreground ${entry.description ? "" : "hidden"} ${cell}`}>
          {entry.description ?? "—"}
        </td>
      </tr>
      {expanded && (
        <tr role="row" className="block bg-muted/30 @4xl:table-row">
          <td role="cell" className="hidden @4xl:table-cell" />
          <td role="cell" colSpan={5} className="block space-y-2 px-4 py-3 text-xs text-muted-foreground @4xl:table-cell">
            {entry.ip && (
              <p>
                <span className="font-medium text-foreground">IP:</span> {entry.ip}
              </p>
            )}
            {entry.userAgent && (
              <p className="break-all">
                <span className="font-medium text-foreground">User agent:</span> {entry.userAgent}
              </p>
            )}
            {hasMetadata && (
              <pre className="whitespace-pre-wrap break-all rounded-lg bg-background p-2 font-mono">
                {JSON.stringify(entry.metadata, null, 2)}
              </pre>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
