import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaClient, Role } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { deleteR2Object, listR2KeysByPrefix } from '../utils/r2';
import { AUDIT_ACTION, DEFAULT_ORGANIZATION_ID } from '../utils/constants';
import { NIC_KEY_PREFIX, findNewestBackup, parsePurgeArgs, runPurge } from './purge-nic-photos-lib';

/**
 * Operator command, not part of the API. Report only unless `--enforce` is given (see purge-nic-photos-lib.ts):
 *   docker compose exec backend node dist/scripts/purge-nic-photos.js
 *   docker compose run --rm -v ./backups:/backups:ro backend node dist/scripts/purge-nic-photos.js --enforce
 * Runbook: context/documents/12-data-backup-and-recovery.md, "Purging NIC photos".
 */
const run = async (): Promise<void> => {
  const args = parsePurgeArgs(process.argv.slice(2), process.env);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    // The audit row needs an actor; find one before anything is deleted so the purge never ends unrecorded.
    const owner = args.enforce ? await db.user.findFirst({ where: { organizationId: DEFAULT_ORGANIZATION_ID, role: Role.SUPER_ADMIN, deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } }) : null;
    if (args.enforce && !owner) throw new Error('Refused: there is no owner account to record the purge against.');

    const result = await runPurge(args, {
      usersWithPhotos: () => db.user.findMany({ where: { OR: [{ nicFrontUrl: { not: null } }, { nicBackUrl: { not: null } }] }, select: { id: true, nicFrontUrl: true, nicBackUrl: true } }),
      keysUnderPrefix: listR2KeysByPrefix,
      deleteObject: (key) => deleteR2Object(key),
      probeDelete: () => deleteR2Object(`${NIC_KEY_PREFIX}.purge-probe-${randomUUID()}`),
      newestBackupAt: findNewestBackup,
      clearPhotoColumns: async (ids) => (await db.user.updateMany({ where: { id: { in: ids } }, data: { nicFrontUrl: null, nicBackUrl: null } })).count,
      recordPurge: async (summary) => {
        await db.auditLog.create({ data: { action: AUDIT_ACTION.NIC_PHOTOS_PURGED, description: 'NIC photos purged', actorId: owner!.id, actorRole: Role.SUPER_ADMIN, organizationId: DEFAULT_ORGANIZATION_ID, metadata: { via: 'operator-cli', ...summary } } });
      },
      now: () => new Date(),
      print: (line) => console.log(line),
    });
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await db.$disconnect();
    await pool.end();
  }
};

run().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
