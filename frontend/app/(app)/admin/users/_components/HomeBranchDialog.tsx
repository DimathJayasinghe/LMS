"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { ApiList, ApiSuccess, Institute, MountedDialogProps, UserListRow } from "@/lib/types";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Owner action: the branch a desk account starts on in the scanner and at the cash desk. A default, never a restriction. */
export function HomeBranchDialog({ user, onDone, onClose, onCloseAutoFocus }: { user: UserListRow; onDone?: () => void } & MountedDialogProps) {
  const [branches, setBranches] = useState<Institute[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get<ApiList<Institute>>("/institutes")
      .then((r) => active && setBranches(r.data.filter((branch) => branch.isActive)))
      .catch(() => active && setLoadFailed(true));
    return () => {
      active = false;
    };
  }, []);

  // A branch that has closed since is not on the list, so the box shows none and saving clears it.
  const current = branches?.some((branch) => branch.id === user.homeInstituteId) ? user.homeInstituteId! : "";
  const value = picked ?? current;

  function close() {
    if (saved) onDone?.();
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch<ApiSuccess<unknown>>(`/users/${user.id}/home-branch`, { instituteId: value || null }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not save the home branch. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next && !busy) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content onCloseAutoFocus={onCloseAutoFocus} className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-lg">
          <Dialog.Title className="font-semibold">Home branch: {user.name}</Dialog.Title>
          {saved ? (
            <div className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                Saved. It applies the next time they open the scanner or the cash desk.
              </Dialog.Description>
              <div className="flex justify-end"><Dialog.Close asChild><Button type="button">Done</Button></Dialog.Close></div>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-3 space-y-3">
              <Dialog.Description className="text-sm text-muted-foreground">
                The scanner and the cash desk start on this branch. They can still pick another one; nothing is blocked.
              </Dialog.Description>
              <label className="block text-sm">Home branch
                <select value={value} onChange={(e) => setPicked(e.target.value)} disabled={loadFailed} className={field}>
                  <option value="">{branches || loadFailed ? "No home branch" : "Loading branches..."}</option>
                  {branches?.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </label>
              {loadFailed && <p role="alert" className="text-sm text-destructive">Branches could not be loaded. Close this and try again.</p>}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild><Button type="button" variant="outline" disabled={busy}>Cancel</Button></Dialog.Close>
                <Button type="submit" disabled={busy || !branches}>Save</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
