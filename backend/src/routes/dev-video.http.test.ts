import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { rmSync } from 'node:fs';
import type { Server } from 'node:http';

const dir = vi.hoisted(() => `${process.env.TMPDIR ?? '/tmp'}/lms-dev-video-http-${process.pid}-${Date.now()}`);
vi.mock('@/config/env', () => ({
  env: { VIDEO_DRIVER: 'local', NODE_ENV: 'test', JWT_ACCESS_SECRET: 'dev-video-http-secret-0123456789', LOCAL_VIDEO_DIR: dir },
}));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/config/sentry', () => ({ captureException: vi.fn() }));

import { devVideoRoutes } from './dev-video.routes';
import { errorHandler } from '@/middleware/error.middleware';
import { signLocalVideo } from '@/utils/local-video-token';

const ID = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const OTHER = 'local-aaaaaaaa-1d6f-4c55-8d3b-0a5d6f0d4a11';
const TUS = '/api/dev/video-tus';
const OCTET = 'application/offset+octet-stream';
const inAnHour = (): number => Math.floor(Date.now() / 1000) + 3600;
const b64 = (text: string): string => Buffer.from(text).toString('base64');

let server: Server;
let base: string;

const auth = (id = ID, expire = inAnHour(), signedFor = id): Record<string, string> => ({
  VideoId: id,
  AuthorizationExpire: String(expire),
  AuthorizationSignature: signLocalVideo('upload', signedFor, expire),
});
const tus = (extra: Record<string, string> = {}): Record<string, string> => ({ 'Tus-Resumable': '1.0.0', ...extra });
const create = (length: number, headers: Record<string, string> = auth(), metadata = `filetype ${b64('video/mp4')}`) =>
  fetch(`${base}${TUS}`, { method: 'POST', headers: tus({ 'Upload-Length': String(length), 'Upload-Metadata': metadata, ...headers }) });
const patch = (offset: number, body: string, headers: Record<string, string> = auth(), id = ID) =>
  fetch(`${base}${TUS}/${id}`, {
    method: 'PATCH',
    headers: tus({ 'Content-Type': OCTET, 'Upload-Offset': String(offset), ...headers }),
    body,
  });
const head = (headers: Record<string, string> = auth(), id = ID) => fetch(`${base}${TUS}/${id}`, { method: 'HEAD', headers: tus(headers) });

beforeAll(async () => {
  const app = express();
  app.use('/api/dev', devVideoRoutes);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((resolve) => { rmSync(dir, { recursive: true, force: true }); server.close(() => resolve()); }));
beforeEach(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.useRealTimers());

describe('TUS upload to the local video driver', () => {
  it('announces what it supports', async () => {
    const res = await fetch(`${base}${TUS}`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('tus-version')).toBe('1.0.0');
    expect(res.headers.get('tus-extension')).toBe('creation');
  });

  it('creates an upload, takes it in chunks and reports progress', async () => {
    const created = await create(11);
    expect(created.status).toBe(201);
    expect(created.headers.get('location')).toBe(`${TUS}/${ID}`);
    expect(created.headers.get('tus-resumable')).toBe('1.0.0');

    expect((await head()).headers.get('upload-offset')).toBe('0');

    const first = await patch(0, 'hello ');
    expect(first.status).toBe(204);
    expect(first.headers.get('upload-offset')).toBe('6');
    expect((await patch(6, 'world')).headers.get('upload-offset')).toBe('11');

    const state = await head();
    expect(state.status).toBe(200);
    expect(state.headers.get('upload-offset')).toBe('11');
    expect(state.headers.get('upload-length')).toBe('11');
    expect(state.headers.get('cache-control')).toBe('no-store');
  });

  it('treats a repeated creation of an untouched upload as the same upload', async () => {
    expect((await create(11)).status).toBe(201);
    expect((await create(11)).status).toBe(201);
    await patch(0, 'hello ');
    expect((await create(11)).status).toBe(409);
  });

  describe('authorization', () => {
    it.each([
      ['no authorization headers', {}],
      ['a signature made for another video', auth(ID, inAnHour(), OTHER)],
      ['an expired signature', auth(ID, Math.floor(Date.now() / 1000) - 5)],
      ['a video id that is not a local id', { ...auth(), VideoId: '../../etc/passwd' }],
      ['a Bunny style guid', auth('6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11')],
    ])('refuses creation with %s', async (_label, headers) => {
      const res = await create(11, headers);
      expect(res.status).toBe(401);
      expect((await head(auth())).status).toBe(404);
    });

    it('refuses a chunk sent to another video than the one authorized', async () => {
      await create(11);
      expect((await patch(0, 'hello ', auth(ID), OTHER)).status).toBe(401);
      expect((await patch(0, 'hello ', auth(OTHER), ID)).status).toBe(401);
      expect((await head()).headers.get('upload-offset')).toBe('0');
    });
  });

  describe('protocol errors', () => {
    it('refuses another protocol version', async () => {
      const res = await fetch(`${base}${TUS}`, { method: 'POST', headers: { 'Tus-Resumable': '0.2.0', 'Upload-Length': '5', ...auth() } });
      expect(res.status).toBe(412);
      expect(res.headers.get('tus-version')).toBe('1.0.0');
    });

    it('refuses a request without a protocol version', async () => {
      const res = await fetch(`${base}${TUS}`, { method: 'POST', headers: { 'Upload-Length': '5', ...auth() } });
      expect(res.status).toBe(412);
    });

    it.each([['missing', undefined], ['not a number', 'abc'], ['zero', '0'], ['negative', '-4']])(
      'refuses an Upload-Length that is %s',
      async (_label, value) => {
        const headers = tus({ ...(value === undefined ? {} : { 'Upload-Length': value }), ...auth() });
        expect((await fetch(`${base}${TUS}`, { method: 'POST', headers })).status).toBe(400);
      },
    );

    it('does not support deferred length', async () => {
      const res = await fetch(`${base}${TUS}`, { method: 'POST', headers: tus({ 'Upload-Defer-Length': '1', ...auth() }) });
      expect(res.status).toBe(400);
    });

    it('survives unreadable metadata', async () => {
      expect((await create(5, auth(), 'filetype not*base64!')).status).toBe(201);
    });

    it('answers 409 for an offset that is not where the upload is', async () => {
      await create(11);
      await patch(0, 'hello ');
      expect((await patch(2, 'xx')).status).toBe(409);
      expect((await head()).headers.get('upload-offset')).toBe('6');
    });

    it('answers 413 and keeps the file when a chunk passes the declared length', async () => {
      await create(5);
      await patch(0, 'ab');
      expect((await patch(2, 'cdefgh')).status).toBe(413);
      expect((await head()).headers.get('upload-offset')).toBe('2');
    });

    it('answers 415 for a chunk with the wrong content type', async () => {
      await create(5);
      const res = await fetch(`${base}${TUS}/${ID}`, {
        method: 'PATCH',
        headers: tus({ 'Content-Type': 'text/plain', 'Upload-Offset': '0', ...auth() }),
        body: 'abc',
      });
      expect(res.status).toBe(415);
    });

    it.each([['missing', undefined], ['not a number', 'abc'], ['negative', '-1']])('answers 400 for an Upload-Offset that is %s', async (_label, value) => {
      await create(5);
      const headers = tus({ 'Content-Type': OCTET, ...(value === undefined ? {} : { 'Upload-Offset': value }), ...auth() });
      expect((await fetch(`${base}${TUS}/${ID}`, { method: 'PATCH', headers, body: 'abc' })).status).toBe(400);
    });

    it('answers 404 for an upload that was never created', async () => {
      expect((await head()).status).toBe(404);
      expect((await patch(0, 'abc')).status).toBe(404);
    });
  });
});

describe('playback of a local video', () => {
  const playLink = (id = ID, purpose: 'play' | 'upload' = 'play', expires = inAnHour()): string =>
    `token=${signLocalVideo(purpose, id, expires)}&expires=${expires}`;
  const finishUpload = async (): Promise<void> => {
    await create(11);
    await patch(0, 'hello world');
  };

  it('serves a page with a video element that points at the same signed link', async () => {
    await finishUpload();
    const link = playLink();
    const res = await fetch(`${base}/api/dev/video/embed/${ID}?${link}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<video');
    expect(html).toContain(`/api/dev/video/file/${ID}?${link}`);
    expect(html).not.toContain('<script');
  });

  it('streams the bytes with the declared video type, and honours a range request', async () => {
    await finishUpload();
    const url = `${base}/api/dev/video/file/${ID}?${playLink()}`;
    const full = await fetch(url);
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('video/mp4');
    expect(full.headers.get('cache-control')).toBe('private, no-store');
    expect(await full.text()).toBe('hello world');

    const part = await fetch(url, { headers: { Range: 'bytes=0-4' } });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe('hello');
  });

  it.each([
    ['no token', ''],
    ['a token for another video', playLink(OTHER)],
    ['an upload token', playLink(ID, 'upload')],
    ['an expired token', playLink(ID, 'play', Math.floor(Date.now() / 1000) - 5)],
    ['a tampered expiry', `token=${signLocalVideo('play', ID, inAnHour())}&expires=${inAnHour() + 99}`],
  ])('refuses the page and the file with %s', async (_label, query) => {
    await finishUpload();
    expect((await fetch(`${base}/api/dev/video/embed/${ID}?${query}`)).status).toBe(403);
    expect((await fetch(`${base}/api/dev/video/file/${ID}?${query}`)).status).toBe(403);
  });

  it('answers 404 while the upload is unfinished, even with a good token', async () => {
    await create(11);
    await patch(0, 'hello');
    expect((await fetch(`${base}/api/dev/video/embed/${ID}?${playLink()}`)).status).toBe(404);
    expect((await fetch(`${base}/api/dev/video/file/${ID}?${playLink()}`)).status).toBe(404);
  });

  it('never reflects an id that is not a local id', async () => {
    const res = await fetch(`${base}/api/dev/video/embed/%3Cscript%3Ealert(1)%3C%2Fscript%3E?${playLink()}`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('<script');
  });
});
