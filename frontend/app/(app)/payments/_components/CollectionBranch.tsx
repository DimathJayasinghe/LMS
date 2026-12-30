"use client";

import { useId } from "react";

interface Props {
  institutes: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
}

export function CollectionBranch({ institutes, value, onChange }: Props) {
  const id = useId();
  if (institutes.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground print:hidden">
      <label htmlFor={id}>Collecting at</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-fit rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="">No branch</option>
        {institutes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
      <span>Cash you take is counted against this branch at the end of the day.</span>
    </div>
  );
}
