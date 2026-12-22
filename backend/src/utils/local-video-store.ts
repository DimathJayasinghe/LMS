import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from '@/config/env';
import { AppError } from '@/utils/app-error';
import { isLocalVideoId } from '@/utils/local-video-token';

/**
 * Disk store behind the local TUS endpoint (`VIDEO_DRIVER=local`, development only). One `<id>.bin` holds the
 * bytes received so far and `<id>.json` the declared length and type. The file size IS the TUS offset.
 * A file system folder, not the S3 storage driver: S3 objects cannot be appended to, and a dev upload must
 * resume at an exact byte offset.
 */
export const LOCAL_VIDEO_MAX_BYTES = 2 * 1024 ** 3;

interface UploadMeta {
  length: number;
  filetype?: string;
}

export interface LocalUpload extends UploadMeta {
  offset: number;
  complete: boolean;
}

const dir = (): string => path.resolve(env.LOCAL_VIDEO_DIR || path.join(os.tmpdir(), 'lms-local-video'));
const binPath = (id: string): string => path.join(dir(), `${id}.bin`);
const metaPath = (id: string): string => path.join(dir(), `${id}.json`);

const assertId = (id: string): void => {
  if (!isLocalVideoId(id)) throw new AppError('INVALID_VIDEO_ID', 400, 'Not a local video id.');
};

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

const readMeta = async (id: string): Promise<UploadMeta | null> => {
  try {
    return JSON.parse(await readFile(metaPath(id), 'utf8')) as UploadMeta;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
};

export const getLocalUpload = async (id: string): Promise<LocalUpload | null> => {
  if (!isLocalVideoId(id)) return null;
  const meta = await readMeta(id);
  if (!meta) return null;
  const { size } = await stat(binPath(id));
  return { ...meta, offset: size, complete: size === meta.length };
};

export const createLocalUpload = async (id: string, input: { length: number; filetype?: string }): Promise<void> => {
  assertId(id);
  if (!Number.isSafeInteger(input.length) || input.length <= 0) {
    throw new AppError('INVALID_UPLOAD_LENGTH', 400, 'Upload-Length must be a positive whole number.');
  }
  if (input.length > LOCAL_VIDEO_MAX_BYTES) {
    throw new AppError('UPLOAD_TOO_LARGE', 413, 'The local video driver accepts files up to 2 GiB.');
  }
  await mkdir(dir(), { recursive: true });
  try {
    await writeFile(metaPath(id), JSON.stringify({ length: input.length, filetype: input.filetype }), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    // A client that lost the answer to its first creation call asks again; the same untouched upload is fine.
    const existing = await getLocalUpload(id);
    if (existing?.offset === 0 && existing.length === input.length) return;
    throw new AppError('UPLOAD_EXISTS', 409, 'An upload already exists for this video.');
  }
  await writeFile(binPath(id), '');
};

/** Stops the stream the moment it would pass the declared length, so the file never holds extra bytes. */
const limitTo = (room: number): Transform => {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      if (seen > room) return done(new AppError('UPLOAD_TOO_LARGE', 413, 'More bytes than the declared upload length.'));
      done(null, chunk);
    },
  });
};

/** Appends one TUS PATCH body at `offset`. Returns the new offset. A dropped connection keeps the bytes that arrived. */
export const appendLocalUpload = async (id: string, offset: number, source: Readable): Promise<number> => {
  const upload = await getLocalUpload(id);
  if (!upload) throw new AppError('UPLOAD_NOT_FOUND', 404, 'No upload exists for this video.');
  if (upload.complete) throw new AppError('UPLOAD_COMPLETE', 409, 'This upload is already complete.');
  if (offset !== upload.offset) {
    throw new AppError('UPLOAD_OFFSET_MISMATCH', 409, `Upload-Offset must be ${upload.offset}.`);
  }
  try {
    await pipeline(source, limitTo(upload.length - upload.offset), createWriteStream(binPath(id), { flags: 'a' }));
  } catch (error) {
    if (error instanceof AppError) await truncate(binPath(id), upload.offset);
    throw error;
  }
  return (await stat(binPath(id))).size;
};

export const localVideoMimeType = (filetype: string | undefined): string =>
  filetype && /^video\/[a-z0-9.+-]+$/i.test(filetype) ? filetype.toLowerCase() : 'application/octet-stream';

/** The finished file for playback, or null while bytes are missing. */
export const getLocalVideoFile = async (id: string): Promise<{ filePath: string; mimeType: string } | null> => {
  const upload = await getLocalUpload(id);
  if (!upload?.complete) return null;
  return { filePath: binPath(id), mimeType: localVideoMimeType(upload.filetype) };
};
