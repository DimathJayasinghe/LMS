import { describe, expect, it } from 'vitest';
import { listUsersQuerySchema } from './user.schema';

describe('listUsersQuerySchema missingDetails', () => {
  it('is off unless asked for', () => {
    expect(listUsersQuerySchema.parse({}).missingDetails).toBe(false);
  });

  it.each([['true', true], ['false', false]])('reads %s as %s (a query string cannot carry a boolean)', (raw, expected) => {
    expect(listUsersQuerySchema.parse({ missingDetails: raw }).missingDetails).toBe(expected);
  });

  it('refuses anything else instead of treating "no" as true', () => {
    expect(listUsersQuerySchema.safeParse({ missingDetails: 'no' }).success).toBe(false);
    expect(listUsersQuerySchema.safeParse({ missingDetails: '' }).success).toBe(false);
  });
});
