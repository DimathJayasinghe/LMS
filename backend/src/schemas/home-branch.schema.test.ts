import { describe, expect, it } from 'vitest';
import { manualAttendanceSchema } from './attendance.schema';
import { homeBranchSchema } from './user.schema';

const ID = '11111111-1111-4111-8111-111111111111';

describe('homeBranchSchema', () => {
  it('takes a branch id or null', () => {
    expect(homeBranchSchema.parse({ instituteId: ID })).toEqual({ instituteId: ID });
    expect(homeBranchSchema.parse({ instituteId: null })).toEqual({ instituteId: null });
  });

  it.each([{}, { instituteId: '' }, { instituteId: 'main' }, { instituteId: 1 }])('refuses %o', (body) => {
    expect(homeBranchSchema.safeParse(body).success).toBe(false);
  });
});

describe('manualAttendanceSchema instituteId', () => {
  const base = { userId: ID, classSessionId: ID };

  it('is optional and must be an id when sent', () => {
    expect(manualAttendanceSchema.parse(base)).not.toHaveProperty('instituteId');
    expect(manualAttendanceSchema.parse({ ...base, instituteId: ID }).instituteId).toBe(ID);
    expect(manualAttendanceSchema.safeParse({ ...base, instituteId: 'main' }).success).toBe(false);
  });
});
