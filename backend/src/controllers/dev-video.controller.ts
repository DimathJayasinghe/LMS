import type { Request, Response } from 'express';
import { asyncHandler } from '@/utils/async-handler';
import { AppError } from '@/utils/app-error';
import { TUS_VERSION } from '@/middleware/local-video.middleware';
import { LOCAL_FILE_PATH, LOCAL_TUS_ENDPOINT } from '@/utils/local-video';
import { isLocalVideoId, isLocalVideoSignatureValid } from '@/utils/local-video-token';
import {
  LOCAL_VIDEO_MAX_BYTES,
  appendLocalUpload,
  createLocalUpload,
  getLocalUpload,
  getLocalVideoFile,
} from '@/utils/local-video-store';

// Development-only endpoints for VIDEO_DRIVER=local. They are mounted only when that driver is on outside production.

const TUS_CONTENT_TYPE = 'application/offset+octet-stream';

const wholeNumber = (value: string | undefined): number | null => (value !== undefined && /^\d+$/.test(value) ? Number(value) : null);

/** `Upload-Metadata` is "key base64value" pairs. Only the file type matters here, and it is vetted again before use. */
const readFiletype = (header: string | undefined): string | undefined => {
  for (const pair of (header ?? '').split(',')) {
    const [key, value] = pair.trim().split(' ');
    if (key === 'filetype' && value) return Buffer.from(value, 'base64').toString('utf8').slice(0, 100);
  }
  return undefined;
};

export const describeUpload = (_req: Request, res: Response): void => {
  res
    .set({ 'Tus-Version': TUS_VERSION, 'Tus-Extension': 'creation', 'Tus-Max-Size': String(LOCAL_VIDEO_MAX_BYTES) })
    .status(204)
    .end();
};

export const createUpload = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  if (req.header('Upload-Defer-Length') !== undefined) {
    throw new AppError('INVALID_UPLOAD_LENGTH', 400, 'Deferred upload length is not supported.');
  }
  const length = wholeNumber(req.header('Upload-Length'));
  if (length === null) throw new AppError('INVALID_UPLOAD_LENGTH', 400, 'Upload-Length must be a whole number of bytes.');
  const videoId = req.header('VideoId') as string; // checked by requireLocalUploadAuth
  await createLocalUpload(videoId, { length, filetype: readFiletype(req.header('Upload-Metadata')) });
  res.setHeader('Location', `${LOCAL_TUS_ENDPOINT}/${videoId}`);
  res.status(201).end();
});

export const headUpload = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const upload = await getLocalUpload(req.params.id as string);
  if (!upload) throw new AppError('UPLOAD_NOT_FOUND', 404, 'No upload exists for this video.');
  res.set({ 'Upload-Offset': String(upload.offset), 'Upload-Length': String(upload.length), 'Cache-Control': 'no-store' });
  res.status(200).end();
});

export const patchUpload = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  if (req.header('Content-Type') !== TUS_CONTENT_TYPE) {
    throw new AppError('UNSUPPORTED_CONTENT_TYPE', 415, `A chunk must be sent as ${TUS_CONTENT_TYPE}.`);
  }
  const offset = wholeNumber(req.header('Upload-Offset'));
  if (offset === null) throw new AppError('INVALID_UPLOAD_OFFSET', 400, 'Upload-Offset must be a whole number of bytes.');
  const next = await appendLocalUpload(req.params.id as string, offset, req);
  res.setHeader('Upload-Offset', String(next));
  res.status(204).end();
});

// ─── Playback: a signed link, the same one for the page and the file inside it ───

const queryText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Returns the checked link parts, or throws. 404 for an id nobody could have, 403 for a bad or expired link. */
const checkPlaybackLink = (req: Request): { videoId: string; token: string; expires: string } => {
  const videoId = req.params.id as string;
  if (!isLocalVideoId(videoId)) throw new AppError('VIDEO_NOT_FOUND', 404, 'No such video.');
  const token = queryText(req.query.token);
  const expires = queryText(req.query.expires);
  if (!token || !expires || !isLocalVideoSignatureValid('play', videoId, expires, token)) {
    throw new AppError('INVALID_PLAYBACK_LINK', 403, 'This playback link is invalid or has expired.');
  }
  return { videoId, token, expires };
};

export const embedPage = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { videoId, token, expires } = checkPlaybackLink(req);
  if (!(await getLocalVideoFile(videoId))) throw new AppError('VIDEO_NOT_READY', 404, 'This video has not finished uploading.');
  const query = new URLSearchParams({ token, expires }).toString();
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).type('html').send(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Local video</title>' +
      '<style>html,body{margin:0;height:100%;overflow:hidden;background:#000}video{display:block;width:100%;height:100%}</style></head><body>' +
      `<video controls playsinline controlsList="nodownload" src="${LOCAL_FILE_PATH}/${videoId}?${query}"></video></body></html>`,
  );
});

export const videoFile = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { videoId } = checkPlaybackLink(req);
  const file = await getLocalVideoFile(videoId);
  if (!file) throw new AppError('VIDEO_NOT_READY', 404, 'This video has not finished uploading.');
  await new Promise<void>((resolve, reject) => {
    res.sendFile(
      file.filePath,
      { acceptRanges: true, headers: { 'Content-Type': file.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } },
      (error) => (error ? reject(error) : resolve()),
    );
  });
});
