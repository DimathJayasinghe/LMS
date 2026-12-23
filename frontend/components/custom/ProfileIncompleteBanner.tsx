import Link from "next/link";
import type { User } from "@/lib/types";

/**
 * Shown above every screen to a student whose profile is incomplete. The API is the control (it answers PROFILE_INCOMPLETE for
 * enrolling, live classes, recordings and exams), so nothing here blocks navigation: a student can still open Payments, the
 * profile or the exam list, and is told what to do.
 */
export function ProfileIncompleteBanner({ user }: { user: User }) {
  if (user.role !== "STUDENT" || user.setupCompleted !== false) return null;
  return (
    <div role="status" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 lg:px-8">
      Your profile is incomplete, so enrolling, live classes, recordings and exams are closed until we can reach you or your guardian. Payments still work.{" "}
      <Link href="/auth/account-setup" className="font-medium underline underline-offset-2">Complete your profile</Link>
    </div>
  );
}
