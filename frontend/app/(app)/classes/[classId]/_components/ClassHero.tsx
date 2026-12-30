import { Badge } from "@/components/ui/badge";
import type { Course } from "@/lib/types";

/** The banner at the top of a class: its name, subject and year. */
export function ClassHero({ course, subjectName }: { course: Course; subjectName?: string }) {
  const banner = course.backdropUrl ?? course.bannerUrl;
  return (
    <div
      className="relative mb-6 flex min-h-40 items-end overflow-hidden rounded-2xl border border-border bg-muted p-6"
      style={
        banner
          ? { backgroundImage: `linear-gradient(to top, rgba(0,0,0,0.6), rgba(0,0,0,0.1)), url(${banner})`, backgroundSize: "cover", backgroundPosition: "center" }
          : undefined
      }
    >
      <div className={banner ? "text-white" : "text-foreground"}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {!course.isActive && <Badge variant="secondary">Archived</Badge>}
          {subjectName && <Badge variant={banner ? "secondary" : "outline"}>{subjectName}</Badge>}
          {course.year != null && <span className={banner ? "text-sm text-white/80" : "text-sm text-muted-foreground"}>{course.year}</span>}
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{course.name}</h1>
      </div>
    </div>
  );
}
