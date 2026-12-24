import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export function UploadRecording({ classId }: { classId: string }) {
  return (
    <Button asChild size="sm" variant="outline">
      <Link href={`/classes/${classId}/videos/new`}>
        <Plus aria-hidden />
        Upload recording
      </Link>
    </Button>
  );
}
