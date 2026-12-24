import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { Role } from '@prisma/client';

vi.mock('@/config/database', () => ({ prisma: {} }));
vi.mock('@/config/redis', () => ({ redis: {} }));
vi.mock('@/config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/controllers/attendance.controller', () => ({
	getAttendanceByCourse: vi.fn(),
	getAttendanceBySession: vi.fn(),
	getStudentAttendance: vi.fn(),
	handleZoomWebhook: vi.fn(),
	markManualAttendance: vi.fn(),
	voidAttendance: vi.fn(),
	markVideoAttendance: vi.fn(),
	scanBarcode: vi.fn(),
}));
vi.mock('@/controllers/attendance-reconciliation.controller', () => ({
	previewZoomAttendance: vi.fn(),
	reconcileZoomAttendance: vi.fn(),
}));

import { attendanceRoutes } from './attendance.routes';
import { checkActorIdempotency } from '@/middleware/idempotency.middleware';

interface RouterLayer {
	route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: unknown }> };
}
type Handle = (req: Request, res: Response, next: () => void) => void;

const routeOf = (path: string, method: 'get' | 'post') =>
	(attendanceRoutes as unknown as { stack: RouterLayer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method])!.route!;

const roleGate = (role: Role, path = '/student/:userId', method: 'get' | 'post' = 'get'): 'allowed' | { status: number; code?: string } => {
	const layer = { route: routeOf(path, method) };
	const gate = layer!.route!.stack[1]!.handle as Handle;
	let refusal: { status: number; code?: string } | undefined;
	let passed = false;
	const res = {
		status: (s: number) => ({ json: (b: { code?: string }) => void (refusal = { status: s, code: b.code }) }),
	} as unknown as Response;
	gate({ user: { userId: 'u', role } } as Request, res, () => void (passed = true));
	return passed ? 'allowed' : refusal!;
};

describe('attendance history route: role gate', () => {
	it.each([Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STUDENT])('lets %s through', (role) => {
		expect(roleGate(role)).toBe('allowed');
	});

	it('refuses a marker with 403 FORBIDDEN_ROLE', () => {
		expect(roleGate(Role.MARKER)).toEqual({ status: 403, code: 'FORBIDDEN_ROLE' });
	});
});

describe('attendance correction routes: role gates and wiring', () => {
	it.each([
		['/manual', Role.SUPER_ADMIN, 'allowed'], ['/manual', Role.ADMIN, 'allowed'], ['/manual', Role.TEACHER, 'allowed'],
		['/manual', Role.MARKER, 'refused'], ['/manual', Role.STUDENT, 'refused'],
		['/:id/void', Role.SUPER_ADMIN, 'allowed'], ['/:id/void', Role.ADMIN, 'allowed'], ['/:id/void', Role.TEACHER, 'allowed'],
		['/:id/void', Role.MARKER, 'refused'], ['/:id/void', Role.STUDENT, 'refused'],
	] as const)('%s lets %s through: %s', (path, role, expected) => {
		const result = roleGate(role, path, 'post');
		if (expected === 'allowed') expect(result).toBe('allowed');
		else expect(result).toEqual({ status: 403, code: 'FORBIDDEN_ROLE' });
	});

	it('binds a void to the caller, because its answer names a student (an actor-bound idempotency key)', () => {
		expect(routeOf('/:id/void', 'post').stack.some((layer) => layer.handle === checkActorIdempotency)).toBe(true);
	});
});

