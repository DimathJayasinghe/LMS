import { Picker } from "@/components/custom/Picker";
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
        <div className="text-sm text-foreground">
          <label htmlFor="report-teacher" className="mb-1 block font-medium">Teacher</label>
          <Picker id="report-teacher" label="Teacher" name="teacherId" defaultValue={filters.teacherId ?? ""}
            placeholder="All teachers" noneLabel="All teachers" className={field}
            options={teachers.map((teacher) => ({ value: teacher.id, label: teacher.name }))} />
        </div>
      )}
      <div className="text-sm text-foreground">
        <label htmlFor="report-class" className="mb-1 block font-medium">Class</label>
        <Picker id="report-class" label="Class" name="courseId" defaultValue={filters.courseId ?? ""}
          placeholder="All classes" noneLabel="All classes" className={field}
          options={courses.map((course) => ({ value: course.id, label: courseLabel(course.name, course.year) }))} />
      </div>
      <div className="flex items-end gap-2">
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground pointer-coarse:h-11">Apply filters</button>
        <a href="/admin/reports" className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm text-foreground pointer-coarse:h-11">Reset</a>
      </div>
    </form>
  );
}
