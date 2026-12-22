import 'dotenv/config';
import {
  assertFinishScriptAllowed,
  assertUploadFinished,
  buildFinishWebhook,
  parseFinishArgs,
  postFinishWebhook,
} from './dev-finish-video-lib';

/**
 * Finishes a locally uploaded recording, the way Bunny's webhook does in production:
 *   npm run dev:finish-video -- <local video id>          marks it READY (the upload must be complete)
 *   npm run dev:finish-video -- <local video id> --fail   marks it FAILED
 * In the compose stack: `docker compose exec backend node dist/scripts/dev-finish-video.js <id>`.
 * Set API_ORIGIN to post somewhere other than this container's own API.
 */
const run = async (): Promise<void> => {
  assertFinishScriptAllowed();
  const { videoId, outcome } = parseFinishArgs(process.argv.slice(2));
  if (outcome === 'ready') await assertUploadFinished(videoId);
  await postFinishWebhook(buildFinishWebhook(videoId, outcome), process.env.API_ORIGIN);
  console.log(`Posted the webhook: ${videoId} is now ${outcome === 'ready' ? 'READY' : 'FAILED'}.`);
};

run().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
