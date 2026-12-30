import { unstable_rethrow } from "next/navigation";
import { api } from "@/lib/api-server";
import { guard401 } from "@/lib/session";
import type { ApiList, Enrollment, Payment } from "@/lib/types";

/** A student the collect screen opens with, as the scan result named them. */
export interface Preselected {
  student: { id: string; name: string; indexNumber: number };
  enrollments: Enrollment[];
  /** Empty when the clerk still has to choose the class. */
  enrollmentId: string;
  history: Payment[];
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The address comes from outside, so only a single well-formed id is sent on to the API. */
const idOf = (value: string | string[] | undefined): string | null =>
  typeof value === "string" && ID.test(value) ? value : null;

/**
 * The student and class named in the address, or null to start with a search. The class is chosen only when
 * its payments can be read, because without them every month would look unpaid.
 */
export async function loadPreselected(
  params: { student?: string | string[]; course?: string | string[] },
  cookie: string,
): Promise<Preselected | null> {
  const studentId = idOf(params.student);
  if (!studentId) return null;
  const read = <T,>(path: string): Promise<ApiList<T> | null> =>
    guard401(api.get<ApiList<T>>(path, { cookie })).catch((error) => { unstable_rethrow(error); return null; });

  const enrollments = await read<Enrollment & { user: Preselected["student"] }>(
    `/enrollments?userId=${studentId}&isActive=true&limit=50`,
  );
  const student = enrollments?.data[0]?.user;
  if (!student) return null;

  const match = enrollments.data.find((enrollment) => enrollment.courseId === idOf(params.course));
  const history = match ? await read<Payment>(`/payments?enrollmentId=${match.id}&limit=12`) : null;
  return {
    student,
    enrollments: enrollments.data,
    enrollmentId: match && history ? match.id : "",
    history: history?.data ?? [],
  };
}
