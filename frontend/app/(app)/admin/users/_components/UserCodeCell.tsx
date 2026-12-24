"use client";

import { useState } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UserListRow } from "@/lib/types";

interface Props {
  user: UserListRow;
  busy: boolean;
  /** Resolves true once the code is saved, which closes the editor. */
  onSave: (barcode: string) => Promise<boolean>;
}

/** The entrance code, editable in place. A code the API did not send (the desk does not see a staff account's) is neither shown nor editable blind. */
export function UserCodeCell({ user, busy, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (user.barcode === undefined) return null;

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setEditing(true);
          setDraft(user.barcode ?? "");
        }}
        className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className={user.barcode ? "font-mono text-foreground" : ""}>{user.barcode ?? "—"}</span>
        <Pencil className="size-3.5" aria-hidden />
      </button>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-1">
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={`Entrance code for ${user.name}`}
          placeholder="A-0001"
          className="w-36 rounded-lg border border-border bg-background px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <Button
          size="icon"
          variant="ghost"
          disabled={busy || draft.trim().length < 3}
          onClick={async () => { if (await onSave(draft.trim())) setEditing(false); }}
          aria-label="Save code"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
        </Button>
        <Button size="icon" variant="ghost" onClick={() => setEditing(false)} aria-label="Cancel">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {user.barcode && draft.trim().toUpperCase() !== user.barcode.toUpperCase() && (
        <p role="note" className="mt-1 max-w-52 text-xs text-destructive">
          A different code retires the old card for good and signs this student out. For a lost card use &ldquo;Report lost card&rdquo;.
        </p>
      )}
    </div>
  );
}
