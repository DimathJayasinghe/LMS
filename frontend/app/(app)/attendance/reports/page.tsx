import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { api } from "@/lib/api-server";
import { guard401, requireUser } from "@/lib/session";
import type { ApiList, Course } from "@/lib/types";
import { AttendanceReport } from "../_components/AttendanceReport";

export const metadata = { title: "Attendance reports · LMS" };

const one = (value: string | string[] | undefined): string => (typeof value === "string" ? value : "");

/** Who checked in to a session, and what Zoom saw that the list missed. */
export default async function AttendanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ class?: string | string[]; session?: string | string[] }>;
}) {
  const cookie = (await cookies()).toString();
  const viewer = await requireUser(cookie);
  if (viewer.role !== "SUPER_ADMIN" && viewer.role !== "TEACHER") redirect("/attendance");
  const sp = await searchParams;
  const teacher = viewer.role === "TEACHER";

  const classes = await guard401(api.get<ApiList<Course>>("/classes?includeInactive=true", { cookie }))
    .then((r) => (teacher ? r.data.filter((course) => course.teacherId === viewer.id) : r.data))
    .catch((error) => { unstable_rethrow(error); return null; });

  return (
    <div className="mx-auto max-w-5xl">
      {!teacher && <BackLink href="/attendance">Back to attendance</BackLink>}
      <PageHeader
        title="Attendance reports"
        description={teacher ? "Review your class sessions and recover attendance missed by Zoom." : "Review a class session and check Zoom differences before syncing them."}
      />
      {classes ? (
        <AttendanceReport classes={classes} initialClassId={one(sp.class)} initialSessionId={one(sp.session)} />
      ) : (
        <EmptyNote alert>Your classes could not be loaded. Reload the page to try again.</EmptyNote>
      )}
    </div>
  );
}
