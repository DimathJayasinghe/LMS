"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";

/**
 * Undo for one attendance row: asks for a reason, then voids it. Who may do it and for how long is the server's rule
 * (role, correction window, who decided the row), so a refusal is shown in the server's own words.
 * Voiding an already voided row succeeds, so a retry after a lost response is safe.
 */
export function VoidAttendanceButton({ attendanceId, studentName, onVoided }: { attendanceId: string; studentName: string; onVoided: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/attendance/${attendanceId}/void`, { reason: reason.trim() }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setOpen(false);
      setReason("");
      onVoided();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not undo the attendance. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" aria-label={`Undo attendance for ${studentName}`} onClick={() => setOpen(true)}>
        Undo
      </Button>
    );
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-wrap items-center gap-2">
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
        maxLength={300}
        autoFocus
        aria-label={`Reason for undoing ${studentName}'s attendance`}
        placeholder="Reason"
        className="h-9 min-w-40 flex-1 rounded-md border border-input bg-background px-3 text-sm"
      />
      <Button type="submit" size="sm" variant="destructive" disabled={busy || !reason.trim()}>Confirm undo</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>
  );
}
