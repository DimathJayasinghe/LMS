import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AttendanceSource, Role } from '@prisma/client';

const {
	classSessionFindUnique,
	courseFindUnique,
	instituteFindUnique,
	queryRaw,
	userFindUnique,
	attendanceRead,
	record,
	attendanceFindMany,
	attendanceCount,
	evaluateScan,
	getNow,
	retiredFind,
} = vi.hoisted(() => ({
	classSessionFindUnique: vi.fn(),
	courseFindUnique: vi.fn(),
	instituteFindUnique: vi.fn(),
	queryRaw: vi.fn(),
	userFindUnique: vi.fn(),
	attendanceRead: vi.fn(),
	record: vi.fn(),
	attendanceFindMany: vi.fn().mockResolvedValue([]),
	attendanceCount: vi.fn().mockResolvedValue(0),
	evaluateScan: vi.fn(),
	getNow: vi.fn(),
	retiredFind: vi.fn(),
}));

vi.mock('@/services/clock.service', () => ({ getNow }));
// The writer has its own tests; here only what each caller hands it is checked.
vi.mock('@/services/attendance-writer.service', () => ({ recordAttendance: record }));
// The scan reads the owner's legacy-card switch; this file exercises scanning, not that setting.
vi.mock('@/services/settings.service', () => ({
	createSettingsReader: () => async (key: string) => ({
		'attendance.scan.opensBeforeStartMinutes': 60,
		'attendance.scan.lateAfterStartMinutes': 15,
		'attendance.scan.closesAfterEndMinutes': 30,
		'attendance.scan.autoMode': true,
	} as Record<string, unknown>)[key] ?? true,
}));
vi.mock('@/services/scan-context.service', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/services/scan-context.service')>()),
	evaluateScan,
}));

vi.mock('@/config/database', () => ({
	prisma: {
		$queryRaw: queryRaw,
		$transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ attendance: { findUniqueOrThrow: attendanceRead } }),
		classSession: { findUnique: classSessionFindUnique },
		course: { findUnique: courseFindUnique },
		institute: { findUnique: instituteFindUnique },
		user: { findUnique: userFindUnique },
		retiredBarcode: { findFirst: retiredFind },
		attendance: {
			findMany: attendanceFindMany,
			count: attendanceCount,
		},
	},
}));

import { getAttendanceBySession, getAttendanceByCourse, getStudentAttendance, markManualAttendance, scanBarcode } from './attendance.service';

const SUPER_ADMIN = { userId: 'sa-1', role: Role.SUPER_ADMIN };
const ADMIN = { userId: 'fd-1', role: Role.ADMIN };
const owningTeacher = { userId: 'teacher-1', role: Role.TEACHER };
const otherTeacher = { userId: 'teacher-2', role: Role.TEACHER };

const START = new Date('2026-12-11T03:00:00Z');
const session = {
	id: 'session-1',
	title: 'Mechanics 1',
	courseId: 'course-1',
	date: START,
	durationMinutes: 60,
	deletedAt: null,
	timetableSlot: null,
	course: { name: 'A/L Physics', organizationId: 'org-1' },
};
const course = { id: 'course-1', teacherId: 'teacher-1' };
const student = { id: 'student-1', deletedAt: null, role: Role.STUDENT };
const enrolledPaid = {
	enrollmentState: 'ENROLLED',
	paidThisMonth: true,
	covered: 'PAID',
	month: '2026-11',
	graceUntil: '2026-11-10',
	warnings: [],
};
const auditContext = { actorId: 'fd-1', actorRole: Role.ADMIN };
const scanInput = {
	barcode: 'INST-001',
	classSessionId: '11111111-1111-4111-8111-111111111111',
	instituteId: '22222222-2222-4222-8222-222222222222',
	source: AttendanceSource.BARCODE,
};

beforeEach(() => {
	classSessionFindUnique.mockReset().mockResolvedValue(session);
	courseFindUnique.mockReset().mockResolvedValue(course);
	instituteFindUnique.mockReset().mockResolvedValue({ id: scanInput.instituteId, isActive: true });
	queryRaw.mockReset().mockResolvedValue([{ kind: 'CARD', instituteId: scanInput.instituteId, ...student }]);
	userFindUnique.mockReset().mockResolvedValue(student);
	attendanceRead.mockReset().mockResolvedValue({ id: 'attendance-1', user: { name: 'Nimal Perera', indexNumber: 42, profileImage: 'https://cdn.example/p.jpg' } });
	record.mockReset().mockResolvedValue({ id: 'attendance-1', outcome: 'CREATED' });
	evaluateScan.mockReset().mockResolvedValue({ context: enrolledPaid, block: null });
	// Five minutes into the session: inside the window and on time.
	getNow.mockReset().mockImplementation(async () => new Date(START.getTime() + 5 * 60_000));
	attendanceFindMany.mockClear();
	attendanceCount.mockClear();
});

describe('scanBarcode - institute-aware resolution', () => {
	it('resolves an institute-issued barcode and marks that student', async () => {
		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(queryRaw).toHaveBeenCalledTimes(1);
		expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: student.id, source: AttendanceSource.BARCODE, context: auditContext }));
	});

	it('resolves the global LMS barcode when no institute barcode matches', async () => {
		queryRaw.mockResolvedValue([{ kind: 'USER', instituteId: null, ...student }]);

		await scanBarcode({ ...scanInput, barcode: 'LMS-000001', source: AttendanceSource.QR }, ADMIN, auditContext);

		expect(queryRaw).toHaveBeenCalledTimes(1);
		expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: student.id, source: AttendanceSource.QR }));
	});

	it('answers CARD_REPORTED_LOST for a retired code, and records no attendance', async () => {
		queryRaw.mockResolvedValue([]);
		retiredFind.mockResolvedValueOnce({ id: 'r1' });

		await expect(scanBarcode({ ...scanInput, barcode: 'OLD0CODE12' }, ADMIN, auditContext)).rejects.toMatchObject({ code: 'CARD_REPORTED_LOST', statusCode: 409 });
		expect(record).not.toHaveBeenCalled();
	});

	it('rejects an unknown or inactive institute before resolving the barcode', async () => {
		instituteFindUnique.mockResolvedValueOnce({ id: scanInput.instituteId, isActive: false });

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'INSTITUTE_NOT_FOUND',
			statusCode: 404,
		});
		expect(queryRaw).not.toHaveBeenCalled();
	});

	it('rejects an institute that conflicts with the session timetable slot', async () => {
		classSessionFindUnique.mockResolvedValueOnce({
			...session,
			timetableSlot: { instituteId: '33333333-3333-4333-8333-333333333333' },
		});

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'SESSION_INSTITUTE_MISMATCH',
			statusCode: 409,
		});
		expect(queryRaw).not.toHaveBeenCalled();
	});

	it('rejects a deactivated student resolved from an institute barcode', async () => {
		queryRaw.mockResolvedValue([{ kind: 'CARD', instituteId: scanInput.instituteId, ...student, deletedAt: new Date() }]);

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'STUDENT_DEACTIVATED',
			statusCode: 403,
		});
		expect(record).not.toHaveBeenCalled();
	});

	it('rejects a non-student resolved from an institute barcode', async () => {
		queryRaw.mockResolvedValue([{ kind: 'CARD', instituteId: scanInput.instituteId, ...student, role: Role.TEACHER }]);

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'INVALID_ROLE_FOR_ATTENDANCE',
			statusCode: 400,
		});
		expect(record).not.toHaveBeenCalled();
	});

	it('returns BARCODE_NOT_FOUND when neither institute nor LMS barcode matches', async () => {
		queryRaw.mockResolvedValue([]);

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'BARCODE_NOT_FOUND',
			statusCode: 404,
		});
		expect(record).not.toHaveBeenCalled();
	});

	it('refuses an ambiguous code and marks nobody (the desk searches by name or index instead)', async () => {
		queryRaw.mockResolvedValue([
			{ kind: 'CARD', instituteId: scanInput.instituteId, ...student },
			{ kind: 'USER', instituteId: null, ...student, id: 'student-2' },
		]);

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({
			code: 'AMBIGUOUS_CODE',
			statusCode: 409,
		});
		expect(record).not.toHaveBeenCalled();
	});


	it('resolves an institute card held at another institute (codes are organization-wide)', async () => {
		queryRaw.mockResolvedValue([{ kind: 'CARD', instituteId: '99999999-9999-4999-8999-999999999999', ...student }]);

		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: student.id }));
	});
});

describe('attendance lists carry no contact details or card codes', () => {
	const userFieldsAsked = (): string[] => {
		const select = (attendanceFindMany.mock.calls.at(-1)?.[0] as { select: { user: { select: Record<string, boolean> } } }).select;
		return Object.keys(select.user.select).sort();
	};

	it('ignores voided rows in the session list, the course list and its count', async () => {
		await getAttendanceBySession('session-1', owningTeacher);
		expect(attendanceFindMany.mock.calls.at(-1)![0].where).toMatchObject({ classSessionId: 'session-1', voidedAt: null });
		await getAttendanceByCourse('course-1', { page: 1, limit: 20 }, ADMIN);
		expect(attendanceFindMany.mock.calls.at(-1)![0].where).toMatchObject({ voidedAt: null });
		expect(attendanceCount.mock.calls.at(-1)![0].where).toMatchObject({ voidedAt: null });
	});

	it('names the student by id, name and index number only, for a session and for a course', async () => {
		await getAttendanceBySession('session-1', owningTeacher);
		expect(userFieldsAsked()).toEqual(['id', 'indexNumber', 'name']);
		await getAttendanceByCourse('course-1', { page: 1, limit: 20 }, ADMIN);
		expect(userFieldsAsked()).toEqual(['id', 'indexNumber', 'name']);
	});
});

describe('getAttendanceBySession — teacher-scoped access', () => {
	it('allows SUPER_ADMIN regardless of course ownership', async () => {
		await expect(getAttendanceBySession('session-1', SUPER_ADMIN)).resolves.toEqual([]);
	});

	it('allows ADMIN (front-desk) regardless of course ownership', async () => {
		await expect(getAttendanceBySession('session-1', ADMIN)).resolves.toEqual([]);
	});

	it('allows the owning TEACHER', async () => {
		await expect(getAttendanceBySession('session-1', owningTeacher)).resolves.toEqual([]);
	});

	it('blocks a TEACHER who does not own the course', async () => {
		await expect(getAttendanceBySession('session-1', otherTeacher)).rejects.toMatchObject({
			code: 'FORBIDDEN_COURSE',
			statusCode: 403,
		});
		expect(attendanceFindMany).not.toHaveBeenCalled();
	});

	it('404s for a missing session before the ownership check runs', async () => {
		classSessionFindUnique.mockResolvedValueOnce(null);
		await expect(getAttendanceBySession('missing', otherTeacher)).rejects.toMatchObject({
			code: 'CLASS_SESSION_NOT_FOUND',
			statusCode: 404,
		});
	});

	it('404s for a soft-deleted session', async () => {
		classSessionFindUnique.mockResolvedValueOnce({ ...session, deletedAt: new Date() });
		await expect(getAttendanceBySession('session-1', SUPER_ADMIN)).rejects.toMatchObject({
			code: 'CLASS_SESSION_NOT_FOUND',
		});
	});
});

describe('getAttendanceByCourse — teacher-scoped access', () => {
	const query = { page: 1, limit: 20 };

	it('allows SUPER_ADMIN regardless of course ownership', async () => {
		await expect(getAttendanceByCourse('course-1', query, SUPER_ADMIN)).resolves.toEqual({
			records: [],
			total: 0,
		});
	});

	it('allows the owning TEACHER', async () => {
		await expect(getAttendanceByCourse('course-1', query, owningTeacher)).resolves.toEqual({
			records: [],
			total: 0,
		});
	});

	it('blocks a TEACHER who does not own the course', async () => {
		await expect(getAttendanceByCourse('course-1', query, otherTeacher)).rejects.toMatchObject({
			code: 'FORBIDDEN_COURSE',
			statusCode: 403,
		});
		expect(attendanceFindMany).not.toHaveBeenCalled();
	});

	it('404s for a missing course before the ownership check runs', async () => {
		courseFindUnique.mockResolvedValueOnce(null);
		await expect(getAttendanceByCourse('missing', query, otherTeacher)).rejects.toMatchObject({
			code: 'CLASS_NOT_FOUND',
			statusCode: 404,
		});
	});
});


describe('getStudentAttendance - role and target scoping', () => {
	const query = { page: 1, limit: 20 };
	const MARKER = { userId: 'marker-1', role: Role.MARKER };
	const studentSelf = { userId: 'student-1', role: Role.STUDENT };
	const studentOther = { userId: 'student-9', role: Role.STUDENT };

	const targets: Record<string, { id: string; role: Role; deletedAt: Date | null } | null> = {
		student: { id: 'student-1', role: Role.STUDENT, deletedAt: null },
		'teacher id': { id: 'student-1', role: Role.TEACHER, deletedAt: null },
		'marker id': { id: 'student-1', role: Role.MARKER, deletedAt: null },
		'front-desk id': { id: 'student-1', role: Role.ADMIN, deletedAt: null },
		'soft-deleted student': { id: 'student-1', role: Role.STUDENT, deletedAt: new Date('2026-05-01') },
		'missing id': null,
	};
	const setTarget = (name: keyof typeof targets) => userFindUnique.mockResolvedValue(targets[name]);

	it.each([
		['owner', SUPER_ADMIN],
		['front desk', ADMIN],
		['owning teacher', owningTeacher],
		['student (self)', studentSelf],
	])('%s reads a student history', async (_n, actor) => {
		setTarget('student');
		await expect(getStudentAttendance('student-1', actor, query)).resolves.toEqual({ records: [], total: 0 });
	});

	it.each(['teacher id', 'marker id', 'front-desk id', 'missing id'])(
		'a %s as target is the same 404 for every allowed role',
		async (name) => {
			for (const actor of [SUPER_ADMIN, ADMIN, owningTeacher, studentSelf]) {
				setTarget(name);
				await expect(getStudentAttendance('student-1', actor, query)).rejects.toMatchObject({
					code: 'USER_NOT_FOUND',
					statusCode: 404,
				});
			}
		},
	);

	it('owner and front desk can still read a soft-deleted student (history survives); teacher and the student themselves cannot', async () => {
		setTarget('soft-deleted student');
		await expect(getStudentAttendance('student-1', SUPER_ADMIN, query)).resolves.toEqual({ records: [], total: 0 });
		await expect(getStudentAttendance('student-1', ADMIN, query)).resolves.toEqual({ records: [], total: 0 });
		await expect(getStudentAttendance('student-1', owningTeacher, query)).rejects.toMatchObject({
			code: 'USER_NOT_FOUND',
		});
		await expect(getStudentAttendance('student-1', studentSelf, query)).rejects.toMatchObject({
			code: 'USER_NOT_FOUND',
			statusCode: 404,
		});
	});

	it('marker is refused 403 before any database read', async () => {
		await expect(getStudentAttendance('student-1', MARKER, query)).rejects.toMatchObject({
			code: 'FORBIDDEN_ROLE',
			statusCode: 403,
		});
		expect(userFindUnique).not.toHaveBeenCalled();
		expect(attendanceFindMany).not.toHaveBeenCalled();
	});

	it('a student asking for someone else is 403 before any database read', async () => {
		await expect(getStudentAttendance('student-1', studentOther, query)).rejects.toMatchObject({
			code: 'FORBIDDEN',
			statusCode: 403,
		});
		expect(userFindUnique).not.toHaveBeenCalled();
		expect(attendanceFindMany).not.toHaveBeenCalled();
	});

	it('check order: role gate, then target lookup, then scope filter (a missing target never reaches the history query)', async () => {
		setTarget('missing id');
		await expect(getStudentAttendance('student-1', owningTeacher, query)).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
		expect(attendanceFindMany).not.toHaveBeenCalled();
	});

	it('a teacher only ever queries rows from the courses they teach, and only live sessions', async () => {
		setTarget('student');
		await getStudentAttendance('student-1', owningTeacher, query);
		const where = attendanceFindMany.mock.calls[0]![0].where;
		expect(where).toEqual({
			userId: 'student-1',
			voidedAt: null,
			classSession: { deletedAt: null, course: { teacherId: 'teacher-1' } },
		});
		expect(attendanceCount.mock.calls[0]![0].where).toEqual(where);
	});

	it('a teacher with no rows in their courses gets an empty list, not a refusal', async () => {
		setTarget('student');
		attendanceFindMany.mockResolvedValueOnce([]);
		await expect(getStudentAttendance('student-1', otherTeacher, query)).resolves.toEqual({ records: [], total: 0 });
		expect(attendanceFindMany.mock.calls[0]![0].where.classSession.course).toEqual({ teacherId: otherTeacher.userId });
	});

	it.each([
		['owner', SUPER_ADMIN],
		['front desk', ADMIN],
		['student (self)', studentSelf],
	])('%s is not given the teacher course filter', async (_n, actor) => {
		setTarget('student');
		await getStudentAttendance('student-1', actor, query);
		expect(attendanceFindMany.mock.calls[0]![0].where).toEqual({
			userId: 'student-1',
			voidedAt: null,
			classSession: { deletedAt: null },
		});
	});

	it('the selected student fields carry neither email nor barcode', async () => {
		setTarget('student');
		await getStudentAttendance('student-1', ADMIN, query);
		const select = attendanceFindMany.mock.calls[0]![0].select;
		expect(select.user.select).toEqual({ id: true, name: true, indexNumber: true });
	});
});

describe('scanBarcode - enrollment and fee state at the door', () => {
	it('evaluates the student against the session course in the course organization, after the structural checks', async () => {
		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(evaluateScan).toHaveBeenCalledWith({
			studentId: student.id,
			courseId: 'course-1',
			organizationId: 'org-1',
			now: expect.any(Date),
		});
	});

	it('judges the scan by the clock and stamps it with the same moment', async () => {
		const moment = new Date('2026-12-11T03:00:00Z');
		getNow.mockResolvedValue(moment);

		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(getNow).toHaveBeenCalledWith('org-1');
		expect(evaluateScan).toHaveBeenCalledWith(expect.objectContaining({ now: moment }));
		expect(record.mock.calls[0]![1]).toMatchObject({ at: moment });
	});

	it('snapshots the state, the fee and the institute on the first scan', async () => {
		evaluateScan.mockResolvedValue({ context: { ...enrolledPaid, enrollmentState: 'NOT_ENROLLED', paidThisMonth: false, covered: 'UNPAID', warnings: ['NOT_ENROLLED'] }, block: null });

		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(record.mock.calls[0]![1]).toMatchObject({
			snapshot: { enrollmentStateAtScan: 'NOT_ENROLLED', paidAtScan: false },
			instituteId: scanInput.instituteId,
		});
	});

	it('hands the writer the scan\'s snapshot on every scan: the writer keeps the first one (see the writer tests)', async () => {
		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(record.mock.calls[0]![1].snapshot).toEqual({ enrollmentStateAtScan: 'ENROLLED', paidAtScan: true });
	});

	it('returns the record with the context and the face to compare, never a blocked flag', async () => {
		const result = await scanBarcode(scanInput, ADMIN, auditContext);

		expect(result.attendance).toMatchObject({ id: 'attendance-1' });
		expect(result.outcome).toBe('CREATED');
		expect(result.context).toEqual({
			...enrolledPaid,
			late: false,
			session: { id: 'session-1', title: 'Mechanics 1', courseName: 'A/L Physics', courseId: 'course-1' },
			student: { name: 'Nimal Perera', indexNumber: 42, profileImage: 'https://cdn.example/p.jpg' },
		});
		expect(result.context).not.toHaveProperty('block');
	});

	it.each([
		['SCAN_BLOCKED_NOT_ENROLLED', 403],
		['SCAN_BLOCKED_UNPAID', 402],
	])('refuses with %s and writes nothing when the policy says so', async (code, statusCode) => {
		evaluateScan.mockResolvedValue({ context: enrolledPaid, block: code });

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({ code, statusCode });
		expect(record).not.toHaveBeenCalled();
	});

	it('does not evaluate fees for a refused identity (structural refusal comes first)', async () => {
		queryRaw.mockResolvedValue([{ kind: 'CARD', instituteId: scanInput.instituteId, ...student, deletedAt: new Date() }]);

		await expect(scanBarcode(scanInput, ADMIN, auditContext)).rejects.toMatchObject({ code: 'STUDENT_DEACTIVATED' });
		expect(evaluateScan).not.toHaveBeenCalled();
	});

	it('falls back to the default organization for a course with none', async () => {
		classSessionFindUnique.mockResolvedValueOnce({ ...session, course: { name: 'A/L Physics', organizationId: null } });

		await scanBarcode(scanInput, ADMIN, auditContext);

		expect(evaluateScan).toHaveBeenCalledWith(expect.objectContaining({ organizationId: '00000000-0000-4000-8000-000000000001' }));
	});
});

describe('markManualAttendance - state is recorded, never refused', () => {
	const manualInput = { userId: student.id, classSessionId: '11111111-1111-4111-8111-111111111111' };

	it('snapshots the same state as the door', async () => {
		await markManualAttendance(manualInput, ADMIN, auditContext);

		expect(evaluateScan).toHaveBeenCalledWith(expect.objectContaining({ studentId: student.id, courseId: 'course-1', organizationId: 'org-1' }));
		expect(record.mock.calls[0]![1]).toMatchObject({
			source: AttendanceSource.MANUAL,
			snapshot: { enrollmentStateAtScan: 'ENROLLED', paidAtScan: true },
			staff: { markedById: ADMIN.userId, status: 'PRESENT' },
			context: auditContext,
		});
	});

	it('marks the student even when the door policy would have refused the scan', async () => {
		evaluateScan.mockResolvedValue({ context: { ...enrolledPaid, covered: 'UNPAID', paidThisMonth: false }, block: 'SCAN_BLOCKED_UNPAID' });

		await expect(markManualAttendance(manualInput, ADMIN, auditContext)).resolves.toBeDefined();
		expect(record).toHaveBeenCalled();
	});

	it.each([Role.TEACHER, Role.MARKER, Role.STUDENT])('is refused for %s before anything is read or written (who may write is decided where the row is written)', async (role) => {
		await expect(markManualAttendance(manualInput, { userId: 'x', role } as never, auditContext)).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
		expect(userFindUnique).not.toHaveBeenCalled();
		expect(record).not.toHaveBeenCalled();
	});

	it('lets the owner mark too', async () => {
		await expect(markManualAttendance(manualInput, SUPER_ADMIN, auditContext)).resolves.toBeDefined();
	});

	it('checks the student before evaluating anything', async () => {
		userFindUnique.mockResolvedValue({ ...student, role: Role.TEACHER });

		await expect(markManualAttendance(manualInput, ADMIN, auditContext)).rejects.toMatchObject({ code: 'INVALID_ROLE_FOR_ATTENDANCE' });
		expect(evaluateScan).not.toHaveBeenCalled();
	});
});
