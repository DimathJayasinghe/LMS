"use client";

import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { ConfirmDialog } from "@/components/custom/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ApiSuccess, PublishResult } from "@/lib/types";

interface Props {
  examId: string;
  disabled?: boolean;
  disabledHint?: string;
}

/** Publishes exam results: students see their marks. Irreversible, so it asks first. */
export function PublishResultsButton({ examId, disabled, disabledHint }: Props) {
  const router = useRouter();

  const publish = () => api.post<ApiSuccess<PublishResult>>(
    `/submissions/exam/${examId}/publish`,
    undefined,
    { headers: { "Idempotency-Key": crypto.randomUUID() } },
  );

  if (disabled) {
    return (
      <span className="text-xs text-muted-foreground" title={disabledHint}>
        {disabledHint ?? "Publishing unavailable"}
      </span>
    );
  }

  return (
    <ConfirmDialog
      trigger={
        <Button size="sm">
          <Send aria-hidden />
          Publish results
        </Button>
      }
      title="Publish results to students?"
      description="Students see their marks as soon as you publish. This cannot be undone."
      confirmLabel="Publish results"
      destructive={false}
      onConfirm={publish}
      onDone={() => router.refresh()}
      fallbackError="Could not publish. Try again."
      success="Results published."
    />
  );
}
