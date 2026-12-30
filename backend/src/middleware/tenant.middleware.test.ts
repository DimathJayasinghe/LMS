import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createTenantMiddleware } from './tenant.middleware';
import { currentOrganizationId } from '@/utils/tenant-context';
import { DEFAULT_ORGANIZATION_ID } from '@/utils/constants';

vi.unmock('@/utils/tenant-context');

const run = (middleware: ReturnType<typeof createTenantMiddleware>): Promise<{ seen?: string; error?: unknown }> =>
  new Promise((resolve) => {
    middleware({} as Request, {} as Response, (error?: unknown) => resolve(error ? { error } : { seen: currentOrganizationId() }));
  });

describe('tenant middleware', () => {
  it('serves the default organization', async () => {
    await expect(run(createTenantMiddleware())).resolves.toEqual({ seen: DEFAULT_ORGANIZATION_ID });
  });

  it('serves whatever the resolver answers, sync or async', async () => {
    await expect(run(createTenantMiddleware(() => 'org-b'))).resolves.toEqual({ seen: 'org-b' });
    await expect(run(createTenantMiddleware(async () => 'org-c'))).resolves.toEqual({ seen: 'org-c' });
  });

  it('hands a resolver failure to the error handler', async () => {
    const boom = new Error('boom');
    await expect(run(createTenantMiddleware(() => Promise.reject(boom)))).resolves.toEqual({ error: boom });
    await expect(run(createTenantMiddleware(() => { throw boom; }))).resolves.toEqual({ error: boom });
  });
});
