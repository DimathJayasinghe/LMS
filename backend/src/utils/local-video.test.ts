import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ VIDEO_DRIVER: 'bunny', NODE_ENV: 'development', JWT_ACCESS_SECRET: 'x'.repeat(32) }));
vi.mock('@/config/env', () => ({ env: mockEnv }));

import { localVideoRoutesEnabled } from './local-video';

describe('localVideoRoutesEnabled', () => {
  beforeEach(() => Object.assign(mockEnv, { VIDEO_DRIVER: 'bunny', NODE_ENV: 'development' }));

  it('is off by default, so the development routes are absent', () => {
    expect(localVideoRoutesEnabled()).toBe(false);
  });

  it('is on only for the local driver outside production', () => {
    mockEnv.VIDEO_DRIVER = 'local';
    expect(localVideoRoutesEnabled()).toBe(true);
    mockEnv.NODE_ENV = 'test';
    expect(localVideoRoutesEnabled()).toBe(true);
  });

  it('stays off in production even if the driver slipped through, a second guard behind the boot check', () => {
    mockEnv.VIDEO_DRIVER = 'local';
    mockEnv.NODE_ENV = 'production';
    expect(localVideoRoutesEnabled()).toBe(false);
  });
});
