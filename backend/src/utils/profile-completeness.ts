import { isMinorOn } from '@/utils/age';

/** The stored facts a student's setup flag is computed from. */
export interface ProfileFacts {
  phone: string | null;
  guardianName: string | null;
  guardianMobile: string | null;
  guardianConsentAt: Date | null;
  dateOfBirth: Date | null;
}

export interface CompletenessRules {
  minorAgeYears: number;
  /** The organization's current day, `YYYY-MM-DD`. */
  today: string;
}

/**
 * Whether a student's profile is complete enough to use classes (decision D-IDENTITY-1): somebody can be reached on a
 * mobile (their own or a guardian's) and, for a minor, a guardian with a mobile has consented. An account with no birth date
 * (older rows) is judged on reachability alone so a flag recomputed later never locks it out; those accounts are listed for
 * the front desk as missing details instead.
 */
export const isProfileComplete = (facts: ProfileFacts, { minorAgeYears, today }: CompletenessRules): boolean => {
  if (!facts.phone && !facts.guardianMobile) return false;
  if (!facts.dateOfBirth) return true;
  if (!isMinorOn(facts.dateOfBirth.toISOString().slice(0, 10), today, minorAgeYears)) return true;
  return Boolean(facts.guardianName && facts.guardianMobile && facts.guardianConsentAt);
};
