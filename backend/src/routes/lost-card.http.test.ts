import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import type { Server } from 'node:http';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({ reportLost: vi.fn(), generate: vi.fn(), contact: vi.fn(), cards: vi.fn(), retire: vi.fn(), cache: new Map<string, unknown>() }));
const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() }, idempotencyRecord: { findUnique: vi.fn(), create: vi.fn() } }));

vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/config/env', () => ({ env: { JWT_ACCESS_SECRET: 'http-test-secret', NODE_ENV: 'test' } }));
vi.mock('@/config/redis', () => ({ redis: { set: vi.fn().mockResolvedValue('OK'), del: vi.fn().mockResolvedValue(1) } }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/config/sentry', () => ({ captureException: vi.fn() }));
vi.mock('@/services/card-reissue.service', () => ({ reportLost: m.reportLost, generateMissingCodes: m.generate }));
vi.mock('@/services/contact-change.service', () => ({ changeContact: m.contact }));
vi.mock('@/services/institute-card.service', () => ({ listInstituteCards: m.cards, retireInstituteCard: m.retire }));
vi.mock('@/services/user.service', () => ({}));
vi.mock('@/services/user-read.service', () => ({}));
vi.mock('@/services/student-lookup.service', () => ({}));
vi.mock('@/services/password-reset.service', () => ({}));
vi.mock('@/services/staff-account.service', () => ({}));
vi.mock('@/services/student-registration.service', () => ({}));
vi.mock('@/services/account-change.service', () => ({}));
vi.mock('@/services/handover.service', () => ({}));
vi.mock('@/services/audit.service', () => ({}));
vi.mock('@/controllers/profile.controller', () => ({
  updateProfile: vi.fn(), getAvatarUploadUrl: vi.fn(), confirmAvatar: vi.fn(), removeAvatar: vi.fn(), changeEmail: vi.fn(), changePassword: vi.fn(),
}));

import { userRoutes } from './user.routes';
import { errorHandler } from '@/middleware/error.middleware';
import { COOKIE_ACCESS_TOKEN } from '@/utils/constants';

const TARGET = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const CARD = '7a2c7f1f-2e70-4d66-9e4c-1b6e7a1e5b22';
const card = { user: { id: TARGET, name: 'Kasun', indexNumber: 12 }, barcode: '7Q2M9XK4TD' };
const body = { reason: 'LOST_CARD', identityCheck: 'IN_PERSON_CARD' };
let server: Server;
let base: string;
let keyCounter = 0;

beforeEach(async () => {
  vi.clearAllMocks();
  m.cache.clear();
  m.reportLost.mockResolvedValue(card);
  m.cards.mockResolvedValue([{ id: CARD, barcode: 'NUG-4821', institute: { id: 'i1', name: 'Nugegoda', code: 'NUG' } }]);
  m.retire.mockResolvedValue(undefined);
  m.contact.mockResolvedValue({ user: { id: TARGET, name: 'Kasun', indexNumber: 12 }, changed: ['phone'] });
  m.generate.mockResolvedValue({ generated: [{ id: TARGET, name: 'Kasun', indexNumber: 12, barcode: 'AAAAAAAAAA' }], remaining: false });
  db.idempotencyRecord.findUnique.mockImplementation(async ({ where }: { where: { key: string } }) => m.cache.get(where.key) ?? null);
  db.idempotencyRecord.create.mockImplementation(async ({ data }: { data: { key: string } }) => { m.cache.set(data.key, data); return data; });
  const app = express();
  app.use(express.json(), cookieParser());
  app.use('/api/users', userRoutes);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const call = async (role: Role | null, path: string, payload?: unknown, key?: string, method = 'POST') => {
  const withBody = method !== 'GET';
  db.user.findUnique.mockResolvedValue({ role: role ?? Role.ADMIN, deletedAt: null, tokenVersion: 0, mustChangePassword: false, setupCompleted: true });
  const token = role ? jwt.sign({ userId: `actor-${role}`, role }, 'http-test-secret') : null;
  keyCounter += 1;
  const response = await fetch(`${base}/api/users${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key ?? `40000000-0000-4000-8000-${String(keyCounter).padStart(12, '0')}`,
      ...(token ? { Cookie: `${COOKIE_ACCESS_TOKEN}=${token}` } : {}),
    },
    ...(withBody ? { body: JSON.stringify(payload ?? {}) } : {}),
  });
  return { status: response.status, headers: response.headers, json: (await response.json()) as { data?: unknown; code?: string; remaining?: boolean } };
};

describe('POST /users/:id/report-lost', () => {
  it('needs a signed-in user', async () => {
    expect((await call(null, `/${TARGET}/report-lost`, body)).status).toBe(401);
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at the route, before the service', async (role) => {
    expect((await call(role, `/${TARGET}/report-lost`, body)).status).toBe(403);
    expect(m.reportLost).not.toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('lets %s reissue, answers with the new code and never lets it be cached', async (role) => {
    const response = await call(role, `/${TARGET}/report-lost`, body);
    expect(response.status).toBe(200);
    expect(response.json.data).toEqual(card);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.reportLost).toHaveBeenCalledWith(TARGET, body, expect.objectContaining({ role }), expect.objectContaining({ actorId: `actor-${role}` }));
  });

  it.each([
    ['no identity check', { reason: 'LOST_CARD' }],
    ['no reason', { identityCheck: 'IN_PERSON_CARD' }],
    ['an unknown reason', { reason: 'BORED', identityCheck: 'IN_PERSON_CARD' }],
    ['an unknown identity check', { reason: 'LOST_CARD', identityCheck: 'TRUST_ME' }],
    ['a smuggled field', { ...body, barcode: 'CHOSEN0001' }],
  ])('refuses %s (400) without calling the service: staff cannot choose the new code', async (_label, payload) => {
    expect((await call(Role.ADMIN, `/${TARGET}/report-lost`, payload)).status).toBe(400);
    expect(m.reportLost).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a uuid', async () => {
    expect((await call(Role.ADMIN, '/not-a-uuid/report-lost', body)).status).toBe(400);
  });

  it('replays the same answer for the same caller and key, so a double click issues one card', async () => {
    const key = '40000000-0000-4000-8000-0000000000bb';
    await call(Role.ADMIN, `/${TARGET}/report-lost`, body, key);
    const again = await call(Role.ADMIN, `/${TARGET}/report-lost`, body, key);
    expect(again.status).toBe(200);
    expect(m.reportLost).toHaveBeenCalledTimes(1);
  });

  it('does not hand one caller\'s stored answer (with its card code) to another caller who reuses the key', async () => {
    const key = '40000000-0000-4000-8000-0000000000cc';
    await call(Role.ADMIN, `/${TARGET}/report-lost`, body, key);
    await call(Role.SUPER_ADMIN, `/${TARGET}/report-lost`, body, key);
    expect(m.reportLost).toHaveBeenCalledTimes(2);
  });
});

describe('POST /users/generate-missing-codes', () => {
  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('is the owner\'s: %s is stopped at the route', async (role) => {
    expect((await call(role, '/generate-missing-codes')).status).toBe(403);
    expect(m.generate).not.toHaveBeenCalled();
  });

  it('lets the owner generate, and returns the list to print without caching it', async () => {
    const response = await call(Role.SUPER_ADMIN, '/generate-missing-codes');
    expect(response.status).toBe(200);
    expect(response.json.data).toEqual([{ id: TARGET, name: 'Kasun', indexNumber: 12, barcode: 'AAAAAAAAAA' }]);
    expect(response.json.remaining).toBe(false);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('is not mistaken for a student id', async () => {
    const response = await call(Role.SUPER_ADMIN, '/generate-missing-codes');
    expect(response.status).not.toBe(400);
  });
});

describe('PATCH /users/:id/contact', () => {
  const change = { phone: '077 222 0002', identityCheck: 'IN_PERSON_CARD' };
  const patch = (role: Role | null, payload: unknown, key?: string) => call(role, `/${TARGET}/contact`, payload, key, 'PATCH');

  it('needs a signed-in user', async () => {
    expect((await patch(null, change)).status).toBe(401);
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at the route', async (role) => {
    expect((await patch(role, change)).status).toBe(403);
    expect(m.contact).not.toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('lets %s change a number, normalised to +94, never cached', async (role) => {
    const response = await patch(role, change);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.contact).toHaveBeenCalledWith(TARGET, { phone: '+94772220002', identityCheck: 'IN_PERSON_CARD' }, expect.objectContaining({ role }), expect.objectContaining({ actorId: `actor-${role}` }));
  });

  it.each([
    ['no number at all', { identityCheck: 'IN_PERSON_CARD' }],
    ['no identity check', { phone: '077 222 0002' }],
    ['a number that is not a mobile', { phone: '0112345678', identityCheck: 'IN_PERSON_CARD' }],
    ['a smuggled field', { ...change, role: 'SUPER_ADMIN' }],
  ])('refuses %s (400) without calling the service', async (_label, payload) => {
    expect((await patch(Role.ADMIN, payload)).status).toBe(400);
    expect(m.contact).not.toHaveBeenCalled();
  });

  it('accepts null to clear a number', async () => {
    expect((await patch(Role.ADMIN, { phone: null, identityCheck: 'GUARDIAN_PHONE' })).status).toBe(200);
    expect(m.contact).toHaveBeenCalledWith(TARGET, { phone: null, identityCheck: 'GUARDIAN_PHONE' }, expect.anything(), expect.anything());
  });

  it('replays for the same caller and key, and not for another caller', async () => {
    const key = '40000000-0000-4000-8000-0000000000dd';
    await patch(Role.ADMIN, change, key);
    await patch(Role.ADMIN, change, key);
    expect(m.contact).toHaveBeenCalledTimes(1);
    await patch(Role.SUPER_ADMIN, change, key);
    expect(m.contact).toHaveBeenCalledTimes(2);
  });
});

describe('institute cards (front desk)', () => {
  const retireBody = { reason: 'LOST_CARD', identityCheck: 'IN_PERSON_CARD' };
  const retire = (role: Role | null, payload: unknown, key?: string) => call(role, `/${TARGET}/institute-cards/${CARD}/retire`, payload, key);

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at both routes', async (role) => {
    expect((await call(role, `/${TARGET}/institute-cards`, undefined, undefined, 'GET')).status).toBe(403);
    expect((await retire(role, retireBody)).status).toBe(403);
    expect(m.cards).not.toHaveBeenCalled();
    expect(m.retire).not.toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('lets %s list the cards, never cached', async (role) => {
    const response = await call(role, `/${TARGET}/institute-cards`, undefined, undefined, 'GET');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.cards).toHaveBeenCalledWith(TARGET, expect.objectContaining({ role }));
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('lets %s retire a card, never cached', async (role) => {
    const response = await retire(role, retireBody);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.retire).toHaveBeenCalledWith(TARGET, CARD, retireBody, expect.objectContaining({ role }), expect.objectContaining({ actorId: `actor-${role}` }));
  });

  it.each([
    ['no identity check', { reason: 'LOST_CARD' }],
    ['no reason', { identityCheck: 'IN_PERSON_CARD' }],
    ['REASSIGNED, which is not something staff report', { reason: 'REASSIGNED', identityCheck: 'IN_PERSON_CARD' }],
    ['a smuggled field', { ...retireBody, barcode: 'X' }],
  ])('refuses %s (400)', async (_label, payload) => {
    expect((await retire(Role.ADMIN, payload)).status).toBe(400);
    expect(m.retire).not.toHaveBeenCalled();
  });

  it('refuses a card id that is not a uuid', async () => {
    expect((await call(Role.ADMIN, `/${TARGET}/institute-cards/not-a-uuid/retire`, retireBody)).status).toBe(400);
  });

  it('replays one answer for the same caller and key', async () => {
    const key = '40000000-0000-4000-8000-0000000000ee';
    await retire(Role.ADMIN, retireBody, key);
    await retire(Role.ADMIN, retireBody, key);
    expect(m.retire).toHaveBeenCalledTimes(1);
  });
});
