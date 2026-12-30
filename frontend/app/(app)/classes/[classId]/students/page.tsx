import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { UrlSearchBox } from "@/components/custom/UrlSearchBox";
import { canViewRoster, pageOf } from "@/lib/roster";
import { searchTerm } from "@/lib/search";
import { requireUser } from "@/lib/session";
import { ClassRoster } from "../_components/ClassRoster";
import { loadCourse, loadRoster } from "../_lib/class-data";

/** The students of one class, one page at a time. */
export default async function ClassStudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ page?: string | string[]; search?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const { classId } = await params;
  const sp = await searchParams;
  const user = await requireUser(cookie);
  if (!canViewRoster(user.role)) redirect(`/classes/${classId}`);

  const course = await loadCourse(classId, cookie);
  const search = searchTerm(sp.search);
  const { roster, failed } = await loadRoster(classId, cookie, pageOf(sp.page), search);
  // Another teacher's class: its students are not theirs to see.
  if (!roster && !failed) redirect(`/classes/${classId}`);

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>
      <PageHeader title="Students" description={course.name} />
      {roster ? (
        <div className="space-y-4">
          {(roster.count > 0 || search) && (
            <UrlSearchBox value={search} path={`/classes/${classId}/students`} label="Find a student" placeholder="Find a student by name or index number…" />
          )}
          <ClassRoster classId={classId} roster={roster} search={search} canRemove={user.role === "ADMIN" || user.role === "SUPER_ADMIN"} />
        </div>
      ) : (
        <EmptyNote alert>The student list could not be loaded. Reload the page to try again.</EmptyNote>
      )}
    </div>
  );
}
