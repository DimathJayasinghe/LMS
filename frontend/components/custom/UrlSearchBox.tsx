"use client";

import { useRouter } from "next/navigation";
import { SearchBox, useAddressTerm } from "./SearchBox";

interface Props {
  /** The search in the address now. */
  value: string;
  path: string;
  /** Other filters to carry along; empty values are left out. */
  keep?: Record<string, string>;
  label: string;
  placeholder: string;
}

/** A search box for a server-rendered list: the term goes in the address and the page does the finding. */
export function UrlSearchBox({ value, path, keep = {}, label, placeholder }: Props) {
  const router = useRouter();
  const [term, setTerm] = useAddressTerm(value);

  const apply = (next: string) => {
    const query = new URLSearchParams(Object.entries(keep).filter(([, v]) => v));
    if (next) query.set("search", next);
    router.push(query.size ? `${path}?${query}` : path, { scroll: false });
  };

  return <SearchBox term={term} onTermChange={setTerm} onSubmit={apply} applied={value} label={label} placeholder={placeholder} />;
}
