import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { env } from '@/config/env';

/**
 * Signatures for the local video driver (`VIDEO_DRIVER=local`, development only). They stand in for Bunny's
 * upload authorization, embed token and webhook signature. Each purpose gets its own derived key and its own
 * label, so a playback link can never upload and an upload authorization can never play.
 */
export type LocalVideoPurpose = 'upload' | 'play';

const LOCAL_VIDEO_ID = /^local-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_SHA256 = /^[0-9a-f]{64}$/;

const hmac = (label: string, message: string | Buffer): string =>
  createHmac('sha256', `${label}:${env.JWT_ACCESS_SECRET}`).update(message).digest('hex');

const sameHex = (expected: string, given: string | undefined): boolean => {
  if (!given || !HEX_SHA256.test(given)) return false;
  return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(given, 'utf8'));
};

/** Ids are generated here and also name files on disk, so the validator is strict (no separators, no dots). */
export const createLocalVideoId = (): string => `local-${randomUUID()}`;
export const isLocalVideoId = (value: string): boolean => LOCAL_VIDEO_ID.test(value);

export const signLocalVideo = (purpose: LocalVideoPurpose, videoId: string, expires: number): string =>
  hmac(`local-video-${purpose}`, `${videoId}:${expires}`);

/** `expires` is a Unix timestamp in seconds; it arrives as text from a query string or a header. */
export const isLocalVideoSignatureValid = (
  purpose: LocalVideoPurpose,
  videoId: string,
  expires: number | string,
  signature: string | undefined,
): boolean => {
  const at = typeof expires === 'number' ? expires : /^\d+$/.test(expires) ? Number(expires) : Number.NaN;
  if (!Number.isSafeInteger(at) || at <= Math.floor(Date.now() / 1000)) return false;
  return sameHex(signLocalVideo(purpose, videoId, at), signature);
};

/** The webhook is signed over the exact raw body, like Bunny's, with a key only this driver and its finish script know. */
export const signLocalWebhookBody = (rawBody: string | Buffer): string => hmac('local-video-webhook', rawBody);

export const isLocalWebhookSignatureValid = (rawBody: string | Buffer, signature: string | undefined): boolean =>
  sameHex(signLocalWebhookBody(rawBody), signature);
