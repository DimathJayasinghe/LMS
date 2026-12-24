import { describe, expect, it } from 'vitest';
import { listAuditLogsQuerySchema } from './audit.schema';
import { listPaymentsQuerySchema } from './payment.schema';
import { rosterQuerySchema } from './roster.schema';
import { listUsersQuerySchema } from './user.schema';

describe.each([
  ['payments', listPaymentsQuerySchema],
  ['roster', rosterQuerySchema],
  ['audit logs', listAuditLogsQuerySchema],
  ['users', listUsersQuerySchema],
])('%s search', (_, schema) => {
  it('is trimmed and capped at 100 characters', () => {
    expect(schema.parse({ search: '  nimali  ' })).toMatchObject({ search: 'nimali' });
    expect(schema.safeParse({ search: 'a'.repeat(100) }).success).toBe(true);
    expect(schema.safeParse({ search: 'a'.repeat(101) }).success).toBe(false);
  });
});

describe('audit log dates', () => {
  it('takes calendar days and refuses anything else', () => {
    expect(listAuditLogsQuerySchema.parse({ from: '2026-12-25', to: '2026-12-25' })).toMatchObject({ from: '2026-12-25', to: '2026-12-25' });
    for (const bad of ['2026-02-30', 'yesterday', '2026-12-25T10:00:00Z']) {
      expect(listAuditLogsQuerySchema.safeParse({ from: bad }).success).toBe(false);
    }
  });
});
