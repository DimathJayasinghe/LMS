import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BackLink } from "@/components/custom/BackLink";
import { PageHeader } from "@/components/custom/PageHeader";
import { requireUser } from "@/lib/session";
import { BulkUpload } from "../_components/BulkUpload";

export const metadata = { title: "Bulk upload · LMS" };

/** Owner only: record fees paid outside the system from a spreadsheet. */
export default async function BulkUploadPage() {
  const viewer = await requireUser((await cookies()).toString());
  if (viewer.role !== "SUPER_ADMIN") redirect("/payments");

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/payments">All payments</BackLink>
      <PageHeader title="Bulk upload" description="Record fees paid outside the system from a spreadsheet." />
      <BulkUpload />
    </div>
  );
}
