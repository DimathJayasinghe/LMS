import type { LucideIcon } from "lucide-react";

/** The small heading over one section of the class page, with its action on the right. */
export function SectionHeading({ icon: Icon, title, action }: { icon: LucideIcon; title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        <Icon className="size-4" aria-hidden />
        {title}
      </h2>
      {action}
    </div>
  );
}
