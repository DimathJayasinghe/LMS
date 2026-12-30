"use client";

import { useId, useRef, type FormEvent, type RefObject } from "react";
import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "@/lib/utils";
import { PickerList } from "./PickerList";
import { usePicker, type PickerState } from "./usePicker";

export interface PickerProps extends PickerState {
  /** Shown while nothing is chosen. */
  placeholder: string;
  /** What is being chosen, for screen readers: "Teacher". */
  label: string;
  /** Sends the choice with the surrounding form under this name. */
  name?: string;
  /** The form refuses to submit without a choice. */
  required?: boolean;
  /** Ties a visible `<label htmlFor>` to the button. */
  id?: string;
  disabled?: boolean;
  /** The look of the button, so that each form keeps its own height and border. */
  className?: string;
  /** Where focus goes after a choice, instead of back to the button. */
  focusAfterPick?: RefObject<HTMLElement | null>;
}

/** A dropdown for a list of records: it can be searched, and behaves like a native one in a form. */
export function Picker(props: PickerProps) {
  const { label, placeholder, name, required, id, disabled, className, focusAfterPick, noneLabel, options } = props;
  const trigger = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const state = usePicker(props, trigger);
  const { current, open, term, highlight, missing, searchable, choices } = state;
  const chosen = options.find((option) => option.value === current)?.label ?? (current === "" ? noneLabel : undefined);

  // The list does not scroll by itself to the highlighted choice.
  const reveal = (itemId: string | null | undefined): void => {
    if (itemId) document.getElementById(itemId)?.scrollIntoView?.({ block: "nearest" });
  };

  const focusList = (event: Event): void => {
    event.preventDefault();
    // Once the list has its size. The highlight is read then: a key may have moved it since the list opened.
    requestAnimationFrame(() => reveal(list.current?.getAttribute("aria-activedescendant")));
    // On a phone the keyboard would cover the list; it opens when the search box is tapped.
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    (searchable && !touch ? searchBox : list).current?.focus();
  };

  const refuse = (event: FormEvent<HTMLInputElement>): void => {
    event.preventDefault();
    state.setMissing(true);
    // The browser goes on to the next invalid field; the first one on the form should keep the cursor.
    // Read from `validity`: asking with `:invalid` fires this event again in jsdom.
    const fields = Array.from(event.currentTarget.form?.elements ?? []) as HTMLInputElement[];
    if (fields.find((field) => field.willValidate && !field.validity.valid) === event.currentTarget) setTimeout(() => trigger.current?.focus());
  };

  return (
    <Popover.Root modal open={open} onOpenChange={(next) => (next ? state.openWith() : state.setOpen(false))}>
      <Popover.Trigger asChild>
        <button
          ref={trigger}
          type="button"
          role="combobox"
          id={id}
          aria-label={label}
          aria-controls={open ? listId : undefined}
          aria-expanded={open}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? `${listId}-missing` : undefined}
          disabled={disabled}
          onKeyDown={state.triggerKeys}
          className={cn("flex min-w-0 items-center justify-between gap-2 text-left disabled:opacity-50", className)}
        >
          {/* `w-0`: a long name is cut off, it never widens the column. So the caller gives the button its width. */}
          <span className={cn("w-0 flex-1 truncate", chosen === undefined && "text-muted-foreground")}>{chosen ?? placeholder}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </Popover.Trigger>
      {required ? (
        // A hidden field is never validated, so a required choice is mirrored into one that is.
        <input name={name} value={current} onChange={() => {}} required tabIndex={-1} aria-hidden="true" autoComplete="off" className="sr-only"
          onInvalid={refuse} />
      ) : (
        name && <input type="hidden" name={name} value={current} />
      )}
      {missing && <span id={`${listId}-missing`} role="alert" className="mt-1 block text-xs text-destructive">Choose an option to continue.</span>}
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={focusList}
          onCloseAutoFocus={(event) => state.leave(event, focusAfterPick?.current)}
          onKeyDown={(event) => {
            const moved = state.listKeys(event);
            if (moved !== null) reveal(`${listId}-${moved}`);
          }}
          className="z-50 w-(--radix-popover-trigger-width) min-w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0"
        >
          {searchable && (
            <input
              ref={searchBox}
              role="combobox"
              aria-label={`Search ${label}`}
              aria-controls={listId}
              aria-expanded
              aria-activedescendant={choices[highlight] ? `${listId}-${highlight}` : undefined}
              value={term}
              onChange={(event) => {
                state.search(event.target.value);
                if (list.current) list.current.scrollTop = 0;
              }}
              placeholder="Search…"
              autoComplete="off"
              className="h-10 w-full border-b border-border bg-transparent px-3 text-sm outline-none pointer-coarse:h-11 pointer-coarse:text-base"
            />
          )}
          <PickerList ref={list} id={listId} label={label} choices={choices} highlight={highlight} current={current} onPick={state.pick} onHighlight={state.setHighlight} />
          {choices.length === 0 && (
            <p role="status" className="px-4 pb-3 pt-1 text-sm text-muted-foreground">{term ? `No matches for “${term.trim()}”.` : "Nothing to choose yet."}</p>
          )}
          <span role="status" className="sr-only">{term && choices.length > 0 ? `${choices.length} matches` : ""}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
