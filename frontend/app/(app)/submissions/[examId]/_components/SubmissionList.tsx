"use client";

import { useRef, useState } from "react";
import { NoMatches } from "@/components/custom/NoMatches";
import { SearchBox } from "@/components/custom/SearchBox";
import { matchesSearch } from "@/lib/search";
import { cn } from "@/lib/utils";
import type { ExamSubmission, ExamType, McqPayload, Role } from "@/lib/types";
import { GradeSubmissionRow } from "./GradeSubmissionRow";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "todo", label: "To grade" },
  { value: "graded", label: "Graded" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

const inFilter: Record<Filter, (s: ExamSubmission) => boolean> = {
  all: () => true,
  // An upload still in progress cannot be graded yet.
  todo: (s) => s.status === "COMPLETED" && s.marks === null,
  graded: (s) => s.marks !== null,
};

interface Props {
  submissions: ExamSubmission[];
  examType: ExamType;
  totalMarks: number;
  mcqPayload: McqPayload | null;
  published: boolean;
  viewerRole: Role;
}

/**
 * The grading rows with a search and a filter. Rows are hidden, never removed: a row holds marks and feedback that have been
 * typed but not saved.
 */
export function SubmissionList({ submissions, ...row }: Props) {
  const [term, setTerm] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>("all");
  // What matched when the filter was chosen stays listed, so a row does not vanish the moment its marks are saved.
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());

  const choose = (next: Filter) => {
    setFilter(next);
    setPinned(new Set(submissions.filter(inFilter[next]).map((s) => s.id)));
  };
  const visible = new Set(
    submissions
      .filter((s) => (inFilter[filter](s) || pinned.has(s.id)) && matchesSearch(term.trim(), s.user.name, `#${s.user.indexNumber}`))
      .map((s) => s.id),
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox term={term} onTermChange={setTerm} inputRef={searchBox} label="Search students" placeholder="Search name or index number…" />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => choose(f.value)}
              className={cn(
                "rounded-full border px-4 py-1.5 text-sm transition-colors pointer-coarse:min-h-11",
                filter === f.value ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f.label} ({submissions.filter(inFilter[f.value]).length})
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="mb-2 text-sm text-muted-foreground empty:hidden">
        {visible.size < submissions.length ? `Showing ${visible.size} of ${submissions.length}` : ""}
      </p>
      {visible.size === 0 && (
        <NoMatches message="No students match." label="Show all" onReset={() => { setTerm(""); choose("all"); searchBox.current?.focus(); }} />
      )}
      <ul className="space-y-3">
        {submissions.map((submission) => (
          <li key={submission.id} hidden={!visible.has(submission.id)}>
            <GradeSubmissionRow submission={submission} {...row} />
          </li>
        ))}
      </ul>
    </>
  );
}
