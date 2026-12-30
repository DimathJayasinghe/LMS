import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { moveHighlight, pickerChoices, SEARCH_FROM, type PickerOption } from "@/lib/picker";

export interface PickerState {
  options: PickerOption[];
  noneLabel?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

/** The choice, the open list and the keys, kept apart from the markup. */
export function usePicker({ options, noneLabel, value, defaultValue = "", onValueChange }: PickerState, trigger: RefObject<HTMLButtonElement | null>) {
  const [inner, setInner] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [missing, setMissing] = useState(false);
  const picked = useRef(false);

  const current = value ?? inner;
  const searchable = options.length >= SEARCH_FROM;
  const choices = pickerChoices(options, term, noneLabel);

  // `form.reset()` empties the fields around it; the picker goes back with them.
  useEffect(() => {
    const form = trigger.current?.closest("form");
    if (!form) return;
    const reset = (): void => {
      setInner(defaultValue);
      setMissing(false);
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue, trigger]);

  const openWith = (typed = ""): void => {
    setTerm(typed);
    setHighlight(typed ? 0 : Math.max(pickerChoices(options, "", noneLabel).findIndex((option) => option.value === current), 0));
    setOpen(true);
  };

  const pick = (option: PickerOption): void => {
    picked.current = true;
    setInner(option.value);
    setMissing(false);
    if (option.value !== current) onValueChange?.(option.value);
    setOpen(false);
  };

  const search = (typed: string): void => {
    setTerm(typed);
    setHighlight(0);
  };

  /** As the list closes: on to the next field after a choice, when the screen names one. */
  const leave = (event: Event, next: HTMLElement | null | undefined): void => {
    if (picked.current && next) {
      event.preventDefault();
      next.focus();
    }
    picked.current = false;
  };

  const triggerKeys = (event: KeyboardEvent): void => {
    const letter = searchable && event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && !letter) return;
    event.preventDefault();
    openWith(letter ? event.key : "");
  };

  /** Returns the choice moved to, so that the list can bring it into view. */
  const listKeys = (event: KeyboardEvent): number | null => {
    const next = moveHighlight(event.key, highlight, choices.length);
    // Without a search box, Space chooses as Enter does.
    const chooses = event.key === "Enter" || (event.key === " " && !searchable);
    if (next === null && !chooses && event.key !== "Tab") return null;
    event.preventDefault();
    if (next !== null) setHighlight(next);
    else if (event.key === "Tab") setOpen(false);
    else if (choices[highlight]) pick(choices[highlight]);
    return next;
  };

  return { current, open, term, highlight, missing, leave, searchable, choices, setOpen, setHighlight, setMissing, openWith, pick, search, triggerKeys, listKeys };
}
