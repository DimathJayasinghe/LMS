/** A list-shaped placeholder; without it the sub-pages would show the summary's chart skeletons. */
export function ListLoading() {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 space-y-2">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        <div className="h-4 w-64 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      </div>
      <div className="h-96 animate-pulse rounded-2xl border border-border bg-muted/40 motion-reduce:animate-none" />
    </div>
  );
}
