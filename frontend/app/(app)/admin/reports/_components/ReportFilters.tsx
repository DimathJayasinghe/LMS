import { courseLabel } from "@/lib/reports";
import type { AcademicStaff, Course } from "@/lib/types";
import type { ReportFilters as Filters } from "../_lib/report-data";

const field = "h-10 w-full rounded-lg border border-border bg-background px-3 pointer-coarse:h-11";

/** Current payment month (YYYY-MM), matching the backend's default window. */
function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

interface Props {
  filters: Filters;
  /** The month the report answered for. */
  month: string;
  owner: boolean;
  teachers: AcademicStaff[];
  courses: Course[];
}

export function ReportFilters({ filters, month, owner, teachers, courses }: Props) {
  return (
    <form method="get" className="mb-6 grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm text-foreground">
        <span className="mb-1 block font-medium">Month</span>
        <input type="month" name="month" defaultValue={filters.month ?? month} max={currentMonth()} className={field} />
      </label>
      {owner && (
        <label className="text-sm text-foreground">
          <span className="mb-1 block font-medium">Teacher</span>
          <select name="teacherId" defaultValue={filters.teacherId ?? ""} className={field}>
            <option value="">All teachers</option>
            {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </select>
        </label>
      )}
      <label className="text-sm text-foreground">
        <span className="mb-1 block font-medium">Class</span>
        <select name="courseId" defaultValue={filters.courseId ?? ""} className={field}>
          <option value="">All classes</option>
          {courses.map((course) => <option key={course.id} value={course.id}>{courseLabel(course.name, course.year)}</option>)}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground pointer-coarse:h-11">Apply filters</button>
        <a href="/admin/reports" className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm text-foreground pointer-coarse:h-11">Reset</a>
      </div>
    </form>
  );
}
