import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { CLOCK_OFFSET_KEY, MAX_CLOCK_OFFSET_MS } from '../utils/clock-offset';
import { assertClockScriptAllowed, offsetToReach, parseClockArgs, writeClockOffset } from './dev-set-clock-lib';

const NOW = new Date('2026-11-22T10:00:00Z');

describe('parseClockArgs', () => {
  it('reads a target moment with an explicit offset', () => {
    expect(parseClockArgs(['2026-12-10T08:00:00+05:30', ], NOW)).toEqual({ kind: 'set', offsetMs: Date.parse('2026-12-10T08:00:00+05:30') - NOW.getTime() });
    expect(parseClockArgs(['2026-12-11T00:30Z'], NOW)).toMatchObject({ kind: 'set' });
  });

  it('can reset', () => {
    expect(parseClockArgs(['--reset'], NOW)).toEqual({ kind: 'reset' });
  });

  it.each([
    ['nothing', []],
    ['a moment with no zone, which would depend on the machine', ['2026-12-10T08:00:00']],
    ['a date alone', ['2026-12-10']],
    ['text', ['tomorrow']],
    ['an impossible date', ['2026-02-30T08:00:00+05:30']],
    ['a moment and a reset together', ['2026-12-10T08:00:00+05:30', '--reset']],
    ['two moments', ['2026-12-10T08:00:00+05:30', '2026-12-11T08:00:00+05:30']],
    ['an unknown flag', ['--forward']],
    ['a moment more than ten years away', ['2046-12-10T08:00:00+05:30']],
  ])('refuses %s', (_label, args) => {
    expect(() => parseClockArgs(args, NOW)).toThrow();
  });
});

describe('offsetToReach', () => {
  it('is how far the real clock has to move, negative to go back', () => {
    expect(offsetToReach(new Date('2026-11-23T10:00:00Z'), NOW)).toBe(24 * 60 * 60 * 1000);
    expect(offsetToReach(new Date('2026-11-21T10:00:00Z'), NOW)).toBe(-24 * 60 * 60 * 1000);
  });

  it('stays inside the limit the clock service honours', () => {
    expect(MAX_CLOCK_OFFSET_MS).toBeGreaterThan(24 * 60 * 60 * 1000);
  });
});

describe('assertClockScriptAllowed', () => {
  it('works only where the settable clock is on', () => {
    expect(() => assertClockScriptAllowed({ NODE_ENV: 'development', CLOCK_DRIVER: 'offset' })).not.toThrow();
    expect(() => assertClockScriptAllowed({ NODE_ENV: 'development', CLOCK_DRIVER: 'system' })).toThrow(/CLOCK_DRIVER=offset/);
    expect(() => assertClockScriptAllowed({ NODE_ENV: 'development' })).toThrow(/CLOCK_DRIVER=offset/);
  });

  it('refuses production whatever the driver says', () => {
    expect(() => assertClockScriptAllowed({ NODE_ENV: 'production', CLOCK_DRIVER: 'offset' })).toThrow(/production/);
  });
});

describe('writeClockOffset', () => {
  const makeDb = (owner: { id: string } | null) => {
    const db = {
      user: { findFirst: vi.fn().mockResolvedValue(owner) },
      organizationSetting: { upsert: vi.fn().mockResolvedValue({}), deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    return { db, client: db as unknown as PrismaClient };
  };

  it('stores the offset on the organization row, credited to its oldest active owner', async () => {
    const { db, client } = makeDb({ id: 'owner-1' });
    await writeClockOffset(client, 'org-1', 86_400_000);
    expect(db.user.findFirst).toHaveBeenCalledWith({ where: { organizationId: 'org-1', role: 'SUPER_ADMIN', deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    expect(db.organizationSetting.upsert).toHaveBeenCalledWith({
      where: { organizationId_key: { organizationId: 'org-1', key: CLOCK_OFFSET_KEY } },
      create: { organizationId: 'org-1', key: CLOCK_OFFSET_KEY, value: 86_400_000, updatedById: 'owner-1' },
      update: { value: 86_400_000, updatedById: 'owner-1' },
    });
  });

  it('removes the row on reset, so the clock is real time again', async () => {
    const { db, client } = makeDb(null);
    await writeClockOffset(client, 'org-1', null);
    expect(db.organizationSetting.deleteMany).toHaveBeenCalledWith({ where: { organizationId: 'org-1', key: CLOCK_OFFSET_KEY } });
    expect(db.organizationSetting.upsert).not.toHaveBeenCalled();
  });

  it('says so when there is no owner to credit', async () => {
    const { db, client } = makeDb(null);
    await expect(writeClockOffset(client, 'org-1', 1000)).rejects.toThrow(/owner/i);
    expect(db.organizationSetting.upsert).not.toHaveBeenCalled();
  });
});
