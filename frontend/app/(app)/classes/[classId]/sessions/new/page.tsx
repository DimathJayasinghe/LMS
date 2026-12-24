import { requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/custom/PageHeader";
import { SessionForm } from "./_components/SessionForm";
import { BackLink } from "@/components/custom/BackLink";

export const metadata = { title: "New session · LMS" };

export default async function NewSessionPage({
  params,
}: {
  params: Promise<{ classId: string }>;
}) {
  const cookie = (await cookies()).toString();
  const { classId } = await params;

  const user = await requireUser(cookie);
  if (user.role !== "TEACHER" && user.role !== "SUPER_ADMIN") redirect(`/classes/${classId}`);

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>

      <PageHeader title="New session" description="Schedule a class occurrence." />
      <SessionForm classId={classId} />
    </div>
  );
}
