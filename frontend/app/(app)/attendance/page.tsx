import Link from "next/link";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { ComingSoon } from "@/components/custom/ComingSoon";
import { PageHeader } from "@/components/custom/PageHeader";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-server";
import { pageOf } from "@/lib/roster";
import { guard401, requireUser } from "@/lib/session";
import type { ApiList, Course, Institute } from "@/lib/types";
import { StaffScanner } from "./_components/StaffScanner";
import { loadHistory, StudentAttendance } from "./_components/StudentAttendance";

export const metadata = { title: "Attendance · LMS" };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const cookie = (await cookies()).toString();
  const user = await requireUser(cookie);

  // A teacher does not scan at the door; their attendance work is the report.
  if (user.role === "TEACHER") redirect("/attendance/reports");

  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") {
    const [classes, institutes] = await Promise.all([
      guard401(api.get<ApiList<Course>>("/classes", { cookie }))
        .then((r) => r.data)
        .catch((error) => { unstable_rethrow(error); return [] as Course[]; }),
      guard401(api.get<ApiList<Institute>>("/institutes", { cookie }))
        .then((r) => r.data.filter((institute) => institute.isActive))
        .catch((error) => { unstable_rethrow(error); return [] as Institute[]; }),
    ]);
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader
          title="Attendance"
          description="Scan students in at the entrance."
          action={
            user.role === "SUPER_ADMIN" && (
              <Button asChild variant="outline" className="w-full pointer-coarse:min-h-11 sm:w-auto">
                <Link href="/attendance/reports">Attendance reports</Link>
              </Button>
            )
          }
        />
        <StaffScanner
          userId={user.id}
          homeInstituteId={user.homeInstituteId}
          timeZone={user.organization?.timezone ?? "Asia/Colombo"}
          classes={classes}
          institutes={institutes}
        />
      </div>
    );
  }

  if (user.role === "MARKER") {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Attendance" description="Review attendance." />
        <ComingSoon label="Attendance reporting is not available for markers" />
      </div>
    );
  }

  const history = await loadHistory(user.id, cookie, pageOf((await searchParams).page));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Attendance" description="Show your code at the entrance to check in." />
      <StudentAttendance barcode={user.barcode} indexNumber={user.indexNumber} history={history} />
    </div>
  );
}
