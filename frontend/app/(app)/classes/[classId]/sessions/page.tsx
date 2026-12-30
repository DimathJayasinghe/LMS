import Link from "next/link";
import { cookies } from "next/headers";
import { Plus } from "lucide-react";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { Pager } from "@/components/custom/Pager";
import { Button } from "@/components/ui/button";
import { pageOf } from "@/lib/roster";
import { requireUser } from "@/lib/session";
import { cancelRole, splitSessions } from "@/lib/sessions";
import { SessionList } from "../_components/SessionList";
import { loadCourse, loadSessions } from "../_lib/class-data";

const PAGE_SIZE = 20;
const groupHeading = "mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground";

/** Every session of a class: the ones to come first, then the finished ones. */
export default async function ClassSessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const { classId } = await params;
  const sp = await searchParams;
  const user = await requireUser(cookie);
  const isStaff = user.role === "TEACHER" || user.role === "SUPER_ADMIN";

  const course = await loadCourse(classId, cookie);
  const sessions = await loadSessions(classId, cookie);
  const { upcoming, past } = splitSessions(sessions.data);
  const ordered = [...upcoming, ...past];
  const page = pageOf(sp.page);
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const shown = ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const path = `/classes/${classId}/sessions`;
  const groups = [
    { title: "Upcoming", rows: shown.filter((s) => upcoming.includes(s)) },
    { title: "Past", rows: shown.filter((s) => past.includes(s)) },
  ].filter((g) => g.rows.length > 0);

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>
      <PageHeader
        title="Sessions"
        description={course.name}
        action={
          isStaff && (
            <Button asChild size="sm">
              <Link href={`${path}/new`}>
                <Plus aria-hidden />
                New session
              </Link>
            </Button>
          )
        }
      />
      {sessions.gated ? (
        <EmptyNote>Enroll in this class to see its schedule and join sessions.</EmptyNote>
      ) : sessions.failed ? (
        <EmptyNote alert>The sessions could not be loaded. Reload the page to try again.</EmptyNote>
      ) : ordered.length === 0 ? (
        <EmptyNote>No sessions have been scheduled yet.</EmptyNote>
      ) : (
        <div id="session-list" className="scroll-mt-20 space-y-6">
          {groups.map((group) => (
            <section key={group.title}>
              <h2 className={groupHeading}>{group.title}</h2>
              <SessionList classId={classId} sessions={group.rows} isStaff={isStaff} cancelAs={cancelRole(user.role)} />
            </section>
          ))}
          {shown.length === 0 && (
            <EmptyNote>
              This page has no sessions. <Link href={path} className="underline">Back to the first page</Link>.
            </EmptyNote>
          )}
        </div>
      )}
      {pages > 1 && <Pager label="Session pages" page={page} pages={pages} count={`${ordered.length} sessions`} href={(to) => (to > 1 ? `${path}?page=${to}` : path)} anchor="session-list" />}
    </div>
  );
}
