import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const dir = vi.hoisted(() => `${process.env.TMPDIR ?? '/tmp'}/lms-local-video-test-${process.pid}-${Date.now()}`);
vi.mock('@/config/env', () => ({ env: { LOCAL_VIDEO_DIR: dir, JWT_ACCESS_SECRET: 'x'.repeat(32) } }));

import {
  appendLocalUpload,
  createLocalUpload,
  getLocalUpload,
  getLocalVideoFile,
  LOCAL_VIDEO_MAX_BYTES,
  localVideoMimeType,
} from './local-video-store';
import { AppError } from './app-error';

const ID = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const bytes = (text: string): Readable => Readable.from([Buffer.from(text)]);
const failure = async (run: () => Promise<unknown>): Promise<AppError> => {
  try {
    await run();
  } catch (error) {
    return error as AppError;
  }
  throw new Error('expected a failure');
};

beforeEach(() => rmSync(dir, { recursive: true, force: true }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('createLocalUpload', () => {
  it('starts an empty upload that reports offset 0 and its declared length', async () => {
    await createLocalUpload(ID, { length: 11, filetype: 'video/mp4' });
    expect(await getLocalUpload(ID)).toEqual({ offset: 0, length: 11, filetype: 'video/mp4', complete: false });
  });

  it('keeps every file under the configured directory', async () => {
    await createLocalUpload(ID, { length: 3 });
    expect(existsSync(dir)).toBe(true);
    expect(path.dirname(path.resolve(dir, `${ID}.bin`))).toBe(path.resolve(dir));
  });

  it.each([[0], [-1], [1.5], [Number.NaN]])('refuses a declared length of %s', async (length) => {
    expect((await failure(() => createLocalUpload(ID, { length }))).statusCode).toBe(400);
  });

  it('refuses a file larger than the development limit', async () => {
    expect((await failure(() => createLocalUpload(ID, { length: LOCAL_VIDEO_MAX_BYTES + 1 }))).statusCode).toBe(413);
  });

  it('treats a repeated creation with the same length as the same upload while nothing has arrived', async () => {
    await createLocalUpload(ID, { length: 3 });
    await expect(createLocalUpload(ID, { length: 3 })).resolves.toBeUndefined();
    expect((await failure(() => createLocalUpload(ID, { length: 4 }))).statusCode).toBe(409);
  });

  it('refuses a second upload for a video that already has bytes', async () => {
    await createLocalUpload(ID, { length: 3 });
    await appendLocalUpload(ID, 0, bytes('a'));
    expect((await failure(() => createLocalUpload(ID, { length: 3 }))).statusCode).toBe(409);
  });

  it('refuses an id that is not a local video id, before touching the disk', async () => {
    expect((await failure(() => createLocalUpload('../escape', { length: 3 }))).statusCode).toBe(400);
    expect(existsSync(dir)).toBe(false);
  });
});

describe('appendLocalUpload', () => {
  it('appends at the current offset and reports the new one', async () => {
    await createLocalUpload(ID, { length: 11 });
    expect(await appendLocalUpload(ID, 0, bytes('hello '))).toBe(6);
    expect(await getLocalUpload(ID)).toMatchObject({ offset: 6, complete: false });
    expect(await appendLocalUpload(ID, 6, bytes('world'))).toBe(11);
    expect(await getLocalUpload(ID)).toMatchObject({ offset: 11, complete: true });
    expect(readFileSync(path.join(dir, `${ID}.bin`), 'utf8')).toBe('hello world');
  });

  it('refuses an offset that is not the current size and leaves the file alone', async () => {
    await createLocalUpload(ID, { length: 11 });
    await appendLocalUpload(ID, 0, bytes('hello '));
    const error = await failure(() => appendLocalUpload(ID, 2, bytes('xx')));
    expect(error.statusCode).toBe(409);
    expect(statSync(path.join(dir, `${ID}.bin`)).size).toBe(6);
  });

  it('refuses bytes beyond the declared length and rolls the file back to where it was', async () => {
    await createLocalUpload(ID, { length: 5 });
    await appendLocalUpload(ID, 0, bytes('ab'));
    const error = await failure(() => appendLocalUpload(ID, 2, bytes('cdefgh')));
    expect(error.statusCode).toBe(413);
    expect(statSync(path.join(dir, `${ID}.bin`)).size).toBe(2);
  });

  it('keeps what arrived when the connection drops mid-chunk, so the client can resume', async () => {
    await createLocalUpload(ID, { length: 10 });
    let sent = false;
    const dropped = new Readable({
      read() {
        if (sent) {
          this.destroy(new Error('socket hang up'));
          return;
        }
        sent = true;
        this.push(Buffer.from('abc'));
      },
    });
    await expect(appendLocalUpload(ID, 0, dropped)).rejects.toThrow('socket hang up');
    const upload = await getLocalUpload(ID);
    expect(upload?.complete).toBe(false);
    expect(upload?.offset).toBeLessThanOrEqual(3);
  });

  it('answers 404 for an upload that was never created', async () => {
    expect((await failure(() => appendLocalUpload(ID, 0, bytes('x')))).statusCode).toBe(404);
    expect(await getLocalUpload(ID)).toBeNull();
  });

  it('refuses to append to a finished upload', async () => {
    await createLocalUpload(ID, { length: 2 });
    await appendLocalUpload(ID, 0, bytes('ab'));
    expect((await failure(() => appendLocalUpload(ID, 2, bytes('c')))).statusCode).toBe(409);
  });
});

describe('getLocalVideoFile', () => {
  it('is null until every byte has arrived, then points at the file', async () => {
    await createLocalUpload(ID, { length: 4, filetype: 'video/webm' });
    await appendLocalUpload(ID, 0, bytes('ab'));
    expect(await getLocalVideoFile(ID)).toBeNull();
    await appendLocalUpload(ID, 2, bytes('cd'));
    expect(await getLocalVideoFile(ID)).toEqual({ filePath: path.join(dir, `${ID}.bin`), mimeType: 'video/webm' });
  });

  it('is null for an unknown or malformed id', async () => {
    expect(await getLocalVideoFile(ID)).toBeNull();
    expect(await getLocalVideoFile('../etc/passwd')).toBeNull();
  });
});

describe('localVideoMimeType', () => {
  it('passes video types through and never echoes anything else', () => {
    expect(localVideoMimeType('video/mp4')).toBe('video/mp4');
    expect(localVideoMimeType('text/html')).toBe('application/octet-stream');
    expect(localVideoMimeType(undefined)).toBe('application/octet-stream');
    expect(localVideoMimeType('video/mp4; x=<script>')).toBe('application/octet-stream');
  });
});
