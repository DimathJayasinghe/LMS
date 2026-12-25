import type { Ref } from "react";
import { Check } from "lucide-react";
import { pickerSections, type PickerOption } from "@/lib/picker";
import { cn } from "@/lib/utils";

interface Props {
  id: string;
  label: string;
  choices: PickerOption[];
  highlight: number;
  current: string;
  onPick: (option: PickerOption) => void;
  onHighlight: (index: number) => void;
  ref: Ref<HTMLDivElement>;
}

export function PickerList({ id, label, choices, highlight, current, onPick, onHighlight, ref }: Props) {
  return (
    <div
      ref={ref}
      id={id}
      role="listbox"
      aria-label={label}
      aria-activedescendant={choices[highlight] ? `${id}-${highlight}` : undefined}
      tabIndex={-1}
      className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height,100vh)-3.5rem))] overflow-y-auto overscroll-contain p-1 outline-none"
    >
      {pickerSections(choices).map((section, number) => (
        <div key={number} role={section.group ? "group" : "presentation"} aria-labelledby={section.group ? `${id}-group-${number}` : undefined}>
          {section.group && (
            <p id={`${id}-group-${number}`} role="presentation" className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">
              {section.group}
            </p>
          )}
          {section.items.map(({ option, index }) => (
            <div
              key={option.value}
              id={`${id}-${index}`}
              role="option"
              aria-selected={option.value === current}
              onClick={() => onPick(option)}
              // The search box keeps focus while the pointer is used.
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={() => onHighlight(index)}
              className={cn(
                "flex min-h-9 scroll-my-1 cursor-pointer select-none items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm pointer-coarse:min-h-11",
                index === highlight && "bg-muted",
                option.value === current && "font-medium",
              )}
            >
              <span className="min-w-0 break-words">{option.label}</span>
              {option.value === current && <Check className="size-4 shrink-0" aria-hidden />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
