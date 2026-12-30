import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { unscopedPrisma as db } from '@/config/database';
import { createRateLimiters } from '@/config/rate-limiter';
import { connectRedis, disconnectRedis } from '@/config/redis';
import { catalogue } from './cases/catalogue';
import { money } from './cases/money';
import { people } from './cases/people';
import { teaching } from './cases/teaching';
import type { Case, Cases } from './cases/types';
import type { Target } from './content';
import { clear, request, seed } from './fixture';
import { crossOrganizationRows, leaks, listen, ORG_HEADER, send, snapshot, tokenFor } from './harness';
import { recordMounts, routeTable } from './route-table';

// Organization B sends every request the application answers, naming the ids of another organization's rows.
recordMounts();
const cases: Cases = { ...catalogue, ...people, ...teaching, ...money };
let url = '';
let server: Server;
let routes: string[] = [];
let attacker: Target;

beforeAll(async () => {
  await connectRedis();
  const { createApp } = await import('@/app');
  const app = createApp(createRateLimiters(), (req) => String(req.headers[ORG_HEADER]));
  routes = routeTable(app);
  ({ url, server } = await listen(app));
});
beforeEach(clear);
afterAll(async () => {
  server.close();
  await db.$disconnect();
  await disconnectRedis();
});

it('has a case for every route and no case for a route that is gone', () => {
  expect(routes.filter((route) => !cases[route])).toEqual([]);
  expect(Object.keys(cases).filter((route) => !routes.includes(route))).toEqual([]);
});

it('gives a reason wherever a case departs from the default', () => {
  expect(Object.entries(cases).filter(([, c]) => (c.a ?? c.b) !== undefined && !c.why)).toEqual([]);
});

describe.each(Object.entries(cases))('%s', (route, c) => {
  it('gives another organization nothing, and works for its own', async () => {
    const target = await seed('aa');
    await c.given?.(target);
    attacker = await seed('bb');

    const before = await snapshot(target.organizationId);
    const linked = await crossOrganizationRows();
    const other = await send(url, request(route, c, target, attacker));
    const ok = other.status < 300;
    expect(ok || other.status === 404 || other.status === c.b, `organization B got ${other.status} ${other.text.slice(0, 300)}`).toBe(true);
    if (ok) expect(leaks(other.text, target), 'organization B was shown rows of A').toEqual([]);
    expect(await snapshot(target.organizationId), 'organization B changed rows of A').toBe(before);
    expect(await crossOrganizationRows()).toEqual(linked);

    const sent = request(route, c, target, target);
    const own = await send(url, sent);
    if (c.a) {
      expect(own.status, own.text.slice(0, 300)).toBe(c.a);
      return;
    }
    expect(own.status, `the positive control failed: ${own.text.slice(0, 300)}`).toBeLessThan(400);
    if (sent.method === 'GET' && !c.blank) {
      expect(leaks(own.text, target), `A was shown nothing of its own, so B seeing nothing proves nothing: ${own.text.slice(0, 200)}`).not.toEqual([]);
    }
    // A write that "succeeds" and changes nothing would have proved nothing about organization B.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(sent.method) && !c.noWrite) {
      await expect.poll(() => snapshot(target.organizationId), { message: 'the positive control wrote nothing', timeout: 3000 }).not.toBe(before);
    }
  });
});

/** The answer without the moment it was made. */
const steady = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'TIME');

// Counts and totals name no row, so a leak into them only shows as an answer that moves.
describe.each(Object.entries(cases).filter(([route, c]) => route.startsWith('GET ') && !c.a))('%s', (route, c) => {
  it('answers one organization the same whether or not another has rows', async () => {
    const own = await seed('bb');
    await c.given?.(own);
    const sent = request(route, c, own, own);
    const alone = await send(url, sent);
    const other = await seed('aa');
    await c.given?.(other);
    const beside = await send(url, sent);
    expect([beside.status, steady(beside.text)]).toEqual([alone.status, steady(alone.text)]);
  });
});

it('refuses one organization sign-in on another', async () => {
  const [a, b] = [await seed('aa'), await seed('bb')];
  const answer = await send(url, { method: 'GET', url: '/api/users', organizationId: b.organizationId, token: tokenFor(a.owner) });
  expect(answer).toMatchObject({ status: 403 });
  expect(answer.text).toContain('TENANT_MISMATCH');
});

/** Where the other organization's body or query differs by one of its ids or codes, as `[where, value]`. */
const foreignFields = (theirs: unknown, marks: Set<string>, at: string[] = []): Array<[string[], unknown]> => {
  if (theirs && typeof theirs === 'object' && !(theirs instanceof FormData)) {
    return Object.entries(theirs).flatMap(([key, value]) => foreignFields(value, marks, [...at, key]));
  }
  // A whole string body is one signed message, sent by the main pass.
  return at.length > 1 && [...marks].some((mark) => String(theirs).includes(mark)) ? [[at, theirs]] : [];
};

const marksOf = (w: Target) =>
  new Set([w.cardCode, w.userCode, String(w.student.indexNumber), ...Object.values(w).flatMap((v) => (typeof v === 'object' && v && 'id' in v ? [String((v as { id: string }).id)] : []))]);

const withField = (body: unknown, at: string[], value: unknown): unknown => {
  const copy = structuredClone(body) as Record<string, unknown>;
  at.slice(0, -1).reduce((node, key) => node[key] as Record<string, unknown>, copy)[at.at(-1)!] = value;
  return copy;
};

// The path is the caller's own, so only the named field can be what is refused.
describe.each(Object.entries(cases).filter(([, c]) => c.body || c.query || c.extra))('%s', (route, c) => {
  it('accepts none of another organization ids one at a time', async () => {
    const extras = (c.extra ?? []).map((extra): Case => ({ ...c, ...extra }));
    for (const variant of [c, ...extras]) {
      const ready = async (label: string) => {
        const world = await seed(label);
        await variant.given?.(world);
        return world;
      };
      const probe = await ready('aa');
      const fields = foreignFields({ body: variant.body?.(probe), query: variant.query?.(probe) }, marksOf(probe)).map(([at]) => at);
      // An extra exists to carry an id, so one that carries none is a broken case.
      if (extras.includes(variant)) expect(fields).not.toEqual([]);
      if (fields.length === 0) continue;

      const unchanged = await ready('bb');
      const control = await send(url, request(route, variant, unchanged, unchanged));
      expect(control.status === variant.a || control.status < 400, `with its own ids: ${control.status} ${control.text.slice(0, 200)}`).toBe(true);

      for (const at of fields) {
        const [target, caller] = [await ready('aa'), await ready('bb')];
        const mixed = (part: 'body' | 'query') => {
          const own = variant[part]!(caller);
          if (at[0] !== part) return own;
          const theirs = at.slice(1).reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], variant[part]!(target));
          return withField(own, at.slice(1), theirs);
        };
        const one: Case = { ...variant, body: variant.body && (() => mixed('body')), query: variant.query && (() => mixed('query') as Record<string, string>) };

        const before = await snapshot(target.organizationId);
        const linked = await crossOrganizationRows();
        const answer = await send(url, request(route, one, caller, caller));
        const label = `${at.join('.')} of another organization: ${answer.status} ${answer.text.slice(0, 200)}`;
        // No `a` allowance: a foreign key that is wrongly accepted also ends at the missing object store with a 500.
        expect(answer.status, label).toBeLessThan(500);
        if (answer.status < 300) expect(leaks(answer.text, target), label).toEqual([]);
        expect(await snapshot(target.organizationId), label).toBe(before);
        expect(await crossOrganizationRows(), label).toEqual(linked);
      }
    }
  });
});
