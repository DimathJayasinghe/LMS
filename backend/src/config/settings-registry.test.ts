import { describe, expect, it } from 'vitest';
import { settingsRegistry } from './settings-registry';

describe('settings registry', () => {
  it('defines the grace defaults and rejects invalid values', () => {
    expect(settingsRegistry['fees.graceDays'].default).toBe(10);
    expect(settingsRegistry['fees.graceRequiresPreviousMonthPaid'].default).toBe(true);
    expect(settingsRegistry['fees.graceDays'].schema.safeParse(0).success).toBe(true);
    expect(settingsRegistry['fees.graceDays'].schema.safeParse(32).success).toBe(false);
    expect(settingsRegistry['fees.graceDays'].schema.safeParse(1.5).success).toBe(false);
  });
  it('keeps temporary passwords within the credential byte limit', () => {
    expect(settingsRegistry['identity.tempPassword.length'].schema.safeParse(73).success).toBe(false);
  });
  it('keeps the timetable generation window at least as long as the weekly job interval', () => {
    const { schema } = settingsRegistry['timetable.generateAheadDays'];
    expect(schema.safeParse(6).success).toBe(false);
    expect(schema.safeParse(7).success).toBe(true);
  });
  it('accepts every registered default', () => {
    for (const entry of Object.values(settingsRegistry)) expect(entry.schema.safeParse(entry.default).success).toBe(true);
  });
  it('defaults the front desk to the narrowest identity read, with full-record reads audited', () => {
    expect(settingsRegistry['identity.adminCanSeeAddress'].default).toBe(false);
    expect(settingsRegistry['identity.adminCanSearchNic'].default).toBe(false);
    expect(settingsRegistry['identity.auditFullRecordReads'].default).toBe(true);
    for (const key of ['identity.adminCanSeeAddress', 'identity.adminCanSearchNic', 'identity.auditFullRecordReads'] as const) {
      expect(settingsRegistry[key].schema.safeParse('yes').success).toBe(false);
    }
  });
  it('preserves fixed marking policy', () => {
    expect(settingsRegistry['exams.marking.markerMayOverrideTeacher'].schema.safeParse(true).success).toBe(false);
  });

  it('has the scan-code settings: random codes are 10 characters, and the old LMS-<number> cards still work until the owner switches them off', () => {
    expect(settingsRegistry['attendance.code.length'].default).toBe(10);
    expect(settingsRegistry['attendance.code.length'].schema.safeParse(7).success).toBe(false);
    expect(settingsRegistry['attendance.code.length'].schema.safeParse(17).success).toBe(false);
    expect(settingsRegistry['attendance.code.length'].schema.safeParse(16).success).toBe(true);
    expect(settingsRegistry['attendance.code.acceptLegacyFormat'].default).toBe(true);
  });

  it('has the contact change settings, both on by default: a student changes a mobile through the front desk, and the old number is told', () => {
    expect(settingsRegistry['identity.contactChange.byStaffOnly'].default).toBe(true);
    expect(settingsRegistry['identity.notifyOldPhoneOnChange'].default).toBe(true);
  });
});
