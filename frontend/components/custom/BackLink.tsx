import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** The one way back from a sub-page. The text names the destination ("All classes", "Back to class"). */
export function BackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors pointer-coarse:min-h-11 hover:text-foreground", className)}
    >
      <ArrowLeft className="size-4" aria-hidden />
      {children}
    </Link>
  );
}
