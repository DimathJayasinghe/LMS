import { pageOf } from "@/lib/roster";
import { EarningsList } from "../_components/EarningsList";
import { classRows } from "../_components/EarningsTable";
import { loadReport, type ReportParams } from "../_lib/report-data";

export const metadata = { title: "Class earnings · LMS" };

export default async function ClassEarningsPage({ searchParams }: { searchParams: Promise<ReportParams> }) {
  const params = await searchParams;
  const { report, filters, scope } = await loadReport(params);

  return (
    <EarningsList
      title="Class earnings"
      noun="classes"
      path="/admin/reports/classes"
      heading="Class"
      caption="Classes by amount collected"
      rows={classRows(report.byCourse)}
      page={pageOf(params.page)}
      filters={filters}
      scope={scope}
    />
  );
}
