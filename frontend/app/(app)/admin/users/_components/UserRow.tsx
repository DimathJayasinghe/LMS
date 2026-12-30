"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { api, ApiError } from "@/lib/api";
import { roleLabel } from "@/lib/roles";
import type { Role, UserListRow } from "@/lib/types";
import { UserCodeCell } from "./UserCodeCell";
import { UserRowActions } from "./UserRowActions";
import { focusPageHeading, useHeadingWhenRemoved } from "@/lib/focus";
import { notify } from "@/lib/notices";

const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

/** Below the table width each row is a card (the order classes); at that width the same elements are table cells. */
const cell = "@4xl:table-cell @4xl:px-4 @4xl:py-3 @4xl:align-middle";

export function UserRow({ user, viewer }: { user: UserListRow; viewer: { id: string; role: Role } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = user.deletedAt == null;
  // Deactivating, activating or changing a role can filter this row away with focus still in it.
  const row = useHeadingWhenRemoved<HTMLTableRowElement>();

  const patch = async (path: string, body: object): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/users/${user.id}/${path}`, body, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Update failed. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  // The Activate button leaves the screen on success, whether or not the row does.
  const activate = async () => {
    if (!(await patch("status", { isActive: true }))) return;
    notify(`${user.name} activated.`);
    focusPageHeading();
  };

  return (
    <tr ref={row} role="row" className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-card p-4 transition-colors hover:bg-muted/40 @4xl:table-row @4xl:p-0">
      <td role="cell" className={`order-1 min-w-0 basis-[calc(100%-6rem)] ${cell}`}>
        <div className="flex items-center gap-3">
          <Avatar size="lg" aria-hidden>
            <AvatarFallback>{initials(user.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="font-medium text-foreground">{user.name}</p>
            <p className="break-all text-xs text-muted-foreground">{user.email ?? user.phone ?? ""}</p>
            {user.isMinor && <Badge variant="outline" className="mt-1">Minor</Badge>}
            {(user.guardianName || user.guardianMobile) && (
              <p className="text-xs text-muted-foreground">Guardian: {[user.guardianName, user.guardianMobile].filter(Boolean).join(" · ")}</p>
            )}
            {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
          </div>
        </div>
      </td>
      <td role="cell" className={`order-4 tabular-nums text-muted-foreground ${cell}`}>
        <span className="sr-only">Index number </span>#{user.indexNumber}
      </td>
      <td role="cell" className={`order-3 ${cell}`}>
        <Badge variant="outline">{roleLabel(user.role)}</Badge>
      </td>
      <td role="cell" className={`order-5 ${cell}`}>
        <UserCodeCell user={user} busy={busy} onSave={(barcode) => patch("barcode", { barcode })} />
      </td>
      <td role="cell" className={`order-2 ml-auto ${cell}`}>
        <Badge
          variant="outline"
          className={active ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400" : "border-border text-muted-foreground"}
        >
          <span className="size-1.5 rounded-full bg-current" aria-hidden />
          {active ? "Active" : "Inactive"}
        </Badge>
      </td>
      <td role="cell" className={`order-6 basis-full has-[>div:empty]:hidden @xl:ml-auto @xl:basis-auto ${cell} @4xl:has-[>div:empty]:table-cell`}>
        <UserRowActions user={user} viewer={viewer} busy={busy} onActivate={() => void activate()} />
      </td>
    </tr>
  );
}
