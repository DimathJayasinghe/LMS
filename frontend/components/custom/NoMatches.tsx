import Link from "next/link";

type Props = { message: string; label: string } & ({ href: string; onReset?: never } | { href?: never; onReset: () => void });

const action = "mt-3 inline-flex items-center rounded-lg border border-border bg-background px-3 py-2 text-foreground transition-colors pointer-coarse:min-h-11 hover:bg-muted";

/** A search or filter found nothing. It always offers the way back, so it never reads as "there is nothing here". */
export function NoMatches({ message, label, href, onReset }: Props) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
      <p>{message}</p>
      {href ? (
        <Link href={href} scroll={false} className={action}>{label}</Link>
      ) : (
        <button type="button" onClick={onReset} className={action}>{label}</button>
      )}
    </div>
  );
}
