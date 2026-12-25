import { redirect } from "next/navigation";
import { pageOf } from "@/lib/roster";
import { EarningsList } from "../_components/EarningsList";
import { teacherRows } from "../_components/EarningsTable";
import { loadReport, type ReportParams } from "../_lib/report-data";

export const metadata = { title: "Teacher earnings · LMS" };

export default async function TeacherEarningsPage({ searchParams }: { searchParams: Promise<ReportParams> }) {
  const params = await searchParams;
  const { owner, report, filters, scope } = await loadReport(params);
  if (!owner) redirect("/admin/reports");

  return (
    <EarningsList
      title="Teacher earnings"
      noun="teachers"
      path="/admin/reports/teachers"
      heading="Teacher"
      caption="Teachers by amount collected"
      rows={teacherRows(report.byTeacher)}
      page={pageOf(params.page)}
      filters={filters}
      scope={scope}
    />
  );
}
