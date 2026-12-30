import { unstable_rethrow } from "next/navigation";
import { guard401, requireUser } from "@/lib/session";
import Link from "next/link";
import { cookies } from "next/headers";
import { Plus } from "lucide-react";
import { NoMatches } from "@/components/custom/NoMatches";
import { PageHeader } from "@/components/custom/PageHeader";
import { UrlSearchBox } from "@/components/custom/UrlSearchBox";
import { Button } from "@/components/ui/button";
import ExamCard, { type ExamCardState } from "./_components/ExamCard";
import { api } from "@/lib/api-server";
import { isUnfinishedUpload } from "@/lib/exam";
import { matchesSearch, searchTerm } from "@/lib/search";
import { cn } from "@/lib/utils";
import type { ApiList, Course, Exam, MySubmission } from "@/lib/types";

export const metadata = { title: "Exams · LMS" };

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "active", label: "Open now" },
  { value: "ended", label: "Closed" },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

/** The exams address with a status and a search; either may be left out. */
const examsHref = (status: StatusFilter, search: string): string => {
  const query = new URLSearchParams();
  if (status !== "all") query.set("status", status);
  if (search) query.set("search", search);
  return query.size ? `/exams?${query}` : "/exams";
};

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; search?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const { status, search } = await searchParams;
  const term = searchTerm(search);
  const active: StatusFilter = STATUS_FILTERS.some((f) => f.value === status)
    ? (status as StatusFilter)
    : "all";
  const query = active === "all" ? "" : `?status=${active}`;

  const [me, examList, courseList] = await Promise.all([
    requireUser(cookie),
    guard401(api.get<ApiList<Exam>>(`/exams${query}`, { cookie })),
    guard401(api.get<ApiList<Course>>("/classes?includeInactive=true", { cookie })),
  ]);
  const user = me;
  const exams = examList.data;
  const courses = courseList.data;

  // Exams carry only `courseId`; resolve names from the course list.
  const courseName = new Map(courses.map((c) => [c.id, c.name]));
  const isStaff = user.role === "TEACHER" || user.role === "SUPER_ADMIN";
  const shown = exams.filter((exam) => matchesSearch(term, exam.title, courseName.get(exam.courseId)));

  // A student's submissions drive the per-card hint (non-fatal).
  const stateByExam = new Map<string, ExamCardState>();
  if (user.role === "STUDENT") {
    try {
      const mine = await guard401(api.get<ApiList<MySubmission>>("/submissions/mine", { cookie }));
      for (const s of mine.data) {
        stateByExam.set(s.examId, isUnfinishedUpload(s) ? "incomplete" : s.published ? "result" : "submitted");
      }
    } catch (error) {
      unstable_rethrow(error);
      // Leave hints off if submissions can't be loaded.
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Exams"
        description={isStaff ? "Create and manage exams." : "Sit exams and view your results."}
        action={
          isStaff ? (
            <Button asChild>
              <Link href="/exams/new">
                <Plus aria-hidden />
                New exam
              </Link>
            </Button>
          ) : undefined
        }
      />

      {(exams.length > 0 || term || active !== "all") && (
        <div className="mb-3 flex max-w-md">
          <UrlSearchBox value={term} path="/exams" keep={{ status: active === "all" ? "" : active }} label="Search exams" placeholder="Search title or class…" />
        </div>
      )}

      <nav className="mb-6 flex flex-wrap gap-2" aria-label="Filter exams by status">
        {STATUS_FILTERS.map((f) => (
          <Link
            key={f.value}
            href={examsHref(f.value, term)}
            aria-current={active === f.value ? "page" : undefined}
            className={cn(
              "inline-flex items-center rounded-full border px-4 py-1.5 text-sm transition-colors pointer-coarse:min-h-11",
              active === f.value
                ? "border-foreground bg-foreground text-background"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      <p role="status" className="mb-3 text-sm text-muted-foreground empty:hidden">
        {term && shown.length > 0 ? `${shown.length} of ${exams.length} exams` : ""}
      </p>

      {term && shown.length === 0 ? (
        <NoMatches message={`No exams match “${term}”.`} label="Clear search" href={examsHref(active, "")} />
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
          {active === "all" ? "No exams yet." : "No exams match this filter."}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((exam) => (
            <ExamCard
              key={exam.id}
              exam={exam}
              courseName={courseName.get(exam.courseId)}
              state={user.role === "STUDENT" ? stateByExam.get(exam.id) ?? "none" : "none"}
            />
          ))}
        </div>
      )}
    </div>
  );
}
