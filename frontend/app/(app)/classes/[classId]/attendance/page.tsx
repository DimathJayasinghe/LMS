import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { UrlSearchBox } from "@/components/custom/UrlSearchBox";
import { canViewRoster, pageOf } from "@/lib/roster";
import { searchTerm } from "@/lib/search";
import { requireUser } from "@/lib/session";
import { SessionAttendancePanel } from "../_components/SessionAttendancePanel";
import { loadCourse, loadRoster, loadSessions } from "../_lib/class-data";

/** Mark or correct the attendance of one session of a class. */
export default async function ClassAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ page?: string | string[]; search?: string | string[]; session?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const { classId } = await params;
  const sp = await searchParams;
  const user = await requireUser(cookie);
  if (!canViewRoster(user.role)) redirect(`/classes/${classId}`);

  const course = await loadCourse(classId, cookie);
  const search = searchTerm(sp.search);
  const session = typeof sp.session === "string" ? sp.session : "";
  const [sessions, { roster, failed }] = await Promise.all([loadSessions(classId, cookie), loadRoster(classId, cookie, pageOf(sp.page), search)]);
  // Another teacher's class: its students are not theirs to mark.
  if (!roster && !failed) redirect(`/classes/${classId}`);

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>
      <PageHeader title="Attendance" description={course.name} />
      {!roster || sessions.failed ? (
        <EmptyNote alert>The attendance could not be loaded. Reload the page to try again.</EmptyNote>
      ) : !sessions.data.some((s) => !s.deletedAt) ? (
        <EmptyNote>No sessions have been scheduled yet, so there is nothing to mark.</EmptyNote>
      ) : (
        <div className="space-y-4">
          {(roster.count > 0 || search) && (
            <UrlSearchBox value={search} path={`/classes/${classId}/attendance`} keep={{ session }} label="Find a student" placeholder="Find a student by name or index number…" />
          )}
          <SessionAttendancePanel classId={classId} sessions={sessions.data} roster={roster} search={search} initialSessionId={session} />
        </div>
      )}
    </div>
  );
}
