import { guard401, requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { PageHeader } from "@/components/custom/PageHeader";
import { ExamForm } from "./_components/ExamForm";
import { api } from "@/lib/api-server";
import type { ApiList, Course } from "@/lib/types";
import { BackLink } from "@/components/custom/BackLink";

export const metadata = { title: "New exam · LMS" };

export default async function NewExamPage() {
  const cookie = (await cookies()).toString();

  const user = await requireUser(cookie);
  if (user.role !== "TEACHER" && user.role !== "SUPER_ADMIN") redirect("/exams");

  const courses = await guard401(api
    .get<ApiList<Course>>("/classes", { cookie }))
    .then((r) => r.data)
    .catch((error) => { unstable_rethrow(error); return [] as Course[]; });

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/exams">All exams</BackLink>

      <PageHeader title="New exam" description="Set the window, marks, and questions." />

      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
          You need a course before creating an exam.
        </div>
      ) : (
        <ExamForm courses={courses} />
      )}
    </div>
  );
}
