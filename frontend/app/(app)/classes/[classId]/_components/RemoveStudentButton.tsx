"use client";

import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/custom/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

/** Ends one student's enrollment in the class. The owner and the front desk only; the server checks the role. */
export function RemoveStudentButton({ enrollmentId, name }: { enrollmentId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="ghost" size="sm" className="text-destructive pointer-coarse:min-h-11" aria-label={`Remove ${name}`}>
          Remove
        </Button>
      }
      title={`Remove ${name} from this class?`}
      description="They lose access to this class straight away. Payments and attendance are kept, and you can enroll them again."
      confirmLabel="Remove student"
      onConfirm={() => api.del(`/enrollments/${enrollmentId}`)}
      onDone={() => router.refresh()}
      success={`${name} removed from the class.`}
      fallbackError="Could not remove the student. Try again."
    />
  );
}
