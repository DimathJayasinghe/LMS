import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/database', () => ({ prisma: {} }));
vi.mock('@/config/redis', () => ({ redis: new Proxy({}, { get: () => vi.fn() }) }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/middleware/auth.middleware', () => ({ verifyToken: vi.fn() }));

vi.mock('@/config/env', () => ({ env: new Proxy({}, { get: () => 'test-value' }) }));
vi.mock('@/controllers/enrollment.controller');
vi.mock('@/controllers/live-class.controller');
vi.mock('@/controllers/class-session.controller');
vi.mock('@/controllers/video.controller');
vi.mock('@/controllers/submission.controller');
vi.mock('@/controllers/exam.controller');
vi.mock('@/controllers/hall-marks.controller');
vi.mock('@/controllers/payment.controller');
vi.mock('@/controllers/outstanding.controller');
vi.mock('@/controllers/payment-bulk.controller');
vi.mock('@/controllers/cash.controller');

interface RouterLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: unknown }> };
}
const handlesFor = (router: unknown, method: string, path: string): unknown[] => {
  const layer = (router as { stack: RouterLayer[] }).stack.find((candidate) => candidate.route?.path === path && candidate.route.methods[method]);
  if (!layer) throw new Error(`route ${method.toUpperCase()} ${path} not found`);
  return layer.route!.stack.map((entry) => entry.handle);
};

describe('the profile-complete guard is wired where a student reaches content, and nowhere a parent must still pay', async () => {
  const { requireSetupCompleted } = await import('@/middleware/setup-completed.middleware');
  const { enrollmentRoutes } = await import('./enrollment.routes');
  const { classSessionRoutes } = await import('./class-session.routes');
  const { videoRoutes } = await import('./video.routes');
  const { submissionRoutes } = await import('./submission.routes');
  const { examRoutes } = await import('./exam.routes');
  const { paymentRoutes } = await import('./payment.routes');

  it.each([
    ['enrolling', enrollmentRoutes, 'post', '/'],
    ['a live class token', classSessionRoutes, 'post', '/:sessionId/live/token'],
    ['a recording stream', videoRoutes, 'get', '/:id/stream'],
    ['starting an exam sitting', submissionRoutes, 'post', '/'],
    ['reading an exam, which carries the paper and the questions during the window', examRoutes, 'get', '/:id'],
  ])('guards %s', (_label, router, method, path) => {
    expect(handlesFor(router, method, path)).toContain(requireSetupCompleted);
  });

  it.each([
    ['payment initiation', paymentRoutes, 'post', '/initiate'],
    ['the PayHere checkout form', paymentRoutes, 'post', '/payhere/checkout'],
    ['my payments', paymentRoutes, 'get', '/my'],
    ['my enrollments', enrollmentRoutes, 'get', '/my'],
    ['my learning list', enrollmentRoutes, 'get', '/learning'],
    ['finishing an exam upload already started', submissionRoutes, 'patch', '/:id/complete'],
    ['my submissions', submissionRoutes, 'get', '/mine'],
    ['the exam list', examRoutes, 'get', '/'],
  ])('does not guard %s', (_label, router, method, path) => {
    expect(handlesFor(router, method, path)).not.toContain(requireSetupCompleted);
  });

  it('runs the guard before the body is validated, so an incomplete student is told why instead of getting a validation error', () => {
    for (const [router, method, path] of [[enrollmentRoutes, 'post', '/'], [submissionRoutes, 'post', '/'], [examRoutes, 'get', '/:id'], [classSessionRoutes, 'post', '/:sessionId/live/token']] as const) {
      const stack = handlesFor(router, method, path);
      expect(stack.indexOf(requireSetupCompleted)).toBeGreaterThan(0);
      expect(stack.indexOf(requireSetupCompleted)).toBeLessThan(stack.length - 2);
    }
  });
});
