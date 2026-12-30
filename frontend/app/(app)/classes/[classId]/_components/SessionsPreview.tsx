import Link from "next/link";
import { CalendarDays, Lock, Plus } from "lucide-react";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { ViewAll } from "@/components/custom/ViewAll";
import { Button } from "@/components/ui/button";
import { splitSessions, type CancelAs } from "@/lib/sessions";
import type { ClassSession } from "@/lib/types";
import type { Listed } from "../_lib/class-data";
import { SectionHeading } from "./SectionHeading";
import { SessionList } from "./SessionList";

const PREVIEW = 5;

/** The next few sessions of a class (the latest ones once none are left), with the way to all of them. */
export function SessionsPreview({ classId, sessions, isStaff, cancelAs }: { classId: string; sessions: Listed<ClassSession>; isStaff: boolean; cancelAs?: CancelAs }) {
  const { upcoming, past } = splitSessions(sessions.data.filter((s) => !s.deletedAt));
  const shown = (upcoming.length ? upcoming : past).slice(0, PREVIEW);

  return (
    <section>
      <SectionHeading
        icon={CalendarDays}
        title={upcoming.length ? "Upcoming sessions" : past.length ? "Recent sessions" : "Sessions"}
        action={
          isStaff && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/classes/${classId}/sessions/new`}>
                <Plus aria-hidden />
                New session
              </Link>
            </Button>
          )
        }
      />
      {sessions.gated ? (
        <EmptyNote>
          <span className="flex items-center gap-3">
            <Lock className="size-4 shrink-0" aria-hidden />
            Enroll in this class to see its schedule and join sessions.
          </span>
        </EmptyNote>
      ) : sessions.failed ? (
        <EmptyNote alert>The sessions could not be loaded. Reload the page to try again.</EmptyNote>
      ) : (
        <>
          {shown.length ? <SessionList classId={classId} sessions={shown} isStaff={isStaff} cancelAs={cancelAs} /> : <EmptyNote>No sessions have been scheduled yet.</EmptyNote>}
          {sessions.data.length > shown.length && <ViewAll href={`/classes/${classId}/sessions`}>View all sessions ({sessions.data.length})</ViewAll>}
        </>
      )}
    </section>
  );
}
