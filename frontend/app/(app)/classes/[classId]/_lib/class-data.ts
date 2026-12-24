import { notFound, unstable_rethrow } from "next/navigation";
import { api } from "@/lib/api-server";
import { ApiError } from "@/lib/api";
import { guard401 } from "@/lib/session";
import type { ApiList, ApiSuccess, ClassSession, Course, RosterList, VideoRecording } from "@/lib/types";

/** A list the API gave, refused (`gated`) or could not give (`failed`): the three look different on screen. */
export interface Listed<T> {
  data: T[];
  count: number;
  gated: boolean;
  failed: boolean;
}

/** Another teacher's class answers 403: to them it is not there, rather than a page that keeps failing to load. */
export async function loadCourse(classId: string, cookie: string): Promise<Course> {
  try {
    return (await guard401(api.get<ApiSuccess<Course>>(`/classes/${classId}`, { cookie }))).data;
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
}

async function loadList<T>(path: string, cookie: string): Promise<Listed<T>> {
  try {
    const res = await guard401(api.get<ApiList<T>>(path, { cookie }));
    return { data: res.data, count: res.count ?? res.data.length, gated: false, failed: false };
  } catch (e) {
    unstable_rethrow(e);
    const gated = e instanceof ApiError && (e.status === 403 || e.code === "NOT_ENROLLED");
    return { data: [], count: 0, gated, failed: !gated };
  }
}

export const loadSessions = (classId: string, cookie: string) => loadList<ClassSession>(`/classes/${classId}/sessions`, cookie);

export const loadRecordings = (classId: string, cookie: string, page: number, limit: number) =>
  loadList<VideoRecording>(`/videos/class/${classId}?page=${page}&limit=${limit}`, cookie);

/** `roster` is null without `failed` when the class is another teacher's: show nothing about its students. */
export async function loadRoster(classId: string, cookie: string, page: number, search: string): Promise<{ roster: RosterList | null; failed: boolean }> {
  try {
    const query = new URLSearchParams({ page: String(page) });
    if (search) query.set("search", search);
    return { roster: await guard401(api.get<RosterList>(`/classes/${classId}/roster?${query}`, { cookie })), failed: false };
  } catch (e) {
    unstable_rethrow(e);
    return { roster: null, failed: !(e instanceof ApiError && e.status === 403) };
  }
}
