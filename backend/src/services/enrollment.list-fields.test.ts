import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ enrollment: { findMany: vi.fn(), count: vi.fn() } }));
vi.mock('@/config/database', () => ({ prisma: db }));

import { listEnrollments } from './enrollment.service';

beforeEach(() => {
  vi.clearAllMocks();
  db.enrollment.findMany.mockResolvedValue([]);
  db.enrollment.count.mockResolvedValue(0);
});

describe('the enrollment list the front desk reads', () => {
  it('names each student by id, name and index number only: no email', async () => {
    await listEnrollments({ page: 1, limit: 20 } as never);
    const select = (db.enrollment.findMany.mock.calls[0]?.[0] as { select: { user: { select: Record<string, boolean> } } }).select;
    expect(Object.keys(select.user.select).sort()).toEqual(['id', 'indexNumber', 'name']);
  });
});
