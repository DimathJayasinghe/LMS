import { mobileVariants, normalizeSriLankanMobile } from '@/utils/sri-lanka-mobile';

const PHONE_TEXT = /^\+?[\d\s\-().]+$/;
const MIN_DIGITS = 3;

/**
 * How to match a phone number a person typed, against numbers stored as `+947XXXXXXXX` (new rows) or `07XXXXXXXX` (older rows).
 * A whole mobile number matches either stored spelling exactly. A part of a number matches by its digits after any country
 * code or leading zero, so "0771" finds both spellings. Text that is not a number, or has fewer than three digits left
 * (including only separators), returns null: an empty `contains` would match every row that has a phone.
 */
export const phoneSearchMatch = (text: string): { in: string[] } | { contains: string } | null => {
  if (!PHONE_TEXT.test(text.trim())) return null;
  const whole = normalizeSriLankanMobile(text);
  if (whole) return { in: mobileVariants(whole) };
  const digits = text.replace(/\D/g, '').replace(/^(?:0094|94|0)/, '');
  return digits.length >= MIN_DIGITS ? { contains: digits } : null;
};
