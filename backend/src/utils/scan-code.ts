import { randomInt } from 'node:crypto';

/** The sequential card format of the first cards, `LMS-<index>`. Still accepted while `attendance.code.acceptLegacyFormat` is on. */
export const formatLmsBarcode = (indexNumber: number): string => `LMS-${String(indexNumber).padStart(6, '0')}`;

export const LEGACY_LMS_CODE = /^LMS-\d+$/i;
export const isLegacyLmsCode = (code: string): boolean => LEGACY_LMS_CODE.test(code);

/** Crockford base32: digits and letters without I, L, O, U, so a code read off a card or a screen is not confused. */
export const CROCKFORD_BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The bounds of `attendance.code.length`. */
export const SCAN_CODE_MIN_LENGTH = 8;
export const SCAN_CODE_MAX_LENGTH = 16;

/**
 * A new random card code: `length` Crockford base32 characters from the system CSPRNG (50 bits at the default 10), no prefix.
 * `randomInt` draws each character uniformly, so there is no modulo bias. The index number is printed beside the QR.
 */
export const generateScanCode = (length: number): string => {
  if (!Number.isInteger(length) || length < SCAN_CODE_MIN_LENGTH || length > SCAN_CODE_MAX_LENGTH) {
    throw new RangeError(`A scan code is ${SCAN_CODE_MIN_LENGTH} to ${SCAN_CODE_MAX_LENGTH} characters long.`);
  }
  let code = '';
  for (let i = 0; i < length; i += 1) code += CROCKFORD_BASE32[randomInt(CROCKFORD_BASE32.length)];
  return code;
};
