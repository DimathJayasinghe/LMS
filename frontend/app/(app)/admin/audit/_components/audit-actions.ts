// Mirrors backend/src/utils/constants.ts AUDIT_ACTION; `audit-actions.test.ts` fails when they differ. `action` is a
// free-text filter server-side, so an unlisted value still works if typed into the address.
export const AUDIT_GROUPS: readonly { group: string; actions: readonly string[] }[] = [
  {
    group: "Accounts",
    actions: [
      "ROLE_CHANGED", "OWNER_ADDED", "OWNER_PASSWORD_RESET", "PASSWORD_RESET_BY_STAFF", "STAFF_ACCOUNT_CREATED",
      "STUDENT_REGISTERED_BY_STAFF", "USER_ACTIVATED", "USER_DEACTIVATED", "USER_RECORD_VIEWED",
      "CONTACT_CHANGED_BY_STAFF", "HOME_BRANCH_CHANGED", "NIC_PHOTOS_PURGED", "NIC_UPLOAD_URL",
    ],
  },
  {
    group: "Cards and codes",
    actions: [
      "BARCODE_ASSIGNED", "STUDENT_BARCODE_ASSIGNED", "STUDENT_BARCODE_REMOVED", "CARD_REPORTED_LOST",
      "MISSING_CODES_GENERATED", "INSTITUTE_CARD_RETIRED",
    ],
  },
  {
    group: "Payments and cash",
    actions: [
      "PAYMENT_ENTRANCE_COLLECTED", "PAYMENT_BULK_UPLOAD", "PAYMENT_BULK_ROW_APPLIED", "PAYMENT_OVERRIDDEN",
      "PAYMENT_REFUNDED", "CASH_DAY_CLOSED", "CASH_TALLY_RECONCILED", "FEE_REMINDER_SENT", "OUTSTANDING_EXPORTED",
    ],
  },
  {
    group: "Attendance",
    actions: [
      "ATTENDANCE_BARCODE", "ATTENDANCE_MANUAL", "ATTENDANCE_RECORDED", "ATTENDANCE_STAFF_MARKED",
      "ATTENDANCE_SOURCE_UPGRADED", "ATTENDANCE_VOIDED", "ATTENDANCE_REINSTATED", "ATTENDANCE_RECONCILED",
      "SCAN_WINDOW_OVERRIDDEN",
    ],
  },
  {
    group: "Classes and enrolment",
    actions: [
      "SUBJECT_CREATED", "SUBJECT_UPDATED", "SUBJECT_TEACHERS_ASSIGNED", "CLASS_CREATED", "CLASS_UPDATED",
      "COURSE_TEACHER_ASSIGNED", "CLASSES_HANDED_OVER", "ENROLLMENT_CREATED", "ENROLLMENT_CANCELLED",
    ],
  },
  {
    group: "Sessions and timetable",
    actions: [
      "SESSION_CREATED", "SESSION_UPDATED", "SESSION_RESCHEDULED", "SESSION_CANCELLED", "SESSION_RESTORED", "SESSION_DELETED", "LIVE_CLASS_SCHEDULED",
      "TIMETABLE_SLOT_CREATED", "TIMETABLE_SLOT_UPDATED", "TIMETABLE_SLOT_DELETED", "TIMETABLE_GENERATED",
    ],
  },
  {
    group: "Lessons and materials",
    actions: [
      "COURSE_ASSET_UPLOAD_URL", "COURSE_ASSET_UPDATED", "COURSE_ASSET_REMOVED", "COURSE_MODULE_CREATED",
      "COURSE_MODULE_UPDATED", "COURSE_MODULE_REMOVED", "COURSE_MATERIAL_UPLOAD_URL", "COURSE_MATERIAL_ATTACHED",
      "COURSE_MATERIAL_UPDATED", "COURSE_MATERIAL_REMOVED", "COURSE_MATERIAL_DOWNLOADED", "VIDEO_UPLOAD_INITIATED",
      "VIDEO_ATTACHED", "VIDEO_UPDATED", "VIDEO_DELETED", "RECORDING_STREAM_STAFF",
    ],
  },
  {
    group: "Exams and marks",
    actions: [
      "EXAM_CREATED", "EXAM_UPDATED", "EXAM_DELETED", "EXAM_UPLOAD_URL", "EXAM_PAPER_ATTACHED", "MARKERS_ASSIGNED",
      "MARKER_GROUP_CREATED", "MARKER_GROUP_UPDATED", "MARKER_GROUP_MEMBERS_REPLACED", "MARKS_SUBMITTED",
      "HALL_MARKS_ENTERED", "RESULTS_PUBLISHED", "RESULT_CORRECTED",
    ],
  },
  {
    group: "Settings",
    actions: [
      "SETTING_CHANGED", "NOTIFICATION_SETTING_UPDATED", "INSTITUTE_CREATED", "INSTITUTE_UPDATED",
    ],
  },
];

export const AUDIT_ACTIONS: readonly string[] = AUDIT_GROUPS.flatMap((area) => area.actions);

export function actionLabel(action: string): string {
  return action
    .toLowerCase()
    .split("_")
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(" ");
}

/** The dropdown's choices. An action typed into the address that is not listed is offered too, so the filter shows it. */
export function actionChoices(applied: string): { value: string; label: string; group?: string }[] {
  const listed = AUDIT_GROUPS.flatMap(({ group, actions }) => actions.map((value) => ({ value, label: actionLabel(value), group })));
  return !applied || AUDIT_ACTIONS.includes(applied) ? listed : [...listed, { value: applied, label: actionLabel(applied) }];
}
