import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '@/utils/app-error';

/** Which organization the running request, job or script works for. Set once at the edge, never from client input. */
const storage = new AsyncLocalStorage<{ organizationId: string }>();

/**
 * `fn` is awaited inside the context on purpose: a Prisma query only starts when it is awaited, so returning it
 * unstarted would run it with no organization.
 */
export const runAsOrganization = <T>(organizationId: string, fn: () => T | PromiseLike<T>): Promise<T> =>
  storage.run({ organizationId }, async () => await fn());

export const currentOrganizationId = (): string => {
  const context = storage.getStore();
  if (!context) throw new AppError('TENANT_CONTEXT_MISSING', 500, 'No organization is set for this operation.');
  return context.organizationId;
};
