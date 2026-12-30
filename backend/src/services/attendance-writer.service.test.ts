import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceSource, AttendanceStatus, EnrollmentScanState } from '@prisma/client';

const m = vi.hoisted(() => ({
  tx: { attendance: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() } },
  lock: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('@/utils/advisory-lock', () => ({ withAdvisoryLock: m.lock }));
vi.mock('@/services/audit.service', () => ({ logInTransaction: m.audit }));

import { recordAttendance, SOURCE_RANK, voidAttendanceRow, lastDeciderRole, type RecordAttendanceInput } from './attendance-writer.service';

const AT = new Date('2026-12-24T09:00:00Z');
const LATER = new Date('2026-12-24T09:30:00Z');
const context = { actorId: 'actor-1', actorRole: 'ADMIN' };
const base = { userId: 's1', classSessionId: 'c1', organizationId: 'org-1', at: AT, context };
const scan = (over: Partial<RecordAttendanceInput> = {}): RecordAttendanceInput => ({ ...base, source: AttendanceSource.QR, ...over });
const staff = (status: AttendanceStatus = AttendanceStatus.PRESENT) => ({ markedById: 'desk-1', status });

const row = (over: Record<string, unknown> = {}) => ({
  id: 'a1', source: AttendanceSource.QR, markedById: null, voidedAt: null, status: AttendanceStatus.PRESENT, lastSeenAt: AT, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.lock.mockReset().mockResolvedValue(undefined);
  m.audit.mockReset().mockResolvedValue(undefined);
  m.tx.attendance.findUnique.mockResolvedValue(null);
  m.tx.attendance.create.mockResolvedValue({ id: 'a1' });
  m.tx.attendance.update.mockResolvedValue({ id: 'a1' });
});

describe('source precedence', () => {
  it('ranks the entrance scan above the live join above the recording above a staff mark', () => {
    expect(SOURCE_RANK.QR).toBe(SOURCE_RANK.BARCODE);
    expect(SOURCE_RANK.QR).toBeGreaterThan(SOURCE_RANK.ZOOM_WEBHOOK);
    expect(SOURCE_RANK.ZOOM_WEBHOOK).toBeGreaterThan(SOURCE_RANK.VIDEO);
    expect(SOURCE_RANK.VIDEO).toBeGreaterThan(SOURCE_RANK.MANUAL);
  });

  // [source already on the row, source of the incoming automatic write, what happens]
  it.each([
    [AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.QR, 'REPLACED'],
    [AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.BARCODE, 'REPLACED'],
    [AttendanceSource.VIDEO, AttendanceSource.QR, 'REPLACED'],
    [AttendanceSource.VIDEO, AttendanceSource.ZOOM_WEBHOOK, 'REPLACED'],
    [AttendanceSource.QR, AttendanceSource.QR, 'REFRESHED'],
    [AttendanceSource.QR, AttendanceSource.BARCODE, 'REFRESHED'],
    [AttendanceSource.BARCODE, AttendanceSource.QR, 'REFRESHED'],
    [AttendanceSource.QR, AttendanceSource.ZOOM_WEBHOOK, 'REFRESHED'],
    [AttendanceSource.QR, AttendanceSource.VIDEO, 'REFRESHED'],
    [AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.ZOOM_WEBHOOK, 'REFRESHED'],
    [AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.VIDEO, 'REFRESHED'],
    [AttendanceSource.VIDEO, AttendanceSource.VIDEO, 'REFRESHED'],
  ])('a row from %s hit by an automatic %s write is %s', async (onRow, incoming, outcome) => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: onRow }));
    const result = await recordAttendance(m.tx as never, scan({ source: incoming, at: LATER }));
    expect(result).toEqual({ id: 'a1', outcome });
    if (outcome === 'REFRESHED') {
      expect(m.tx.attendance.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { lastSeenAt: LATER } });
    } else {
      expect(m.tx.attendance.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ source: incoming, lastSeenAt: LATER }) }));
    }
  });

  it('a lower source never replaces a higher one: only lastSeenAt moves, and no audit row is written', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.QR }));
    await recordAttendance(m.tx as never, scan({ source: AttendanceSource.ZOOM_WEBHOOK, at: LATER }));
    expect(m.tx.attendance.update.mock.calls[0]![0].data).toEqual({ lastSeenAt: LATER });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('never changes the status on a refresh: a repeat scan cannot turn an on-time row late, or a late one on time', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.QR, status: AttendanceStatus.LATE }));
    await recordAttendance(m.tx as never, scan({ status: AttendanceStatus.PRESENT, at: LATER }));
    expect(m.tx.attendance.update.mock.calls[0]![0].data).toEqual({ lastSeenAt: LATER });

    m.tx.attendance.update.mockClear();
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.QR, status: AttendanceStatus.PRESENT }));
    await recordAttendance(m.tx as never, scan({ status: AttendanceStatus.LATE, at: LATER }));
    expect(m.tx.attendance.update.mock.calls[0]![0].data).toEqual({ lastSeenAt: LATER });
  });

  it('lets a late door scan that replaces an earlier remote join set LATE, so a join cannot mask a late arrival, and audits both statuses', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.ZOOM_WEBHOOK, status: AttendanceStatus.PRESENT }));
    await recordAttendance(m.tx as never, scan({ status: AttendanceStatus.LATE, at: LATER }));
    expect(m.tx.attendance.update.mock.calls[0]![0].data).toMatchObject({ source: AttendanceSource.QR, status: AttendanceStatus.LATE });
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({
      action: 'ATTENDANCE_SOURCE_UPGRADED',
      metadata: expect.objectContaining({ previousStatus: AttendanceStatus.PRESENT, status: AttendanceStatus.LATE, previousSource: AttendanceSource.ZOOM_WEBHOOK }),
    }));
  });

  it('leaves the status alone when the replacing write implies none (a live join replacing a recording watch)', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.VIDEO, status: AttendanceStatus.PRESENT }));
    await recordAttendance(m.tx as never, scan({ source: AttendanceSource.ZOOM_WEBHOOK, at: LATER }));
    expect(m.tx.attendance.update.mock.calls[0]![0].data).not.toHaveProperty('status');
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({ metadata: expect.objectContaining({ previousStatus: AttendanceStatus.PRESENT, status: AttendanceStatus.PRESENT }) }));
  });

  it('never moves lastSeenAt backwards when an older event arrives late', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ lastSeenAt: LATER }));
    await recordAttendance(m.tx as never, scan({ at: AT }));
    expect(m.tx.attendance.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { lastSeenAt: LATER } });
  });
});

describe('creating a row', () => {
  it('writes one row with the scan snapshot and the institute, status PRESENT, and records who did it', async () => {
    const result = await recordAttendance(m.tx as never, scan({ instituteId: 'inst-1', snapshot: { enrollmentStateAtScan: EnrollmentScanState.ENROLLED, paidAtScan: true } }));
    expect(result).toEqual({ id: 'a1', outcome: 'CREATED' });
    expect(m.tx.attendance.create).toHaveBeenCalledWith({
      data: {
        userId: 's1', classSessionId: 'c1', organizationId: 'org-1', source: AttendanceSource.QR, status: AttendanceStatus.PRESENT, markedById: null,
        scannedAt: AT, lastSeenAt: AT, instituteId: 'inst-1', enrollmentStateAtScan: EnrollmentScanState.ENROLLED, paidAtScan: true,
      },
      select: { id: true },
    });
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({
      action: 'ATTENDANCE_RECORDED', targetType: 'Attendance', targetId: 'a1', organizationId: 'org-1', context,
      metadata: { userId: 's1', classSessionId: 'c1', source: AttendanceSource.QR, status: AttendanceStatus.PRESENT },
    }));
  });

  it('keeps the first-evidence time separate from the last time the student was seen (a Zoom reconcile passes both)', async () => {
    await recordAttendance(m.tx as never, scan({ source: AttendanceSource.ZOOM_WEBHOOK, scannedAt: AT, at: LATER }));
    expect(m.tx.attendance.create.mock.calls[0]![0].data).toMatchObject({ scannedAt: AT, lastSeenAt: LATER });
  });

  it('takes the per-student-and-session lock before reading the row, so a race resolves to one row', async () => {
    m.lock.mockImplementation(async () => { expect(m.tx.attendance.findUnique).not.toHaveBeenCalled(); });
    await recordAttendance(m.tx as never, scan());
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'attendance', 'org-1', 's1:c1');
  });

  it('writes a staff mark as MANUAL with the marker and the chosen status', async () => {
    await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, staff: staff(AttendanceStatus.LATE) });
    expect(m.tx.attendance.create.mock.calls[0]![0].data).toMatchObject({ source: AttendanceSource.MANUAL, status: AttendanceStatus.LATE, markedById: 'desk-1' });
  });

  it('writes a late door scan as LATE, and an automatic write with no status as PRESENT', async () => {
    await recordAttendance(m.tx as never, scan({ status: AttendanceStatus.LATE }));
    expect(m.tx.attendance.create.mock.calls[0]![0].data).toMatchObject({ status: AttendanceStatus.LATE });
    await recordAttendance(m.tx as never, scan());
    expect(m.tx.attendance.create.mock.calls[1]![0].data).toMatchObject({ status: AttendanceStatus.PRESENT });
  });

  it('lets the staff status win over an automatic one', async () => {
    await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, status: AttendanceStatus.LATE, staff: staff(AttendanceStatus.EXCUSED) });
    expect(m.tx.attendance.create.mock.calls[0]![0].data).toMatchObject({ status: AttendanceStatus.EXCUSED });
  });

  it('refuses a MANUAL write that names no staff member', async () => {
    await expect(recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL })).rejects.toThrow(/staff/i);
    expect(m.tx.attendance.create).not.toHaveBeenCalled();
  });
});

describe('a row staff touched', () => {
  it('is locked against every automatic writer, including the entrance scan: only lastSeenAt moves', async () => {
    for (const source of [AttendanceSource.QR, AttendanceSource.BARCODE, AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.VIDEO]) {
      m.tx.attendance.update.mockClear();
      m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.ZOOM_WEBHOOK, markedById: 'owner-1', status: AttendanceStatus.EXCUSED }));
      const result = await recordAttendance(m.tx as never, scan({ source, at: LATER }));
      expect(result.outcome).toBe('REFRESHED');
      expect(m.tx.attendance.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { lastSeenAt: LATER } });
    }
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('a staff edit changes the status and the marker but never the original source', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.QR }));
    const result = await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, at: LATER, staff: staff(AttendanceStatus.EXCUSED) });
    expect(result.outcome).toBe('STAFF_EDITED');
    const data = m.tx.attendance.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({ status: AttendanceStatus.EXCUSED, markedById: 'desk-1', lastSeenAt: LATER });
    expect(data).not.toHaveProperty('source');
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({ action: 'ATTENDANCE_STAFF_MARKED', description: 'Attendance marked by staff', metadata: expect.objectContaining({ previousStatus: AttendanceStatus.PRESENT, status: AttendanceStatus.EXCUSED, source: AttendanceSource.QR }) }));
  });
});

describe('a MANUAL row with no marker (made before markedById existed)', () => {
  it('is still staff-owned: no automatic source replaces it', async () => {
    for (const source of [AttendanceSource.QR, AttendanceSource.BARCODE, AttendanceSource.ZOOM_WEBHOOK, AttendanceSource.VIDEO]) {
      m.tx.attendance.update.mockClear();
      m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.MANUAL, markedById: null }));
      const result = await recordAttendance(m.tx as never, scan({ source, at: LATER }));
      expect(result.outcome).toBe('REFRESHED');
      expect(m.tx.attendance.update.mock.calls[0]![0].data).toEqual({ lastSeenAt: LATER });
    }
  });
});

describe('a voided row', () => {
  it('is not reinstated by an automatic write: only lastSeenAt moves', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ voidedAt: new Date('2026-12-24T08:00:00Z'), source: AttendanceSource.VIDEO }));
    const result = await recordAttendance(m.tx as never, scan({ source: AttendanceSource.QR, at: LATER }));
    expect(result.outcome).toBe('REFRESHED');
    expect(m.tx.attendance.update.mock.calls[0]![0].data).toEqual({ lastSeenAt: LATER });
  });
});

describe('the audit row', () => {
  it('is written for a creation and for a replacement by a stronger source, naming the source and the one it replaced', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.ZOOM_WEBHOOK }));
    await recordAttendance(m.tx as never, scan({ source: AttendanceSource.BARCODE }));
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({
      action: 'ATTENDANCE_SOURCE_UPGRADED', metadata: expect.objectContaining({ source: AttendanceSource.BARCODE, previousSource: AttendanceSource.ZOOM_WEBHOOK }),
    }));
  });

  it('is written inside the same transaction (a failed audit write undoes the attendance write)', async () => {
    m.audit.mockRejectedValue(new Error('audit down'));
    await expect(recordAttendance(m.tx as never, scan())).rejects.toThrow('audit down');
  });
});

describe('a staff mark on a voided row', () => {
  it('reinstates it: the void columns are cleared, the source is kept, and a reinstatement audit row is written', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.QR, voidedAt: new Date(), status: AttendanceStatus.PRESENT }));
    const result = await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, at: LATER, staff: staff(AttendanceStatus.LATE) });
    expect(result.outcome).toBe('REINSTATED');
    const data = m.tx.attendance.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({ status: AttendanceStatus.LATE, markedById: 'desk-1', voidedAt: null, voidedById: null, voidReason: null });
    expect(data).not.toHaveProperty('source');
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({ action: 'ATTENDANCE_REINSTATED' }));
  });

  it('does not touch the void columns of a row that is not voided', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row());
    await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, at: LATER, staff: staff() });
    expect(m.tx.attendance.update.mock.calls[0]![0].data).not.toHaveProperty('voidedAt');
  });
});

describe('the staff guard', () => {
  it('runs on the existing row under the lock, with the role of whoever last decided it, and a refusal writes nothing', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ markedBy: { role: 'SUPER_ADMIN' }, voidedBy: null }));
    const guard = vi.fn(() => { throw new Error('higher role decided'); });
    await expect(recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, staff: { ...staff(), guard } })).rejects.toThrow('higher role decided');
    expect(guard).toHaveBeenCalledWith({ id: 'a1', status: expect.any(String), voided: false, markedByRole: 'SUPER_ADMIN', voidedByRole: null });
    expect(m.tx.attendance.update).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('is not called when there is no row yet (nothing was decided)', async () => {
    const guard = vi.fn();
    await recordAttendance(m.tx as never, { ...base, source: AttendanceSource.MANUAL, staff: { ...staff(), guard } });
    expect(guard).not.toHaveBeenCalled();
  });

  it('judges a voided row by whoever voided it', () => {
    expect(lastDeciderRole({ id: 'a', voided: true, markedByRole: 'ADMIN', voidedByRole: 'TEACHER' })).toBe('TEACHER');
    expect(lastDeciderRole({ id: 'a', voided: false, markedByRole: 'ADMIN', voidedByRole: 'TEACHER' })).toBe('ADMIN');
    expect(lastDeciderRole({ id: 'a', voided: false, markedByRole: null, voidedByRole: null })).toBeNull();
  });
});

describe('voidAttendanceRow', () => {
  const voidInput = { attendanceId: 'a1', actorId: 'owner-1', reason: 'Scanned the wrong child', context };
  const peek = { userId: 's1', classSessionId: 'c1', organizationId: 'org-1' };
  const full = (over: Record<string, unknown> = {}) => ({ id: 'a1', status: AttendanceStatus.PRESENT, source: AttendanceSource.QR, voidedAt: null, markedBy: null, voidedBy: null, ...over });

  it('takes the per-student-and-session lock before re-reading the row, then voids it with who, when and why, and audits it', async () => {
    m.tx.attendance.findUnique.mockResolvedValueOnce(peek).mockResolvedValueOnce(full());
    m.lock.mockImplementation(async () => { expect(m.tx.attendance.findUnique).toHaveBeenCalledTimes(1); });
    const result = await voidAttendanceRow(m.tx as never, voidInput);
    expect(result).toEqual({ id: 'a1', outcome: 'VOIDED' });
    expect(m.lock).toHaveBeenCalledWith(m.tx, 'attendance', 'org-1', 's1:c1');
    expect(m.tx.attendance.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { voidedAt: expect.any(Date), voidedById: 'owner-1', voidReason: 'Scanned the wrong child' } });
    expect(m.audit).toHaveBeenCalledWith(m.tx, expect.objectContaining({
      action: 'ATTENDANCE_VOIDED', targetId: 'a1', organizationId: 'org-1',
      metadata: { userId: 's1', classSessionId: 'c1', reason: 'Scanned the wrong child', source: AttendanceSource.QR, status: AttendanceStatus.PRESENT },
    }));
  });

  it('answers 404 for a row that does not exist, before taking any lock', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(null);
    await expect(voidAttendanceRow(m.tx as never, voidInput)).rejects.toMatchObject({ code: 'ATTENDANCE_NOT_FOUND', statusCode: 404 });
    expect(m.lock).not.toHaveBeenCalled();
  });

  it('404s when the row disappears between the peek and the lock', async () => {
    m.tx.attendance.findUnique.mockResolvedValueOnce(peek).mockResolvedValueOnce(null);
    await expect(voidAttendanceRow(m.tx as never, voidInput)).rejects.toMatchObject({ code: 'ATTENDANCE_NOT_FOUND' });
  });

  it('voiding twice changes nothing, writes no audit row and keeps the first reason', async () => {
    m.tx.attendance.findUnique.mockResolvedValueOnce(peek).mockResolvedValueOnce(full({ voidedAt: new Date() }));
    await expect(voidAttendanceRow(m.tx as never, voidInput)).resolves.toEqual({ id: 'a1', outcome: 'ALREADY_VOIDED' });
    expect(m.tx.attendance.update).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('runs the guard first, even on an already voided row, so a lower role learns nothing about it', async () => {
    m.tx.attendance.findUnique.mockResolvedValueOnce(peek).mockResolvedValueOnce(full({ voidedAt: new Date(), voidedBy: { role: 'SUPER_ADMIN' } }));
    const guard = vi.fn(() => { throw new Error('refused'); });
    await expect(voidAttendanceRow(m.tx as never, { ...voidInput, guard })).rejects.toThrow('refused');
    expect(guard).toHaveBeenCalledWith({ id: 'a1', status: expect.any(String), voided: true, markedByRole: null, voidedByRole: 'SUPER_ADMIN' });
    expect(m.tx.attendance.update).not.toHaveBeenCalled();
  });

  it('undoes the void when the audit row cannot be written', async () => {
    m.tx.attendance.findUnique.mockResolvedValueOnce(peek).mockResolvedValueOnce(full());
    m.audit.mockRejectedValue(new Error('audit down'));
    await expect(voidAttendanceRow(m.tx as never, voidInput)).rejects.toThrow('audit down');
  });
});


describe('the branch on a row', () => {
  const created = () => m.tx.attendance.create.mock.calls[0]![0].data as Record<string, unknown>;
  const updated = () => m.tx.attendance.update.mock.calls[0]![0].data as Record<string, unknown>;
  const mark = (over: Partial<RecordAttendanceInput>) => recordAttendance(m.tx as never, scan({ source: AttendanceSource.MANUAL, staff: staff(), ...over }));

  it('a new row takes the branch sent, else the fallback, else none', async () => {
    await mark({ instituteId: 'inst-b', fallbackInstituteId: 'inst-a' });
    expect(created().instituteId).toBe('inst-b');
    m.tx.attendance.create.mockClear();
    await mark({ fallbackInstituteId: 'inst-a' });
    expect(created().instituteId).toBe('inst-a');
    m.tx.attendance.create.mockClear();
    await mark({});
    expect(created()).not.toHaveProperty('instituteId');
  });

  it('a staff edit fills an empty branch from the one sent, never from the fallback', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ source: AttendanceSource.ZOOM_WEBHOOK, instituteId: null }));
    await mark({ fallbackInstituteId: 'inst-a' });
    expect(updated()).not.toHaveProperty('instituteId');
    m.tx.attendance.update.mockClear();
    await mark({ instituteId: 'inst-b' });
    expect(updated().instituteId).toBe('inst-b');
  });

  it('a staff edit never overwrites the branch already on the row', async () => {
    m.tx.attendance.findUnique.mockResolvedValue(row({ instituteId: 'inst-a' }));
    await mark({ instituteId: 'inst-b' });
    expect(updated()).not.toHaveProperty('instituteId');
  });
});
