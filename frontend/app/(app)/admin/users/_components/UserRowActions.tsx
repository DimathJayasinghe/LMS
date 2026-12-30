"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, IdCard, MapPin, Loader2, MoreHorizontal, Phone, UserCog, UserX, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { accountActions } from "@/lib/account-actions";
import { canResetPassword } from "@/lib/password-reset";
import type { Role, UserListRow } from "@/lib/types";
import { AccountChangeDialog } from "./AccountChangeDialog";
import { ChangeContactDialog } from "./ChangeContactDialog";
import { HomeBranchDialog } from "./HomeBranchDialog";
import { InstituteCardsDialog } from "./InstituteCardsDialog";
import { ReportLostDialog } from "./ReportLostDialog";
import { ResetPasswordDialog } from "./ResetPasswordDialog";

type MenuDialog = "lost" | "contact" | "cards" | "branch" | "role" | "deactivate";

interface Item {
  dialog: MenuDialog;
  text: string;
  /** The accessible name, which says whose row it is. */
  name: string;
  icon: LucideIcon;
}

interface Props {
  user: UserListRow;
  viewer: { id: string; role: Role };
  busy: boolean;
  onActivate: () => void;
}

/**
 * One visible action (reset the password, or activate an inactive account) and the rest behind "More", with deactivate
 * last and set apart. The dialogs sit beside the menu, not inside it, so closing the menu cannot unmount them.
 */
export function UserRowActions({ user, viewer, busy, onActivate }: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<MenuDialog | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const active = user.deletedAt == null;
  const student = user.role === "STUDENT";
  const { canChangeStatus, canChangeRole } = accountActions(viewer, user);
  const canDeactivate = canChangeStatus && active;

  const items: Item[] = [];
  if (student && active) {
    items.push({ dialog: "lost", text: "Report lost card", name: `Report lost card or phone for ${user.name}`, icon: CreditCard });
    items.push({ dialog: "contact", text: "Change mobile", name: `Change mobile numbers for ${user.name}`, icon: Phone });
  }
  if (student) items.push({ dialog: "cards", text: "Institute cards", name: `Institute cards for ${user.name}`, icon: IdCard });
  // Only desk work has a branch to start on; the owner sets it, on their own account too.
  if (viewer.role === "SUPER_ADMIN" && active && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
    items.push({ dialog: "branch", text: "Set home branch", name: `Set home branch for ${user.name}`, icon: MapPin });
  }
  if (canChangeRole) items.push({ dialog: "role", text: "Change role", name: `Change role for ${user.name}`, icon: UserCog });

  const shared = {
    onClose: () => setDialog(null),
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      more.current?.focus();
    },
  };

  return (
    <div className="flex items-center justify-end gap-2">
      {canResetPassword(viewer, user) && <ResetPasswordDialog user={user} />}
      {canChangeStatus && !active && (
        <Button size="sm" variant="outline" disabled={busy} onClick={onActivate}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : "Activate"}
        </Button>
      )}
      {(items.length > 0 || canDeactivate) && (
        // Left modal (the default): a tap outside then only closes the menu, instead of also pressing what is under it.
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button ref={more} size="icon" variant="ghost" aria-label={`More actions for ${user.name}`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          {/* A menu closing would pull focus back to "More" from under the dialog it just opened. */}
          <DropdownMenuContent onCloseAutoFocus={(event) => { if (dialog) event.preventDefault(); }}>
            {items.map((item) => (
              <DropdownMenuItem key={item.dialog} aria-label={item.name} onSelect={() => setDialog(item.dialog)}>
                <item.icon aria-hidden />
                {item.text}
              </DropdownMenuItem>
            ))}
            {canDeactivate && (
              <>
                {items.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem destructive aria-label={`Deactivate ${user.name}`} onSelect={() => setDialog("deactivate")}>
                  <UserX aria-hidden />
                  Deactivate
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {dialog === "lost" && <ReportLostDialog user={user} onDone={() => router.refresh()} {...shared} />}
      {dialog === "contact" && <ChangeContactDialog user={user} onDone={() => router.refresh()} {...shared} />}
      {dialog === "cards" && <InstituteCardsDialog user={user} {...shared} />}
      {dialog === "branch" && <HomeBranchDialog user={user} onDone={() => router.refresh()} {...shared} />}
      {(dialog === "role" || dialog === "deactivate") && <AccountChangeDialog kind={dialog} user={user} {...shared} />}
    </div>
  );
}
