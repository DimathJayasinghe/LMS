import { prisma } from '@/config/database';
import { logger } from '@/config/logger';
import { runAsOrganization } from '@/utils/tenant-context';

/** Runs a queued job for the organization it names. A job queued before jobs named one runs only if there is no choice to make. */
export const runForJobOrganization = async <T>(organizationId: string | undefined, work: () => T | PromiseLike<T>): Promise<T> => {
  if (organizationId) return runAsOrganization(organizationId, work);
  const found = await prisma.organization.findMany({ select: { id: true }, take: 2 });
  if (found.length !== 1) throw new Error('The job names no organization and there is not exactly one.');
  return runAsOrganization(found[0]!.id, work);
};

/** Scheduled work that belongs to everyone: once per active organization. One failure does not stop the others. */
export const runForEveryOrganization = async (work: (organizationId: string) => Promise<void>): Promise<void> => {
  const organizations = await prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
  let failed = 0;
  for (const { id } of organizations) {
    try {
      await runAsOrganization(id, () => work(id));
    } catch (err) {
      failed += 1;
      logger.error({ err, organizationId: id }, 'Scheduled work failed for an organization');
    }
  }
  if (failed > 0) throw new Error(`Scheduled work failed for ${failed} of ${organizations.length} organization(s).`);
};
