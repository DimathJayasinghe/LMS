import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/database', () => ({ prisma: { refreshToken: { create: vi.fn() } } }));
vi.mock('../config/database', () => ({ prisma: { refreshToken: { create: vi.fn() } } }));
vi.mock('@/config/env', () => ({ env: { JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'r', JWT_ACCESS_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d' } }));
vi.mock('../config/env', () => ({ env: { JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'r', JWT_ACCESS_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d' } }));

import { issueTokenPair } from './auth.service';
import { runAsOrganization } from '@/utils/tenant-context';

vi.unmock('@/utils/tenant-context');

describe('issueTokenPair', () => {
  it('puts the running organization in both tokens', async () => {
    const tokens = await runAsOrganization('org-b', () => issueTokenPair('u1', 'STUDENT', 0));
    expect(jwt.decode(tokens.accessToken)).toMatchObject({ organizationId: 'org-b' });
    expect(jwt.decode(tokens.refreshToken)).toMatchObject({ organizationId: 'org-b' });
  });
});
