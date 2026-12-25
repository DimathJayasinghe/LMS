import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { PageHeader } from "@/components/custom/PageHeader";
import { api } from "@/lib/api-server";
import { dayInTimezone, summarizeCash } from "@/lib/cash";
import { guard401, requireUser } from "@/lib/session";
import type { ApiList, CashList, Institute } from "@/lib/types";
import { CollectPayment } from "../_components/CollectPayment";
import { TodaysCash } from "../_components/TodaysCash";

export const metadata = { title: "Collect payment · LMS" };

/** Taking a fee at the desk: the viewer's cash so far today, then the collect form. */
export default async function CollectPaymentPage() {
  const cookie = (await cookies()).toString();
  const viewer = await requireUser(cookie);
  if (viewer.role !== "SUPER_ADMIN" && viewer.role !== "ADMIN") redirect("/dashboard");
  const timezone = viewer.organization?.timezone ?? "Asia/Colombo";

  // Money can still be taken when either fails, but the page says which part is missing.
  const today = dayInTimezone(timezone);
  const [cash, institutes] = await Promise.all([
    guard401(api.get<CashList>(`/payments/cash?from=${today}&to=${today}&collectorId=${viewer.id}`, { cookie }))
      .catch((error) => { unstable_rethrow(error); return null; }),
    guard401(api.get<ApiList<Institute>>("/institutes", { cookie }))
      .then((r) => r.data)
      .catch((error) => { unstable_rethrow(error); return null; }),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="print:hidden">
        <BackLink href="/payments">All payments</BackLink>
        <PageHeader title="Collect payment" description="Find a student by name or index number, or scan their card." />
      </div>
      <div className="space-y-4">
        {!cash && <div className="print:hidden"><EmptyNote alert>Your cash total for today could not be loaded.</EmptyNote></div>}
        {cash?.tallyEnabled && <TodaysCash summary={summarizeCash(cash.data)} />}
        {!institutes && <div className="print:hidden"><EmptyNote alert>Branches could not be loaded. Reload to choose where this cash is counted.</EmptyNote></div>}
        <CollectPayment timezone={timezone} institutes={(institutes ?? []).map((i: Institute) => ({ id: i.id, name: i.name }))} />
      </div>
    </div>
  );
}
