import type { PrismaClient } from '@prisma/client';
import { AppError } from '@/utils/app-error';
import { currentOrganizationId } from '@/utils/tenant-context';
import { scopeArgs } from '@/utils/tenant-scope';

/**
 * The client services use: every model operation is limited to the running organization. It does not see raw SQL,
 * which must filter for itself. Typed as `PrismaClient` because a query-only extension changes no result types.
 */
export const scopeClient = (base: PrismaClient): PrismaClient =>
  base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (model === 'Organization') return query(args);
          const result = await query(scopeArgs(model, operation, args, currentOrganizationId()) as typeof args);
          // Aimed at another organization's row, an upsert writes nothing and answers null instead of failing.
          if (operation === 'upsert' && result === null) throw new AppError('TENANT_MISMATCH', 403, 'That belongs to another organization.');
          return result;
        },
      },
    },
  }) as unknown as PrismaClient;
