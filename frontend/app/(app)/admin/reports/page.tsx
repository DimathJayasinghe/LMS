import { PageHeader } from "@/components/custom/PageHeader";
import { ViewAll } from "@/components/custom/ViewAll";
import { formatLkr, monthLabel } from "@/lib/reports";
import { CourseBreakdownChart, MethodDonut, RevenueTrendChart } from "./_components/ReportCharts";
import { ReportCard, StatTile } from "./_components/ReportCards";
import { classRows, EarningsTable, methodRows, teacherRows } from "./_components/EarningsTable";
import { ReportFilters } from "./_components/ReportFilters";
import { loadReport, reportHref, SUMMARY_ROWS, type ReportParams } from "./_lib/report-data";

export const metadata = { title: "Financial reports · LMS" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<ReportParams> }) {
  const { owner, teachers, visibleCourses, filters, report } = await loadReport(await searchParams);
  const thisMonth = report.trend.at(-1);
  const paidCount = thisMonth?.paidCount ?? 0;
  const topClasses = report.byCourse.slice(0, SUMMARY_ROWS);
  const allClasses = report.byCourse.length > SUMMARY_ROWS && (
    <ViewAll href={reportHref("/admin/reports/classes", filters)}>View all classes ({report.byCourse.length})</ViewAll>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Financial reports"
        description={owner
          ? "Revenue trends by teacher, class, and payment method, with outstanding fee totals."
          : "Aggregate income and outstanding fees for your classes. Student payment details remain private."}
      />

      <p className="mb-6 text-sm text-muted-foreground">
        Showing <span className="font-medium text-foreground">{monthLabel(report.month)}</span>
      </p>

      <ReportFilters filters={filters} month={report.month} owner={owner} teachers={teachers} courses={visibleCourses} />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Collected in selected month" value={formatLkr(thisMonth?.collected ?? "0")} hint={`${paidCount} payment${paidCount === 1 ? "" : "s"}`} />
        <StatTile
          label="Outstanding in selected month"
          value={formatLkr(report.outstanding.expected)}
          hint={`${report.outstanding.count} enrolment${report.outstanding.count === 1 ? "" : "s"} unpaid`}
        />
        <StatTile label="Classes earning" value={String(report.byCourse.length)} hint="with at least one payment" />
      </div>

      {owner && (
        <ReportCard title="By teacher" description="Collected totals for the selected month and filters, highest first." className="mb-4">
          <EarningsTable caption="Teachers by amount collected" heading="Teacher" rows={teacherRows(report.byTeacher.slice(0, SUMMARY_ROWS))} empty="No teacher revenue this month." />
          {report.byTeacher.length > SUMMARY_ROWS && (
            <ViewAll href={reportHref("/admin/reports/teachers", filters)}>View all teachers ({report.byTeacher.length})</ViewAll>
          )}
        </ReportCard>
      )}

      <div className="space-y-4">
        <ReportCard title="Revenue trend" description="Successful collections per month, last 12 months.">
          <RevenueTrendChart trend={report.trend} />
        </ReportCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ReportCard title="By class" description={allClasses ? `The ${SUMMARY_ROWS} classes that collected most this month.` : "Collected this month, per class."}>
            <CourseBreakdownChart byCourse={topClasses} />
            {allClasses}
          </ReportCard>
          <ReportCard title="By payment method" description="How this month's fees were paid.">
            <MethodDonut byMethod={report.byMethod} />
          </ReportCard>
        </div>
      </div>

      {/* Accessible, print- and CVD-safe fallback for every chart above. */}
      <details className="mt-6 rounded-2xl border border-border bg-card p-5">
        <summary className="cursor-pointer text-sm font-medium text-foreground pointer-coarse:py-2">View as table</summary>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">By payment method</h3>
            <EarningsTable caption="Payment methods by amount collected" heading="Method" rows={methodRows(report.byMethod)} empty="No payments this month." />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">By class</h3>
            <EarningsTable caption="Classes by amount collected" heading="Class" rows={classRows(topClasses)} empty="No class revenue this month." />
            {allClasses}
          </div>
        </div>
      </details>
    </div>
  );
}
