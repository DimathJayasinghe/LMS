import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ organizations: vi.fn() }));
vi.mock('@/config/database', () => ({ prisma: { organization: { findMany: m.organizations } } }));
vi.mock('@/config/logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }));

import { runForEveryOrganization, runForJobOrganization } from './tenant-jobs';
import { currentOrganizationId } from '@/utils/tenant-context';

vi.unmock('@/utils/tenant-context');

beforeEach(() => m.organizations.mockReset());

describe('runForJobOrganization', () => {
  it('runs for the organization the job names, without looking anything up', async () => {
    await expect(runForJobOrganization('org-b', () => currentOrganizationId())).resolves.toBe('org-b');
    expect(m.organizations).not.toHaveBeenCalled();
  });

  it('runs a job queued before the field existed while there is only one organization', async () => {
    m.organizations.mockResolvedValue([{ id: 'only' }]);
    await expect(runForJobOrganization(undefined, () => currentOrganizationId())).resolves.toBe('only');
  });

  it.each([[[]], [[{ id: 'a' }, { id: 'b' }]]])('refuses a job naming none when the choice is not certain: %j', async (rows) => {
    m.organizations.mockResolvedValue(rows);
    const work = vi.fn();
    await expect(runForJobOrganization(undefined, work)).rejects.toThrow(/organization/);
    expect(work).not.toHaveBeenCalled();
  });
});

describe('runForEveryOrganization', () => {
  it('runs once per active organization, each in its own context', async () => {
    m.organizations.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    const seen: string[][] = [];
    await runForEveryOrganization(async (id) => { seen.push([id, currentOrganizationId()]); });
    expect(seen).toEqual([['a', 'a'], ['b', 'b']]);
    expect(m.organizations).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true } }));
  });

  it('carries on past a failure and then reports it, so the job is retried', async () => {
    m.organizations.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    const done: string[] = [];
    await expect(runForEveryOrganization(async (id) => {
      if (id === 'a') throw new Error('boom');
      done.push(id);
    })).rejects.toThrow(/1 of 2/);
    expect(done).toEqual(['b']);
  });
});
