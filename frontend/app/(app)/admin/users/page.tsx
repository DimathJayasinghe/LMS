import { guard401, requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/custom/PageHeader";
import { UserFilters } from "./_components/UserFilters";
import { GenerateMissingCodesDialog } from "./_components/GenerateMissingCodesDialog";
import { UsersTable } from "./_components/UsersTable";
import { CreateStaffDialog } from "./_components/CreateStaffDialog";
import { RegisterStudentDialog } from "./_components/RegisterStudentDialog";
import { OrphanedClassesCard } from "./_components/OrphanedClassesCard";
import { api } from "@/lib/api-server";
import type { AcademicStaff, ApiList, OrphanedClassGroup, Role, UserListRow } from "@/lib/types";
import { searchTerm } from "@/lib/search";

export const metadata = { title: "Users · LMS" };

const PAGE_SIZE = 20;
const ROLES: Role[] = ["SUPER_ADMIN", "TEACHER", "ADMIN", "MARKER", "STUDENT"];

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string | string[]; role?: string; status?: string; missingDetails?: string; page?: string }>;
}) {
  const cookie = (await cookies()).toString();
  const sp = await searchParams;
  const term = searchTerm(sp.search);

  const viewer = await requireUser(cookie);
  if (viewer.role !== "SUPER_ADMIN" && viewer.role !== "ADMIN") redirect("/dashboard");

  const page = Math.max(1, Number(sp.page) || 1);
  const role = ROLES.includes(sp.role as Role) ? (sp.role as Role) : undefined;
  const status = ["active", "inactive", "all"].includes(sp.status ?? "")
    ? (sp.status as string)
    : "active";

  const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), status });
  if (term) query.set("search", term);
  if (role) query.set("role", role);
  const missingDetails = sp.missingDetails === "true";
  if (missingDetails) query.set("missingDetails", "true");

  const res = await guard401(api
    .get<ApiList<UserListRow>>(`/users?${query.toString()}`, { cookie }))
    .catch((error) => { unstable_rethrow(error); return ({ data: [] as UserListRow[], count: 0 }) as ApiList<UserListRow>; });

  // The owner also sees classes left without a teacher, with the working teachers who could take them.
  const [orphaned, teachers] = viewer.role === "SUPER_ADMIN"
    ? await Promise.all([
        guard401(api.get<ApiList<OrphanedClassGroup>>("/users/orphaned-classes", { cookie })).then((r) => r.data),
        guard401(api.get<ApiList<AcademicStaff>>("/users/academic-staff?role=TEACHER", { cookie })).then((r) => r.data),
      ]).catch((error) => { unstable_rethrow(error); return [[], []] as [OrphanedClassGroup[], AcademicStaff[]]; })
    : [[] as OrphanedClassGroup[], [] as AcademicStaff[]];

  const total = res.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Preserve current filters when moving pages.
  const pageHref = (p: number): string => {
    const q = new URLSearchParams();
    if (term) q.set("search", term);
    if (role) q.set("role", role);
    if (status !== "active") q.set("status", status);
    if (missingDetails) q.set("missingDetails", "true");
    if (p > 1) q.set("page", String(p));
    const qs = q.toString();
    return qs ? `/admin/users?${qs}` : "/admin/users";
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Users"
        description="Manage accounts, roles, and entrance codes."
        action={
          <div className="flex flex-wrap gap-2">
            <RegisterStudentDialog />
            {viewer.role === "SUPER_ADMIN" && (
              // Last on a phone, so the two everyday actions share the first row.
              <div className="max-sm:order-last">
                <GenerateMissingCodesDialog />
              </div>
            )}
            {viewer.role === "SUPER_ADMIN" && <CreateStaffDialog />}
          </div>
        }
      />

      <OrphanedClassesCard groups={orphaned} teachers={teachers} />

      <UserFilters search={term} role={role ?? "all"} status={status} missingDetails={missingDetails} roles={ROLES} viewerRole={viewer.role} />

      <UsersTable users={res.data} viewerId={viewer.id} viewerRole={viewer.role} />

      {total > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} user{total === 1 ? "" : "s"} · page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link
                href={pageHref(page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 transition-colors pointer-coarse:min-h-11 hover:bg-muted"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Prev
              </Link>
            )}
            {page < totalPages && (
              <Link
                href={pageHref(page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 transition-colors pointer-coarse:min-h-11 hover:bg-muted"
              >
                Next
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
