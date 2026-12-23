import { describe, expect, it } from 'vitest';
import { mobileVariants, normalizeSriLankanMobile, sameMobile } from './sri-lanka-mobile';

describe('normalizeSriLankanMobile', () => {
  it.each([
    ['0771234567', '+94771234567'],
    ['077 123 4567', '+94771234567'],
    ['077-123-4567', '+94771234567'],
    ['+94771234567', '+94771234567'],
    ['+94 77 123 4567', '+94771234567'],
    ['94771234567', '+94771234567'],
    ['0094771234567', '+94771234567'],
    ['(077) 1234567', '+94771234567'],
  ])('writes %s as %s', (raw, expected) => {
    expect(normalizeSriLankanMobile(raw)).toBe(expected);
  });

  it.each([
    ['', 'empty'],
    ['771234567', 'no leading zero or country code'],
    ['0112345678', 'a landline'],
    ['07712345', 'too short'],
    ['07712345678', 'too long'],
    ['+95771234567', 'another country'],
    ['07a1234567', 'letters'],
    ['+940771234567', 'country code followed by the zero'],
  ])('refuses %s (%s)', (raw) => {
    expect(normalizeSriLankanMobile(raw)).toBeNull();
  });

  it('lists the stored and the local spelling for matching older rows', () => {
    expect(mobileVariants('+94771234567')).toEqual(['+94771234567', '0771234567']);
  });
});

describe('sameMobile', () => {
  it.each([
    ['+94771110001', '0771110001'],
    ['0771110001', '+94771110001'],
    ['077 111 0001', '+94771110001'],
    [null, null],
    [null, ''],
    ['  ', undefined],
  ])('%j and %j are the same', (a, b) => {
    expect(sameMobile(a, b)).toBe(true);
  });

  it.each([
    ['+94771110001', '+94771110002'],
    ['+94771110001', null],
    [null, '+94771110001'],
    ['0112345678', '0112345679'],
  ])('%j and %j are different', (a, b) => {
    expect(sameMobile(a, b)).toBe(false);
  });

  it('compares a number that is not a mobile as written, so an unreadable legacy value still matches itself', () => {
    expect(sameMobile('0112345678', ' 0112345678 ')).toBe(true);
  });
});

