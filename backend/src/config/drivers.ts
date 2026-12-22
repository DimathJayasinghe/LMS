/**
 * Provider "drivers" let the whole stack run offline in Docker (see
 * context/documents/16-local-development.md). Every driver defaults to the real
 * provider; the local alternatives are opt-in per environment variable and are
 * refused when NODE_ENV=production.
 */
export const STORAGE_DRIVERS = ['r2', 'local'] as const;
export const SMS_DRIVERS = ['notify', 'log'] as const;
export const CLOCK_DRIVERS = ['system', 'offset'] as const;
export const VIDEO_DRIVERS = ['bunny', 'local'] as const;
export const PAYHERE_DRIVERS = ['payhere', 'mock'] as const;

export type StorageDriver = (typeof STORAGE_DRIVERS)[number];
export type SmsDriver = (typeof SMS_DRIVERS)[number];
export type ClockDriver = (typeof CLOCK_DRIVERS)[number];
export type VideoDriver = (typeof VIDEO_DRIVERS)[number];
export type PayhereDriver = (typeof PAYHERE_DRIVERS)[number];

interface DriverSelection {
  STORAGE_DRIVER: StorageDriver;
  SMS_DRIVER: SmsDriver;
  CLOCK_DRIVER: ClockDriver;
  VIDEO_DRIVER: VideoDriver;
  PAYHERE_DRIVER: PayhereDriver;
}

/** Returns "VAR=value" for every driver that is a local/mock stand-in rather than the real provider. */
export const findLocalDrivers = (selection: DriverSelection): string[] => {
  const local: string[] = [];
  if (selection.STORAGE_DRIVER !== 'r2') local.push(`STORAGE_DRIVER=${selection.STORAGE_DRIVER}`);
  if (selection.SMS_DRIVER !== 'notify') local.push(`SMS_DRIVER=${selection.SMS_DRIVER}`);
  if (selection.CLOCK_DRIVER !== 'system') local.push(`CLOCK_DRIVER=${selection.CLOCK_DRIVER}`);
  if (selection.VIDEO_DRIVER !== 'bunny') local.push(`VIDEO_DRIVER=${selection.VIDEO_DRIVER}`);
  if (selection.PAYHERE_DRIVER !== 'payhere') local.push(`PAYHERE_DRIVER=${selection.PAYHERE_DRIVER}`);
  return local;
};
