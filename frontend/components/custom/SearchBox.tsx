"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MAX_SEARCH_LENGTH, searchTerm } from "@/lib/search";

/** The text of a search box whose applied value lives in the address. The address can change without the box (a "Clear" link, Back). */
export function useAddressTerm(value: string) {
  const [term, setTerm] = useState(value);
  const [fromAddress, setFromAddress] = useState(value);
  if (value !== fromAddress) {
    setFromAddress(value);
    setTerm(value);
  }
  return [term, setTerm] as const;
}

interface Props {
  term: string;
  onTermChange: (term: string) => void;
  /** Called with the tidied term on Enter, and with "" when an applied search is cleared. */
  onSubmit?: (term: string) => void;
  /** The search in effect now, for lists that only search on Enter. */
  applied?: string;
  label: string;
  placeholder: string;
}

export function SearchBox({ term, onTermChange, onSubmit, applied, label, placeholder }: Props) {
  return (
    <form
      role="search"
      className="relative min-w-[14rem] flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.(searchTerm(term));
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        value={term}
        onChange={(event) => onTermChange(event.target.value)}
        aria-label={label}
        placeholder={placeholder}
        maxLength={MAX_SEARCH_LENGTH}
        className="pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {term && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onTermChange("");
            if (applied) onSubmit?.("");
          }}
          className="absolute right-0 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors pointer-coarse:size-11 hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </form>
  );
}
