import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDuration } from "@/lib/video";
import type { VideoRecording } from "@/lib/types";

/** Recordings of a class. Only a finished one opens; staff also see the ones still processing or failed. */
export function RecordingList({ classId, videos }: { classId: string; videos: VideoRecording[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {videos.map((video) => {
        const duration = formatDuration(video.durationSeconds);
        const row = (
          <>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <PlayCircle className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{video.title}</span>
              {(video.classSession?.title || duration) && (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {video.classSession?.title}
                  {video.classSession?.title && duration ? " · " : ""}
                  {duration}
                </span>
              )}
            </span>
            {video.status === "UPLOADING" && (
              <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">Processing</Badge>
            )}
            {video.status === "FAILED" && (
              <Badge variant="outline" className="border-destructive/40 text-destructive">Failed</Badge>
            )}
          </>
        );
        return (
          <li key={video.id} className="bg-card">
            {video.status === "READY" ? (
              <Link href={`/classes/${classId}/videos/${video.id}`} className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/50">
                {row}
              </Link>
            ) : (
              <div className="flex items-center gap-3 p-4">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
