import { describe, expect, it } from 'vitest';
import { phoneSearchMatch } from './phone-search';

const FULL = { in: ['+94771110001', '0771110001'] };

describe('phoneSearchMatch', () => {
  it.each(['0771110001', '077 111 0001', '077-111-0001', '+94771110001', '+94 77 111 0001', '0094771110001', '94771110001', '(077) 111 0001'])(
    'finds a whole mobile number typed as %s under both stored spellings',
    (text) => {
      expect(phoneSearchMatch(text)).toEqual(FULL);
    },
  );

  it.each([
    ['0771', '771'],
    ['+94 771', '771'],
    ['077 111', '077111'.slice(1)],
    ['771110001', '771110001'],
    ['0112345678', '112345678'],
  ])('matches a part of a number (%s) by the digits after any country or trunk prefix', (text, digits) => {
    expect(phoneSearchMatch(text)).toEqual({ contains: digits });
  });

  it.each(['', '   ', '---', '- - -', '..', '12', '07', '+9477', 'kasun', 'a0771110001', '077 abc', '12 ab'])(
    'does not search by phone for %j (too short or not a number): it would match every row or nothing useful',
    (text) => {
      expect(phoneSearchMatch(text)).toBeNull();
    },
  );
});
