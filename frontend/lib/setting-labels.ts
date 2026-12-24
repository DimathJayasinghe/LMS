/** Plain-language names for the owner settings (keys from the backend settings registry). */
const LABELS: Record<string, string> = {
  'fees.graceDays': 'Grace period (days)',
  'fees.graceRequiresPreviousMonthPaid': 'Grace only if last month was paid',
  'fees.arrearsReportMonths': 'Months of arrears to report',
  'fees.reminderFromDay': 'Send fee reminders from day of month',
  'fees.reminderMaxPerStudentPerMonth': 'Reminders per student per month',
  'fees.advanceMonthsAllowed': 'Months payable in advance',
  'fees.autoReminderEnabled': 'Send fee reminders automatically',
  'tally.enabled': 'Daily cash tally',
  'tally.varianceFlagAmount': 'Flag cash differences above (LKR)',
  'bulk.maxRows': 'Rows per bulk payment upload',
  'attendance.scan.unpaidPolicy': 'Scan of a student who has not paid',
  'attendance.scan.notEnrolledPolicy': 'Scan of a student not in the class',
  'attendance.scan.opensBeforeStartMinutes': 'Scanning opens before start (minutes)',
  'attendance.scan.lateAfterStartMinutes': 'Marked late after start (minutes)',
  'attendance.scan.closesAfterEndMinutes': 'Scanning closes after end (minutes)',
  'attendance.scan.autoMode': 'Find the class automatically when scanning',
  'attendance.correctionWindowHours': 'Teacher can correct attendance for (hours)',
  'attendance.frontDeskWindowHours': 'Front desk can correct attendance for (hours)',
  'attendance.excuseWindowDays': 'Teacher can excuse an absence for (days)',
  'attendance.excuse.frontDeskMay': 'Front desk can excuse absences',
  'attendance.teacherMayMark': 'Teachers can mark attendance',
  'attendance.voidReasonMinLength': 'Shortest reason when undoing (characters)',
  'attendance.code.length': 'Length of new card codes',
  'attendance.code.acceptLegacyFormat': 'Accept old-style card codes',
  'roster.showPaidState': 'Show paid state on the student list',
  'roster.attendanceWindowSessions': 'Sessions counted on the student list',
  'roster.pageSize': 'Students per page',
  'exams.marking.markerMayOverrideTeacher': 'Markers can overwrite teacher marks',
  'exams.hallMarks.maxRowsPerBatch': 'Hall marks rows per upload',
  'exams.hallMarks.allowDecimal': 'Allow decimal hall marks',
  'timetable.generateAheadDays': 'Create sessions this many days ahead',
  'exams.uploadGraceSeconds': 'Extra upload time after an exam (seconds)',
  'exams.autoSubmitLeadSeconds': 'Auto-submit before time ends (seconds)',
  'identity.tempPassword.length': 'Temporary password length',
  'identity.reset.maxPerActorPerDay': 'Password resets per staff member per day',
  'identity.reset.maxPerTargetPer24h': 'Password resets per account per 24 hours',
  'identity.stepUp.required': 'Ask for your password before sensitive actions',
  'identity.stepUp.actions': 'Actions that ask for your password again',
  'identity.maxOwners': 'Most owner accounts',
  'identity.roleChange.reasonRequired': 'Require a reason to change a role',
  'identity.staffDeactivate.requireHandover': 'Require class hand-over before deactivating staff',
  'identity.handoverLookaheadDays': 'Days of classes checked at hand-over',
  'handover.defaultEffectiveMonth': 'Hand-over takes effect',
  'identity.minorAgeYears': 'Adult age (years)',
  'identity.register.selfRegistrationEnabled': 'Students can register themselves',
  'identity.register.perIpPerHour': 'Sign-ups per network per hour',
  'identity.register.perPhonePerDay': 'Sign-ups per phone number per day',
  'identity.register.duplicateWarning': 'Warn about possible duplicate students',
  'identity.adminCanSeeAddress': 'Front desk can see addresses',
  'identity.adminCanSearchNic': 'Front desk can search by NIC',
  'identity.auditFullRecordReads': 'Log views of full user records',
  'identity.contactChange.byStaffOnly': 'Students must ask staff to change their mobile number',
  'identity.notifyOldPhoneOnChange': 'Text the old number when a mobile changes',
  'console.lookbackDays': 'Days of history on the console',
};

/** A setting added later without a label here still reads as words, not as its key. */
export const settingLabel = (key: string): string => {
  const words = key.split(".").slice(1).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return LABELS[key] ?? words.charAt(0).toUpperCase() + words.slice(1);
};

const WARN_OR_BLOCK: [string, string][] = [["WARN", "Warn"], ["BLOCK", "Block"]];

/** Settings whose values are a fixed list of words. The rest of the text settings are warn-or-block policies. */
const CHOICES: Record<string, [string, string][]> = {
  "handover.defaultEffectiveMonth": [["NEXT", "From next month"], ["CURRENT", "From this month"]],
};

export const settingChoices = (key: string): [string, string][] => CHOICES[key] ?? WARN_OR_BLOCK;
