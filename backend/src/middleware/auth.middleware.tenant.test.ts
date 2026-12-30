import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({ state: vi.fn() }));
vi.mock('../services/auth.service', () => ({ getSessionState: m.state }));
vi.mock('../config/env', () => ({ env: { JWT_ACCESS_SECRET: 'test-secret' } }));

import { verifyToken } from './auth.middleware';
import { runAsOrganization } from '@/utils/tenant-context';
import { DEFAULT_ORGANIZATION_ID } from '@/utils/constants';

vi.unmock('@/utils/tenant-context');

const call = async (organization: string, claim?: string) => {
  const token = jwt.sign({ userId: 'u1', role: Role.STUDENT, tokenVersion: 0, ...(claim ? { organizationId: claim } : {}) }, 'test-secret');
  const req = { cookies: { access_token: token }, originalUrl: '/api/x', method: 'GET' } as unknown as Request;
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const next = vi.fn();
  await runAsOrganization(organization, () => verifyToken(req, { status } as unknown as Response, next));
  return { req, status, json, next };
};

beforeEach(() => {
  m.state.mockReset().mockResolvedValue({ role: Role.STUDENT, deletedAt: null, tokenVersion: 0, mustChangePassword: false, setupCompleted: true });
});

describe('verifyToken — organization', () => {
  it('accepts a token of the organization being served', async () => {
    const { req, next } = await call('org-b', 'org-b');
    expect(next).toHaveBeenCalledWith();
    expect(req.user?.organizationId).toBe('org-b');
  });

  it("refuses another organization's token before reading the account", async () => {
    const { status, json, next } = await call('org-b', 'org-c');
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ code: 'TENANT_MISMATCH' }));
    expect(next).not.toHaveBeenCalled();
    expect(m.state).not.toHaveBeenCalled();
  });

  it('reads a token from before the claim as the default organization', async () => {
    expect((await call(DEFAULT_ORGANIZATION_ID)).next).toHaveBeenCalledWith();
    expect((await call('org-b')).status).toHaveBeenCalledWith(403);
  });
});
