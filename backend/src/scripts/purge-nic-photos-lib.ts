import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * One-off purge of the NIC photos collected before decision D-IDENTITY-1 (nothing reads them, so they are pure liability).
 * Report-only by default: counts and a dry-run key list, no writes. `--enforce` deletes the objects, clears the two columns
 * and writes one audit record, and only runs when a recent backup exists and the storage key is allowed to delete.
 * The deletion is irreversible by design. Output is for the operator's terminal and is never committed.
 */
export interface PurgeArgs {
  enforce: boolean;
  backupDir: string;
  maxBackupAgeHours: number;
  listLimit: number;
}

export interface PhotoOwner {
  id: string;
  nicFrontUrl: string | null;
  nicBackUrl: string | null;
}

export interface PurgeDeps {
  usersWithPhotos: () => Promise<PhotoOwner[]>;
  /** Every key under the NIC prefix, so photos uploaded but never confirmed (no database pointer) are found too. */
  keysUnderPrefix: (prefix: string) => Promise<string[]>;
  deleteObject: (key: string) => Promise<void>;
  /** A harmless delete of a key that does not exist: succeeds only when the storage key may delete. */
  probeDelete: () => Promise<void>;
  newestBackupAt: (dir: string) => Promise<Date | null>;
  clearPhotoColumns: (userIds: string[]) => Promise<number>;
  recordPurge: (summary: { usersWithPhotos: number; objectsDeleted: number; objectsFailed: number }) => Promise<void>;
  now: () => Date;
  print: (line: string) => void;
}

export interface PurgeResult {
  mode: 'REPORT_ONLY' | 'ENFORCE';
  usersWithPhotos: number;
  objects: number;
  /** Objects with no database pointer; `null` when the bucket could not be listed. */
  orphanObjects: number | null;
  deleted: number;
  failed: number;
  columnsCleared: number;
  /** Stored values that are not under `nic/`: never deleted, and the student's pointers are left for a person to look at. */
  outsidePrefix: number;
}

export const NIC_KEY_PREFIX = 'nic/';
const USAGE = 'Usage: node dist/scripts/purge-nic-photos.js [--enforce] [--backup-dir /backups] [--max-backup-age-hours 24] [--list-limit 50]';

const positiveInteger = (value: string | undefined, option: string): number => {
  if (value === undefined || !/^\d+$/.test(value) || Number(value) < 1) throw new Error(`${option} needs a whole number of at least 1. ${USAGE}`);
  return Number(value);
};

export const parsePurgeArgs = (args: string[], env: Record<string, string | undefined>): PurgeArgs => {
  const parsed: PurgeArgs = { enforce: false, backupDir: env.BACKUP_DIR || '/backups', maxBackupAgeHours: 24, listLimit: 50 };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const value = args[i + 1];
    if (arg === '--enforce') parsed.enforce = true;
    else if (arg === '--backup-dir' && value && !value.startsWith('--')) { parsed.backupDir = value; i += 1; }
    else if (arg === '--max-backup-age-hours') { parsed.maxBackupAgeHours = positiveInteger(value, arg); i += 1; }
    else if (arg === '--list-limit') { parsed.listLimit = positiveInteger(value, arg); i += 1; }
    else throw new Error(`Unknown or incomplete option "${arg}". ${USAGE}`);
  }
  return parsed;
};

/** Modification time of the newest checksum file (written last by `docker/backup/db-backup.sh`) across the backup tiers. */
export const findNewestBackup = async (dir: string): Promise<Date | null> => {
  let newest: Date | null = null;
  for (const tier of ['daily', 'weekly', 'monthly']) {
    let files: string[];
    try {
      files = await readdir(join(dir, tier));
    } catch {
      continue;
    }
    for (const file of files.filter((name) => name.endsWith('.sha256'))) {
      const { mtime } = await stat(join(dir, tier, file));
      if (!newest || mtime > newest) newest = mtime;
    }
  }
  return newest;
};

const photoKeys = (user: PhotoOwner): string[] => [user.nicFrontUrl, user.nicBackUrl].filter((key): key is string => Boolean(key));

const assertSafeToEnforce = async (args: PurgeArgs, deps: PurgeDeps): Promise<void> => {
  const backupAt = await deps.newestBackupAt(args.backupDir);
  if (!backupAt) throw new Error(`Refused: no backup found under ${args.backupDir}. Take one (docker compose run --rm backup) and mount it with --backup-dir.`);
  const ageHours = (deps.now().getTime() - backupAt.getTime()) / 3_600_000;
  if (ageHours > args.maxBackupAgeHours) throw new Error(`Refused: the newest backup is ${Math.floor(ageHours)} hours old (limit ${args.maxBackupAgeHours}). Take a fresh one first.`);
  try {
    await deps.probeDelete();
  } catch (error) {
    throw new Error(`Refused: the storage key could not delete objects (${(error as Error).message}). Grant delete permission, then run again.`, { cause: error });
  }
};

export const runPurge = async (args: PurgeArgs, deps: PurgeDeps): Promise<PurgeResult> => {
  const users = await deps.usersWithPhotos();
  // The columns hold keys written by the old confirm endpoint, always under nic/. Anything else is not ours to delete.
  const outside = new Set(users.flatMap(photoKeys).filter((key) => !key.startsWith(NIC_KEY_PREFIX)));
  const referenced = new Set(users.flatMap(photoKeys).filter((key) => key.startsWith(NIC_KEY_PREFIX)));
  let listed: string[] | null = null;
  try {
    listed = await deps.keysUnderPrefix(NIC_KEY_PREFIX);
  } catch {
    deps.print('Could not list the bucket: photos with no database pointer were not counted.');
  }
  const keys = [...new Set([...referenced, ...(listed ?? [])])].filter((key) => key.startsWith(NIC_KEY_PREFIX)).sort();
  const orphanObjects = listed ? keys.filter((key) => !referenced.has(key)).length : null;

  deps.print(`${users.length} students have NIC photos on file; ${keys.length} objects in total (${orphanObjects ?? 'unknown'} with no database pointer).`);
  if (outside.size > 0) deps.print(`${outside.size} stored values are outside nic/ and will not be touched; check them by hand.`);
  for (const key of keys.slice(0, args.listLimit)) deps.print(`  ${key}`);
  if (keys.length > args.listLimit) deps.print(`  ... and ${keys.length - args.listLimit} more`);

  const result: PurgeResult = { mode: args.enforce ? 'ENFORCE' : 'REPORT_ONLY', usersWithPhotos: users.length, objects: keys.length, orphanObjects, deleted: 0, failed: 0, columnsCleared: 0, outsidePrefix: outside.size };
  if (!args.enforce) {
    deps.print('Report only: nothing was changed. Run with --enforce (after a backup) to delete these objects.');
    return result;
  }

  await assertSafeToEnforce(args, deps);
  const failedKeys = new Set<string>();
  for (const key of keys) {
    try {
      await deps.deleteObject(key);
      result.deleted += 1;
    } catch {
      failedKeys.add(key);
      result.failed += 1;
    }
  }
  // A pointer is cleared only when every object it names is gone, so a failed delete can be found and retried.
  const clearable = users.filter((user) => photoKeys(user).every((key) => key.startsWith(NIC_KEY_PREFIX) && !failedKeys.has(key))).map((user) => user.id);
  if (clearable.length > 0) result.columnsCleared = await deps.clearPhotoColumns(clearable);
  await deps.recordPurge({ usersWithPhotos: users.length, objectsDeleted: result.deleted, objectsFailed: result.failed });
  deps.print(`Deleted ${result.deleted} objects (${result.failed} failed); cleared the photo columns of ${result.columnsCleared} students.`);
  return result;
};
