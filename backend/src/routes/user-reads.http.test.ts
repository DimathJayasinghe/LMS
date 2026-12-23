import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import type { Server } from 'node:http';
import { Role } from '@prisma/client';

const m = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  own: vi.fn(),
  updateStatus: vi.fn(),
  assign: vi.fn(),
  resolve: vi.fn(),
  audit: vi.fn(),
  cache: new Map<string, unknown>(),
}));
const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  idempotencyRecord: { findUnique: vi.fn(), create: vi.fn() },
}));

vi.mock('@/config/database', () => ({ prisma: db }));
vi.mock('@/config/env', () => ({ env: { JWT_ACCESS_SECRET: 'http-test-secret', NODE_ENV: 'test' } }));
vi.mock('@/config/redis', () => ({ redis: { set: vi.fn().mockResolvedValue('OK'), del: vi.fn().mockResolvedValue(1) } }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/config/sentry', () => ({ captureException: vi.fn() }));
vi.mock('@/services/user-read.service', () => ({ listUsers: m.list, getUserById: m.get, getOwnRecord: m.own }));
vi.mock('@/services/account-change.service', () => ({ updateStatus: m.updateStatus, updateRole: vi.fn() }));
vi.mock('@/services/audit.service', () => ({ log: m.audit }));
vi.mock('@/services/user.service', () => ({ assignBarcode: m.assign, resolveStudentByBarcode: m.resolve }));
vi.mock('@/services/student-lookup.service', () => ({}));
vi.mock('@/services/password-reset.service', () => ({}));
vi.mock('@/services/staff-account.service', () => ({}));
vi.mock('@/services/student-registration.service', () => ({}));
vi.mock('@/services/handover.service', () => ({}));
vi.mock('@/services/contact-change.service', () => ({}));
vi.mock('@/services/institute-card.service', () => ({}));
vi.mock('@/services/card-reissue.service', () => ({}));
vi.mock('@/controllers/profile.controller', () => ({
  updateProfile: vi.fn(), getAvatarUploadUrl: vi.fn(), confirmAvatar: vi.fn(), removeAvatar: vi.fn(), changeEmail: vi.fn(), changePassword: vi.fn(),
}));

import { userRoutes } from './user.routes';
import { errorHandler } from '@/middleware/error.middleware';
import { COOKIE_ACCESS_TOKEN } from '@/utils/constants';

const TARGET = '6f1b6e0e-1d6f-4c55-8d3b-0a5d6f0d4a11';
const fullRecord = {
  id: TARGET, indexNumber: 12, email: 'k@x.test', name: 'Kasun Perera', role: Role.STUDENT, phone: '0771110001', nic: '123456789V',
  address: '12 Main St', city: 'Colombo', barcode: 'LMS-DEMO-01', deletedAt: null, createdAt: '2026-09-04T00:00:00.000Z',
};
let server: Server;
let base: string;
let keyCounter = 0;

beforeEach(async () => {
  vi.clearAllMocks();
  m.cache.clear();
  m.list.mockResolvedValue({ data: [], count: 0 });
  m.get.mockResolvedValue({ user: { id: TARGET, name: 'Kasun Perera' }, fullRecordRead: false });
  m.own.mockResolvedValue(fullRecord);
  m.updateStatus.mockResolvedValue({ user: fullRecord, changed: true, handedOver: [] });
  m.assign.mockResolvedValue({ user: { id: TARGET, name: 'Kasun Perera', role: Role.STUDENT, barcode: 'LMS-NEW-01' }, previousBarcode: 'LMS-OLD-01' });
  m.resolve.mockResolvedValue({ id: TARGET, name: 'Kasun Perera', indexNumber: 12 });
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

const call = async (role: Role | null, method: string, path: string, body?: unknown, key?: string) => {
  // The role the route sees comes from the account row, not from the token.
  db.user.findUnique.mockResolvedValue({ role: role ?? Role.ADMIN, deletedAt: null, tokenVersion: 0, mustChangePassword: false });
  const token = role ? jwt.sign({ userId: `actor-${role}`, role }, 'http-test-secret') : null;
  keyCounter += 1;
  const response = await fetch(`${base}/api/users${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key ?? `40000000-0000-4000-8000-${String(keyCounter).padStart(12, '0')}`,
      ...(token ? { Cookie: `${COOKIE_ACCESS_TOKEN}=${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, json: JSON.parse(text) as { data?: Record<string, unknown> } };
};

describe('GET /users', () => {
  it('needs a signed-in user', async () => {
    expect((await call(null, 'GET', '')).status).toBe(401);
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at the route', async (role) => {
    expect((await call(role, 'GET', '')).status).toBe(403);
    expect(m.list).not.toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN])('asks the service on behalf of %s, never cached, and never writes an audit row for a list', async (role) => {
    const response = await call(role, 'GET', '?search=kasun');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.list).toHaveBeenCalledWith(expect.objectContaining({ search: 'kasun' }), expect.objectContaining({ role }));
    expect(m.audit).not.toHaveBeenCalled();
  });
});

describe('GET /users/:id', () => {
  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at the route', async (role) => {
    expect((await call(role, 'GET', `/${TARGET}`)).status).toBe(403);
    expect(m.get).not.toHaveBeenCalled();
  });

  it('writes one audit row when the owner opened a full record', async () => {
    m.get.mockResolvedValue({ user: fullRecord, fullRecordRead: true });
    const response = await call(Role.SUPER_ADMIN, 'GET', `/${TARGET}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_RECORD_VIEWED', targetType: 'User', targetId: TARGET,
        context: expect.objectContaining({ actorId: 'actor-SUPER_ADMIN', actorRole: Role.SUPER_ADMIN }),
      }),
    );
    // The row names who looked and which account, and carries no copy of the record itself.
    expect(JSON.stringify(m.audit.mock.calls[0])).not.toContain('123456789V');
  });

  it('writes no audit row for a desk read, or when the service says none is due', async () => {
    await call(Role.ADMIN, 'GET', `/${TARGET}`);
    await call(Role.SUPER_ADMIN, 'GET', `/${TARGET}`);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('rejects an id that is not a UUID before reading anything', async () => {
    expect((await call(Role.ADMIN, 'GET', '/not-an-id')).status).toBe(400);
    expect(m.get).not.toHaveBeenCalled();
  });
});

describe('GET /users/me', () => {
  it.each([Role.ADMIN, Role.TEACHER, Role.STUDENT])('gives %s their own full record', async (role) => {
    const response = await call(role, 'GET', '/me');
    expect(response.status).toBe(200);
    expect(m.own).toHaveBeenCalledWith(`actor-${role}`);
    expect(response.json.data).toMatchObject({ email: 'k@x.test', nic: '123456789V' });
  });
});

describe('answers to a status change', () => {
  const body = { isActive: false };

  it('gives the front desk the desk view, not the account behind it', async () => {
    const response = await call(Role.ADMIN, 'PATCH', `/${TARGET}/status`, body);
    expect(response.status).toBe(200);
    expect(response.json.data).toMatchObject({ id: TARGET, name: 'Kasun Perera', role: Role.STUDENT, phone: '0771110001' });
    for (const field of ['email', 'nic', 'address', 'city']) expect(response.json.data).not.toHaveProperty(field);
  });

  it('gives the owner the record without its identity data: that comes only from the audited read', async () => {
    const response = await call(Role.SUPER_ADMIN, 'PATCH', `/${TARGET}/status`, body);
    expect(response.json.data).toMatchObject({ email: 'k@x.test', phone: '0771110001' });
    for (const field of ['nic', 'address', 'city']) expect(response.json.data).not.toHaveProperty(field);
  });
});

describe('replaying a role-shaped answer', () => {
  const KEY = '40000000-0000-4000-8000-0000000000aa';

  it.each([
    ['status', 'PATCH', `/${TARGET}/status`, { isActive: false }],
    ['barcode', 'PATCH', `/${TARGET}/barcode`, { barcode: 'LMS-NEW-01' }],
  ])('never hands the owner\'s answer to the front desk that reuses the same key (%s)', async (_label, method, path, body) => {
    const owner = await call(Role.SUPER_ADMIN, method, path, body, KEY);
    expect(owner.status).toBe(200);
    const callsBefore = m.updateStatus.mock.calls.length + m.assign.mock.calls.length;

    const desk = await call(Role.ADMIN, method, path, body, KEY);
    expect(desk.status).toBe(200);
    // The handler ran again for the desk instead of replaying the stored body.
    expect(m.updateStatus.mock.calls.length + m.assign.mock.calls.length).toBe(callsBefore + 1);
  });

  it('still replays to the same actor repeating the same request (a retry)', async () => {
    await call(Role.ADMIN, 'PATCH', `/${TARGET}/status`, { isActive: false }, KEY);
    await call(Role.ADMIN, 'PATCH', `/${TARGET}/status`, { isActive: false }, KEY);
    expect(m.updateStatus).toHaveBeenCalledTimes(1);
  });
});

describe('identity answers are never cached', () => {
  it.each([
    ['status', 'PATCH', `/${TARGET}/status`, { isActive: false }, Role.ADMIN],
    ['barcode', 'PATCH', `/${TARGET}/barcode`, { barcode: 'LMS-NEW-01' }, Role.ADMIN],
    ['me', 'GET', '/me', undefined, Role.ADMIN],
    ['resolve-barcode', 'GET', '/resolve-barcode?code=LMS-NEW-01', undefined, Role.ADMIN],
  ])('marks the %s answer no-store', async (_label, method, path, body, role) => {
    const response = await call(role, method, path, body);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('PATCH /users/:id/barcode', () => {
  it('asks for the shape by the actor\'s role and audits the change with the old code', async () => {
    const response = await call(Role.ADMIN, 'PATCH', `/${TARGET}/barcode`, { barcode: 'LMS-NEW-01' });
    expect(response.status).toBe(200);
    expect(m.assign).toHaveBeenCalledWith(TARGET, { barcode: 'LMS-NEW-01' }, Role.ADMIN);
    expect(response.json.data).toMatchObject({ barcode: 'LMS-NEW-01' });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'BARCODE_ASSIGNED', targetId: TARGET, metadata: { before: { barcode: 'LMS-OLD-01' }, after: { barcode: 'LMS-NEW-01' } },
    }));
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('stops %s at the route', async (role) => {
    expect((await call(role, 'PATCH', `/${TARGET}/barcode`, { barcode: 'LMS-NEW-01' })).status).toBe(403);
    expect(m.assign).not.toHaveBeenCalled();
  });
});
