import { describe, expect, it, vi } from 'vitest';
import { currentOrganizationId, runAsOrganization } from './tenant-context';

vi.unmock('@/utils/tenant-context');

/** Like a Prisma query: it does nothing, and reads the context, only when awaited. */
const lazy = (): PromiseLike<string> => ({ then: (ok, no) => Promise.resolve().then(currentOrganizationId).then(ok, no) });

describe('tenant context', () => {
  it('has no organization outside a run', () => {
    expect(() => currentOrganizationId()).toThrow(expect.objectContaining({ code: 'TENANT_CONTEXT_MISSING' }) as Error);
  });

  it('keeps the organization across an await', async () => {
    await expect(runAsOrganization('a', async () => { await Promise.resolve(); return currentOrganizationId(); })).resolves.toBe('a');
  });

  it('scopes a lazy query that the callback only returns', async () => {
    await expect(runAsOrganization('a', () => lazy())).resolves.toBe('a');
  });

  it('keeps concurrent runs apart', async () => {
    const read = (id: string, ms: number) => runAsOrganization(id, async () => { await new Promise((r) => setTimeout(r, ms)); return currentOrganizationId(); });
    await expect(Promise.all([read('a', 10), read('b', 1)])).resolves.toEqual(['a', 'b']);
  });

  it('restores the outer organization after an inner run', async () => {
    await runAsOrganization('a', async () => {
      await expect(runAsOrganization('b', () => currentOrganizationId())).resolves.toBe('b');
      expect(currentOrganizationId()).toBe('a');
    });
  });
});
