import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api } from "@/lib/api-server";
import { courseLabel, monthLabel } from "@/lib/reports";
import { guard401, requireUser } from "@/lib/session";
import type { AcademicStaff, ApiList, ApiSuccess, Course, FinancialReport } from "@/lib/types";

/** How many teachers and classes the summary shows before linking to the full list. */
export const SUMMARY_ROWS = 5;
export const PAGE_SIZE = 20;

export type ReportParams = Record<string, string | string[] | undefined>;

export interface ReportFilters {
  month?: string;
  teacherId?: string;
  courseId?: string;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const first = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value) || undefined;

export function reportHref(path: string, filters: ReportFilters, page = 1): string {
  const query = new URLSearchParams();
  if (filters.month) query.set("month", filters.month);
  if (filters.teacherId) query.set("teacherId", filters.teacherId);
  if (filters.courseId) query.set("courseId", filters.courseId);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `${path}?${query}` : path;
}

/** The report this viewer may see for these URL parameters. Every reports page loads through here. */
export async function loadReport(params: ReportParams) {
  const cookie = (await cookies()).toString();
  const viewer = await requireUser(cookie);
  if (viewer.role !== "SUPER_ADMIN" && viewer.role !== "TEACHER") redirect("/dashboard");
  const owner = viewer.role === "SUPER_ADMIN";

  const courses = (await guard401(api.get<ApiList<Course>>("/classes?includeInactive=true", { cookie }))).data;
  const teachers = owner
    ? (await guard401(api.get<ApiList<AcademicStaff>>("/users/academic-staff?role=TEACHER", { cookie }))).data
    : [];

  // A teacher's URL never chooses a teacher. The teacher list is capped and leaves out deactivated
  // accounts, so a well-formed id it does not hold still filters; anything else is ignored.
  const requested = owner ? first(params.teacherId) : undefined;
  const teacherId = requested && (teachers.some((t) => t.id === requested) || UUID.test(requested)) ? requested : undefined;
  const visibleCourses = teacherId ? courses.filter((c) => c.teacherId === teacherId) : courses;
  const course = visibleCourses.find((c) => c.id === first(params.courseId));
  const month = first(params.month);
  const filters: ReportFilters = { month: month && MONTH.test(month) ? month : undefined, teacherId, courseId: course?.id };

  const report = (await guard401(api.get<ApiSuccess<FinancialReport>>(reportHref("/payments/reports", filters), { cookie }))).data;
  // An unlisted teacher still needs a name and an entry in the filter; a filtered report names them.
  const listed = teachers.find((t) => t.id === teacherId);
  const teacher: AcademicStaff | undefined =
    listed ?? (teacherId ? { id: teacherId, name: report.byTeacher[0]?.name ?? "Selected teacher", role: "TEACHER" } : undefined);
  const options = teacher && !listed ? [...teachers, teacher] : teachers;
  /** What the numbers cover, in words, for pages that have no filter form. */
  const scope = [monthLabel(report.month), teacher && `Teacher: ${teacher.name}`, course && `Class: ${courseLabel(course.name, course.year)}`]
    .filter(Boolean)
    .join(" · ");

  return { owner, teachers: options, visibleCourses, filters, report, scope };
}
