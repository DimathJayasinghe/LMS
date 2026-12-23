import { describe, expect, it } from 'vitest';
import { CROCKFORD_BASE32, formatLmsBarcode, generateScanCode, isLegacyLmsCode } from './scan-code';

describe('generateScanCode', () => {
  it('is the requested length, in the Crockford alphabet only (no I, L, O or U, so a printed code cannot be misread)', () => {
    for (const length of [8, 10, 16]) {
      const code = generateScanCode(length);
      expect(code).toHaveLength(length);
      expect([...code].every((char) => CROCKFORD_BASE32.includes(char))).toBe(true);
    }
    expect(CROCKFORD_BASE32).toBe('0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  });

  it('does not repeat in a large sample', () => {
    const seen = new Set(Array.from({ length: 5000 }, () => generateScanCode(10)));
    expect(seen.size).toBe(5000);
  });

  it('uses every character of the alphabet roughly evenly (no modulo bias towards the first letters)', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) for (const char of generateScanCode(10)) counts.set(char, (counts.get(char) ?? 0) + 1);
    const values = CROCKFORD_BASE32.split('').map((char) => counts.get(char) ?? 0);
    const expected = (4000 * 10) / 32;
    expect(Math.min(...values)).toBeGreaterThan(expected * 0.85);
    expect(Math.max(...values)).toBeLessThan(expected * 1.15);
  });

  it('refuses a length outside what the setting allows', () => {
    expect(() => generateScanCode(0)).toThrow();
    expect(() => generateScanCode(17)).toThrow();
    expect(() => generateScanCode(7)).toThrow();
  });

  it('never looks like the legacy card format', () => {
    for (let i = 0; i < 500; i += 1) expect(isLegacyLmsCode(generateScanCode(10))).toBe(false);
  });
});

describe('isLegacyLmsCode', () => {
  it('recognises the sequential cards, in any letter case', () => {
    expect(isLegacyLmsCode(formatLmsBarcode(123))).toBe(true);
    expect(isLegacyLmsCode('lms-000123')).toBe(true);
    expect(isLegacyLmsCode('NUG-4821')).toBe(false);
  });
});
