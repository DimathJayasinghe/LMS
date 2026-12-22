import { env } from '../config/env';
import { getLocalUpload } from '../utils/local-video-store';
import { isLocalVideoId, signLocalWebhookBody } from '../utils/local-video-token';

/** Bunny `Status` codes this driver posts: 3 Finished, 5 Failed (see resolveBunnyWebhookStatus). */
const STATUS = { ready: 3, failed: 5 } as const;
export type FinishOutcome = keyof typeof STATUS;

const USAGE = 'Usage: npm run dev:finish-video -- <local video id> [--fail]';

export const parseFinishArgs = (args: string[]): { videoId: string; outcome: FinishOutcome } => {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const ids = args.filter((arg) => !arg.startsWith('--'));
  if (flags.some((flag) => flag !== '--fail')) throw new Error(`Unknown option. ${USAGE}`);
  const [videoId] = ids;
  if (ids.length !== 1 || videoId === undefined || !isLocalVideoId(videoId)) {
    throw new Error(`Give exactly one local video id (it starts with "local-"). ${USAGE}`);
  }
  return { videoId, outcome: flags.includes('--fail') ? 'failed' : 'ready' };
};

export const assertFinishScriptAllowed = (): void => {
  if (env.NODE_ENV === 'production') throw new Error('Refused: this script is for development and never runs in production.');
  if (env.VIDEO_DRIVER !== 'local') throw new Error('This script needs VIDEO_DRIVER=local; the video driver is Bunny.');
};

/** The real provider only reports "finished" after the bytes arrived, so the stand-in checks the same thing. */
export const assertUploadFinished = async (videoId: string): Promise<void> => {
  const upload = await getLocalUpload(videoId);
  if (!upload) throw new Error(`No upload exists for ${videoId}. Start it from the class page first.`);
  if (!upload.complete) {
    throw new Error(`The upload is not finished (${upload.offset} of ${upload.length} bytes). Let it finish or resume it, then run this again.`);
  }
};

export const buildFinishWebhook = (videoId: string, outcome: FinishOutcome): { rawBody: string; signature: string } => {
  const rawBody = JSON.stringify({ VideoLibraryId: 0, VideoGuid: videoId, Status: STATUS[outcome] });
  return { rawBody, signature: signLocalWebhookBody(rawBody) };
};

/** Posts to the same public webhook route Bunny uses; the API checks the signature like it does for Bunny. */
export const postFinishWebhook = async (
  webhook: { rawBody: string; signature: string },
  origin: string = `http://localhost:${env.PORT}`,
): Promise<void> => {
  const res = await fetch(`${origin}/api/videos/bunny-webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-BunnyStream-Signature': webhook.signature },
    body: webhook.rawBody,
  });
  if (!res.ok) throw new Error(`The API refused the webhook (HTTP ${res.status}).`);
};
