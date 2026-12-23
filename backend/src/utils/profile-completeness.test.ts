import { describe, expect, it } from 'vitest';
import { isProfileComplete, type ProfileFacts } from './profile-completeness';

const RULES = { minorAgeYears: 18, today: '2026-12-23' };
const consent = new Date('2026-09-01T00:00:00Z');

const adult: ProfileFacts = { phone: '+94771110001', guardianName: null, guardianMobile: null, guardianConsentAt: null, dateOfBirth: new Date('2000-01-01') };
const child: ProfileFacts = { phone: null, guardianName: 'Nimal', guardianMobile: '+94719876543', guardianConsentAt: consent, dateOfBirth: new Date('2012-03-14') };

describe('isProfileComplete', () => {
  it('is complete for an adult with a mobile of their own', () => {
    expect(isProfileComplete(adult, RULES)).toBe(true);
  });

  it('is incomplete when nobody can be reached', () => {
    expect(isProfileComplete({ ...adult, phone: null }, RULES)).toBe(false);
    expect(isProfileComplete({ ...adult, phone: '' }, RULES)).toBe(false);
  });

  it('counts a guardian mobile as a way to reach an adult too', () => {
    expect(isProfileComplete({ ...adult, phone: null, guardianMobile: '+94719876543' }, RULES)).toBe(true);
  });

  it('is complete for a minor with a guardian, their mobile and consent, even without a mobile of their own', () => {
    expect(isProfileComplete(child, RULES)).toBe(true);
  });

  it.each([
    ['no guardian name', { guardianName: null }],
    ['no guardian mobile', { guardianMobile: null }],
    ['no consent on record', { guardianConsentAt: null }],
  ])('is incomplete for a minor with %s', (_label, change) => {
    expect(isProfileComplete({ ...child, phone: '+94771110001', ...change }, RULES)).toBe(false);
  });

  it('stops asking for a guardian on the day the student turns 18', () => {
    expect(isProfileComplete({ ...adult, dateOfBirth: new Date('2008-12-23') }, RULES)).toBe(true);
    expect(isProfileComplete({ ...adult, dateOfBirth: new Date('2008-12-24') }, RULES)).toBe(false);
  });

  it('uses the organization adult age', () => {
    expect(isProfileComplete({ ...adult, dateOfBirth: new Date('2008-12-23') }, { ...RULES, minorAgeYears: 21 })).toBe(false);
  });

  it('does not lock out an account that has no birth date (legacy rows): reachability alone decides, and the desk finds them in the missing-details list', () => {
    expect(isProfileComplete({ ...adult, dateOfBirth: null }, RULES)).toBe(true);
    expect(isProfileComplete({ ...adult, dateOfBirth: null, phone: null }, RULES)).toBe(false);
  });
});
