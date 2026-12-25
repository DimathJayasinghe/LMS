import Link from "next/link";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { Pager } from "@/components/custom/Pager";
import { PAGE_SIZE, reportHref, type ReportFilters } from "../_lib/report-data";
import { EarningsTable, type EarningsRow } from "./EarningsTable";

interface Props {
  title: string;
  /** Lower-case plural, e.g. "teachers". */
  noun: string;
  path: string;
  heading: string;
  caption: string;
  rows: EarningsRow[];
  page: number;
  filters: ReportFilters;
  scope: string;
}

/** A full earnings list: everyone with a payment in the month, twenty to a page. */
export function EarningsList({ title, noun, path, heading, caption, rows, page, filters, scope }: Props) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href={reportHref("/admin/reports", filters)}>Back to reports</BackLink>
      <PageHeader title={title} description={scope} />
      {rows.length === 0 ? (
        <EmptyNote>No {noun} had a payment in this month.</EmptyNote>
      ) : shown.length === 0 ? (
        <EmptyNote>
          This page has no {noun}. <Link href={reportHref(path, filters)} className="underline">Back to the first page</Link>.
        </EmptyNote>
      ) : (
        <div id="earnings" className="scroll-mt-20 rounded-2xl border border-border bg-card p-5">
          <p className="mb-3 text-sm text-muted-foreground">Only {noun} with a payment in this month, highest first.</p>
          <EarningsTable caption={caption} heading={heading} rows={shown} empty="" />
        </div>
      )}
      {pages > 1 && (
        <Pager label={`${title} pages`} page={page} pages={pages} count={`${rows.length} ${noun}`} href={(to) => reportHref(path, filters, to)} anchor="earnings" />
      )}
    </div>
  );
}
