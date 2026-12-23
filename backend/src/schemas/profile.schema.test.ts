import { describe, expect, it } from 'vitest';
import { updateProfileSchema } from './profile.schema';

describe('updateProfileSchema phone', () => {
  it.each([
    ['0771234567', '+94771234567'],
    ['077 123 4567', '+94771234567'],
    ['+94 77 123 4567', '+94771234567'],
  ])('stores %s as %s', (raw, stored) => {
    expect(updateProfileSchema.parse({ phone: raw }).phone).toBe(stored);
  });

  it.each(['123', '0112345678', 'abc', '07712345'])('refuses %s, which nobody could be reached on', (raw) => {
    expect(updateProfileSchema.safeParse({ phone: raw }).success).toBe(false);
  });

  it('lets a student clear the number (the profile is then judged by the guardian)', () => {
    expect(updateProfileSchema.parse({ phone: null }).phone).toBeNull();
    expect(updateProfileSchema.parse({}).phone).toBeUndefined();
  });
});
