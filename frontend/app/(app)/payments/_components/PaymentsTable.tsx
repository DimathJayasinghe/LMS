import { PaymentStatusBadge } from "@/components/custom/PaymentStatusBadge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import type { Payment } from "@/lib/types";

export type PaymentPanel = "override" | "ledger";

interface Props {
  payments: Payment[];
  canOverride: boolean;
  /** `trigger` is the pressed button, so focus can return to it when the panel closes. */
  onOpen: (panel: PaymentPanel, payment: Payment, trigger: HTMLElement) => void;
}

const heading = "px-4 py-3 font-medium";
/** Below the table width each row is a card (placed on a grid); at that width the same elements are table cells. */
const cell = "@3xl:table-cell @3xl:px-4 @3xl:py-3 @3xl:align-middle";

export function PaymentsTable({ payments, canOverride, onOpen }: Props) {
  return (
    <div className="@container">
      <div className="relative overflow-hidden rounded-2xl border border-border @3xl:overflow-x-auto">
        <table role="table" className="block w-full text-sm @3xl:table">
          <thead role="rowgroup" className="hidden bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground @3xl:table-header-group">
            <tr role="row">
              <th role="columnheader" className={heading}>Student</th>
              <th role="columnheader" className={heading}>Course</th>
              <th role="columnheader" className={heading}>Month</th>
              <th role="columnheader" className={heading}>Amount</th>
              <th role="columnheader" className={heading}>Status</th>
              {canOverride && <th role="columnheader" className={heading}>Action</th>}
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-border @3xl:table-row-group">
            {payments.map((p) => (
              <tr key={p.id} role="row" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 bg-card p-4 @3xl:table-row @3xl:p-0">
                <td role="cell" className={`col-start-1 row-start-1 min-w-0 break-words ${cell}`}>
                  <p className="font-medium text-foreground">{p.enrollment.user.name}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">#{p.enrollment.user.indexNumber}</p>
                </td>
                <td role="cell" className={`col-span-2 row-start-3 text-foreground ${cell}`}>
                  {p.enrollment.course.name}
                  <span className="text-muted-foreground"> · {p.enrollment.course.year}</span>
                </td>
                {/* A card does not repeat the month: the list is always one month and the filter above names it. */}
                <td role="cell" className={`hidden tabular-nums text-muted-foreground ${cell}`}>{p.paymentMonth}</td>
                <td role="cell" className={`col-span-2 row-start-2 text-base font-semibold tabular-nums @3xl:text-sm @3xl:font-normal ${cell}`}>
                  {formatCurrency(p.amount)}
                  {Number(p.refundedAmount) > 0 && (
                    <p className="text-xs font-normal text-sky-600">−{formatCurrency(p.refundedAmount)} refunded</p>
                  )}
                </td>
                <td role="cell" className={`col-start-2 row-start-1 justify-self-end ${cell}`}>
                  <PaymentStatusBadge status={p.status} />
                </td>
                {canOverride && (
                  <td role="cell" className={`col-span-2 row-start-4 pt-2 ${cell}`}>
                    <div className="flex flex-wrap gap-2 *:flex-1 @3xl:*:flex-none">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Override ${p.enrollment.user.name}'s payment`}
                        onClick={(e) => onOpen("override", p, e.currentTarget)}
                      >
                        Override
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Refund or view ledger for ${p.enrollment.user.name}`}
                        onClick={(e) => onOpen("ledger", p, e.currentTarget)}
                      >
                        Refund / ledger
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
