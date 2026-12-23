import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';

const {
	examFindUnique,
	markerAssignmentFindUnique,
	markerAssignmentFindFirst,
	submissionFindMany,
	submissionFindUnique,
	submissionUpdate,
	assertCourseAccess,
	assertMarkerAssignedToExam,
	assertMarkerAssignedToExamAudience,
	broadcastResultsPublished,
} =
	vi.hoisted(() => ({
		examFindUnique: vi.fn(),
		markerAssignmentFindUnique: vi.fn(),
		markerAssignmentFindFirst: vi.fn(),
		submissionFindMany: vi.fn(),
		submissionFindUnique: vi.fn(),
		submissionUpdate: vi.fn(),
		assertCourseAccess: vi.fn().mockResolvedValue({ id: 'course-1', teacherId: 'teacher-1' }),
		assertMarkerAssignedToExam: vi.fn(),
		assertMarkerAssignedToExamAudience: vi.fn(),
		broadcastResultsPublished: vi.fn(),
	}));

vi.mock('@/config/database', () => ({
	prisma: {
		exam: { findUnique: examFindUnique },
		markerAssignment: { findUnique: markerAssignmentFindUnique, findFirst: markerAssignmentFindFirst },
		submission: {
			findMany: submissionFindMany,
			findUnique: submissionFindUnique,
			update: submissionUpdate,
		},
	},
}));

vi.mock('@/services/class.service', () => ({ assertCourseAccess }));
vi.mock('@/services/access.service', () => ({
  assertMarkerAssignedToExam,
  assertMarkerAssignedToExamAudience,
  assertStudentContentAccess: vi.fn(),
  assertStudentExamStartAccess: vi.fn(),
}));
vi.mock('@/services/stream.service', () => ({ broadcastResultsPublished }));
vi.mock('@/services/notification.service', () => ({ dispatch: vi.fn() }));
vi.mock('@/utils/r2', () => ({
	createR2PresignedGetUrl: vi.fn().mockResolvedValue('https://signed.example/answer.pdf'),
	createR2PresignedPutUrl: vi.fn(),
	r2HeadObject: vi.fn(),
}));

import { correctPublishedResult, listSubmissions, submitMarks } from './submission.service';

const teacher = { userId: 'teacher-1', role: Role.TEACHER } as const;
const otherTeacher = { userId: 'teacher-2', role: Role.TEACHER } as const;
const marker = { userId: 'marker-1', role: Role.MARKER } as const;
const superAdmin = { userId: 'admin-1', role: Role.SUPER_ADMIN } as const;
const forbidden = new AppError('FORBIDDEN_COURSE', 403, 'You can only manage your own courses.');

const examRow = {
	id: 'exam-1',
	title: 'Midterm',
	type: 'WRITTEN',
	startTime: new Date('2026-07-01T00:00:00.000Z'),
	endTime: new Date('2026-07-01T02:00:00.000Z'),
	totalMarks: 100,
	isPublished: false,
	deletedAt: null,
	mcqPayload: null,
	allowTypedAnswers: true,
	allowPdfUpload: false,
	courseId: 'course-1',
};

const query = { status: 'all' as const, graded: 'all' as const };

beforeEach(() => {
	vi.clearAllMocks();
	submissionUpdate.mockReset();
	assertCourseAccess.mockResolvedValue({ id: 'course-1', teacherId: 'teacher-1' });
	assertMarkerAssignedToExam.mockResolvedValue(undefined);
	assertMarkerAssignedToExamAudience.mockResolvedValue(undefined);
	submissionFindMany.mockResolvedValue([]);
	broadcastResultsPublished.mockResolvedValue(undefined);
	markerAssignmentFindFirst.mockResolvedValue({ id: 'assignment-1' });
});

const publishedSubmission = {
	id: 'submission-1',
	status: 'COMPLETED',
	answerPdfUrl: null,
	answers: null,
	writtenAnswers: null,
	marks: 72,
	feedback: 'Initial feedback',
	examId: 'exam-1',
	userId: 'student-1',
	submittedAt: new Date('2026-07-01T01:00:00.000Z'),
	gradedAt: new Date('2026-07-02T00:00:00.000Z'),
	updatedAt: new Date('2026-07-02T00:00:00.000Z'),
	exam: {
		id: 'exam-1',
		title: 'Midterm',
		totalMarks: 100,
		isPublished: true,
		courseId: 'course-1',
		type: 'WRITTEN',
	},
};

describe('published-result immutability and correction', () => {
	it.each([{ examParticipants: [] }, { examParticipants: [{ examId: 'exam-1', audienceId: undefined }] }, { examParticipants: [{ examId: 'other-exam', audienceId: 'audience-a' }] }])('denies scoped grading without a usable participant audience: %j', async ({ examParticipants }) => {
		submissionFindUnique.mockResolvedValueOnce({ ...publishedSubmission, exam: { ...publishedSubmission.exam, isPublished: false, paperRevisionId: 'paper' }, user: { examParticipants } });
		submissionUpdate.mockResolvedValueOnce(publishedSubmission);
		await expect(submitMarks('submission-1', { marks: 75 }, marker)).rejects.toMatchObject({ statusCode: 403 });
		expect(submissionUpdate).not.toHaveBeenCalled();
	});
	it('locks assigned markers out once results are published', async () => {
		submissionFindUnique.mockResolvedValueOnce(publishedSubmission);

		await expect(
			submitMarks('submission-1', { marks: 75 }, marker),
		).rejects.toMatchObject({ code: 'RESULTS_ALREADY_PUBLISHED', statusCode: 409 });
		expect(submissionUpdate).not.toHaveBeenCalled();
	});

	it('rejects a correction from a teacher who does not own the course', async () => {
		submissionFindUnique.mockResolvedValueOnce(publishedSubmission);
		assertCourseAccess.mockRejectedValueOnce(forbidden);

		await expect(
			correctPublishedResult(
				'submission-1',
				{ marks: 75, reason: 'Transcription error' },
				otherTeacher,
			),
		).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE', statusCode: 403 });
		expect(submissionUpdate).not.toHaveBeenCalled();
	});

	it('records a teacher correction and returns the previous value for auditing', async () => {
		submissionFindUnique.mockResolvedValueOnce(publishedSubmission);
		submissionUpdate.mockResolvedValueOnce({
			...publishedSubmission,
			marks: 75,
			feedback: 'Corrected feedback',
		});

		const result = await correctPublishedResult(
			'submission-1',
			{ marks: 75, feedback: 'Corrected feedback', reason: 'Transcription error' },
			teacher,
		);

		expect(result.before).toEqual({ marks: 72, feedback: 'Initial feedback' });
		expect(submissionUpdate).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: 'submission-1' },
				data: expect.objectContaining({ marks: 75, feedback: 'Corrected feedback', gradedById: teacher.userId }),
			}),
		);
		expect(broadcastResultsPublished).toHaveBeenCalledWith(
			expect.objectContaining({ examId: 'exam-1', courseId: 'course-1' }),
		);
	});
});

describe('listSubmissions — what it says about the student', () => {
	it('asks for id, name and index number only, never an email', async () => {
		examFindUnique.mockResolvedValueOnce(examRow);
		await listSubmissions('exam-1', query, teacher);
		const select = (submissionFindMany.mock.calls.at(-1)?.[0] as { select: { user: { select: Record<string, boolean> } } }).select;
		expect(Object.keys(select.user.select).sort()).toEqual(['id', 'indexNumber', 'name']);
	});
});

describe('listSubmissions — TEACHER course-ownership scoping', () => {
	it("calls assertCourseAccess with the exam's courseId for a TEACHER caller", async () => {
		examFindUnique.mockResolvedValueOnce(examRow);

		await listSubmissions('exam-1', query, teacher);

		expect(assertCourseAccess).toHaveBeenCalledWith('course-1', teacher);
	});

	it('rejects a non-owning TEACHER with FORBIDDEN_COURSE, never querying submissions', async () => {
		examFindUnique.mockResolvedValueOnce(examRow);
		assertCourseAccess.mockRejectedValueOnce(forbidden);

		await expect(listSubmissions('exam-1', query, otherTeacher)).rejects.toMatchObject({
			code: 'FORBIDDEN_COURSE',
			statusCode: 403,
		});
		expect(submissionFindMany).not.toHaveBeenCalled();
	});

	it("SUPER_ADMIN reads any exam's submissions unaffected", async () => {
		examFindUnique.mockResolvedValueOnce(examRow);

		await listSubmissions('exam-1', query, superAdmin);

		// This test would have caught the old if/else bug: if the code was
		// if (MARKER) { check } else { assertCourseAccess(...) } (no explicit
		// TEACHER role check), a SUPER_ADMIN actor — being "not MARKER" — would
		// incorrectly fall into the else and trigger assertCourseAccess. With
		// two independent if-blocks gated on exact roles, SUPER_ADMIN matches
		// neither and this call is correctly skipped.
		expect(assertCourseAccess).not.toHaveBeenCalled();
		expect(submissionFindMany).toHaveBeenCalled();
	});
});

describe('listSubmissions — MARKER assignment gate is unaffected by the new TEACHER check', () => {
	it('query-scopes a scoped marker list to its granted participant audiences', async () => {
		examFindUnique.mockResolvedValue({ ...examRow, paperRevisionId: 'revision-1' });

		await listSubmissions('exam-1', query, marker);

		expect(submissionFindMany).toHaveBeenCalledWith(expect.objectContaining({
			where: expect.objectContaining({
				user: {
					examParticipants: {
						some: {
							examId: 'exam-1',
							audience: { markerAssignmentAudiences: { some: { examId: 'exam-1', assignment: { markerId: 'marker-1' } } } },
						},
					},
				},
			}),
		}));
	});

	it('calls ensureMarkerAssigned for a MARKER and never calls assertCourseAccess', async () => {
		examFindUnique.mockResolvedValueOnce(examRow);

		await listSubmissions('exam-1', query, marker);

		expect(assertMarkerAssignedToExam).toHaveBeenCalledWith('marker-1', 'exam-1');
		expect(assertCourseAccess).not.toHaveBeenCalled();
	});

	it('still rejects an unassigned MARKER with MARKER_NOT_ASSIGNED', async () => {
		examFindUnique.mockResolvedValueOnce(examRow);
		assertMarkerAssignedToExam.mockRejectedValueOnce(new AppError('MARKER_NOT_ASSIGNED', 403, 'Not assigned'));

		await expect(listSubmissions('exam-1', query, marker)).rejects.toMatchObject({
			code: 'MARKER_NOT_ASSIGNED',
			statusCode: 403,
		});
	});

	it('when TEACHER calls listSubmissions, ensureMarkerAssigned (markerAssignmentFindUnique) is never called', async () => {
		examFindUnique.mockResolvedValueOnce(examRow);

		await listSubmissions('exam-1', query, teacher);

		// This test verifies a TEACHER caller never triggers the MARKER-only code path.
		// It does not by itself prove the if-blocks are independent (a TEACHER actor
		// behaves the same under either an if/else or two independent ifs) — see the
		// SUPER_ADMIN test above for the assertion that actually distinguishes the two.
		expect(assertMarkerAssignedToExam).not.toHaveBeenCalled();
		expect(assertCourseAccess).toHaveBeenCalledWith('course-1', teacher);
	});
});


describe('grading access and overwrite rules', () => {
	const row = { ...publishedSubmission, exam: { ...publishedSubmission.exam, isPublished: false, paperRevisionId: null }, user: { examParticipants: [] }, gradedBy: null };
	it.each([teacher, superAdmin, marker])('allows authorized $role to grade and records the actor', async (actor) => {
		submissionFindUnique.mockResolvedValueOnce(row);
		submissionUpdate.mockResolvedValueOnce({ ...row, marks: 75 });
		await expect(submitMarks('submission-1', { marks: 75 }, actor)).resolves.toMatchObject({ marks: 75 });
		expect(submissionUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ gradedById: actor.userId }) }));
	});
	it('rejects another teacher before checking publication', async () => {
		submissionFindUnique.mockResolvedValueOnce({ ...row, exam: { ...row.exam, isPublished: true } });
		assertCourseAccess.mockRejectedValueOnce(forbidden);
		await expect(submitMarks('submission-1', { marks: 101 }, otherTeacher)).rejects.toMatchObject({ code: 'FORBIDDEN_COURSE' });
	});
	it('rejects an unassigned marker', async () => {
		submissionFindUnique.mockResolvedValueOnce(row);
		assertMarkerAssignedToExam.mockRejectedValueOnce(new AppError('MARKER_NOT_ASSIGNED', 403));
		await expect(submitMarks('submission-1', { marks: 75 }, marker)).rejects.toMatchObject({ code: 'MARKER_NOT_ASSIGNED' });
	});
	it('honors the scoped marker audience grant', async () => {
		submissionFindUnique.mockResolvedValueOnce({ ...row, exam: { ...row.exam, paperRevisionId: 'paper' }, user: { examParticipants: [{ examId: 'exam-1', audienceId: 'audience-1' }] } });
		submissionUpdate.mockResolvedValueOnce(row);
		await submitMarks('submission-1', { marks: 75 }, marker);
		expect(assertMarkerAssignedToExamAudience).toHaveBeenCalledWith('marker-1', 'exam-1', 'audience-1');
	});
	it('rejects a marker without the scoped audience grant', async () => {
		submissionFindUnique.mockResolvedValueOnce({ ...row, exam: { ...row.exam, paperRevisionId: 'paper' }, user: { examParticipants: [{ examId: 'exam-1', audienceId: 'audience-1' }] } });
		assertMarkerAssignedToExamAudience.mockRejectedValueOnce(new AppError('MARKER_NOT_ASSIGNED', 403));
		await expect(submitMarks('submission-1', { marks: 75 }, marker)).rejects.toMatchObject({ code: 'MARKER_NOT_ASSIGNED' });
	});
	it('checks existence before authorization', async () => {
		submissionFindUnique.mockResolvedValueOnce(null);
		await expect(submitMarks('missing', { marks: 75 }, teacher)).rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
		expect(assertCourseAccess).not.toHaveBeenCalled();
	});
	it.each([Role.ADMIN, Role.STUDENT])('rejects %s', async (role) => {
		submissionFindUnique.mockResolvedValueOnce(row);
		await expect(submitMarks('submission-1', { marks: 75 }, { userId: 'other', role })).rejects.toMatchObject({ statusCode: 403 });
	});
	it.each([
		[{ ...row, exam: { ...row.exam, isPublished: true }, status: 'UPLOADING' }, 101, 'RESULTS_ALREADY_PUBLISHED'],
		[{ ...row, status: 'UPLOADING' }, 101, 'SUBMISSION_INCOMPLETE'],
		[{ ...row, gradedBy: { role: Role.TEACHER } }, 101, 'MARKS_EXCEED_TOTAL'],
	] as const)('validates state and range in order', async (submission, marks, code) => {
		submissionFindUnique.mockResolvedValueOnce(submission);
		await expect(submitMarks('submission-1', { marks }, marker)).rejects.toMatchObject({ code });
	});
	it.each([null, Role.MARKER, Role.TEACHER, Role.SUPER_ADMIN])('applies overwrite rule for existing grader %s', async (role) => {
		submissionFindUnique.mockResolvedValueOnce({ ...row, gradedBy: role ? { role } : null });
		submissionUpdate.mockResolvedValueOnce(row);
		const result = submitMarks('submission-1', { marks: 75 }, marker);
		if (role === Role.TEACHER || role === Role.SUPER_ADMIN) await expect(result).rejects.toMatchObject({ code: 'MARKS_SET_BY_TEACHER', statusCode: 409 });
		else await expect(result).resolves.toBeDefined();
	});
	it('guards a marker write against a concurrent teacher grade', async () => {
		submissionFindUnique.mockResolvedValueOnce(row);
		submissionUpdate.mockRejectedValueOnce({ code: 'P2025' });
		await expect(submitMarks('submission-1', { marks: 75 }, marker)).rejects.toMatchObject({ code: 'MARKS_SET_BY_TEACHER' });
		expect(submissionUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'submission-1', OR: expect.any(Array) }) }));
	});
	it.each([null, Role.MARKER, Role.TEACHER])('allows a teacher to overwrite marks from %s', async (role) => {
		submissionFindUnique.mockResolvedValueOnce({ ...row, gradedBy: role ? { role } : null });
		submissionUpdate.mockResolvedValueOnce(row);
		await expect(submitMarks('submission-1', { marks: 75 }, teacher)).resolves.toBeDefined();
	});
});
