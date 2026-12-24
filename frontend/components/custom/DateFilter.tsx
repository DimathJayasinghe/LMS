"use client";

import { cn } from "@/lib/utils";
import { filterControlClass } from "./filter-control";
import { useAddressTerm } from "./SearchBox";

const WHOLE = { date: /^[12]\d{3}-\d{2}-\d{2}$/, month: /^[12]\d{3}-(0[1-9]|1[0-2])$/ };

interface Props {
  type: "date" | "month";
  /** The value in the address now. */
  value: string;
  /** Called with a whole date or month, or "" when the field is emptied. */
  onApply: (value: string) => void;
  label: string;
  className?: string;
}

/**
 * A date filter that waits until the date is complete. Typing a year passes through 0002 and 0020; applying those would reload
 * the list and put the old value back into the field.
 */
export function DateFilter({ type, value, onApply, label, className }: Props) {
  const [text, setText] = useAddressTerm(value);
  return (
    <input
      type={type}
      value={text}
      aria-label={label}
      className={cn(filterControlClass, className)}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next !== value && (next === "" || WHOLE[type].test(next))) onApply(next);
      }}
    />
  );
}
