import { mkdtemp, mkdir, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findNewestBackup, parsePurgeArgs, runPurge } from './purge-nic-photos-lib';

const NOW = new Date('2026-12-23T10:00:00Z');
const hoursAgo = (hours: number): Date => new Date(NOW.getTime() - hours * 3600_000);

const users = [
  { id: 'u1', nicFrontUrl: 'nic/u1/front-a.jpg', nicBackUrl: 'nic/u1/back-a.jpg' },
  { id: 'u2', nicFrontUrl: 'nic/u2/front-b.jpg', nicBackUrl: null },
];

const deps = () => ({
  usersWithPhotos: vi.fn().mockResolvedValue(users),
  keysUnderPrefix: vi.fn().mockResolvedValue(['nic/u1/front-a.jpg', 'nic/u1/back-a.jpg', 'nic/u2/front-b.jpg', 'nic/u3/front-orphan.jpg']),
  deleteObject: vi.fn().mockResolvedValue(undefined),
  probeDelete: vi.fn().mockResolvedValue(undefined),
  newestBackupAt: vi.fn().mockResolvedValue(hoursAgo(2)),
  clearPhotoColumns: vi.fn().mockResolvedValue(2),
  recordPurge: vi.fn().mockResolvedValue(undefined),
  now: () => NOW,
  print: vi.fn(),
});

const base = { enforce: false, backupDir: '/backups', maxBackupAgeHours: 24, listLimit: 50 };
let d: ReturnType<typeof deps>;
beforeEach(() => { d = deps(); });

describe('parsePurgeArgs', () => {
  it('defaults to report-only', () => {
    expect(parsePurgeArgs([], {})).toEqual({ enforce: false, backupDir: '/backups', maxBackupAgeHours: 24, listLimit: 50 });
  });

  it('reads the options and the BACKUP_DIR environment variable', () => {
    expect(parsePurgeArgs(['--enforce', '--backup-dir', '/mnt/b', '--max-backup-age-hours', '6', '--list-limit', '5'], {})).toEqual({ enforce: true, backupDir: '/mnt/b', maxBackupAgeHours: 6, listLimit: 5 });
    expect(parsePurgeArgs([], { BACKUP_DIR: '/data/backups' }).backupDir).toBe('/data/backups');
  });

  it.each([['--delete'], ['--max-backup-age-hours', 'soon'], ['--backup-dir'], ['--list-limit', '-1']])('refuses %j', (...args) => {
    expect(() => parsePurgeArgs(args, {})).toThrow();
  });
});

describe('report-only (the default)', () => {
  it('counts what exists, lists keys, and changes nothing', async () => {
    const result = await runPurge(base, d);
    expect(result).toMatchObject({ mode: 'REPORT_ONLY', usersWithPhotos: 2, objects: 4, orphanObjects: 1, deleted: 0 });
    expect(d.deleteObject).not.toHaveBeenCalled();
    expect(d.probeDelete).not.toHaveBeenCalled();
    expect(d.clearPhotoColumns).not.toHaveBeenCalled();
    expect(d.recordPurge).not.toHaveBeenCalled();
    const printed = d.print.mock.calls.map((call) => String(call[0])).join('\n');
    expect(printed).toContain('nic/u3/front-orphan.jpg');
    expect(printed).toMatch(/report only/i);
  });

  it('caps the printed list and says how many were left out', async () => {
    const result = await runPurge({ ...base, listLimit: 1 }, d);
    expect(result.objects).toBe(4);
    expect(d.print.mock.calls.map((call) => String(call[0])).join('\n')).toMatch(/3 more/);
  });

  it('still reports when the bucket cannot be listed, saying the orphan count is unknown', async () => {
    d.keysUnderPrefix.mockRejectedValue(new Error('AccessDenied'));
    const result = await runPurge(base, d);
    expect(result).toMatchObject({ objects: 3, orphanObjects: null });
  });
});

describe('--enforce', () => {
  const enforce = { ...base, enforce: true };

  it.each([
    ['no backup at all', null],
    ['a backup older than the limit', hoursAgo(25)],
  ])('refuses with %s, before touching anything', async (_label, at) => {
    d.newestBackupAt.mockResolvedValue(at);
    await expect(runPurge(enforce, d)).rejects.toThrow(/backup/i);
    expect(d.probeDelete).not.toHaveBeenCalled();
    expect(d.deleteObject).not.toHaveBeenCalled();
    expect(d.clearPhotoColumns).not.toHaveBeenCalled();
  });

  it('refuses when the storage key may not delete, before deleting anything', async () => {
    d.probeDelete.mockRejectedValue(new Error('AccessDenied'));
    await expect(runPurge(enforce, d)).rejects.toThrow(/delete/i);
    expect(d.deleteObject).not.toHaveBeenCalled();
    expect(d.clearPhotoColumns).not.toHaveBeenCalled();
  });

  it('deletes every object (including orphans), then clears the columns, then writes one audit record', async () => {
    const order: string[] = [];
    d.deleteObject.mockImplementation(async (key: string) => { order.push(`delete:${key}`); });
    d.clearPhotoColumns.mockImplementation(async () => { order.push('clear'); return 2; });
    d.recordPurge.mockImplementation(async () => { order.push('audit'); });

    const result = await runPurge(enforce, d);

    expect(result).toMatchObject({ mode: 'ENFORCE', deleted: 4, failed: 0, columnsCleared: 2 });
    expect(order.filter((step) => step.startsWith('delete:')).sort()).toEqual([
      'delete:nic/u1/back-a.jpg', 'delete:nic/u1/front-a.jpg', 'delete:nic/u2/front-b.jpg', 'delete:nic/u3/front-orphan.jpg',
    ]);
    expect(order.slice(-2)).toEqual(['clear', 'audit']);
    expect(d.clearPhotoColumns).toHaveBeenCalledWith(['u1', 'u2']);
    expect(d.recordPurge).toHaveBeenCalledWith({ usersWithPhotos: 2, objectsDeleted: 4, objectsFailed: 0 });
  });

  it('keeps the database pointer for a user whose object could not be deleted, and reports the failure', async () => {
    d.deleteObject.mockImplementation(async (key: string) => { if (key === 'nic/u1/back-a.jpg') throw new Error('boom'); });
    const result = await runPurge(enforce, d);
    expect(result).toMatchObject({ deleted: 3, failed: 1 });
    expect(d.clearPhotoColumns).toHaveBeenCalledWith(['u2']);
    expect(d.recordPurge).toHaveBeenCalledWith({ usersWithPhotos: 2, objectsDeleted: 3, objectsFailed: 1 });
  });

  it('has nothing to do on a second run', async () => {
    d.usersWithPhotos.mockResolvedValue([]);
    d.keysUnderPrefix.mockResolvedValue([]);
    const result = await runPurge(enforce, d);
    expect(result).toMatchObject({ deleted: 0, failed: 0, usersWithPhotos: 0 });
    expect(d.clearPhotoColumns).not.toHaveBeenCalled();
  });
});

describe('only the NIC prefix is ever deleted', () => {
  const odd = { id: 'u9', nicFrontUrl: 'answers/exam-1/u9.pdf', nicBackUrl: 'nic/u9/back.jpg' };

  it('never deletes a stored value outside nic/, reports it, and leaves that student\'s pointers alone', async () => {
    d.usersWithPhotos.mockResolvedValue([...users, odd]);
    d.keysUnderPrefix.mockResolvedValue([]);
    const result = await runPurge({ ...base, enforce: true }, d);

    const deleted = d.deleteObject.mock.calls.map((call) => call[0]);
    expect(deleted).not.toContain('answers/exam-1/u9.pdf');
    expect(deleted).toContain('nic/u9/back.jpg');
    expect(result).toMatchObject({ outsidePrefix: 1 });
    expect(d.clearPhotoColumns).toHaveBeenCalledWith(['u1', 'u2']);
    expect(d.print.mock.calls.map((call) => String(call[0])).join('\n')).toMatch(/outside nic\//);
  });

  it('says so in a report-only run too, without touching anything', async () => {
    d.usersWithPhotos.mockResolvedValue([odd]);
    const result = await runPurge(base, d);
    expect(result.outsidePrefix).toBe(1);
    expect(d.deleteObject).not.toHaveBeenCalled();
  });
});

describe('findNewestBackup', () => {
  it('returns the newest checksum file across the tiers, and null for an empty or missing folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'purge-backups-'));
    expect(await findNewestBackup(join(dir, 'nope'))).toBeNull();
    await mkdir(join(dir, 'daily'));
    await mkdir(join(dir, 'weekly'));
    expect(await findNewestBackup(dir)).toBeNull();
    await writeFile(join(dir, 'daily', 'lms_1.dump.sha256'), 'x');
    await writeFile(join(dir, 'weekly', 'lms_0.dump.sha256'), 'x');
    await writeFile(join(dir, 'daily', 'lms_1.dump'), 'x');
    const older = new Date('2026-12-20T00:00:00Z');
    const newer = new Date('2026-12-22T00:00:00Z');
    await utimes(join(dir, 'weekly', 'lms_0.dump.sha256'), older, older);
    await utimes(join(dir, 'daily', 'lms_1.dump.sha256'), newer, newer);
    await utimes(join(dir, 'daily', 'lms_1.dump'), new Date('2026-12-23T00:00:00Z'), new Date('2026-12-23T00:00:00Z'));
    expect((await findNewestBackup(dir))?.toISOString()).toBe(newer.toISOString());
  });
});
