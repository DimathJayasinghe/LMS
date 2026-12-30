import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceSource, Role } from '@prisma/client';

const m = vi.hoisted(() => ({ sessionFind: vi.fn(), userFind: vi.fn(), read: vi.fn(), record: vi.fn() }));
vi.mock('@/config/database', () => ({
  prisma: {
    classSession: { findFirst: m.sessionFind },
    user: { findFirst: m.userFind },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ attendance: { findUniqueOrThrow: m.read } }),
  },
}));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/attendance-writer.service', () => ({ recordAttendance: m.record }));

import { handleZoomWebhook } from './attendance.service';

const JOIN = new Date('2026-12-24T09:00:00Z');

beforeEach(() => {
  m.sessionFind.mockReset().mockResolvedValue({ id: 'c1', course: { organizationId: 'org-1' } });
  m.userFind.mockReset().mockResolvedValue({ id: 's1' });
  m.read.mockReset().mockResolvedValue({ id: 'a1' });
  m.record.mockReset().mockResolvedValue({ id: 'a1', outcome: 'CREATED' });
});

describe('handleZoomWebhook', () => {
  it('hands the join to the one writer as a ZOOM_WEBHOOK write, credited to the student, in the course organization', async () => {
    await expect(handleZoomWebhook('987', 'kasun@example.test', JOIN)).resolves.toMatchObject({ id: 'a1' });
    expect(m.record).toHaveBeenCalledWith(expect.anything(), {
      userId: 's1', classSessionId: 'c1', organizationId: 'org-1', source: AttendanceSource.ZOOM_WEBHOOK, at: JOIN,
      context: { actorId: 's1', actorRole: Role.STUDENT },
    });
  });

  it.each([
    ['an unknown meeting', () => m.sessionFind.mockResolvedValue(null), '987', 'kasun@example.test'],
    ['a participant with no email', () => undefined, '987', undefined],
    ['a participant who is not a registered student', () => m.userFind.mockResolvedValue(null), '987', 'guest@example.test'],
  ])('writes nothing for %s', async (_label, arrange, meeting, email) => {
    arrange();
    await expect(handleZoomWebhook(meeting, email, JOIN)).resolves.toBeNull();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('only ever looks up an active student by that email', async () => {
    await handleZoomWebhook('987', 'kasun@example.test', JOIN);
    expect(m.userFind).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'kasun@example.test', deletedAt: null, role: Role.STUDENT } }));
  });
});

it('looks up only a session that is neither deleted nor cancelled for a join', async () => {
  await handleZoomWebhook('987', 'kasun@example.test', JOIN);
  expect(m.sessionFind).toHaveBeenCalledWith(expect.objectContaining({ where: { zoomMeetingId: '987', deletedAt: null, cancelledAt: null } }));
});
