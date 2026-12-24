import { unstable_rethrow } from "next/navigation";
import { api } from "@/lib/api-server";
import { ApiError } from "@/lib/api";
import { guard401 } from "@/lib/session";
import type { ApiList, ApiSuccess, CourseModule, Enrollment, Subject } from "@/lib/types";

/** The class payload carries only the subject's id. The page works without the name. */
export async function loadSubjectName(subjectId: string, cookie: string): Promise<string | undefined> {
  try {
    return (await guard401(api.get<ApiSuccess<Subject>>(`/subjects/${subjectId}`, { cookie }))).data.name;
  } catch (error) {
    unstable_rethrow(error);
    return undefined;
  }
}

export async function loadModules(classId: string, cookie: string): Promise<{ modules: CourseModule[]; gated: boolean }> {
  try {
    const res = await guard401(api.get<ApiList<CourseModule>>(`/classes/${classId}/modules`, { cookie }));
    return { modules: res.data, gated: false };
  } catch (e) {
    unstable_rethrow(e);
    return { modules: [], gated: e instanceof ApiError && (e.code === "NOT_ENROLLED" || e.status === 403) };
  }
}

/** A student's own active enrolment in the class. */
export async function loadEnrollment(classId: string, cookie: string): Promise<{ id: string; classType: "ONLINE" | "PHYSICAL" } | null> {
  try {
    const mine = (await guard401(api.get<ApiList<Enrollment>>(`/enrollments/my?courseId=${classId}&isActive=true`, { cookie }))).data;
    return mine[0] ? { id: mine[0].id, classType: mine[0].classType } : null;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}
