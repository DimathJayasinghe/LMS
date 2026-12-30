import { vi } from 'vitest';
import { DEFAULT_ORGANIZATION_ID } from './src/utils/constants';

/**
 * Unit tests call services directly, with no request around them: outside a run they get the default organization.
 * The database tests (vitest.integration.config.ts) do not load this file, and a test of the context unmocks it.
 */
vi.mock('@/utils/tenant-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/tenant-context')>();
  return {
    ...actual,
    currentOrganizationId: () => {
      try {
        return actual.currentOrganizationId();
      } catch {
        return DEFAULT_ORGANIZATION_ID;
      }
    },
  };
});
