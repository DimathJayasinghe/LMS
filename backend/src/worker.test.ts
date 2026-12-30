import { beforeEach, expect, it, vi } from 'vitest';

const CLOCK_MOMENT = new Date('2027-03-11T02:30:00Z');
const mocks = vi.hoisted(() => ({ processors: new Map<string, () => Promise<void>>(), read: vi.fn(), generate: vi.fn(), now: vi.fn() }));
vi.mock('bullmq', () => ({ Worker: class {
  constructor(name: string, processor: () => Promise<void>) { mocks.processors.set(name, processor); }
  on() { return this; }
  waitUntilReady() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
} }));
vi.mock('@/config/database', () => ({ prisma: { organization: { findMany: () => Promise.resolve([{ id: 'org-a' }, { id: 'org-b' }]) } } }));
vi.mock('@/config/redis', () => ({ redis: { duplicate: vi.fn() } }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));
vi.mock('@/config/sentry', () => ({ initSentry: vi.fn(), captureException: vi.fn() }));
vi.mock('@/jobs/sms.job', () => ({ processSmsJob: vi.fn() }));
vi.mock('@/jobs/notification.queue', () => ({ scheduleWeeklyTimetableGeneration: vi.fn() }));
vi.mock('@/services/timetable.service', () => ({ generateSessions: mocks.generate }));
vi.mock('@/services/clock.service', () => ({ getNow: mocks.now }));
vi.mock('@/services/settings.service', () => ({ createSettingsReader: vi.fn(() => mocks.read) }));

beforeEach(() => { mocks.read.mockResolvedValue(30); mocks.generate.mockResolvedValue({}); mocks.now.mockResolvedValue(CLOCK_MOMENT); });

it('generates for every organization with its own generation window', async () => {
  await import('./worker');
  const { JOB_QUEUE_TIMETABLE } = await import('@/utils/constants');
  const { createSettingsReader } = await import('@/services/settings.service');
  await mocks.processors.get(JOB_QUEUE_TIMETABLE)!();
  expect(vi.mocked(createSettingsReader).mock.calls).toEqual([['org-a'], ['org-b']]);
  expect(mocks.now.mock.calls).toEqual([['org-a'], ['org-b']]);
  expect(mocks.generate).toHaveBeenCalledTimes(2);
  expect(mocks.read).toHaveBeenCalledWith('timetable.generateAheadDays');
  const [from, to] = mocks.generate.mock.calls[0]! as [Date, Date];
  expect(to.getTime() - from.getTime()).toBe(30 * 24 * 60 * 60 * 1000);
});

it('starts the generation window at the clock moment, not the machine time', async () => {
  await import('./worker');
  const { JOB_QUEUE_TIMETABLE } = await import('@/utils/constants');
  await mocks.processors.get(JOB_QUEUE_TIMETABLE)!();
  const [from] = mocks.generate.mock.calls.at(-1)! as [Date, Date];
  expect(from.toISOString()).toBe(CLOCK_MOMENT.toISOString());
});
