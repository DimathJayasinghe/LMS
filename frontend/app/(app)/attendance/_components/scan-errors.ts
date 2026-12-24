import { ApiError } from "@/lib/api";
import type { ScanWindowDetails } from "@/lib/types";

const timeFmt = new Intl.DateTimeFormat("en-LK", { timeStyle: "short", timeZone: "Asia/Colombo" });

const asWindow = (details: unknown): ScanWindowDetails | null =>
  details && typeof details === "object" && "opensAt" in details && "closesAt" in details ? (details as ScanWindowDetails) : null;

/** What the clerk reads when a scan is refused. Codes come from the scan endpoint; anything else falls back to the server text. */
export function scanErrorMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return "Something went wrong. Try again.";
  switch (e.code) {
    case "BARCODE_NOT_FOUND":
      return "No student found for this code.";
    case "CARD_REPORTED_LOST":
      return "Card reported lost, ask for ID.";
    case "LEGACY_CODE_NOT_ACCEPTED":
      return "This older card is no longer accepted. Ask for ID and issue a new card.";
    case "AMBIGUOUS_CODE":
      return "This code matches more than one student. Search by name or index number instead.";
    case "STUDENT_DEACTIVATED":
      return "That student account is deactivated.";
    case "INVALID_ROLE_FOR_ATTENDANCE":
      return "That code doesn't belong to a student.";
    case "INSTITUTE_NOT_FOUND":
      return "That institute is unavailable. Choose another location.";
    case "SESSION_INSTITUTE_MISMATCH":
      return "This session is scheduled at a different institute.";
    case "SCAN_BLOCKED_NOT_ENROLLED":
      return "Not enrolled in this class, so nothing was recorded. Enrol them first.";
    case "SCAN_BLOCKED_UNPAID":
      return "This month's fee is not covered, so nothing was recorded. Collect payment first.";
    case "NO_OPEN_SESSION_HERE":
      return "Not enrolled in any class open here right now, so nothing was recorded. Enrol them, or choose the class by hand.";
    case "SESSION_REQUIRED":
      return "Automatic class matching is switched off. Choose the class and session.";
    case "SCAN_OVERRIDE_FORBIDDEN":
      return "Only the owner can scan outside the scan window.";
    case "SCAN_WINDOW_CLOSED": {
      const window = asWindow(e.details);
      const range = window ? ` It is open from ${timeFmt.format(new Date(window.opensAt))} to ${timeFmt.format(new Date(window.closesAt))}.` : "";
      return `Outside the scan window for this class, so nothing was recorded.${range} Ask the owner, or mark the student by hand.`;
    }
    default:
      return e.message;
  }
}
