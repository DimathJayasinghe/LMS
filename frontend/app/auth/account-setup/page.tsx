import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AccountSetupForm } from "./_components/AccountSetupForm";
import { api } from "@/lib/api-server";
import { guard401, requireUser } from "@/lib/session";
import type { ApiList, Institute, StudentBarcode } from "@/lib/types";

export default async function AccountSetupPage() {
  const cookie = (await cookies()).toString();

  const user = await requireUser(cookie);

  // Profile completion is a student-only step — everyone else has nothing to do here.
  if (user.role !== "STUDENT") {
    redirect("/dashboard");
  }

  const [institutes, barcodes] = await Promise.all([
    guard401(api.get<ApiList<Institute>>("/institutes", { cookie })).then((r) => r.data),
    guard401(api.get<ApiList<StudentBarcode>>("/users/me/institute-barcodes", { cookie })).then((r) => r.data),
  ]);

  return (
    <div className="mx-auto min-h-screen max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Complete your profile</h1>
      <p className="mt-2 mb-8 text-muted-foreground">
        Classes, recordings and exams open once we can reach you or your guardian.
      </p>

      <AccountSetupForm
        institutes={institutes}
        initialBarcodes={barcodes}
        initialSetupCompleted={Boolean(user.setupCompleted)}
        initialPhone={user.phone ?? ""}
      />
    </div>
  );
}
