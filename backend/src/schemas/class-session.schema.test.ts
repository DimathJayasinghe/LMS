import { describe, expect, it } from 'vitest';
import { createClassSessionSchema, updateClassSessionSchema } from './class-session.schema';

describe('class session duration', () => {
  const base = { title: 'Mechanics', date: '2026-07-01T09:30:00Z' };

  it('accepts up to ten hours, the same limit as a timetable slot, and refuses more', () => {
    expect(createClassSessionSchema.safeParse({ ...base, durationMinutes: 600 }).success).toBe(true);
    expect(createClassSessionSchema.safeParse({ ...base, durationMinutes: 601 }).success).toBe(false);
    expect(updateClassSessionSchema.safeParse({ durationMinutes: 601 }).success).toBe(false);
  });
});
