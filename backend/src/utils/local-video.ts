import { env } from '@/config/env';
import { AppError } from '@/utils/app-error';
import { BUNNY_TOKEN_TTL_SECONDS, BUNNY_UPLOAD_AUTH_TTL_SECONDS } from '@/utils/constants';
import { isLocalVideoId, signLocalVideo } from '@/utils/local-video-token';
import type { BunnySignedEmbed, BunnyTusUpload } from '@/utils/bunny';

/**
 * The local stand-in for Bunny Stream (`VIDEO_DRIVER=local`, development only, refused in production).
 * `bunny.ts` hands off to these functions, so `video.service.ts` and its tests do not change. Same contract:
 * create a video, authorize a TUS upload, confirm by webhook, play through a signed embed. There is no DRM.
 */
export const LOCAL_TUS_ENDPOINT = '/api/dev/video-tus';
export const LOCAL_EMBED_PATH = '/api/dev/video/embed';
export const LOCAL_FILE_PATH = '/api/dev/video/file';

export const isLocalVideoDriver = (): boolean => env.VIDEO_DRIVER === 'local';

/** The development routes exist only for the local driver and never in production (a second guard behind the boot check in env.ts). */
export const localVideoRoutesEnabled = (): boolean => isLocalVideoDriver() && env.NODE_ENV !== 'production';

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const assertLocalVideo = (videoId: string): void => {
  if (!isLocalVideoId(videoId)) {
    throw new AppError(
      'LOCAL_VIDEO_UNAVAILABLE',
      404,
      'This recording is not stored by the local video driver. Upload it again while VIDEO_DRIVER=local.',
    );
  }
};

/**
 * Relative URLs: the browser resolves them against the page origin. That works while the page and `/api` share one origin
 * (the compose stack's nginx, or a rewrite of `/api`). A frontend dev server calling the API on another port would resolve
 * them against itself and get 404: use the compose stack for video.
 */
export const getLocalTusUpload = (videoId: string): BunnyTusUpload => {
  assertLocalVideo(videoId);
  const expire = nowSeconds() + BUNNY_UPLOAD_AUTH_TTL_SECONDS;
  return {
    endpoint: LOCAL_TUS_ENDPOINT,
    libraryId: 'local',
    videoId,
    signature: signLocalVideo('upload', videoId, expire),
    expire,
  };
};

export const getSignedLocalEmbedUrl = (videoId: string): BunnySignedEmbed => {
  assertLocalVideo(videoId);
  const expiresAt = nowSeconds() + BUNNY_TOKEN_TTL_SECONDS;
  const token = signLocalVideo('play', videoId, expiresAt);
  return { embedUrl: `${LOCAL_EMBED_PATH}/${videoId}?token=${token}&expires=${expiresAt}`, expiresAt };
};
