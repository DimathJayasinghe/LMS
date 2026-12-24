import { Request, Response } from 'express';
import { asyncHandler } from '@/utils/async-handler';
import { extractAuditContext } from '@/utils/audit-context';
import * as AttendanceService from '@/services/attendance.service';
import * as CorrectionService from '@/services/attendance-correction.service';
import * as AuditService from '@/services/audit.service';
import { AUDIT_ACTION } from '@/utils/constants';
import {
  scanBarcodeSchema,
  zoomWebhookPayloadSchema,
  manualAttendanceSchema,
  voidAttendanceSchema,
  attendanceIdParamSchema,
  videoAttendanceSchema,
  attendanceClassParamsSchema,
  attendanceSessionParamsSchema,
  attendanceStudentParamsSchema,
  attendanceQuerySchema,
} from '@/schemas/attendance.schema';
import { logger } from '@/config/logger';

// ─── POST /api/attendance/scan ───────────────────────────────
// Admin scans a student's QR/barcode at a physical institute
export const scanBarcode = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const input = scanBarcodeSchema.parse(req.body);
    const { attendance, context, outcome } = await AttendanceService.scanBarcode(input, req.user!, extractAuditContext(req));

    void AuditService.log({
      action: AUDIT_ACTION.ATTENDANCE_BARCODE,
      targetType: 'Attendance',
      targetId: attendance.id,
      metadata: {
        classSessionId: attendance.classSessionId,
        instituteId: input.instituteId,
        mode: input.classSessionId ? 'MANUAL_SESSION' : 'AUTO',
        source: input.source,
        enrollmentState: context.enrollmentState,
        warnings: context.warnings,
      },
      context: extractAuditContext(req),
    });

    res.status(200).json({
      status: 'success',
      data: { ...attendance, outcome, context },
      message: 'Attendance recorded successfully.',
    });
  },
);

// ─── POST /api/attendance/zoom-webhook ───────────────────────
// Zoom sends participant.joined events — no auth, verified by secret
export const handleZoomWebhook = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const body = req.body as Record<string, unknown>;

    // Only process participant.joined events
    if (body.event !== 'meeting.participant_joined') {
      res.status(200).json({ status: 'success', message: 'Event ignored.' });
      return;
    }

    const parsed = zoomWebhookPayloadSchema.safeParse(body);

    if (!parsed.success) {
      logger.warn({ errors: parsed.error.issues }, 'Invalid Zoom webhook payload — ignoring.');
      res.status(200).json({ status: 'success', message: 'Payload ignored.' });
      return;
    }

    const { payload } = parsed.data;
    const meetingId = String(payload.object.id);
    const participantEmail = payload.object.participant.email;
    const joinTime = payload.object.participant.join_time;

    await AttendanceService.handleZoomWebhook(meetingId, participantEmail, joinTime);

    // Always respond 200 to Zoom — even on errors, to prevent retries
    res.status(200).json({ status: 'success', message: 'Webhook processed.' });
  },
);

// ─── POST /api/attendance/manual ─────────────────────────────
// Front desk, owner or the owning teacher marks a student present, late or excused (within the correction windows)
export const markManualAttendance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const input = manualAttendanceSchema.parse(req.body);
    const attendance = await CorrectionService.markManualAttendance(input, req.user!, extractAuditContext(req));

    // The attendance writer records the change in its own transaction (ATTENDANCE_RECORDED, ATTENDANCE_STAFF_MARKED or ATTENDANCE_REINSTATED).

    res.status(200).json({
      status: 'success',
      data: attendance,
      message: 'Attendance manually recorded.',
    });
  },
);

// ─── POST /api/attendance/:id/void ───────────────────────────
// Undo a wrong attendance row without deleting it: who, when and why stay on the row.
export const voidAttendance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = attendanceIdParamSchema.parse(req.params);
    const input = voidAttendanceSchema.parse(req.body);
    const result = await CorrectionService.voidAttendance(id, input, req.user!, extractAuditContext(req));

    res.status(200).json({
      status: 'success',
      data: result,
      message: result.outcome === 'VOIDED' ? 'Attendance voided.' : 'Attendance was already voided.',
    });
  },
);

// ─── POST /api/attendance/video ──────────────────────────────
// Student watches a recorded video — log attendance for that session
export const markVideoAttendance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const input = videoAttendanceSchema.parse(req.body);
    const attendance = await AttendanceService.markVideoAttendance(
      req.user!,
      input.classSessionId,
    );

    res.status(200).json({
      status: 'success',
      data: attendance,
      message: 'Video attendance recorded.',
    });
  },
);

// ─── GET /api/attendance/session/:sessionId ──────────────────
// Get all attendance records for a specific class session
export const getAttendanceBySession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { sessionId } = attendanceSessionParamsSchema.parse(req.params);
    const records = await AttendanceService.getAttendanceBySession(sessionId, req.user!);

    res.status(200).json({
      status: 'success',
      data: records,
      count: records.length,
    });
  },
);

// ─── GET /api/attendance/class/:classId ──────────────────────
// Get attendance for all sessions in a course (paginated)
export const getAttendanceByCourse = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId } = attendanceClassParamsSchema.parse(req.params);
    const query = attendanceQuerySchema.parse(req.query);
    const { records, total } = await AttendanceService.getAttendanceByCourse(classId, query, req.user!);

    res.status(200).json({
      status: 'success',
      data: records,
      count: total,
      page: query.page,
      limit: query.limit,
    });
  },
);

// ─── GET /api/attendance/student/:userId ─────────────────────
// Get a student's attendance history (student sees own; owner and front desk any; a teacher only rows from their own courses)
export const getStudentAttendance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { userId } = attendanceStudentParamsSchema.parse(req.params);
    const query = attendanceQuerySchema.parse(req.query);
    const { records, total } = await AttendanceService.getStudentAttendance(
      userId,
      req.user!,
      query,
    );

    res.status(200).json({
      status: 'success',
      data: records,
      count: total,
      page: query.page,
      limit: query.limit,
    });
  },
);
