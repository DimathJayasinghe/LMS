/** The dashed box that stands where a list would be: nothing yet, not allowed, or (with `alert`) could not load. */
export function EmptyNote({ children, alert = false }: { children: React.ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? "alert" : undefined} className="rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-sm text-muted-foreground">
      {children}
    </div>
  );
}
