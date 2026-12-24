/** The longest search the box and the address accept. */
export const MAX_SEARCH_LENGTH = 100;

/** The raw `?search=` value as one trimmed term. A repeated parameter arrives as a list; the first one counts. */
export function searchTerm(raw: string | string[] | undefined): string {
  const first = Array.isArray(raw) ? raw[0] : raw;
  return (first ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
}

/** Whether every word of the term appears somewhere in the values, ignoring case. An empty term matches all. */
export function matchesSearch(term: string, ...values: (string | null | undefined)[]): boolean {
  const text = values.filter(Boolean).join(" ").toLowerCase();
  return term.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** The rule the API uses for students: every word is in the name, or is the whole index number (with or without `#`). */
export function matchesStudent(term: string, name: string, indexNumber: number | undefined): boolean {
  return term
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => name.toLowerCase().includes(word.toLowerCase()) || (indexNumber !== undefined && word.replace(/^#/, "") === String(indexNumber)));
}
