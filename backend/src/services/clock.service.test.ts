import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findUnique, mockEnv } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  mockEnv: { CLOCK_DRIVER: 'system' as 'system' | 'offset' },
}));

vi.mock('@/config/database', () => ({ prisma: { organizationSetting: { findUnique } } }));
vi.mock('@/config/env', () => ({ env: mockEnv }));

import { billingMonthOf, dayOfMonthInTz } from '@/utils/org-time';
import { DEFAULT_ORGANIZATION_ID } from '@/utils/constants';
import { CLOCK_OFFSET_KEY } from '@/utils/clock-offset';
import { getNow } from './clock.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const COLOMBO = 'Asia/Colombo';

describe('getNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-22T10:00:00Z'));
    findUnique.mockReset();
    mockEnv.CLOCK_DRIVER = 'system';
  });
  afterEach(() => vi.useRealTimers());

  it('is the system time, with no database read, by default', async () => {
    expect((await getNow()).toISOString()).toBe('2026-11-22T10:00:00.000Z');
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('ignores a stored offset while the driver is system', async () => {
    findUnique.mockResolvedValue({ value: 5 * DAY_MS });
    expect((await getNow()).toISOString()).toBe('2026-11-22T10:00:00.000Z');
    expect(findUnique).not.toHaveBeenCalled();
  });

  describe('with the offset driver', () => {
    beforeEach(() => { mockEnv.CLOCK_DRIVER = 'offset'; });

    it('is the system time while no offset is set', async () => {
      findUnique.mockResolvedValue(null);
      expect((await getNow()).toISOString()).toBe('2026-11-22T10:00:00.000Z');
    });

    it('moves by the stored offset and keeps running from there', async () => {
      findUnique.mockResolvedValue({ value: 19 * DAY_MS });
      expect((await getNow()).toISOString()).toBe('2026-12-11T10:00:00.000Z');
      vi.advanceTimersByTime(60_000);
      expect((await getNow()).toISOString()).toBe('2026-12-11T10:01:00.000Z');
    });

    it('can move the clock back', async () => {
      findUnique.mockResolvedValue({ value: -13 * DAY_MS });
      expect((await getNow()).toISOString()).toBe('2026-11-09T10:00:00.000Z');
    });

    it('reads the row of the organization asked about, the default one when none is named', async () => {
      findUnique.mockResolvedValue(null);
      await getNow();
      await getNow('org-b');
      expect(findUnique).toHaveBeenNthCalledWith(1, { where: { organizationId_key: { organizationId: DEFAULT_ORGANIZATION_ID, key: CLOCK_OFFSET_KEY } }, select: { value: true } });
      expect(findUnique).toHaveBeenNthCalledWith(2, { where: { organizationId_key: { organizationId: 'org-b', key: CLOCK_OFFSET_KEY } }, select: { value: true } });
    });

    it('gives the API and a worker the same moment from the same row', async () => {
      findUnique.mockResolvedValue({ value: 3 * DAY_MS });
      const [fromApi, fromWorker] = await Promise.all([getNow(), getNow()]);
      expect(fromWorker.getTime()).toBe(fromApi.getTime());
    });

    it.each([['text', 'soon'], ['fraction', 1.5], ['not a number', Number.NaN], ['far beyond any test', 1e17], ['null', null]])('ignores a stored value that is %s', async (_label, value) => {
      findUnique.mockResolvedValue({ value });
      expect((await getNow()).toISOString()).toBe('2026-11-22T10:00:00.000Z');
    });

    it('lets the billing month roll over at Colombo midnight, which is the evening before in UTC', async () => {
      vi.setSystemTime(new Date('2026-11-30T17:00:00Z'));
      findUnique.mockResolvedValue(null);
      expect(billingMonthOf(await getNow(), COLOMBO)).toBe('2026-11');

      findUnique.mockResolvedValue({ value: 2 * 60 * 60 * 1000 });
      const afterMidnight = await getNow();
      expect(afterMidnight.toISOString()).toBe('2026-11-30T19:00:00.000Z');
      expect(billingMonthOf(afterMidnight, COLOMBO)).toBe('2026-12');
      expect(dayOfMonthInTz(afterMidnight, COLOMBO)).toBe(1);
    });

    it('steps across the tenth and the eleventh of the month in Colombo', async () => {
      vi.setSystemTime(new Date('2026-12-10T08:00:00+05:30'));
      findUnique.mockResolvedValue(null);
      expect(dayOfMonthInTz(await getNow(), COLOMBO)).toBe(10);
      findUnique.mockResolvedValue({ value: DAY_MS });
      expect(dayOfMonthInTz(await getNow(), COLOMBO)).toBe(11);
    });
  });
});
