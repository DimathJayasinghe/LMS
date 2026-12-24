"use client";

import { useState } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { AccountTarget, ApiList, ApiSuccess } from "@/lib/types";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const REASONS = [
  { value: "LOST_CARD", label: "Lost the card" },
  { value: "STOLEN", label: "Stolen" },
  { value: "OTHER", label: "Another reason" },
] as const;

const IDENTITY_CHECKS = [
  { value: "IN_PERSON_CARD", label: "Checked in person with their ID or student card" },
  { value: "GUARDIAN_PHONE", label: "Confirmed by calling the guardian's phone on file" },
  { value: "OWNER_KNOWS", label: "The owner knows this person" },
] as const;

interface InstituteCard {
  id: string;
  barcode: string;
  institute: { id: string; name: string; code: string };
}

/**
 * Front-desk view of a student's institute cards, so a lost one can be taken out of use: the code never works again and a scan of
 * it says "reported lost". The student's own LMS card is handled by "Report lost card". Codes live in state only while open.
 */
export function InstituteCardsDialog({ user }: { user: AccountTarget }) {
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<InstituteCard[] | null>(null);
  const [reason, setReason] = useState("");
  const [identityCheck, setIdentityCheck] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retired, setRetired] = useState(0);

  async function load() {
    setError(null);
    try {
      const response = await api.get<ApiList<InstituteCard>>(`/users/${user.id}/institute-cards`);
      setCards(response.data);
    } catch (cause) {
      setCards([]);
      setError(cause instanceof ApiError ? cause.message : "Could not load the cards. Try again.");
    }
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) void load();
    else {
      setCards(null);
      setReason("");
      setIdentityCheck("");
      setError(null);
      setRetired(0);
    }
  }

  async function retire(card: InstituteCard) {
    setBusyId(card.id);
    setError(null);
    try {
      await api.post<ApiSuccess<{ retired: boolean }>>(
        `/users/${user.id}/institute-cards/${card.id}/retire`,
        { reason, identityCheck },
        { headers: { "Idempotency-Key": crypto.randomUUID() } },
      );
      setCards((current) => (current ?? []).filter((item) => item.id !== card.id));
      setRetired((count) => count + 1);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not retire the card. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Institute cards for ${user.name}`}>Institute cards</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-lg">
          <Dialog.Title className="font-semibold">Institute cards: {user.name}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Retiring a card stops its code working for good. Their LMS card is handled by &ldquo;Report lost card&rdquo;.
          </Dialog.Description>
          <div className="mt-3 space-y-3">
            {cards === null && <p className="text-sm text-muted-foreground">Loading…</p>}
            {cards !== null && cards.length === 0 && (
              <p className="text-sm text-muted-foreground">{retired > 0 ? "No institute cards left on file." : "No institute cards on file."}</p>
            )}
            {cards !== null && cards.length > 0 && (
              <>
                <label className="block text-sm">What happened?
                  <select value={reason} onChange={(e) => setReason(e.target.value)} className={field}>
                    <option value="" disabled>Select one</option>
                    {REASONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="block text-sm">How did you confirm who they are?
                  <select value={identityCheck} onChange={(e) => setIdentityCheck(e.target.value)} className={field}>
                    <option value="" disabled>Select one</option>
                    {IDENTITY_CHECKS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <ul className="divide-y rounded-md border text-sm">
                  {cards.map((card) => (
                    <li key={card.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span>
                        <span className="block font-medium">{card.institute.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">{card.barcode}</span>
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!reason || !identityCheck || busyId !== null}
                        onClick={() => void retire(card)}
                        aria-label={`Retire the ${card.institute.name} card`}
                      >
                        Retire
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end"><Dialog.Close asChild><Button type="button">Done</Button></Dialog.Close></div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
