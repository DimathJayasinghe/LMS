import { Role } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';


vi.mock('@/controllers/class-session.controller', () => ({ createClassSession: vi.fn(), listClassSessions: vi.fn(), getClassSessionById: vi.fn(), updateClassSession: vi.fn(), deleteClassSession: vi.fn(), cancelClassSession: vi.fn(), restoreClassSession: vi.fn() }));
vi.mock('@/controllers/live-class.controller', () => ({ scheduleLiveClass: vi.fn(), issueLiveClassToken: vi.fn() }));
vi.mock('@/controllers/timetable.controller', () => ({ listPublicUpcoming: vi.fn(), createSlot: vi.fn(), listSlots: vi.fn(), listUpcomingSessions: vi.fn(), getSlotById: vi.fn(), updateSlot: vi.fn(), deleteSlot: vi.fn(), previewGeneration: vi.fn(), generateSessions: vi.fn() }));
vi.mock('@/middleware/auth.middleware', () => ({ verifyToken: vi.fn() }));
vi.mock('@/middleware/idempotency.middleware', () => ({ checkIdempotency: vi.fn() }));
import { classSessionRoutes } from './class-session.routes';
import { timetableRoutes } from './timetable.routes';

type Handle = (req: Request, res: Response, next: NextFunction) => void;
type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handle }> } };

/** Runs the role guard of one route, the handler that follows token checking. */
const allows = (router: unknown, method: string, path: string, role: Role): boolean => {
  const route = (router as { stack: Layer[] }).stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
  if (!route) throw new Error(`no route ${method} ${path}`);
  const next = vi.fn();
  route.stack[1]!.handle({ user: { userId: 'u', role } } as Request, { status: () => ({ json: vi.fn() }) } as unknown as Response, next);
  return next.mock.calls.length === 1;
};
const who = (router: unknown, method: string, path: string): Role[] => Object.values(Role).filter((role) => allows(router, method, path, role)).sort();

const SCHEDULERS = [Role.SUPER_ADMIN, Role.TEACHER].sort();
const WITH_DESK = [Role.SUPER_ADMIN, Role.TEACHER, Role.ADMIN].sort();

describe('who may change the schedule', () => {
  it.each([
    ['post', '/slots'],
    ['patch', '/slots/:id'],
    ['delete', '/slots/:id'],
    ['post', '/generate/preview'],
    ['post', '/generate'],
  ])('timetable %s %s is for the owner and teachers', (method, path) => {
    expect(who(timetableRoutes, method, path)).toEqual(SCHEDULERS);
  });

  it.each([
    ['post', '/'],
    ['patch', '/:sessionId'],
    ['delete', '/:sessionId'],
  ])('class session %s %s is for the owner and teachers', (method, path) => {
    expect(who(classSessionRoutes, method, path)).toEqual(SCHEDULERS);
  });

  it.each(['/:sessionId/cancel', '/:sessionId/restore'])('%s is also for the front desk', (path) => {
    expect(who(classSessionRoutes, 'post', path)).toEqual(WITH_DESK);
  });
});
