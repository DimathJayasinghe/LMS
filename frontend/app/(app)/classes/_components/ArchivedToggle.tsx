"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Adds archived classes to the list. Kept in the URL, so going back from a class returns to the same list. */
export function ArchivedToggle({ checked }: { checked: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Ticks at once; the list follows when the server answers.
  const [shown, setShown] = useOptimistic(checked);
  const [pending, startTransition] = useTransition();

  const toggle = (on: boolean): void => {
    const next = new URLSearchParams(params.toString());
    if (on) next.set("archived", "1");
    else next.delete("archived");
    const query = next.toString();
    startTransition(() => {
      setShown(on);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  };

  return (
    <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground pointer-coarse:min-h-11">
      <input type="checkbox" checked={shown} aria-busy={pending} onChange={(e) => toggle(e.target.checked)} className="size-4 rounded border-border" />
      Show archived
    </label>
  );
}
