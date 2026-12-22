import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'crypto';

const mockEnv = vi.hoisted(() => ({
  VIDEO_DRIVER: 'local' as 'bunny' | 'local',
  JWT_ACCESS_SECRET: 'local-driver-test-secret-0123456789',
  BUNNY_API_KEY: '',
  BUNNY_READ_ONLY_API_KEY: '',
  BUNNY_LIBRARY_ID: '',
  BUNNY_CDN_HOSTNAME: '',
  BUNNY_TOKEN_KEY: '',
}));
vi.mock('@/config/env', () => ({ env: mockEnv }));

import {
  createBunnyVideo,
  generateBunnyTusUpload,
  getSignedBunnyEmbedUrl,
  verifyBunnyWebhookSignature,
} from './bunny';
import { isLocalVideoId, isLocalVideoSignatureValid, signLocalWebhookBody } from './local-video-token';

const fetchSpy = vi.fn();

beforeEach(() => {
  mockEnv.VIDEO_DRIVER = 'local';
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  fetchSpy.mockReset();
  vi.unstubAllGlobals();
});

describe('VIDEO_DRIVER=local behind the Bunny functions', () => {
  it('creates a local video id without calling Bunny, even with no Bunny keys configured', async () => {
    const { bunnyVideoId } = await createBunnyVideo('Mechanics 1');
    expect(isLocalVideoId(bunnyVideoId)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('authorizes an upload to the local TUS endpoint with a signature only that video can use', () => {
    const id = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
    const upload = generateBunnyTusUpload(id);
    expect(upload).toMatchObject({ endpoint: '/api/dev/video-tus', libraryId: 'local', videoId: id });
    expect(upload.expire).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(isLocalVideoSignatureValid('upload', id, upload.expire, upload.signature)).toBe(true);
    expect(isLocalVideoSignatureValid('upload', 'local-aaaaaaaa-1d6f-4c55-8d3b-0a5d6f0d4a11', upload.expire, upload.signature)).toBe(false);
  });

  it('signs a same-origin embed URL that grants playback of that video only', () => {
    const id = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
    const { embedUrl, expiresAt } = getSignedBunnyEmbedUrl(id);
    const url = new URL(embedUrl, 'http://lms.test');
    expect(url.pathname).toBe(`/api/dev/video/embed/${id}`);
    expect(url.origin).toBe('http://lms.test');
    expect(Number(url.searchParams.get('expires'))).toBe(expiresAt);
    const token = url.searchParams.get('token') ?? undefined;
    expect(isLocalVideoSignatureValid('play', id, expiresAt, token)).toBe(true);
    expect(isLocalVideoSignatureValid('upload', id, expiresAt, token)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses to play a recording that Bunny owns while the local driver is on', () => {
    expect(() => getSignedBunnyEmbedUrl('6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11')).toThrowError(
      expect.objectContaining({ statusCode: 404, code: 'LOCAL_VIDEO_UNAVAILABLE' }),
    );
  });

  it('verifies the webhook with the local key, not a Bunny key', () => {
    const body = JSON.stringify({ VideoLibraryId: 0, VideoGuid: 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11', Status: 3 });
    expect(verifyBunnyWebhookSignature(body, signLocalWebhookBody(body))).toBe(true);
    expect(verifyBunnyWebhookSignature(body, createHmac('sha256', '').update(body).digest('hex'))).toBe(false);
    expect(verifyBunnyWebhookSignature(body, undefined)).toBe(false);
  });
});

describe('VIDEO_DRIVER=bunny keeps the real provider path', () => {
  beforeEach(() => {
    mockEnv.VIDEO_DRIVER = 'bunny';
    Object.assign(mockEnv, {
      BUNNY_API_KEY: 'api-key',
      BUNNY_READ_ONLY_API_KEY: 'read-only-key',
      BUNNY_LIBRARY_ID: '702267',
      BUNNY_CDN_HOSTNAME: 'vz-test.b-cdn.net',
      BUNNY_TOKEN_KEY: 'token-auth-key',
    });
  });

  it('still builds Bunny URLs and endpoints', () => {
    expect(getSignedBunnyEmbedUrl('vid-9').embedUrl).toContain('https://iframe.mediadelivery.net/embed/702267/vid-9?token=');
    expect(generateBunnyTusUpload('vid-9')).toMatchObject({ endpoint: 'https://video.bunnycdn.com/tusupload', libraryId: '702267' });
  });

  it('does not accept a locally signed webhook', () => {
    const body = '{"Status":3}';
    expect(verifyBunnyWebhookSignature(body, signLocalWebhookBody(body))).toBe(false);
    expect(verifyBunnyWebhookSignature(body, createHmac('sha256', 'read-only-key').update(body).digest('hex'))).toBe(true);
  });

  it('still asks Bunny to create the video', async () => {
    fetchSpy.mockResolvedValue({ ok: true, json: async () => ({ guid: 'bunny-guid-1' }) });
    expect(await createBunnyVideo('Mechanics 1')).toEqual({ bunnyVideoId: 'bunny-guid-1' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
