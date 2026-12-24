import { guard401, requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { PageHeader } from "@/components/custom/PageHeader";
import { AuditFilters } from "./_components/AuditFilters";
import { AuditLogTable } from "./_components/AuditLogTable";
import { api } from "@/lib/api-server";
import { searchTerm } from "@/lib/search";
import type { ApiList, AuditLogEntry } from "@/lib/types";
import { Pager } from "@/components/custom/Pager";

export const metadata = { title: "Audit Log · LMS" };

const PAGE_SIZE = 20;

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string; from?: string; to?: string; search?: string | string[]; page?: string }>;
}) {
  const cookie = (await cookies()).toString();
  const sp = await searchParams;

  const viewer = await requireUser(cookie);
  // Audit logs contain IPs, user-agents, and every privileged mutation's
  // before/after state — super-admin only (see the 2026-07-10 role-guard fix,
  // the route used to be gated to front-desk ADMIN by mistake).
  if (viewer.role !== "SUPER_ADMIN") redirect("/dashboard");

  const page = Math.max(1, Number(sp.page) || 1);
  const term = searchTerm(sp.search);

  const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (sp.action) query.set("action", sp.action);
  if (sp.from) query.set("from", sp.from);
  if (sp.to) query.set("to", sp.to);
  if (term) query.set("search", term);

  const res = await guard401(api
    .get<ApiList<AuditLogEntry>>(`/audit-logs?${query.toString()}`, { cookie }))
    .catch((error) => { unstable_rethrow(error); return ({ data: [] as AuditLogEntry[], count: 0 }) as ApiList<AuditLogEntry>; });

  const total = res.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageHref = (p: number): string => {
    const q = new URLSearchParams();
    if (sp.action) q.set("action", sp.action);
    if (sp.from) q.set("from", sp.from);
    if (sp.to) q.set("to", sp.to);
    if (term) q.set("search", term);
    if (p > 1) q.set("page", String(p));
    const qs = q.toString();
    return qs ? `/admin/audit?${qs}` : "/admin/audit";
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Audit log"
        description="Every privileged mutation — who did what, when, and from where."
      />

      <AuditFilters action={sp.action ?? ""} from={sp.from ?? ""} to={sp.to ?? ""} search={term} />

      <div id="audit-list" className="scroll-mt-20">
        <AuditLogTable entries={res.data} />
      </div>

      {total > 0 && (
        <Pager label="Audit pages" page={page} pages={totalPages} count={`${total} event${total === 1 ? "" : "s"}`} href={pageHref} anchor="audit-list" />
      )}
    </div>
  );
}
