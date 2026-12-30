import type { Request, RequestHandler } from 'express';
import { DEFAULT_ORGANIZATION_ID } from '@/utils/constants';
import { runAsOrganization } from '@/utils/tenant-context';

/**
 * Runs the rest of the request for one organization, decided by the server. Today every request is the default
 * organization; choosing by host name replaces only the resolver.
 */
export const createTenantMiddleware =
  (resolve: (req: Request) => string | Promise<string> = () => DEFAULT_ORGANIZATION_ID): RequestHandler =>
  (req, _res, next) => {
    new Promise<string>((done) => done(resolve(req)))
      .then((organizationId) => runAsOrganization(organizationId, () => next()))
      .catch(next);
  };
