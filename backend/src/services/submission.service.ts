import { ExamType, NotificationType, Prisma, Role, SubmissionSource, SubmissionStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { AppError } from '@/utils/app-error';
import type { AuthenticatedUser } from '@/types/auth.types';
import { ANSWER_PDF_KEY_PREFIX, ANSWER_PDF_URL_TTL_SECONDS } from '@/utils/constants';
import { createR2PresignedGetUrl, createR2PresignedPutUrl, r2HeadObject } from '@/utils/r2';
import { mcqPayloadSchema } from '@/schemas/exam.schema';
import { assertCourseAccess } from '@/services/class.service';
import { assertMarkerAssignedToExam, assertMarkerAssignedToExamAudience, assertStudentContentAccess, assertStudentExamStartAccess } from '@/services/access.service';
import type {
  StartSubmissionInput,
  SubmitMarksInput,
  ListSubmissionsQuery,
  McqAnswersInput,
  CompleteSubmissionInput,
  CorrectPublishedResultInput,
} from '@/schemas/submission.schema';
import { organizationClockForUser } from '@/services/organization-clock.service';
import { createSettingsReader } from '@/services/settings.service';
import { assertOnlineSittingAudience, resolveStudentExamAudience } from '@/services/exam-audience-access.service';
import * as StreamService from '@/services/stream.service';
import * as NotificationService from '@/services/notification.service';

// ─── Types ────────────────────────────────────────────────

type McqPayload = Prisma.JsonObject & {
  questions: Array<{
    id: string;
    text: string;
    order: number;
    marks: number;
    options: Array<{ id: string; text: string; isCorrect: boolean }>;
  }>;
};

interface SubmissionListItem {
  id: string;
  status: SubmissionStatus;
  source: SubmissionSource;
  gradedById: string | null;
  answerPdfUrl: string | null;
  answers: Prisma.JsonValue | null;
  writtenAnswers: Prisma.JsonValue | null;
  marks: number | null;
  feedback: string | null;
  submittedAt: Date;
  gradedAt: Date | null;
  user: { id: string; name: string; indexNumber: number };
}

interface SubmissionResult {
  id: string;
  status: SubmissionStatus;
  source: SubmissionSource;
  gradedById: string | null;
  answerPdfUrl: string | null;
  answers: Prisma.JsonValue | null;
  writtenAnswers: Prisma.JsonValue | null;
  marks: number | null;
  feedback: string | null;
  examId: string;
  userId: string;
  submittedAt: Date;
  gradedAt: Date | null;
  updatedAt: Date;
}

/** A student's own submission, joined with the parent exam. Marks/feedback are
 *  only populated once the exam's results are published. */
interface MySubmissionItem {
  id: string;
  status: SubmissionStatus;
  answers: Prisma.JsonValue | null;
  writtenAnswers: Prisma.JsonValue | null;
  answerPdfUrl: string | null;
  marks: number | null;
  feedback: string | null;
  published: boolean;
  examId: string;
  exam: { id: string; title: string; type: ExamType; totalMarks: number; isPublished: boolean };
  submittedAt: Date;
  gradedAt: Date | null;
}

interface StartSubmissionResult {
  submission: SubmissionResult;
  uploadUrl?: string;
  uploadKey?: string;
  uploadExpiresAt?: Date;
}

interface PublishResult {
  examId: string;
  examTitle: string;
  publishedAt: Date;
  totalSubmissions: number;
  gradedSubmissions: number;
}

// ─── Select shapes ────────────────────────────────────────

const submissionDetailSelect = {
  id: true,
  status: true,
  source: true,
  gradedById: true,
  answerPdfUrl: true,
  answers: true,
  writtenAnswers: true,
  marks: true,
  feedback: true,
  examId: true,
  userId: true,
  submittedAt: true,
  gradedAt: true,
  updatedAt: true,
} satisfies Prisma.SubmissionSelect;

const submissionListSelect = {
  id: true,
  status: true,
  source: true,
  gradedById: true,
  answerPdfUrl: true,
  answers: true,
  writtenAnswers: true,
  marks: true,
  feedback: true,
  submittedAt: true,
  gradedAt: true,
  user: { select: { id: true, name: true, indexNumber: true } },
} satisfies Prisma.SubmissionSelect;

// ─── MCQ Auto-grading ─────────────────────────────────────

const arraysEqual = (a: string[], b: string[]): boolean => {
  if (a.length !== b.length) return false;
  return a.every((val, idx) => val === b[idx]);
};

const gradeSubmission = (
  mcqPayload: McqPayload,
  answers: McqAnswersInput,
): number => {
  let totalScore = 0;

  for (const question of mcqPayload.questions) {
    const correctIds = question.options
      .filter((o) => o.isCorrect)
      .map((o) => o.id)
      .sort();

    const selected = (answers[question.id] ?? []).slice().sort();

    // Full marks only if the selected set matches the correct set exactly
    if (arraysEqual(correctIds, selected)) {
      totalScore += question.marks;
    }
  }

  return totalScore;
};

// ─── Helpers ──────────────────────────────────────────────

const ensureExamActive = async (examId: string): Promise<Prisma.ExamGetPayload<{
  select: {
    id: true; title: true; type: true; startTime: true; endTime: true;
    totalMarks: true; isPublished: true; deletedAt: true; mcqPayload: true;
    allowTypedAnswers: true; allowPdfUpload: true; courseId: true; paperRevisionId: true;
  };
}>> => {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      id: true, title: true, type: true, startTime: true, endTime: true,
      totalMarks: true, isPublished: true, deletedAt: true, mcqPayload: true,
      allowTypedAnswers: true, allowPdfUpload: true, courseId: true, paperRevisionId: true,
    },
  });

  if (!exam || exam.deletedAt) {
    throw new AppError('EXAM_NOT_FOUND', 404, 'Exam not found.');
  }

  return exam;
};

/** A PDF attempt whose file never landed: the student may start again on the same row instead of being locked out. */
const isUnfinishedUpload = (row: { status: SubmissionStatus; answerPdfUrl: string | null }): boolean =>
  row.status === SubmissionStatus.UPLOADING && row.answerPdfUrl === null;

// ─── Start Submission ─────────────────────────────────────
// Students call this to begin their submission. Depending on exam type:
// - MCQ: answers are submitted inline and auto-graded immediately
// - WRITTEN: a presigned R2 upload URL is returned for the answer PDF
// - HYBRID: MCQ answers inline + upload URL for the written portion

export const startSubmission = async (
  userId: string,
  input: StartSubmissionInput,
): Promise<StartSubmissionResult> => {
  const exam = await ensureExamActive(input.examId);
  await assertStudentExamStartAccess({ userId, role: Role.STUDENT }, input.examId, input.audienceId);

  if (exam.type === ExamType.INCLASS) {
    throw new AppError('INCLASS_SUBMISSION_NOT_ALLOWED', 400, 'This paper is submitted in class. Staff record its result.');
  }
  if (exam.isPublished) {
    throw new AppError('RESULTS_ALREADY_PUBLISHED', 409, 'Submissions are closed for this published exam.');
  }

  // Server-authoritative time — never trust the client's clock
  const now = new Date();

  if (now < exam.startTime) {
    throw new AppError('EXAM_NOT_STARTED', 400, 'This exam has not started yet.');
  }

  if (now > exam.endTime) {
    throw new AppError('EXAM_ENDED', 400, 'This exam has ended. Submissions are no longer accepted.');
  }

  // Check for existing submission — one per student per exam
  const existing = await prisma.submission.findUnique({
    where: { userId_examId: { userId, examId: input.examId } },
    select: submissionDetailSelect,
  });

  if (existing && !isUnfinishedUpload(existing)) {
    throw new AppError('ALREADY_SUBMITTED', 409, 'You have already submitted for this exam.');
  }

  // Validate input based on exam type + enabled answer channels.
  const requiresMcq = exam.type === ExamType.MCQ || exam.type === ExamType.HYBRID;
  const requiresWritten = exam.type === ExamType.WRITTEN || exam.type === ExamType.HYBRID;

  const hasTyped =
    input.writtenAnswers !== undefined && Object.keys(input.writtenAnswers).length > 0;
  const usingPdf = requiresWritten && !!input.fileName;

  const hasFileMetadata = input.fileName !== undefined || input.contentType !== undefined || input.fileSizeBytes !== undefined;
  if (hasFileMetadata && (!input.fileName || !input.contentType || !input.fileSizeBytes)) {
    throw new AppError('FILE_METADATA_REQUIRED', 400, 'Choose a PDF with its file name, type, and size before submitting.');
  }
  if (hasTyped && usingPdf) {
    throw new AppError('MULTIPLE_WRITTEN_CHANNELS', 400, 'Submit typed answers or an answer PDF, not both.');
  }

  if (requiresMcq && !input.answers) {
    throw new AppError('MCQ_ANSWERS_REQUIRED', 400, 'MCQ answers are required for this exam type.');
  }

  // Typed answers are only valid for WRITTEN/HYBRID when the channel is enabled.
  if (hasTyped) {
    if (!requiresWritten) {
      throw new AppError('TYPED_NOT_ALLOWED', 400, 'Typed answers are not accepted for this exam type.');
    }
    if (!exam.allowTypedAnswers) {
      throw new AppError('TYPED_NOT_ALLOWED', 400, 'Typed answers are disabled for this exam.');
    }
  }

  // PDF uploads are only valid for WRITTEN/HYBRID when the channel is enabled.
  if (input.fileName) {
    if (!requiresWritten) {
      throw new AppError('PDF_NOT_ALLOWED', 400, 'PDF uploads are not accepted for this exam type.');
    }
    if (!exam.allowPdfUpload) {
      throw new AppError('PDF_NOT_ALLOWED', 400, 'PDF uploads are disabled for this exam.');
    }
  }

  // WRITTEN/HYBRID needs the written portion via exactly one channel (typed OR PDF).
  if (requiresWritten && !hasTyped && !usingPdf) {
    throw new AppError(
      'WRITTEN_ANSWER_REQUIRED',
      400,
      'Provide your written answers online or upload an answer PDF.',
    );
  }

  // Validate MCQ answers against the exam's question set
  let mcqMarks: number | null = null;
  if (requiresMcq && input.answers) {
    const parsed = mcqPayloadSchema.safeParse(exam.mcqPayload);
    if (!parsed.success) {
      throw new AppError('EXAM_MCQ_CORRUPT', 500, 'The exam MCQ data is corrupt. Please contact admin.');
    }

    const payload = parsed.data as McqPayload;
    validateAnswersAgainstPayload(payload, input.answers);
    mcqMarks = gradeSubmission(payload, input.answers);
  }

  // Auto-complete when there's nothing to upload: MCQ-only (auto-graded) or a
  // typed-only written submission. A PDF submission stays UPLOADING until the
  // browser finalizes it via PATCH /:id/complete.
  const isMcqOnly = exam.type === ExamType.MCQ;
  const status = usingPdf ? SubmissionStatus.UPLOADING : SubmissionStatus.COMPLETED;

  const submission = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.examId}, 0))`);
    const locked = await tx.exam.findUnique({ where: { id: input.examId }, select: { id: true, courseId: true, paperRevisionId: true, startTime: true, endTime: true, isPublished: true, deletedAt: true } });
    if (!locked || locked.deletedAt) throw new AppError('EXAM_NOT_FOUND', 404, 'Exam not found.');
    if (locked.isPublished) throw new AppError('RESULTS_ALREADY_PUBLISHED', 409, 'Submissions are closed for this published exam.');
    const lockedNow = new Date();
    if (lockedNow < locked.startTime) throw new AppError('EXAM_NOT_STARTED', 400, 'This exam has not started yet.');
    if (lockedNow > locked.endTime) throw new AppError('EXAM_ENDED', 400, 'This exam has ended. Submissions are no longer accepted.');
    const enrolled = await tx.enrollment.findFirst({ where: { userId, courseId: locked.courseId, isActive: true, course: { isActive: true } }, select: { id: true } });
    if (!enrolled) throw new AppError('NOT_ENROLLED', 403, 'You are not enrolled in this course.');
    if (locked.paperRevisionId) {
      assertOnlineSittingAudience(await resolveStudentExamAudience(tx, input.examId, userId), input.audienceId);
    }
    const duplicate = await tx.submission.findUnique({ where: { userId_examId: { userId, examId: input.examId } }, select: { id: true, status: true, answerPdfUrl: true } });
    if (duplicate && !isUnfinishedUpload(duplicate)) throw new AppError('ALREADY_SUBMITTED', 409, 'You have already submitted for this exam.');
    const data = { status, answers: input.answers ? (input.answers as unknown as Prisma.InputJsonObject) : Prisma.JsonNull, writtenAnswers: hasTyped ? (input.writtenAnswers as unknown as Prisma.InputJsonObject) : Prisma.JsonNull, marks: isMcqOnly ? mcqMarks : null, gradedAt: isMcqOnly ? new Date() : null };
    return duplicate
      ? tx.submission.update({ where: { id: duplicate.id }, data, select: submissionDetailSelect })
      : tx.submission.create({ data: { userId, examId: input.examId, ...data }, select: submissionDetailSelect });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  // Automatic grading is stored immediately but released only by the teacher.
  const result: StartSubmissionResult = {
    submission: { ...submission, marks: null, feedback: null, gradedAt: null },
  };

  // Generate presigned upload URL for the answer PDF (PDF channel only).
  if (usingPdf && input.fileName && input.contentType) {
    const uploadKey = `${ANSWER_PDF_KEY_PREFIX}/${exam.id}/${userId}/${input.fileName}`;

    const uploadUrl = await createR2PresignedPutUrl(
      uploadKey,
      input.contentType,
      ANSWER_PDF_URL_TTL_SECONDS,
    );

    // Presign only — do NOT persist `answerPdfUrl` yet. The browser PUT can fail
    // (connection / R2 CORS); eagerly storing the key marked an answer submitted
    // that never landed. `confirmAnswerPdf` writes it once the object is verified.
    result.uploadUrl = uploadUrl;
    result.uploadKey = uploadKey;
    result.uploadExpiresAt = new Date(Date.now() + ANSWER_PDF_URL_TTL_SECONDS * 1000);
  }

  return result;
};

// ─── Complete Upload ──────────────────────────────────────
// Called after the student's browser finishes uploading the PDF to R2.
// Updates submission status from UPLOADING → COMPLETED.

export const completeSubmission = async (
  submissionId: string,
  userId: string,
  input: CompleteSubmissionInput = {},
): Promise<SubmissionResult> => {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      ...submissionDetailSelect,
      examId: true,
      exam: { select: { endTime: true, isPublished: true, courseId: true, deletedAt: true } },
    },
  });

  if (!submission) {
    throw new AppError('SUBMISSION_NOT_FOUND', 404, 'Submission not found.');
  }

  if (submission.userId !== userId) {
    throw new AppError('FORBIDDEN', 403, 'You can only complete your own submission.');
  }

  if (submission.status === SubmissionStatus.COMPLETED) {
    // A replay must enforce the same publication gate as GET /mine.
    const { exam, ...ownSubmission } = submission;
    return exam.isPublished
      ? ownSubmission
      : { ...ownSubmission, marks: null, feedback: null, gradedAt: null };
  }

  if (submission.exam.deletedAt) {
    throw new AppError('EXAM_NOT_FOUND', 404, 'Exam not found.');
  }
  await assertStudentContentAccess({ userId, role: Role.STUDENT }, submission.exam.courseId);
  if (submission.exam.isPublished) {
    throw new AppError('RESULTS_ALREADY_PUBLISHED', 409, 'Submissions are closed for this published exam.');
  }

  // Verify server time hasn't passed exam end + the owner's upload grace (exams.uploadGraceSeconds)
  const now = new Date();
  const { organizationId } = await organizationClockForUser(userId);
  const graceMs = (await createSettingsReader(organizationId)('exams.uploadGraceSeconds')) * 1000;
  if (now > new Date(submission.exam.endTime.getTime() + graceMs)) {
    throw new AppError(
      'EXAM_ENDED',
      400,
      'The exam window has closed. Your upload cannot be finalized.',
    );
  }

  // For the PDF answer channel, verify the file actually reached R2 (HeadObject)
  // before persisting `answerPdfUrl` — the presign no longer eagerly writes it, so
  // a failed/blocked browser PUT never leaves a "submitted" answer that isn't there.
  if (!input.key) {
    throw new AppError('UPLOAD_KEY_REQUIRED', 400, 'Upload your answer PDF and provide its upload key before completing.');
  }
  let answerPdfUrl: string | undefined;
  if (input.key) {
    const expectedPrefix = `${ANSWER_PDF_KEY_PREFIX}/${submission.examId}/${userId}/`;
    if (!input.key.startsWith(expectedPrefix)) {
      throw new AppError('FORBIDDEN_KEY', 403, 'That upload key does not belong to this submission.');
    }
    const { exists } = await r2HeadObject(input.key);
    if (!exists) {
      throw new AppError(
        'UPLOAD_NOT_FOUND',
        409,
        "We couldn't find the uploaded answer PDF. Please try uploading it again.",
      );
    }
    answerPdfUrl = input.key;
  }

  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: {
      status: SubmissionStatus.COMPLETED,
      ...(answerPdfUrl ? { answerPdfUrl } : {}),
    },
    select: submissionDetailSelect,
  });

  return { ...updated, marks: null, feedback: null, gradedAt: null };
};

// ─── List Submissions ─────────────────────────────────────
// SUPER_ADMIN sees all submissions; TEACHER is scoped to their own courses' exams; MARKER sees only exams they're assigned to.

export const listSubmissions = async (
  examId: string,
  query: ListSubmissionsQuery,
  actor: AuthenticatedUser,
): Promise<SubmissionListItem[]> => {
  const exam = await ensureExamActive(examId);

  // Markers can only view submissions for exams they're assigned to
  if (actor.role === Role.MARKER) {
    await assertMarkerAssignedToExam(actor.userId, examId);
  }

  // Teachers can only view submissions for their own courses' exams
  if (actor.role === Role.TEACHER) {
    await assertCourseAccess(exam.courseId, actor);
  }

  const statusFilter: Prisma.SubmissionWhereInput =
    query.status === 'UPLOADING'
      ? { status: SubmissionStatus.UPLOADING }
      : query.status === 'COMPLETED'
        ? { status: SubmissionStatus.COMPLETED }
        : {};

  const gradedFilter: Prisma.SubmissionWhereInput =
    query.graded === 'graded'
      ? { marks: { not: null } }
      : query.graded === 'ungraded'
        ? { marks: null }
        : {};

  // A scoped marker list is never merely exam-scoped: bind every returned
  // student to an audience grant resolved at confirmation. Legacy exams retain
  // their old explicit whole-exam MarkerAssignment semantics.
  const markerAudienceFilter: Prisma.SubmissionWhereInput =
    actor.role === Role.MARKER && exam.paperRevisionId
      ? {
          user: {
            examParticipants: {
              some: {
                examId,
                audience: {
                  markerAssignmentAudiences: {
                    some: { examId, assignment: { markerId: actor.userId } },
                  },
                },
              },
            },
          },
        }
      : {};

  const submissions = await prisma.submission.findMany({
    where: {
      examId,
      ...statusFilter,
      ...gradedFilter,
      ...markerAudienceFilter,
    },
    select: submissionListSelect,
    orderBy: { submittedAt: 'asc' },
  });

  // Generate presigned download URLs for answer PDFs
  const results: SubmissionListItem[] = [];
  for (const sub of submissions) {
    let answerPdfUrl: string | null = null;
    if (sub.answerPdfUrl) {
      answerPdfUrl = await createR2PresignedGetUrl(sub.answerPdfUrl, ANSWER_PDF_URL_TTL_SECONDS);
    }

    results.push({
      ...sub,
      answerPdfUrl,
    });
  }

  return results;
};

// ─── List My Submissions (Student) ────────────────────────
// A student reads their own submissions. Marks + feedback stay hidden until the
// exam's results are published (exam.isPublished) — the gate that "results when
// published" depends on. Also surfaces an "already submitted" signal per exam.

export const listMySubmissions = async (
  userId: string,
  examId?: string,
): Promise<MySubmissionItem[]> => {
  const submissions = await prisma.submission.findMany({
    // Results of an archived class are gone with the class; they return when it is restored.
    where: { userId, ...(examId ? { examId } : {}), exam: { course: { isActive: true } } },
    select: {
      ...submissionDetailSelect,
      exam: { select: { id: true, title: true, type: true, totalMarks: true, isPublished: true } },
    },
    orderBy: { submittedAt: 'desc' },
  });

  const results: MySubmissionItem[] = [];
  for (const sub of submissions) {
    const published = sub.exam.isPublished;

    // Let a student review their own uploaded PDF (short-lived, own file).
    let answerPdfUrl: string | null = null;
    if (sub.answerPdfUrl) {
      answerPdfUrl = await createR2PresignedGetUrl(sub.answerPdfUrl, ANSWER_PDF_URL_TTL_SECONDS);
    }

    results.push({
      id: sub.id,
      status: sub.status,
      answers: sub.answers,
      writtenAnswers: sub.writtenAnswers,
      answerPdfUrl,
      // Marks/feedback are only visible once results are published.
      marks: published ? sub.marks : null,
      feedback: published ? sub.feedback : null,
      published,
      examId: sub.examId,
      exam: sub.exam,
      submittedAt: sub.submittedAt,
      gradedAt: published ? sub.gradedAt : null,
    });
  }

  return results;
};

// ─── Submit Marks ──────────────────────────────────────────
// Idempotency is handled at the route level.

const getSubmissionForGrading = async (submissionId: string) => {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      ...submissionDetailSelect,
      exam: { select: { id: true, totalMarks: true, type: true, isPublished: true, paperRevisionId: true, courseId: true } },
      gradedBy: { select: { role: true } },
      user: { select: { examParticipants: { select: { examId: true, audienceId: true } } } },
    },
  });

  if (!submission) {
    throw new AppError('SUBMISSION_NOT_FOUND', 404, 'Submission not found.');
  }

  return submission;
};

export const assertMarkerMayGradeSubmission = async (submissionId: string, markerId: string) => {
  const submission = await getSubmissionForGrading(submissionId);
  if (submission.exam.paperRevisionId) {
    const audienceId = submission.user.examParticipants.find((participant) => participant.examId === submission.exam.id)?.audienceId;
    if (!audienceId) throw new AppError('EXAM_PARTICIPANT_NOT_FOUND', 403, 'This scoped submission has no eligible exam audience.');
    await assertMarkerAssignedToExamAudience(markerId, submission.exam.id, audienceId);
  } else {
    await assertMarkerAssignedToExam(markerId, submission.exam.id);
  }
  return submission;
};

export const assertMayGradeSubmission = async (submissionId: string, actor: AuthenticatedUser) => {
  if (actor.role === Role.MARKER) return assertMarkerMayGradeSubmission(submissionId, actor.userId);
  const submission = await getSubmissionForGrading(submissionId);
  if (actor.role === Role.TEACHER) {
    await assertCourseAccess(submission.exam.courseId, actor);
  } else if (actor.role !== Role.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'You cannot grade this submission.');
  }
  return submission;
};

export const submitMarks = async (
  submissionId: string,
  input: SubmitMarksInput,
  actor: AuthenticatedUser,
): Promise<SubmissionResult> => {
  const submission = await assertMayGradeSubmission(submissionId, actor);

  if (submission.exam.isPublished) {
    throw new AppError(
      'RESULTS_ALREADY_PUBLISHED',
      409,
      'Markers cannot change marks after results are published. Ask the course teacher to record a correction.',
    );
  }

  if (submission.status !== SubmissionStatus.COMPLETED) {
    throw new AppError(
      'SUBMISSION_INCOMPLETE',
      400,
      'Cannot grade a submission that is still uploading.',
    );
  }

  // Validate marks against exam total
  if (input.marks > submission.exam.totalMarks) {
    throw new AppError(
      'MARKS_EXCEED_TOTAL',
      400,
      `Marks cannot exceed the exam total of ${submission.exam.totalMarks}.`,
    );
  }

  if (actor.role === Role.MARKER && (submission.gradedBy?.role === Role.TEACHER || submission.gradedBy?.role === Role.SUPER_ADMIN)) {
    throw new AppError('MARKS_SET_BY_TEACHER', 409, 'Marks set by a teacher or owner cannot be overwritten by a marker.');
  }

  try {
    return await prisma.submission.update({
      where: {
        id: submissionId,
        ...(actor.role === Role.MARKER ? {
          OR: [
            { gradedById: null },
            { gradedBy: { is: { role: { notIn: [Role.TEACHER, Role.SUPER_ADMIN] } } } },
          ],
        } : {}),
      },
      data: {
        marks: input.marks,
        feedback: input.feedback ?? null,
        gradedAt: new Date(),
        gradedById: actor.userId,
      },
      select: submissionDetailSelect,
    });
  } catch (error) {
    if (actor.role === Role.MARKER && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      throw new AppError('MARKS_SET_BY_TEACHER', 409, 'Marks set by a teacher or owner cannot be overwritten by a marker.');
    }
    throw error;
  }
};

// ─── Publish Results ──────────────────────────────────────
// Super Admin publishes results — sets exam.isPublished = true,
// making marks visible to students.

export const publishResults = async (
  examId: string,
  actor: AuthenticatedUser,
): Promise<PublishResult> => {
  const exam = await ensureExamActive(examId);
  await assertCourseAccess(exam.courseId, actor);

  if (exam.isPublished) {
    throw new AppError('ALREADY_PUBLISHED', 400, 'Results for this exam are already published.');
  }

  const now = new Date();
  if (now < exam.endTime) {
    throw new AppError(
      'EXAM_STILL_ACTIVE',
      400,
      'Cannot publish results while the exam is still active.',
    );
  }

  // Count submissions for the response summary, and collect who to notify
  const [submitters, gradedSubmissions] = await Promise.all([
    prisma.submission.findMany({ where: { examId }, select: { userId: true } }),
    prisma.submission.count({ where: { examId, marks: { not: null } } }),
  ]);
  const totalSubmissions = submitters.length;

  const publishedAt = new Date();

  await prisma.exam.update({
    where: { id: examId },
    data: { isPublished: true },
  });

  await StreamService.broadcastResultsPublished({
    examId,
    courseId: exam.courseId,
    examTitle: exam.title,
    publishedAt: publishedAt.toISOString(),
  });

  // Per-student in-app + SMS notification (settings-gated) — the broadcast
  // above is a course-wide "refresh your view" signal, this is the durable,
  // per-user "you have a new result" inbox entry.
  for (const { userId } of submitters) {
    void NotificationService.dispatch({
      type: NotificationType.RESULTS_PUBLISHED,
      userId,
      link: `/exams/${examId}`,
      params: { examTitle: exam.title },
    });
  }

  return {
    examId,
    examTitle: exam.title,
    publishedAt,
    totalSubmissions,
    gradedSubmissions,
  };
};

export const correctPublishedResult = async (
  submissionId: string,
  input: CorrectPublishedResultInput,
  actor: AuthenticatedUser,
) => {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      ...submissionDetailSelect,
      exam: {
        select: {
          id: true,
          title: true,
          totalMarks: true,
          isPublished: true,
          courseId: true,
        },
      },
    },
  });
  if (!submission) {
    throw new AppError('SUBMISSION_NOT_FOUND', 404, 'Submission not found.');
  }

  await assertCourseAccess(submission.exam.courseId, actor);
  if (!submission.exam.isPublished) {
    throw new AppError(
      'RESULTS_NOT_PUBLISHED',
      409,
      'Use the assigned marker workflow until results are published.',
    );
  }
  if (submission.status !== SubmissionStatus.COMPLETED) {
    throw new AppError('SUBMISSION_INCOMPLETE', 400, 'An incomplete submission cannot be corrected.');
  }
  if (input.marks > submission.exam.totalMarks) {
    throw new AppError(
      'MARKS_EXCEED_TOTAL',
      400,
      `Marks cannot exceed the exam total of ${submission.exam.totalMarks}.`,
    );
  }

  const before = { marks: submission.marks, feedback: submission.feedback };
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: {
      marks: input.marks,
      feedback: input.feedback === undefined ? submission.feedback : input.feedback,
      gradedAt: new Date(),
      gradedById: actor.userId,
    },
    select: submissionDetailSelect,
  });

  await StreamService.broadcastResultsPublished({
    examId: submission.exam.id,
    courseId: submission.exam.courseId,
    examTitle: submission.exam.title,
    publishedAt: new Date().toISOString(),
  });

  return { submission: updated, before, reason: input.reason };
};

// ─── Answer Validation Helper ─────────────────────────────
// Ensures submitted MCQ answers reference valid question/option IDs

const validateAnswersAgainstPayload = (
  payload: McqPayload,
  answers: McqAnswersInput,
): void => {
  const questionIds = new Set(payload.questions.map((q) => q.id));
  const optionMap = new Map<string, Set<string>>();

  for (const question of payload.questions) {
    optionMap.set(question.id, new Set(question.options.map((o) => o.id)));
  }

  for (const [questionId, selectedOptionIds] of Object.entries(answers)) {
    if (!questionIds.has(questionId)) {
      throw new AppError(
        'INVALID_QUESTION_ID',
        400,
        `Answer references unknown question: ${questionId}`,
      );
    }

    const validOptions = optionMap.get(questionId)!;
    for (const optionId of selectedOptionIds) {
      if (!validOptions.has(optionId)) {
        throw new AppError(
          'INVALID_OPTION_ID',
          400,
          `Answer for question ${questionId} references unknown option: ${optionId}`,
        );
      }
    }
  }
};
