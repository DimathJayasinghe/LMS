import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The way from a short preview to the whole list: full width on a phone. */
export function ViewAll({ href, children, newTab = false }: { href: string; children: React.ReactNode; newTab?: boolean }) {
  return (
    <Button asChild variant="outline" size="sm" className="mt-3 w-full pointer-coarse:min-h-11 sm:w-auto">
      <Link href={href} target={newTab ? "_blank" : undefined}>
        {children}
        {newTab && <span className="sr-only">(opens in a new tab)</span>}
        <ArrowRight aria-hidden />
      </Link>
    </Button>
  );
}
