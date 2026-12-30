import { guard401, requireUser } from "@/lib/session";
import { cookies } from "next/headers";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { Info } from "lucide-react";
import { LiveClassRoom } from "./_components/LiveClassRoom";
import { api } from "@/lib/api-server";
import { ApiError } from "@/lib/api";
import type { ApiSuccess, ClassSession } from "@/lib/types";
import { BackLink } from "@/components/custom/BackLink";

export default async function LiveClassPage({
  params,
}: {
  params: Promise<{ classId: string; sessionId: string }>;
}) {
  const cookie = (await cookies()).toString();
  const { classId, sessionId } = await params;

  await requireUser(cookie);

  let session: ClassSession;
  try {
    session = (
      await guard401(api.get<ApiSuccess<ClassSession>>(
        `/classes/${classId}/sessions/${sessionId}`,
        { cookie },
      ))
    ).data;
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }

  if (session.cancelledAt) {
    return (
      <div className="mx-auto max-w-5xl">
        <BackLink href={`/classes/${classId}`}>Back to class</BackLink>
        <h1 className="mb-4 text-xl font-bold tracking-tight text-foreground">{session.title ?? "Live class"}</h1>
        <p className="rounded-2xl border border-border bg-muted/30 px-4 py-3 text-sm text-foreground">This class was cancelled.</p>
      </div>
    );
  }

  // Nothing to join yet — send back to the class page, where the schedule/join
  // CTA lives, rather than duplicating that UI here.
  if (session.classType !== "ONLINE" || !session.liveScheduled) {
    redirect(`/classes/${classId}`);
  }

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href={`/classes/${classId}`}>Back to class</BackLink>

      <h1 className="mb-4 text-xl font-bold tracking-tight text-foreground">
        {session.title ?? "Live class"}
      </h1>

      <LiveClassRoom classId={classId} sessionId={sessionId} />

      <p className="mt-4 flex items-start gap-2 rounded-2xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        This meeting runs inside the LMS — you never leave the site. Screen recording of this
        page is against course terms; your name and a live timestamp are watermarked on screen.
      </p>
    </div>
  );
}
