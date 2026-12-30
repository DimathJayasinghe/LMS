"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { AcademicStaff, ApiSuccess, Course, Role, Subject } from "@/lib/types";
import { CourseAssets } from "./CourseAssets";
import { Picker } from "@/components/custom/Picker";
import { notify, notifyFailure } from "@/lib/notices";

const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

interface Props {
  viewerRole: Role;
  subjects: Subject[];
  teachers: AcademicStaff[];
  allowedTeacherIdsBySubject: Record<string, string[]>;
  course?: Course;
}

export function CourseForm({
  viewerRole,
  subjects,
  teachers,
  allowedTeacherIdsBySubject,
  course,
}: Props) {
  const router = useRouter();
  const isEditing = Boolean(course);
  const isSuperAdmin = viewerRole === "SUPER_ADMIN";
  const [name, setName] = useState(course?.name ?? "");
  const [year, setYear] = useState(String(course?.year ?? new Date().getFullYear()));
  const [monthlyFee, setMonthlyFee] = useState(course?.monthlyFee ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [subjectId, setSubjectId] = useState(course?.subjectId ?? subjects[0]?.id ?? "");
  const [teacherId, setTeacherId] = useState(course?.teacherId ?? "");
  const [isActive, setIsActive] = useState(course?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [studentsBlock, setStudentsBlock] = useState(false);

  const allowedTeachers = useMemo(() => {
    const allowed = new Set(allowedTeacherIdsBySubject[subjectId] ?? []);
    return teachers.filter((teacher) => allowed.has(teacher.id));
  }, [allowedTeacherIdsBySubject, subjectId, teachers]);

  const selectSubject = (value: string): void => {
    setSubjectId(value);
    if (isSuperAdmin && !(allowedTeacherIdsBySubject[value] ?? []).includes(teacherId)) {
      setTeacherId("");
    }
  };

  const submit = async (): Promise<void> => {
    if (name.trim().length < 2) return setError("Class name must be at least 2 characters.");
    if (!subjectId) return setError("Choose a subject.");
    if (!(Number(year) > 0)) return setError("Enter a valid year.");
    if (!(Number(monthlyFee) > 0)) return setError("Monthly fee must be greater than zero.");
    if (isSuperAdmin && !teacherId) {
      return setError("Assign a teacher who is approved for this subject first.");
    }

    const body: Record<string, unknown> = {
      name: name.trim(),
      year: Number(year),
      monthlyFee: Number(monthlyFee),
      description: description.trim() || undefined,
      isActive,
    };
    if (!isEditing || isSuperAdmin) body.subjectId = subjectId;
    if (isSuperAdmin) body.teacherId = teacherId;

    setSaving(true);
    setError(null);
    setStudentsBlock(false);
    try {
      const result = isEditing
        ? await api.patch<ApiSuccess<Course>>(`/classes/${course!.id}`, body, {
            headers: { "Idempotency-Key": crypto.randomUUID() },
          })
        : await api.post<ApiSuccess<Course>>("/classes", body, {
            headers: { "Idempotency-Key": crypto.randomUUID() },
          });
      router.push(`/classes/${result.data.id}`);
      router.refresh();
      if (course?.isActive && !isActive) {
        notify("Class archived.", { label: "Undo", run: () => void restore(course.id) });
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save the class. Try again.");
      setStudentsBlock(e instanceof ApiError && e.code === "COURSE_HAS_ACTIVE_ENROLLMENTS");
      setSaving(false);
    }
  };

  const restore = async (id: string): Promise<void> => {
    try {
      await api.patch(`/classes/${id}`, { isActive: true }, { headers: { "Idempotency-Key": crypto.randomUUID() } });
      router.refresh();
      notify("Class restored.");
    } catch (e) {
      notifyFailure(e instanceof ApiError ? e.message : "Could not restore the class. Open Edit class to try again.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="course-name" className="text-sm font-medium">Class name</label>
          <input id="course-name" value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="course-subject" className="text-sm font-medium">Subject</label>
          <Picker id="course-subject" label="Subject" value={subjectId} onValueChange={selectSubject} disabled={isEditing && !isSuperAdmin}
            placeholder={subjects.length === 0 ? "No assigned subjects" : "Choose a subject"}
            options={subjects.map((subject) => ({ value: subject.id, label: subject.name }))} className={field} />
        </div>
      </div>

      {isSuperAdmin && (
        <div className="space-y-1.5">
          <label htmlFor="course-teacher" className="text-sm font-medium">Assigned teacher</label>
          <Picker id="course-teacher" label="Assigned teacher" value={teacherId} onValueChange={setTeacherId}
            placeholder="Choose an assigned teacher…" options={allowedTeachers.map((teacher) => ({ value: teacher.id, label: teacher.name }))} className={field} />
          {subjectId && allowedTeachers.length === 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              No teachers are assigned to this subject. Manage its teacher assignments first.
            </p>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="course-year" className="text-sm font-medium">Academic year</label>
          <input id="course-year" type="number" min={2000} value={year} onChange={(e) => setYear(e.target.value)} className={field} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="course-fee" className="text-sm font-medium">Monthly fee (LKR)</label>
          <input id="course-fee" type="number" min={1} step="0.01" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} className={field} />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="course-description" className="text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional)</span></label>
        <textarea id="course-description" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className={`${field} resize-y`} />
      </div>

      {course ? (
        <CourseAssets initialCourse={course} />
      ) : (
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          Create the class first, then open Edit to upload its banner and backdrop securely.
        </p>
      )}

      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm text-foreground pointer-coarse:min-h-11">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} aria-describedby="course-active-help" className="size-4" />
          Class is active and visible
        </label>
        <p id="course-active-help" className="text-xs text-muted-foreground">
          Turn off to archive: students no longer see it, no sessions are created and no fees are taken. Its students must first be removed from the student list (owner or front desk). Nothing is deleted.
        </p>
      </div>

      {error && <p className="flex items-center gap-2 text-sm text-destructive" role="alert"><AlertCircle className="size-4" aria-hidden />{error}</p>}
      {error && studentsBlock && course && (
        <Link href={`/classes/${course.id}/students`} className="inline-flex text-sm font-medium underline underline-offset-4 pointer-coarse:min-h-11 pointer-coarse:items-center">Open student list</Link>
      )}

      <Button onClick={submit} disabled={saving || subjects.length === 0} size="lg">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        {isEditing ? "Save class" : "Create class"}
      </Button>
    </div>
  );
}
