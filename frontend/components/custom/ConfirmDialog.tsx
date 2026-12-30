"use client";

import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { AlertDialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { focusPageHeading } from "@/lib/focus";
import { notify } from "@/lib/notices";

interface Props<T> {
  /** The control that asks. It must accept a ref and click handler, as `Button` does. */
  trigger: ReactElement;
  /** A question naming the thing: "Remove module Algebra?" */
  title: string;
  description: ReactNode;
  /** Verb and noun: "Remove module". */
  confirmLabel: string;
  /** The way out. Name it when "Cancel" would read as the action itself. */
  cancelLabel?: string;
  /** While something the action needs has not been filled in. */
  confirmDisabled?: boolean;
  /** Must reject when it fails, or the dialog closes and reports success. */
  onConfirm: () => Promise<T>;
  fallbackError: string;
  describeError?: (error: unknown) => string;
  success?: string;
  /** Runs after the dialog closes, with what `onConfirm` returned: refresh, or drop the row, here and not sooner. */
  onDone?: (result: T) => void;
  destructive?: boolean;
}

/** Asks before something that cannot be taken back. A failure stays inside; success moves focus to the heading. */
export function ConfirmDialog<T>({
  trigger, title, description, confirmLabel, cancelLabel = "Cancel", confirmDisabled = false, onConfirm, fallbackError, describeError, success, onDone, destructive = true,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const succeeded = useRef(false);

  function change(next: boolean) {
    if (sending.current) return;
    succeeded.current = false;
    setError(null);
    setOpen(next);
  }

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    let result: T;
    try {
      result = await onConfirm();
    } catch (cause) {
      setError(describeError ? describeError(cause) : cause instanceof ApiError ? cause.message : fallbackError);
      return;
    } finally {
      sending.current = false;
      setBusy(false);
    }
    succeeded.current = true;
    setOpen(false);
    if (success) notify(success);
    onDone?.(result);
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={change}>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialog.Content
          onCloseAutoFocus={(event) => {
            // After success the trigger is usually about to disappear, so it is not a safe place for focus.
            if (!succeeded.current) return;
            event.preventDefault();
            focusPageHeading();
          }}
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-5 text-left shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95"
        >
          <AlertDialog.Title className="font-semibold text-foreground wrap-break-word">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 text-sm text-muted-foreground wrap-break-word">{description}</div>
          </AlertDialog.Description>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
          {/* Stacked on phones with Cancel lowest, so the thumb rests on the safe choice. */}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button type="button" variant="outline" disabled={busy}>{cancelLabel}</Button>
            </AlertDialog.Cancel>
            <Button type="button" variant={destructive ? "destructive" : "default"} disabled={busy || confirmDisabled} onClick={() => void confirm()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
