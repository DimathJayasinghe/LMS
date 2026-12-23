"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { ApiSuccess } from "@/lib/types";
import { CardSheet, type PrintableCard } from "./CardSheet";

interface GeneratedResponse extends ApiSuccess<PrintableCard[]> {
  count: number;
  remaining: boolean;
}

/**
 * Owner action: every active student with no card code gets a random one, and the cards can be printed. Safe to repeat (a second run
 * finds nobody). The codes are held in state only while the dialog is open.
 */
export function GenerateMissingCodesDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ cards: PrintableCard[]; remaining: boolean } | null>(null);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      if (result && result.cards.length > 0) router.refresh();
      setResult(null);
      setError(null);
    }
  }

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<GeneratedResponse>("/users/generate-missing-codes", undefined, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setResult({ cards: response.data, remaining: response.remaining });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not generate the codes. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant="outline">Generate missing codes</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-lg">
          <Dialog.Title className="font-semibold">Generate missing codes</Dialog.Title>
          {result ? (
            <div className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                {result.cards.length === 0
                  ? "Every active student already has a code."
                  : `${result.cards.length} student${result.cards.length === 1 ? "" : "s"} got a new code. Print the cards now.`}
                {result.remaining && " More students still need one: run it again."}
              </Dialog.Description>
              {result.cards.length > 0 && (
                <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm" data-testid="generated-codes">
                  {result.cards.map((card) => (
                    <li key={card.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span>#{card.indexNumber} {card.name}</span>
                      <span className="font-mono">{card.barcode}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {result.cards.length > 0 && <Button type="button" variant="outline" onClick={() => window.print()}>Print cards</Button>}
                <Dialog.Close asChild><Button type="button">Done</Button></Dialog.Close>
              </div>
              {result.cards.length > 0 && <CardSheet cards={result.cards} />}
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                Gives every active student who has no card code a new random one, so their cards can be printed. Students who already have a code are not touched.
              </Dialog.Description>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild><Button type="button" variant="outline">Cancel</Button></Dialog.Close>
                <Button type="button" onClick={run} disabled={busy}>Generate codes</Button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
