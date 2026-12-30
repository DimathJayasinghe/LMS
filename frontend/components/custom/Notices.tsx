"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { focusPageHeading } from "@/lib/focus";
import { dismissNotice, useNotice } from "@/lib/notices";

const NOTICE_MS = 6000;
/** Longer when the message can be acted on. */
const ACTION_MS = 10_000;

/** The one place success messages appear. The live region stays mounted so screen readers hear changes to it. */
export function Notices() {
  const notice = useNotice();
  // Held by message id, so a message dismissed under the pointer cannot leave the next one held.
  const [heldId, setHeldId] = useState<number | null>(null);
  const id = notice?.id ?? null;
  const held = id !== null && heldId === id;
  const lifetime = notice?.action ? ACTION_MS : NOTICE_MS;

  useEffect(() => {
    if (id === null || held) return;
    const timer = setTimeout(dismissNotice, lifetime);
    return () => clearTimeout(timer);
  }, [id, held, lifetime]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex justify-center sm:justify-end">
      {notice && (
        <div
          key={notice.id}
          onMouseEnter={() => setHeldId(notice.id)}
          onMouseLeave={() => setHeldId(null)}
          onFocus={() => setHeldId(notice.id)}
          onBlur={() => setHeldId(null)}
          className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border border-border bg-card py-1.5 pl-4 pr-1.5 text-sm text-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
        >
          {notice.failed
            ? <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
            : <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />}
          <p className="min-w-0 flex-1 wrap-break-word">{notice.message}</p>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                const { run } = notice.action!;
                focusPageHeading();
                dismissNotice();
                run();
              }}
              className="h-9 shrink-0 rounded-lg px-3 font-medium text-foreground underline underline-offset-4 transition-colors hover:bg-muted pointer-coarse:h-11"
            >
              {notice.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={(event) => {
              // The button goes with the message, so keyboard focus needs somewhere to land.
              if (document.activeElement === event.currentTarget) focusPageHeading();
              dismissNotice();
            }}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
