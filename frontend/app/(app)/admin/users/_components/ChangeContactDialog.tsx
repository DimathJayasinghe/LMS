"use client";

import { useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { ApiSuccess, UserListRow } from "@/lib/types";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const IDENTITY_CHECKS = [
  { value: "IN_PERSON_CARD", label: "Checked in person with their ID or student card" },
  { value: "GUARDIAN_PHONE", label: "Confirmed by calling the number on file" },
  { value: "OWNER_KNOWS", label: "The owner knows this person" },
] as const;

/**
 * Front-desk action: change a student's or guardian's mobile number. Numbers decide who hears about fees, results and attendance,
 * so only staff change them, after confirming who is asking; the old number is sent a notice. Only fields that changed are sent.
 */
export function ChangeContactDialog({ user, onDone }: { user: UserListRow; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setError(null);
      if (saved) onDone?.();
      setSaved(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, string | null> = { identityCheck: String(data.get("identityCheck")) };
    for (const [name, current] of [["phone", user.phone ?? ""], ["guardianMobile", user.guardianMobile ?? ""]] as const) {
      const entered = String(data.get(name) ?? "").trim();
      if (entered !== current) body[name] = entered === "" ? null : entered;
    }
    if (Object.keys(body).length === 1) {
      setError("Change at least one number first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.patch<ApiSuccess<unknown>>(`/users/${user.id}/contact`, body, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? (cause.fields?.[0]?.message ?? cause.message) : "Could not change the number. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Change mobile numbers for ${user.name}`}>Change mobile</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-lg">
          <Dialog.Title className="font-semibold">Mobile numbers: {user.name}</Dialog.Title>
          {saved ? (
            <div className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                Saved. The old number was sent a notice that it was changed.
              </Dialog.Description>
              <div className="flex justify-end"><Dialog.Close asChild><Button type="button">Done</Button></Dialog.Close></div>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                Confirm who is asking before you change a number. The old number gets an SMS notice. Leave a box empty to remove that number.
              </Dialog.Description>
              <label className="block text-sm">Student&apos;s mobile
                <input name="phone" type="tel" defaultValue={user.phone ?? ""} placeholder="077 123 4567" className={field} />
              </label>
              <label className="block text-sm">Guardian&apos;s mobile
                <input name="guardianMobile" type="tel" defaultValue={user.guardianMobile ?? ""} placeholder="077 123 4567" className={field} />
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
                <Button type="submit" disabled={busy}>Save numbers</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
