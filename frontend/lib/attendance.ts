import type { AttendanceRecord, AttendanceSource } from "./types";

/** Human label for an attendance source (badge text). */
export function attendanceSourceLabel(source: AttendanceSource): string {
  switch (source) {
    case "QR":
      return "QR scan";
    case "BARCODE":
      return "Barcode";
    case "ZOOM_WEBHOOK":
      return "Online";
    case "MANUAL":
      return "Manual";
    case "VIDEO":
      return "Recording";
    default:
      return source;
  }
}

/** The list endpoints answer oldest first; anything that shows only part of a list needs the latest. */
export function newestCheckInsFirst(records: AttendanceRecord[]): AttendanceRecord[] {
  return [...records].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}
