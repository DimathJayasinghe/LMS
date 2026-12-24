import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  page: number;
  pages: number;
  /** What is being paged, e.g. "124 users". */
  count?: string;
  /** Names the navigation for screen readers, e.g. "User pages". */
  label: string;
  href: (page: number) => string;
  /** The list's id: a page change shows its start instead of leaving the reader at its end. */
  anchor?: string;
}

/** The one way to move between pages of a list. */
export function Pager({ page, pages, count, label, href, anchor }: Props) {
  const to = (next: number): string => (anchor ? `${href(next)}#${anchor}` : href(next));

  return (
    <nav aria-label={label} className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <span className="tabular-nums">{count ? `${count} · page ${page} of ${pages}` : `Page ${page} of ${pages}`}</span>
      <div className="flex gap-2">
        {page > 1 && (
          <Button asChild size="sm" variant="outline" className="pointer-coarse:min-h-11">
            <Link href={to(page - 1)}>
              <ChevronLeft aria-hidden />
              Previous
            </Link>
          </Button>
        )}
        {page < pages && (
          <Button asChild size="sm" variant="outline" className="pointer-coarse:min-h-11">
            <Link href={to(page + 1)}>
              Next
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        )}
      </div>
    </nav>
  );
}
