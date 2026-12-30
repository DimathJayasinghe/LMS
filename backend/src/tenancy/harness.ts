import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import { unscopedPrisma as db } from '@/config/database';
import { env } from '@/config/env';
import { COOKIE_ACCESS_TOKEN } from '@/utils/constants';
import { buildIntegrityChecks } from '@/utils/tenant-integrity';
import type { Target } from './content';

export const ORG_HEADER = 'x-test-organization';
export type Who = 'owner' | 'desk' | 'teacher' | 'marker' | 'student' | 'public';

export const tokenFor = (user: { id: string; role: string; email: string; organizationId: string | null }) =>
  jwt.sign({ userId: user.id, role: user.role, email: user.email, organizationId: user.organizationId, tokenVersion: 0 }, env.JWT_ACCESS_SECRET, { expiresIn: '10m' });

export const listen = (app: Express) =>
  new Promise<{ url: string; server: Server }>((done) => {
    const server = app.listen(0, () => done({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }));
  });

export interface Sent {
  method: string;
  url: string;
  organizationId: string;
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export const send = async (base: string, { method, url, organizationId, token, body, headers }: Sent) => {
  const raw = typeof body === 'string' || body instanceof FormData || body instanceof Uint8Array;
  const response = await fetch(base + url, {
    method,
    redirect: 'manual',
    headers: {
      [ORG_HEADER]: organizationId,
      ...(token ? { cookie: `${COOKIE_ACCESS_TOKEN}=${token}` } : {}),
      ...(method === 'GET' ? {} : { 'idempotency-key': randomUUID() }),
      ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined || method === 'GET' ? undefined : raw ? (body as RequestInit['body']) : JSON.stringify(body),
  });
  // The live-update stream never ends; its status is all a test needs.
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel();
    return { status: response.status, text: '' };
  }
  return { status: response.status, text: await response.text() };
};

const tenantModels = Prisma.dmmf.datamodel.models.filter((m) => m.name !== 'Organization').map((m) => m.name[0]!.toLowerCase() + m.name.slice(1));

/** Every row an organization owns, for "nothing changed". */
export const snapshot = async (organizationId: string) => {
  const rows: Record<string, unknown[]> = {};
  for (const model of tenantModels) {
    rows[model] = await (db as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown[]> }>)[model]!.findMany({ where: { organizationId }, orderBy: { id: 'asc' } });
  }
  return JSON.stringify(rows);
};

const checks = buildIntegrityChecks(readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8'));
const union = checks.map((c) => `SELECT '${c.name}' AS "name", "violations" FROM (${c.sql}) q`).join(' UNION ALL ');

/** Rows that point at another organization's row, by relation. */
export const crossOrganizationRows = async () => {
  const rows = await db.$queryRawUnsafe<Array<{ name: string; violations: number | bigint }>>(union);
  return rows.filter((row) => Number(row.violations) > 0).map((row) => `${row.name}: ${row.violations}`);
};

/** Anything in a response that could only have come from the target organization. */
export const leaks = (text: string, w: Target) =>
  [w.tag, ...Object.values(w).flatMap((v) => (typeof v === 'object' && v && 'id' in v ? [String((v as { id: string }).id)] : []))].filter((mark) => text.includes(mark));
