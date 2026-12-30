import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { Role } from '@prisma/client';

vi.mock('@/config/database', () => ({ prisma: {} }));
vi.mock('@/config/redis', () => ({ redis: {} }));
vi.mock('@/config/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/controllers/user.controller', () => ({
  listUsers: vi.fn(),
  listAcademicStaff: vi.fn(),
  getMe: vi.fn(),
  listMyInstituteBarcodes: vi.fn(),
  createMyInstituteBarcode: vi.fn(),
  deleteMyInstituteBarcode: vi.fn(),
  resolveBarcode: vi.fn(),
  lookupStudents: vi.fn(),
  getUserById: vi.fn(),
  updateRole: vi.fn(),
  updateStatus: vi.fn(),
  assignBarcode: vi.fn(),
  resetPassword: vi.fn(),
  createStaff: vi.fn(),
  createStudent: vi.fn(),
  getOrphanedClasses: vi.fn(),
  handOverOrphaned: vi.fn(),
  reportLost: vi.fn(),
  generateMissingCodes: vi.fn(),
  changeContact: vi.fn(),
  setHomeBranch: vi.fn(),
  listInstituteCards: vi.fn(),
  retireInstituteCard: vi.fn(),
}));
vi.mock('@/controllers/profile.controller', () => ({
  updateProfile: vi.fn(),
  getAvatarUploadUrl: vi.fn(),
  confirmAvatar: vi.fn(),
  removeAvatar: vi.fn(),
  changeEmail: vi.fn(),
  changePassword: vi.fn(),
}));

import { userRoutes } from './user.routes';
import { checkActorIdempotency, checkIdempotency, checkOneTimeSecretIdempotency } from '@/middleware/idempotency.middleware';
import * as UserController from '@/controllers/user.controller';

interface RouterLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: unknown }>;
  };
}

function handlesFor(router: unknown, method: string, path: string): unknown[] {
  const stack = (router as { stack: RouterLayer[] }).stack;
  const layer = stack.find(
    (candidate) => candidate.route?.path === path && candidate.route.methods[method],
  );
  if (!layer) throw new Error(`route ${method.toUpperCase()} ${path} not found`);
  return layer.route!.stack.map((entry) => entry.handle);
}

describe('user routes — idempotency wiring (the key is bound to the caller: these answers are shaped by role)', () => {
  it('PATCH /:id/role carries checkActorIdempotency', () => {
    expect(handlesFor(userRoutes, 'patch', '/:id/role')).toContain(checkActorIdempotency);
  });

  it('PATCH /:id/role runs checkActorIdempotency immediately before the controller', () => {
    const stack = handlesFor(userRoutes, 'patch', '/:id/role');
    const idempotencyIndex = stack.indexOf(checkActorIdempotency);
    const controllerIndex = stack.indexOf(UserController.updateRole);
    expect(idempotencyIndex).toBeGreaterThanOrEqual(0);
    expect(controllerIndex).toBeGreaterThanOrEqual(0);
    expect(idempotencyIndex).toBe(controllerIndex - 1);
  });

  it('PATCH /:id/status carries checkActorIdempotency', () => {
    expect(handlesFor(userRoutes, 'patch', '/:id/status')).toContain(checkActorIdempotency);
  });

  it('PATCH /:id/status runs checkActorIdempotency immediately before the controller', () => {
    const stack = handlesFor(userRoutes, 'patch', '/:id/status');
    const idempotencyIndex = stack.indexOf(checkActorIdempotency);
    const controllerIndex = stack.indexOf(UserController.updateStatus);
    expect(idempotencyIndex).toBeGreaterThanOrEqual(0);
    expect(controllerIndex).toBeGreaterThanOrEqual(0);
    expect(idempotencyIndex).toBe(controllerIndex - 1);
  });

  it('PATCH /:id/barcode carries checkActorIdempotency', () => {
    expect(handlesFor(userRoutes, 'patch', '/:id/barcode')).toContain(checkActorIdempotency);
  });

  it('PATCH /:id/barcode runs checkActorIdempotency immediately before the controller', () => {
    const stack = handlesFor(userRoutes, 'patch', '/:id/barcode');
    const idempotencyIndex = stack.indexOf(checkActorIdempotency);
    const controllerIndex = stack.indexOf(UserController.assignBarcode);
    expect(idempotencyIndex).toBeGreaterThanOrEqual(0);
    expect(controllerIndex).toBeGreaterThanOrEqual(0);
    expect(idempotencyIndex).toBe(controllerIndex - 1);
  });
});

const roleGate = (role: Role): string => {
  const gate = handlesFor(userRoutes, 'patch', '/:id/role')[1] as (req: Request, res: Response, next: () => void) => void;
  let result = '';
  const res = { status: () => ({ json: (body: { code: string }) => { result = body.code; } }) } as unknown as Response;
  gate({ user: { userId: 'actor', role } } as Request, res, () => { result = 'allowed'; });
  return result;
};

describe('role change route', () => {
  it('allows the owner', () => expect(roleGate(Role.SUPER_ADMIN)).toBe('allowed'));
  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s', role => expect(roleGate(role)).toBe('FORBIDDEN_ROLE'));
});

describe('user routes — staff-assisted password reset', () => {
  const stack = () => handlesFor(userRoutes, 'post', '/:id/reset-password') as Array<(req: Request, res: Response, next: () => void) => void>;
  const roleGuard = () => stack()[1]!;
  const call = (role: Role) => {
    const json = vi.fn();
    const res = { status: vi.fn().mockReturnValue({ json }) } as unknown as Response;
    const next = vi.fn();
    roleGuard()({ user: { userId: 'u', role } } as Request, res, next);
    return { next, status: res.status as ReturnType<typeof vi.fn> };
  };

  it.each([Role.SUPER_ADMIN, Role.ADMIN])('lets %s through the role guard', (role) => {
    expect(call(role).next).toHaveBeenCalled();
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s with 403 at the route', (role) => {
    const { next, status } = call(role);
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('uses the one-time-secret idempotency variant immediately before the controller', () => {
    const handles = stack() as unknown[];
    expect(handles).not.toContain(checkIdempotency);
    expect(handles.indexOf(checkOneTimeSecretIdempotency)).toBe(handles.indexOf(UserController.resetPassword) - 1);
  });
});

describe('user routes — staff account creation', () => {
  const stack = () => handlesFor(userRoutes, 'post', '/staff') as Array<(req: Request, res: Response, next: () => void) => void>;
  const call = (role: Role) => {
    const json = vi.fn();
    const res = { status: vi.fn().mockReturnValue({ json }) } as unknown as Response;
    const next = vi.fn();
    stack()[1]!({ user: { userId: 'u', role } } as Request, res, next);
    return { next, status: res.status as ReturnType<typeof vi.fn> };
  };

  it('lets only the owner through the role guard', () => {
    expect(call(Role.SUPER_ADMIN).next).toHaveBeenCalled();
  });

  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s with 403 at the route', (role) => {
    const { next, status } = call(role);
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('uses the one-time-secret idempotency variant immediately before the controller', () => {
    const handles = stack() as unknown[];
    expect(handles).not.toContain(checkIdempotency);
    expect(handles.indexOf(checkOneTimeSecretIdempotency)).toBe(handles.indexOf(UserController.createStaff) - 1);
  });
});

describe('user routes — walk-in student registration', () => {
  const stack = () => handlesFor(userRoutes, 'post', '/students') as Array<(req: Request, res: Response, next: () => void) => void>;
  const call = (role: Role) => {
    const json = vi.fn();
    const res = { status: vi.fn().mockReturnValue({ json }) } as unknown as Response;
    const next = vi.fn();
    stack()[1]!({ user: { userId: 'u', role } } as Request, res, next);
    return { next, status: res.status as ReturnType<typeof vi.fn> };
  };

  it.each([Role.SUPER_ADMIN, Role.ADMIN])('lets %s through the role guard', (role) => {
    expect(call(role).next).toHaveBeenCalled();
  });

  it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses %s with 403 at the route', (role) => {
    const { next, status } = call(role);
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('uses the one-time-secret idempotency variant immediately before the controller', () => {
    const handles = stack() as unknown[];
    expect(handles).not.toContain(checkIdempotency);
    expect(handles.indexOf(checkOneTimeSecretIdempotency)).toBe(handles.indexOf(UserController.createStudent) - 1);
  });
});

describe('user routes — student lookup wiring', () => {
  const index = (method: string, path: string) =>
    (userRoutes as unknown as { stack: RouterLayer[] }).stack.findIndex((l) => l.route?.path === path && l.route.methods[method]);

  it('registers /lookup before /:id so it is not read as an id', () => {
    expect(index('get', '/lookup')).toBeGreaterThanOrEqual(0);
    expect(index('get', '/lookup')).toBeLessThan(index('get', '/:id'));
  });

  it('wires /lookup to its controller', () => {
    expect(handlesFor(userRoutes, 'get', '/lookup')).toContain(UserController.lookupStudents);
  });
});

describe('user routes — class hand-over', () => {
  const index = (method: string, path: string) =>
    (userRoutes as unknown as { stack: RouterLayer[] }).stack.findIndex((l) => l.route?.path === path && l.route.methods[method]);
  const gate = (method: string, path: string, role: Role) => {
    const next = vi.fn();
    const status = vi.fn().mockReturnValue({ json: vi.fn() });
    (handlesFor(userRoutes, method, path)[1] as (req: Request, res: Response, next: () => void) => void)({ user: { userId: 'u', role } } as Request, { status } as unknown as Response, next);
    return { next, status };
  };

  it('registers /orphaned-classes before /:id so it is not read as an id', () => {
    expect(index('get', '/orphaned-classes')).toBeGreaterThanOrEqual(0);
    expect(index('get', '/orphaned-classes')).toBeLessThan(index('get', '/:id'));
  });

  it.each([['get', '/orphaned-classes'], ['post', '/:id/handover']])('lets only the owner through %s %s', (method, path) => {
    expect(gate(method, path, Role.SUPER_ADMIN).next).toHaveBeenCalled();
    for (const role of [Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT]) {
      const { next, status } = gate(method, path, role);
      expect(status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('wires the hand-over to its controller, behind idempotency', () => {
    const handles = handlesFor(userRoutes, 'post', '/:id/handover');
    expect(handles.indexOf(checkIdempotency)).toBe(handles.indexOf(UserController.handOverOrphaned) - 1);
  });
});

describe('NIC photo collection has ended (decision D-IDENTITY-1)', () => {
  it.each(['/me/nic/upload-url', '/me/nic/confirm'])('has no %s route', (path) => {
    expect(() => handlesFor(userRoutes, 'post', path)).toThrow(/not found/);
  });
});

describe('lost card routes', () => {
  it('report-lost keeps the caller-bound idempotency key right before the controller', () => {
    const stack = handlesFor(userRoutes, 'post', '/:id/report-lost');
    expect(stack.indexOf(checkActorIdempotency)).toBe(stack.indexOf(UserController.reportLost) - 1);
  });

  it('generate-missing-codes keeps a caller- and route-bound idempotency key (its answer holds card codes) and is registered before the :id routes', () => {
    const stack = handlesFor(userRoutes, 'post', '/generate-missing-codes');
    expect(stack).not.toContain(checkIdempotency);
    expect(stack.indexOf(checkActorIdempotency)).toBe(stack.indexOf(UserController.generateMissingCodes) - 1);
    const layers = (userRoutes as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> }).stack;
    const paths = layers.filter((layer) => layer.route?.methods.post).map((layer) => layer.route!.path);
    expect(paths.indexOf('/generate-missing-codes')).toBeLessThan(paths.indexOf('/:id/reset-password'));
  });
});

describe('staff contact change route', () => {
  it('keeps the caller-bound idempotency key right before the controller', () => {
    const stack = handlesFor(userRoutes, 'patch', '/:id/contact');
    expect(stack).not.toContain(checkIdempotency);
    expect(stack.indexOf(checkActorIdempotency)).toBe(stack.indexOf(UserController.changeContact) - 1);
  });
});

describe('institute card routes', () => {
  it('retiring a card keeps the caller-bound idempotency key right before the controller', () => {
    const stack = handlesFor(userRoutes, 'post', '/:id/institute-cards/:cardId/retire');
    expect(stack.indexOf(checkActorIdempotency)).toBe(stack.indexOf(UserController.retireInstituteCard) - 1);
  });

  it('listing is a plain GET with no idempotency key', () => {
    expect(handlesFor(userRoutes, 'get', '/:id/institute-cards')).not.toContain(checkActorIdempotency);
  });
});

describe('PATCH /:id/home-branch', () => {
  const handles = () => handlesFor(userRoutes, 'patch', '/:id/home-branch');
  const gate = (role: Role) => {
    const res = { status: vi.fn().mockReturnValue({ json: vi.fn() }) } as unknown as Response;
    const next = vi.fn();
    (handles()[1] as (...args: unknown[]) => void)({ user: { userId: 'u', role } } as Request, res, next);
    return next;
  };

  it('lets only the owner through the role guard', () => {
    expect(gate(Role.SUPER_ADMIN)).toHaveBeenCalled();
    for (const role of [Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT]) expect(gate(role)).not.toHaveBeenCalled();
  });

  it('runs checkActorIdempotency immediately before the controller', () => {
    expect(handles().indexOf(checkActorIdempotency)).toBe(handles().indexOf(UserController.setHomeBranch) - 1);
  });
});
