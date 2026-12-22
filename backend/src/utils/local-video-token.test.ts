import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/config/env', () => ({ env: { JWT_ACCESS_SECRET: 'local-video-test-secret-0123456789' } }));

import {
  createLocalVideoId,
  isLocalVideoId,
  isLocalVideoSignatureValid,
  isLocalWebhookSignatureValid,
  signLocalVideo,
  signLocalWebhookBody,
} from './local-video-token';

const NOW = new Date('2026-12-22T10:00:00Z');
const nowSeconds = Math.floor(NOW.getTime() / 1000);
const ID = 'local-6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const OTHER_ID = 'local-aaaaaaaa-1d6f-4c55-8d3b-0a5d6f0d4a11';

describe('local video ids', () => {
  it('creates ids that the validator accepts and that never repeat', () => {
    const a = createLocalVideoId();
    expect(isLocalVideoId(a)).toBe(true);
    expect(createLocalVideoId()).not.toBe(a);
  });

  it.each([
    ['empty', ''],
    ['a Bunny guid', '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11'],
    ['a path traversal', 'local-../../etc/passwd'],
    ['a path separator', `${ID}/x`],
    ['upper case hex', ID.toUpperCase()],
    ['a trailing newline', `${ID}\n`],
  ])('refuses %s', (_label, value) => {
    expect(isLocalVideoId(value)).toBe(false);
  });
});

describe('signed local video links', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const expires = nowSeconds + 3600;

  it.each(['upload', 'play'] as const)('accepts a fresh %s signature', (purpose) => {
    const sig = signLocalVideo(purpose, ID, expires);
    expect(isLocalVideoSignatureValid(purpose, ID, expires, sig)).toBe(true);
  });

  it('accepts the expiry as text, the way a query string or a header carries it', () => {
    const sig = signLocalVideo('play', ID, expires);
    expect(isLocalVideoSignatureValid('play', ID, String(expires), sig)).toBe(true);
  });

  it('does not let a playback signature upload, or an upload signature play', () => {
    expect(isLocalVideoSignatureValid('upload', ID, expires, signLocalVideo('play', ID, expires))).toBe(false);
    expect(isLocalVideoSignatureValid('play', ID, expires, signLocalVideo('upload', ID, expires))).toBe(false);
  });

  it('is bound to one video and one expiry', () => {
    const sig = signLocalVideo('play', ID, expires);
    expect(isLocalVideoSignatureValid('play', OTHER_ID, expires, sig)).toBe(false);
    expect(isLocalVideoSignatureValid('play', ID, expires + 1, sig)).toBe(false);
  });

  it('expires', () => {
    const past = nowSeconds - 1;
    expect(isLocalVideoSignatureValid('play', ID, past, signLocalVideo('play', ID, past))).toBe(false);
    expect(isLocalVideoSignatureValid('play', ID, nowSeconds, signLocalVideo('play', ID, nowSeconds))).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', 'abc123'],
    ['not hex', 'z'.repeat(64)],
  ])('refuses a %s signature', (_label, sig) => {
    expect(isLocalVideoSignatureValid('play', ID, expires, sig)).toBe(false);
  });

  it('refuses a tampered signature of the right length', () => {
    const sig = signLocalVideo('play', ID, expires);
    const flipped = `${sig.startsWith('0') ? '1' : '0'}${sig.slice(1)}`;
    expect(isLocalVideoSignatureValid('play', ID, expires, flipped)).toBe(false);
  });

  it.each([['text', 'soon'], ['a fraction', '1.5'], ['empty', ''], ['negative', '-5'], ['not finite', 'Infinity']])(
    'refuses an expiry that is %s',
    (_label, value) => {
      expect(isLocalVideoSignatureValid('play', ID, value, signLocalVideo('play', ID, expires))).toBe(false);
    },
  );
});

describe('local webhook signatures', () => {
  const body = JSON.stringify({ VideoLibraryId: 0, VideoGuid: ID, Status: 3 });

  it('accepts the signature of the exact raw body', () => {
    expect(isLocalWebhookSignatureValid(body, signLocalWebhookBody(body))).toBe(true);
    expect(isLocalWebhookSignatureValid(Buffer.from(body), signLocalWebhookBody(body))).toBe(true);
  });

  it('refuses a changed body, a missing header and a wrong header', () => {
    const sig = signLocalWebhookBody(body);
    expect(isLocalWebhookSignatureValid(body.replace('3', '5'), sig)).toBe(false);
    expect(isLocalWebhookSignatureValid(body, undefined)).toBe(false);
    expect(isLocalWebhookSignatureValid(body, 'deadbeef')).toBe(false);
  });

  it('is not interchangeable with a video link signature', () => {
    expect(isLocalWebhookSignatureValid(body, signLocalVideo('play', ID, 1))).toBe(false);
  });
});
