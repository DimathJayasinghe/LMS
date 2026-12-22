import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ VIDEO_DRIVER: 'local', NODE_ENV: 'development', PORT: 5000, JWT_ACCESS_SECRET: 'finish-video-secret-0123456789' }));
const store = vi.hoisted(() => ({ getLocalUpload: vi.fn() }));
vi.mock('../config/env', () => ({ env: mockEnv }));
vi.mock('../utils/local-video-store', () => store);

import { bunnyWebhookSchema } from '../schemas/video.schema';
import { isLocalWebhookSignatureValid } from '../utils/local-video-token';
import { resolveBunnyWebhookStatus } from '../utils/bunny';
import {
  assertFinishScriptAllowed,
  assertUploadFinished,
  buildFinishWebhook,
  parseFinishArgs,
  postFinishWebhook,
} from './dev-finish-video-lib';

const ID = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';

beforeEach(() => Object.assign(mockEnv, { VIDEO_DRIVER: 'local', NODE_ENV: 'development' }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('parseFinishArgs', () => {
  it('takes a video id, finishing it successfully by default', () => {
    expect(parseFinishArgs([ID])).toEqual({ videoId: ID, outcome: 'ready' });
  });

  it('can report a failed encode instead', () => {
    expect(parseFinishArgs([ID, '--fail'])).toEqual({ videoId: ID, outcome: 'failed' });
    expect(parseFinishArgs(['--fail', ID])).toEqual({ videoId: ID, outcome: 'failed' });
  });

  it.each([
    ['nothing', []],
    ['a Bunny guid', ['6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11']],
    ['two ids', [ID, ID]],
    ['an unknown flag', [ID, '--force']],
    ['a path', ['../local-x']],
  ])('refuses %s', (_label, args) => {
    expect(() => parseFinishArgs(args)).toThrow();
  });
});

describe('assertFinishScriptAllowed', () => {
  it('runs only with the local driver outside production', () => {
    expect(() => assertFinishScriptAllowed()).not.toThrow();
    mockEnv.VIDEO_DRIVER = 'bunny';
    expect(() => assertFinishScriptAllowed()).toThrow(/VIDEO_DRIVER=local/);
    Object.assign(mockEnv, { VIDEO_DRIVER: 'local', NODE_ENV: 'production' });
    expect(() => assertFinishScriptAllowed()).toThrow(/production/);
  });
});

describe('buildFinishWebhook', () => {
  it('produces the body Bunny would post, signed so the real verifier accepts it', () => {
    const { rawBody, signature } = buildFinishWebhook(ID, 'ready');
    const parsed = bunnyWebhookSchema.parse(JSON.parse(rawBody));
    expect(parsed.VideoGuid).toBe(ID);
    expect(resolveBunnyWebhookStatus(parsed.Status)).toBe('READY');
    expect(isLocalWebhookSignatureValid(rawBody, signature)).toBe(true);
  });

  it('maps a failed outcome to a status the service treats as FAILED', () => {
    const { rawBody } = buildFinishWebhook(ID, 'failed');
    expect(resolveBunnyWebhookStatus(bunnyWebhookSchema.parse(JSON.parse(rawBody)).Status)).toBe('FAILED');
  });
});

describe('assertUploadFinished', () => {
  it('says so when no upload exists', async () => {
    store.getLocalUpload.mockResolvedValue(null);
    await expect(assertUploadFinished(ID)).rejects.toThrow(/no upload/i);
  });

  it('says how much arrived when the upload is incomplete', async () => {
    store.getLocalUpload.mockResolvedValue({ offset: 40, length: 100, complete: false });
    await expect(assertUploadFinished(ID)).rejects.toThrow(/40 of 100 bytes/);
  });

  it('passes a complete upload', async () => {
    store.getLocalUpload.mockResolvedValue({ offset: 100, length: 100, complete: true });
    await expect(assertUploadFinished(ID)).resolves.toBeUndefined();
  });
});

describe('postFinishWebhook', () => {
  const body = { rawBody: '{"Status":3}', signature: 'a'.repeat(64) };

  it('posts the raw body with the signature header to the API webhook route', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    await postFinishWebhook(body);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:5000/api/videos/bunny-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-BunnyStream-Signature': body.signature },
      body: body.rawBody,
    });
  });

  it('can target another origin, for a script run outside the container', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    await postFinishWebhook(body, 'http://127.0.0.1:18080');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:18080/api/videos/bunny-webhook');
  });

  it('reports a refusal from the API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    await expect(postFinishWebhook(body)).rejects.toThrow(/401/);
  });
});
