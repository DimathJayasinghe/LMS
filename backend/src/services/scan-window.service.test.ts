import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@prisma/client';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/services/settings.service', () => ({ createSettingsReader: () => read }));

import { assertMayOverrideWindow, gateScanWindow, readScanPolicy } from './scan-window.service';

const policy = { opensBeforeStartMinutes: 60, lateAfterStartMinutes: 15, closesAfterEndMinutes: 30 };
const session = { date: new Date('2026-12-24T09:30:00Z'), durationMinutes: 60 }; // 15:00 to 16:00 Colombo
const OWNER = { userId: 'owner-1', role: Role.SUPER_ADMIN };
const DESK = { userId: 'desk-1', role: Role.ADMIN };
const at = (iso: string) => new Date(iso);

beforeEach(() => {
  read.mockReset().mockImplementation(async (key: string) => ({
    'attendance.scan.opensBeforeStartMinutes': 45, 'attendance.scan.lateAfterStartMinutes': 10, 'attendance.scan.closesAfterEndMinutes': 20, 'attendance.scan.autoMode': false,
  })[key]);
});

describe('readScanPolicy', () => {
  it('reads the four settings of the organization', async () => {
    await expect(readScanPolicy('org-1')).resolves.toEqual({ opensBeforeStartMinutes: 45, lateAfterStartMinutes: 10, closesAfterEndMinutes: 20, autoMode: false });
  });
});

describe('gateScanWindow', () => {
  it('lets a scan inside the window through and says whether it is late', () => {
    expect(gateScanWindow(session, at('2026-12-24T09:30:00Z'), policy, DESK, undefined)).toMatchObject({ late: false, overridden: false });
    expect(gateScanWindow(session, at('2026-12-24T09:50:00Z'), policy, DESK, undefined)).toMatchObject({ late: true, overridden: false });
  });

  it.each([
    ['too early', '2026-12-24T08:29:59Z', 'BEFORE'],
    ['one minute after it closed', '2026-12-24T11:01:00Z', 'AFTER'],
  ])('refuses a scan that is %s with 409 SCAN_WINDOW_CLOSED and the window in the answer', (_label, iso, position) => {
    expect.assertions(2);
    try {
      gateScanWindow(session, at(iso), policy, DESK, undefined);
    } catch (error) {
      expect(error).toMatchObject({
        code: 'SCAN_WINDOW_CLOSED',
        statusCode: 409,
        details: { position, opensAt: new Date('2026-12-24T08:30:00Z'), closesAt: new Date('2026-12-24T11:00:00Z'), canOverride: false },
      });
      expect(error).toBeInstanceOf(Error);
    }
  });

  it('tells the owner they could override, and lets them through only with a reason', () => {
    expect(() => gateScanWindow(session, at('2026-12-24T12:00:00Z'), policy, OWNER, undefined)).toThrowError(expect.objectContaining({ code: 'SCAN_WINDOW_CLOSED', details: expect.objectContaining({ canOverride: true }) }));
    expect(gateScanWindow(session, at('2026-12-24T12:00:00Z'), policy, OWNER, 'Power cut delayed the door')).toMatchObject({ overridden: true, late: true });
  });

  it('records an override before the window opens as on time', () => {
    expect(gateScanWindow(session, at('2026-12-24T07:00:00Z'), policy, OWNER, 'Early practical')).toMatchObject({ overridden: true, late: false });
  });

  it('does not report an override for a scan inside the window even if a reason was sent', () => {
    expect(gateScanWindow(session, at('2026-12-24T09:30:00Z'), policy, OWNER, 'not needed')).toMatchObject({ overridden: false });
  });

  it('never lets the front desk through, even with a reason (the reason is refused earlier)', () => {
    expect(() => gateScanWindow(session, at('2026-12-24T12:00:00Z'), policy, DESK, 'please')).toThrowError(expect.objectContaining({ code: 'SCAN_WINDOW_CLOSED' }));
  });
});

describe('assertMayOverrideWindow', () => {
  it.each([Role.ADMIN, Role.TEACHER, Role.MARKER, Role.STUDENT])('refuses a %s that sends an override reason with 403', (role) => {
    expect(() => assertMayOverrideWindow({ userId: 'x', role } as never, 'because')).toThrowError(expect.objectContaining({ code: 'SCAN_OVERRIDE_FORBIDDEN', statusCode: 403 }));
  });

  it('lets the owner send one and everybody omit it', () => {
    expect(() => assertMayOverrideWindow(OWNER, 'because')).not.toThrow();
    expect(() => assertMayOverrideWindow(DESK, undefined)).not.toThrow();
  });
});
