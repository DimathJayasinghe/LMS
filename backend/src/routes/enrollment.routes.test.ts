import { Role } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/controllers/enrollment.controller', () => ({ listMyLearningCourses: vi.fn(), markCourseContentSeen: vi.fn(), createEnrollment: vi.fn(), listMyEnrollments: vi.fn(), listEnrollments: vi.fn(), getEnrollmentById: vi.fn(), cancelEnrollment: vi.fn() }));
vi.mock('@/middleware/auth.middleware', () => ({ verifyToken: vi.fn() }));
vi.mock('@/middleware/setup-completed.middleware', () => ({ requireSetupCompleted: vi.fn() }));
import { enrollmentRoutes } from './enrollment.routes';

type Handle = (req: Request, res: Response, next: NextFunction) => void;
type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handle }> } };

/** Runs the role guard of one route, the handler that follows token checking. */
const who = (method: string, path: string): Role[] => {
  const route = (enrollmentRoutes as unknown as { stack: Layer[] }).stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
  if (!route) throw new Error(`no route ${method} ${path}`);
  return Object.values(Role).filter((role) => {
    const next = vi.fn();
    route.stack[1]!.handle({ user: { userId: 'u', role } } as Request, { status: () => ({ json: vi.fn() }) } as unknown as Response, next);
    return next.mock.calls.length === 1;
  }).sort();
};

describe('who may end an enrollment', () => {
  it('the student, the class teacher, the front desk and the owner; never a marker', () => {
    expect(who('delete', '/:id')).toEqual([Role.STUDENT, Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN].sort());
  });
});
