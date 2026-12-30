import { cancelRole } from "@/lib/sessions";
import Link from "next/link";
import { cookies } from "next/headers";
import { Pencil } from "lucide-react";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { Button } from "@/components/ui/button";
import { canViewRoster } from "@/lib/roster";
import { requireUser } from "@/lib/session";
import { ClassHero } from "./_components/ClassHero";
import { CourseModules } from "./_components/CourseModules";
import { CourseSeenTracker } from "./_components/CourseSeenTracker";
import EnrollPanel from "./_components/EnrollPanel";
import { RecordingsPreview } from "./_components/RecordingsPreview";
import { SessionsPreview } from "./_components/SessionsPreview";
import { StaffEnrollPanel } from "./_components/StaffEnrollPanel";
import { StudentLinks } from "./_components/StudentLinks";
import { loadCourse, loadRecordings, loadRoster, loadSessions } from "./_lib/class-data";
import { loadEnrollment, loadModules, loadSubjectName } from "./_lib/class-extras";

/** Recordings shown on the class page; the rest are on their own page. */
const RECORDING_PREVIEW = 5;

export default async function ClassDetailPage({ params }: { params: Promise<{ classId: string }> }) {
  const cookie = (await cookies()).toString();
  const { classId } = await params;
  const user = await requireUser(cookie);
  const course = await loadCourse(classId, cookie);

  // Front desk and marker accounts never open recordings (the API refuses them).
  const canOpenRecordings = user.role !== "ADMIN" && user.role !== "MARKER";
  const [subjectName, modules, sessions, recordings, active, students] = await Promise.all([
    loadSubjectName(course.subjectId, cookie),
    loadModules(classId, cookie),
    loadSessions(classId, cookie),
    canOpenRecordings ? loadRecordings(classId, cookie, 1, RECORDING_PREVIEW) : null,
    user.role === "STUDENT" ? loadEnrollment(classId, cookie) : null,
    // Only for the count and whether to offer the student screens: another teacher's class answers 403.
    canViewRoster(user.role) ? loadRoster(classId, cookie, 1, "") : null,
  ]);
  const isStaff = user.role === "TEACHER" || user.role === "SUPER_ADMIN";
  // The desk (and the owner) enrol existing students; an inactive class takes no new enrolments.
  const canEnrolStudents = (user.role === "ADMIN" || user.role === "SUPER_ADMIN") && course.isActive;

  return (
    <div className="mx-auto max-w-5xl">
      {user.role === "STUDENT" && active && <CourseSeenTracker courseId={course.id} />}
      <BackLink href="/classes">All classes</BackLink>
      <ClassHero course={course} subjectName={subjectName} />

      {isStaff && (
        <div className="mb-6 flex justify-end">
          <Button asChild variant="outline" size="sm">
            <Link href={`/classes/${classId}/edit`}><Pencil aria-hidden />Edit class</Link>
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          {course.description && (
            <section>
              <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">About</h2>
              <p className="text-sm leading-relaxed text-foreground">{course.description}</p>
            </section>
          )}
          {!modules.gated && <CourseModules classId={classId} initialModules={modules.modules} canManage={isStaff} />}
          <SessionsPreview classId={classId} sessions={sessions} isStaff={isStaff} cancelAs={cancelRole(user.role)} />
          {students?.roster && <StudentLinks classId={classId} count={students.roster.count} />}
          {students?.failed && <EmptyNote alert>The student list could not be loaded. Reload the page to try again.</EmptyNote>}
          <RecordingsPreview classId={classId} recordings={recordings} canUpload={isStaff && sessions.data.length > 0} />
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          {canEnrolStudents ? (
            <StaffEnrollPanel course={{ id: course.id, name: course.name, monthlyFee: course.monthlyFee }} />
          ) : (
            <EnrollPanel
              timezone={user.organization?.timezone ?? "Asia/Colombo"}
              courseId={course.id}
              monthlyFee={course.monthlyFee}
              active={active}
              isStudent={user.role === "STUDENT"}
              archived={!course.isActive}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
