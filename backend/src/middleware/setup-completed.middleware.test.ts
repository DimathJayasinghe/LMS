import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { requireSetupCompleted } from './setup-completed.middleware';

const run = (user: unknown) => {
  const next = vi.fn();
  requireSetupCompleted({ user } as unknown as Request, {} as Response, next as NextFunction);
  return next;
};

describe('requireSetupCompleted', () => {
  it('lets a student with a complete profile through', () => {
    expect(run({ userId: 'u1', role: Role.STUDENT, setupCompleted: true })).toHaveBeenCalledWith();
  });

  it('stops a student with an incomplete profile with PROFILE_INCOMPLETE', () => {
    const next = run({ userId: 'u1', role: Role.STUDENT, setupCompleted: false });
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'PROFILE_INCOMPLETE', statusCode: 403 }));
  });

  it('fails closed for a student whose flag was never loaded', () => {
    const next = run({ userId: 'u1', role: Role.STUDENT });
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'PROFILE_INCOMPLETE' }));
  });

  it.each([Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER, Role.MARKER])('never gates %s: the flag describes a student', (role) => {
    expect(run({ userId: 'u1', role, setupCompleted: false })).toHaveBeenCalledWith();
    expect(run({ userId: 'u1', role })).toHaveBeenCalledWith();
  });

  it('does not wave through a request nobody authenticated (verifyToken guarantees one, so this is a wiring mistake)', () => {
    expect(run(undefined)).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });
});
