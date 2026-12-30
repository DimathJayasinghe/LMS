import Link from "next/link";
import { Users } from "lucide-react";
import { NoMatches } from "@/components/custom/NoMatches";
import { PaymentStatusBadge } from "@/components/custom/PaymentStatusBadge";
import { Badge } from "@/components/ui/badge";
import type { RosterList } from "@/lib/types";
import { Pager } from "@/components/custom/Pager";
import { RemoveStudentButton } from "./RemoveStudentButton";

const enrolledOn = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Colombo" });

const pageHref = (classId: string, search: string, page: number): string => {
  const query = new URLSearchParams();
  if (search) query.set("search", search);
  if (page > 1) query.set("page", String(page));
  return `/classes/${classId}/students${query.size ? `?${query}` : ""}`;
};

const heading = "px-4 py-3 font-medium";
/** Below the table width each row is a card (placed on a grid); at that width the same elements are table cells. */
const cell = "@lg:table-cell @lg:px-4 @lg:py-3 @lg:align-middle";
/** Words a card needs because it has no column headings. */
const cardLabel = "@lg:hidden";

/** The students of one class for its teacher and the front desk: who, how they joined, this month's fee, recent attendance. */
export function ClassRoster({ classId, roster, search = "", canRemove = false }: { classId: string; roster: RosterList; search?: string; canRemove?: boolean }) {
  const { data, count, page, pageSize } = roster;
  const showFee = data.some((row) => row.feeState !== undefined);
  const sessions = data[0]?.attendedLastN.sessions ?? 0;
  const pages = Math.max(1, Math.ceil(count / pageSize));

  return (
    <section aria-labelledby="class-roster-heading">
      <h2 id="class-roster-heading" className="mb-3 flex scroll-mt-20 items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        <Users className="size-4" aria-hidden />
        {search ? `${count} found` : `${count} student${count === 1 ? "" : "s"}`}
      </h2>
      <p role="status" className="sr-only">{search ? `${count} student${count === 1 ? "" : "s"} found` : ""}</p>

      {search && count === 0 ? (
        <NoMatches message={`No students match “${search}”.`} label="Clear search" href={pageHref(classId, "", 1)} />
      ) : data.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-sm text-muted-foreground">
          {count === 0 ? (
            "No students are enrolled in this class yet."
          ) : (
            <>This page has no students. <Link href={pageHref(classId, search, 1)} scroll={false} className="underline">Back to the first page</Link>.</>
          )}
        </div>
      ) : (
        <div className="@container">
          <div className="relative overflow-hidden rounded-2xl border border-border @lg:overflow-x-auto">
            <table role="table" className="block w-full text-sm @lg:table">
              <thead role="rowgroup" className="hidden bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground @lg:table-header-group">
                <tr role="row">
                  <th role="columnheader" className={heading}>Student</th>
                  <th role="columnheader" className={heading}>Joined as</th>
                  <th role="columnheader" className={heading}>Enrolled</th>
                  {showFee && <th role="columnheader" className={heading}>This month</th>}
                  <th role="columnheader" className={heading}>{sessions > 0 ? `Last ${sessions} sessions` : "Attendance"}</th>
                  {canRemove && <th role="columnheader" className={heading}><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody role="rowgroup" className="block divide-y divide-border @lg:table-row-group">
                {data.map((row) => (
                  <tr key={row.studentId} role="row" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 bg-card p-4 @lg:table-row @lg:p-0">
                    <td role="cell" className={`col-start-1 row-start-1 min-w-0 break-words ${cell}`}>
                      <p className="font-medium text-foreground">{row.name}</p>
                      <p className="text-xs text-muted-foreground">#{row.indexNumber}</p>
                    </td>
                    <td role="cell" className={`col-start-1 row-start-2 text-muted-foreground ${cell}`}>
                      <span className={cardLabel}>Joined as: </span>
                      {row.classType === "ONLINE" ? "Online" : "In hall"}
                    </td>
                    <td role="cell" className={`col-start-2 row-start-2 justify-self-end text-muted-foreground ${cell}`}>
                      <span className={cardLabel}>Enrolled </span>
                      {enrolledOn(row.enrolledAt)}
                    </td>
                    {showFee && (
                      <td role="cell" className={`col-start-2 row-start-1 justify-self-end ${cell}`}>
                        {row.feeState === "PAID" ? (
                          <PaymentStatusBadge status="SUCCESS" />
                        ) : (
                          <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">Not paid</Badge>
                        )}
                      </td>
                    )}
                    <td role="cell" className={`${canRemove ? "col-start-1 self-center" : "col-span-2"} row-start-3 tabular-nums text-foreground ${cell}`}>
                      {row.attendedLastN.sessions === 0 ? (
                        <span className="text-muted-foreground">No sessions yet</span>
                      ) : (
                        <>
                          <span className={`text-muted-foreground ${cardLabel}`}>Last {row.attendedLastN.sessions} sessions: </span>
                          {`${row.attendedLastN.attended} of ${row.attendedLastN.sessions}`}
                        </>
                      )}
                    </td>
                    {canRemove && (
                      <td role="cell" className={`col-start-2 row-start-3 -my-2 -mr-3 self-center justify-self-end @lg:m-0 @lg:text-right ${cell}`}>
                        <RemoveStudentButton enrollmentId={row.enrollmentId} name={row.name} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pages > 1 && (
        <Pager label="Roster pages" page={page} pages={pages} href={(to) => pageHref(classId, search, to)} anchor="class-roster-heading" />
      )}
    </section>
  );
}
