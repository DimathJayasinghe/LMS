"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  classId: string;
  sessionId: string;
  title: string;
  /** The session's date and time as the list shows it. */
  when: string;
  cancelled: boolean;
}

/** Cancels one session, or brings a cancelled one back. Both need a reason, which the audit log keeps. */
export function SessionCancelButton({ classId, sessionId, title, when, cancelled }: Props) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const verb = cancelled ? "Restore" : "Cancel";

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" variant="outline" className="pointer-coarse:min-h-11" aria-label={`${verb} ${title}, ${when}`}>
          {cancelled ? <RotateCcw aria-hidden /> : <Ban aria-hidden />}
          {verb}
        </Button>
      }
      title={`${verb} ${title} on ${when}?`}
      description={
        <>
          <p>
            {cancelled
              ? "Attendance can be marked again and any live class can be joined."
              : "It stays in the timetable marked as cancelled. No attendance can be marked and no live class can be joined."}
          </p>
          <label className="mt-3 block text-foreground">
            Reason
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={300}
              rows={2}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm"
            />
          </label>
        </>
      }
      confirmLabel={`${verb} class`}
      cancelLabel={cancelled ? "Keep cancelled" : "Keep class"}
      confirmDisabled={reason.trim() === ""}
      destructive={!cancelled}
      success={cancelled ? "Class restored." : "Class cancelled."}
      fallbackError={`Could not ${verb.toLowerCase()} the class. Try again.`}
      onConfirm={() =>
        api.post(`/classes/${classId}/sessions/${sessionId}/${verb.toLowerCase()}`, { reason: reason.trim() }, { headers: { "Idempotency-Key": crypto.randomUUID() } })
      }
      onDone={() => {
        setReason("");
        router.refresh();
      }}
    />
  );
}
