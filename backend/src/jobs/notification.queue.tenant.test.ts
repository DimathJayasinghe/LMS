import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock('bullmq', () => ({ Queue: class { add = m.add; upsertJobScheduler = vi.fn(); } }));
vi.mock('@/config/redis', () => ({ redis: { duplicate: () => ({}) } }));
vi.mock('@/jobs/sms.job', () => ({ getNotifyConfig: vi.fn() }));

import { enqueueSmsJob } from './notification.queue';
import { runAsOrganization } from '@/utils/tenant-context';

vi.unmock('@/utils/tenant-context');

describe('enqueueSmsJob', () => {
  it('records which organization the message belongs to', async () => {
    await runAsOrganization('org-b', () => enqueueSmsJob({ to: '94770000000', message: 'hi' }));
    expect(m.add).toHaveBeenCalledWith(expect.any(String), { to: '94770000000', message: 'hi', organizationId: 'org-b' });
  });
});
