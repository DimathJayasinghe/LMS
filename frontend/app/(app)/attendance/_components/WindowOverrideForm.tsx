import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScanWindowDetails } from "@/lib/types";

const timeFmt = new Intl.DateTimeFormat("en-LK", { timeStyle: "short", timeZone: "Asia/Colombo" });
const MIN_REASON = 3;

interface Props {
  window: ScanWindowDetails;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Owner only: the scan is outside the window, and the owner may record it anyway with a reason that is audited. */
export function WindowOverrideForm({ window, busy, onConfirm, onCancel }: Props) {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= MIN_REASON;
  return (
    <form
      aria-label="Scan outside the window"
      className="mt-3 space-y-2 rounded-xl border border-amber-500/50 bg-amber-50 p-3 text-amber-900"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onConfirm(reason.trim());
      }}
    >
      <p className="text-sm font-medium">
        This class is {window.position === "BEFORE" ? "not open yet" : "closed"}: scanning is open from {timeFmt.format(new Date(window.opensAt))} to{" "}
        {timeFmt.format(new Date(window.closesAt))}. As the owner you can record it anyway. The reason is saved in the audit log.
      </p>
      <label className="block space-y-1">
        <span className="text-xs font-medium">Reason</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          aria-label="Override reason"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || busy}>
          Record anyway
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
