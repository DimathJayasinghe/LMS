"use client";

import { useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { AccountTarget, ApiSuccess } from "@/lib/types";
import { ReplacementCardSlip, type ReissuedCard } from "./ReplacementCardSlip";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const REASONS = [
  { value: "LOST_CARD", label: "Lost the card" },
  { value: "LOST_PHONE", label: "Lost the phone with the code on it" },
  { value: "STOLEN", label: "Stolen" },
  { value: "OTHER", label: "Another reason" },
] as const;

const IDENTITY_CHECKS = [
  { value: "IN_PERSON_CARD", label: "Checked in person with their ID or student card" },
  { value: "GUARDIAN_PHONE", label: "Confirmed by calling the guardian's phone on file" },
  { value: "OWNER_KNOWS", label: "The owner knows this person" },
] as const;

/**
 * Front-desk action: a student lost their card or phone. The old code stops working at once and every device the student was
 * signed in on is signed out. The new code is shown here with a print button; it lives in state only while the dialog is open.
 */
export function ReportLostDialog({ user, onDone }: { user: AccountTarget; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [card, setCard] = useState<ReissuedCard | null>(null);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setError(null);
      if (card) onDone?.();
      setCard(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<ApiSuccess<ReissuedCard>>(
        `/users/${user.id}/report-lost`,
        { reason: data.get("reason"), identityCheck: data.get("identityCheck") },
        { headers: { "Idempotency-Key": crypto.randomUUID() } },
      );
      setCard(response.data);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not reissue the card. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Report lost card or phone for ${user.name}`}>Report lost card</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-lg">
          <Dialog.Title className="font-semibold">Lost card or phone: {user.name}</Dialog.Title>
          {card ? (
            <div className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                A new card was issued and the old one no longer works. {user.name} was signed out everywhere. Print the replacement card now.
              </Dialog.Description>
              <p className="break-all rounded-md border bg-muted px-3 py-2 font-mono text-lg tracking-wide" data-testid="new-code">{card.barcode}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => window.print()}>Print card</Button>
                <Dialog.Close asChild><Button type="button">Done</Button></Dialog.Close>
              </div>
              <ReplacementCardSlip card={card} />
            </div>
          ) : (
            <form onSubmit={submit} className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                This retires the current code, signs {user.name} out on every device and issues a new card. Confirm who they are first.
              </Dialog.Description>
              <label className="block text-sm">What happened?
                <select name="reason" required defaultValue="" className={field}>
                  <option value="" disabled>Select one</option>
                  {REASONS.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
                </select>
              </label>
              <label className="block text-sm">How did you confirm who they are?
                <select name="identityCheck" required defaultValue="" className={field}>
                  <option value="" disabled>Select one</option>
                  {IDENTITY_CHECKS.map((check) => <option key={check.value} value={check.value}>{check.label}</option>)}
                </select>
              </label>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild><Button type="button" variant="outline">Cancel</Button></Dialog.Close>
                <Button type="submit" disabled={busy}>Reissue card</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
