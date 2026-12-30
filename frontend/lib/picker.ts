import { courseLabel } from "./reports";
import { matchesSearch } from "./search";

export interface PickerOption {
  value: string;
  label: string;
  /** A heading shared by neighbouring choices. */
  group?: string;
}

/** From this many choices a search box is worth its space. */
export const SEARCH_FROM = 8;

/** The choices to show for a typed term. The "All …" choice (value "") leaves while searching. */
export function pickerChoices(options: PickerOption[], term: string, noneLabel?: string): PickerOption[] {
  const typed = term.trim();
  if (typed) return options.filter((option) => matchesSearch(typed, option.label, option.group));
  return noneLabel === undefined ? options : [{ value: "", label: noneLabel }, ...options];
}

/** Where the highlight goes for a key; null when the key does not move it. */
export function moveHighlight(key: string, current: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return Math.min(current + 1, count - 1);
  if (key === "ArrowUp") return Math.max(current - 1, 0);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export interface PickerSection {
  group?: string;
  items: { option: PickerOption; index: number }[];
}

/** Neighbouring choices under one heading, each keeping its place in the whole list. */
export function pickerSections(choices: PickerOption[]): PickerSection[] {
  const sections: PickerSection[] = [];
  choices.forEach((option, index) => {
    const last = sections.at(-1);
    if (last && last.group === option.group) last.items.push({ option, index });
    else sections.push({ group: option.group, items: [{ option, index }] });
  });
  return sections;
}

/** Classes as choices: the year tells two classes of one name apart. */
export function classChoices(classes: { id: string; name: string; year?: number | null }[]): PickerOption[] {
  return classes.map((course) => ({ value: course.id, label: courseLabel(course.name, course.year) }));
}
