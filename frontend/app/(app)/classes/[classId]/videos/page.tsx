import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { Pager } from "@/components/custom/Pager";
import { pageOf } from "@/lib/roster";
import { requireUser } from "@/lib/session";
import { RecordingList } from "../_components/RecordingList";
import { UploadRecording } from "../_components/UploadRecording";
import { loadCourse, loadRecordings, loadSessions } from "../_lib/class-data";

const PAGE_SIZE = 20;

/** Every recording of a class, newest first. */
export default async function ClassRecordingsPage({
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
  // The front desk and markers never open recordings (the API refuses them).
  if (user.role === "ADMIN" || user.role === "MARKER") redirect(`/classes/${classId}`);
  const isStaff = user.role === "TEACHER" || user.role === "SUPER_ADMIN";

  const course = await loadCourse(classId, cookie);
  const page = pageOf(sp.page);
  const [recordings, sessions] = await Promise.all([
    loadRecordings(classId, cookie, page, PAGE_SIZE),
    isStaff ? loadSessions(classId, cookie) : null,
  ]);
  const pages = Math.max(1, Math.ceil(recordings.count / PAGE_SIZE));
  const path = `/classes/${classId}/videos`;

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>
      <PageHeader title="Recordings" description={course.name} action={sessions && sessions.data.length > 0 && <UploadRecording classId={classId} />} />
      {recordings.gated ? (
        <EmptyNote>Enroll in this class to watch its recordings.</EmptyNote>
      ) : recordings.failed ? (
        <EmptyNote alert>The recordings could not be loaded. Reload the page to try again.</EmptyNote>
      ) : (
        <div id="recording-list" className="scroll-mt-20">
          {recordings.data.length > 0 ? (
            <RecordingList classId={classId} videos={recordings.data} />
          ) : recordings.count === 0 ? (
            <EmptyNote>No recordings have been published yet.</EmptyNote>
          ) : (
            <EmptyNote>
              This page has no recordings. <Link href={path} className="underline">Back to the first page</Link>.
            </EmptyNote>
          )}
        </div>
      )}
      {pages > 1 && <Pager label="Recording pages" page={page} pages={pages} count={`${recordings.count} recordings`} href={(to) => (to > 1 ? `${path}?page=${to}` : path)} anchor="recording-list" />}
    </div>
  );
}
