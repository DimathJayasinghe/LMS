import { PlayCircle } from "lucide-react";
import { EmptyNote } from "@/components/custom/EmptyNote";
import { ViewAll } from "@/components/custom/ViewAll";
import type { VideoRecording } from "@/lib/types";
import type { Listed } from "../_lib/class-data";
import { RecordingList } from "./RecordingList";
import { SectionHeading } from "./SectionHeading";
import { UploadRecording } from "./UploadRecording";

interface Props {
  classId: string;
  /** Null for the roles that can never open recordings. */
  recordings: Listed<VideoRecording> | null;
  canUpload: boolean;
}

/** The latest few recordings of a class, with the way to all of them. Hidden from someone not enrolled. */
export function RecordingsPreview({ classId, recordings, canUpload }: Props) {
  if (recordings?.gated) return null;
  return (
    <section>
      <SectionHeading icon={PlayCircle} title="Recordings" action={recordings && canUpload && <UploadRecording classId={classId} />} />
      {!recordings ? (
        <EmptyNote>Recordings are available to students and the class teacher.</EmptyNote>
      ) : recordings.failed ? (
        <EmptyNote alert>The recordings could not be loaded. Reload the page to try again.</EmptyNote>
      ) : recordings.data.length === 0 ? (
        <EmptyNote>No recordings have been published yet.</EmptyNote>
      ) : (
        <>
          <RecordingList classId={classId} videos={recordings.data} />
          {recordings.count > recordings.data.length && <ViewAll href={`/classes/${classId}/videos`}>View all recordings ({recordings.count})</ViewAll>}
        </>
      )}
    </section>
  );
}
