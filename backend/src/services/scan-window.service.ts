import { Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';
import { createSettingsReader } from '@/services/settings.service';
import { isLateScan, positionInWindow, scanWindowOf, type ScanWindow, type ScanWindowPolicy } from '@/utils/scan-window';
import type { AuthenticatedUser } from '@/types/auth.types';

export interface ScanPolicy extends ScanWindowPolicy {
  /** Whether a scan without a chosen session finds the student's own session (D-OPS-3). */
  autoMode: boolean;
}

export interface WindowedSession {
  date: Date;
  durationMinutes: number;
}

export interface WindowGate {
  window: ScanWindow;
  late: boolean;
  /** True when the scan is outside the window and the owner overrode it with a reason (the caller audits it). */
  overridden: boolean;
}

export const readScanPolicy = async (organizationId: string): Promise<ScanPolicy> => {
  const read = createSettingsReader(organizationId);
  const [opensBeforeStartMinutes, lateAfterStartMinutes, closesAfterEndMinutes, autoMode] = await Promise.all([
    read('attendance.scan.opensBeforeStartMinutes'),
    read('attendance.scan.lateAfterStartMinutes'),
    read('attendance.scan.closesAfterEndMinutes'),
    read('attendance.scan.autoMode'),
  ]);
  return { opensBeforeStartMinutes, lateAfterStartMinutes, closesAfterEndMinutes, autoMode };
};

/** Only the owner may scan outside the window, and only with a reason; the front desk may not even ask. */
export const assertMayOverrideWindow = (actor: AuthenticatedUser, overrideReason: string | undefined): void => {
  if (overrideReason !== undefined && actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('SCAN_OVERRIDE_FORBIDDEN', 403, 'Only the owner can scan outside the scan window.');
  }
};

/**
 * Decides whether `now` is inside the session's scan window. Outside it nothing is written (409 SCAN_WINDOW_CLOSED) unless the
 * owner supplies a reason. The refusal carries the window and whether this caller could override, so the screen can offer it.
 */
export const gateScanWindow = (
  session: WindowedSession,
  now: Date,
  policy: ScanWindowPolicy,
  actor: AuthenticatedUser,
  overrideReason: string | undefined,
): WindowGate => {
  const window = scanWindowOf(session.date, session.durationMinutes, policy);
  const late = isLateScan(window, now);
  const position = positionInWindow(window, now);
  if (position === 'OPEN') return { window, late, overridden: false };

  const canOverride = actor.role === Role.SUPER_ADMIN;
  if (canOverride && overrideReason) return { window, late, overridden: true };

  throw new AppError(
    'SCAN_WINDOW_CLOSED',
    409,
    position === 'BEFORE' ? 'This class is not open for scanning yet.' : 'The scan window for this class has closed.',
    { position, opensAt: window.opensAt, closesAt: window.closesAt, canOverride },
  );
};
