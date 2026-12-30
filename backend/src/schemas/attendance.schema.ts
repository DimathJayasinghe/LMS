import { z } from 'zod';
import { scanCodeSchema } from './scan-code.schema';

// ─── Barcode Scan ────────────────────────────────────────────
// No classSessionId means auto mode: the student's own open session at the branch is found (D-OPS-3).
// overrideReason is the owner's reason for scanning outside the window (D-ACCESS-3); it only makes sense for a chosen session.
export const scanBarcodeSchema = z
  .object({
    barcode: scanCodeSchema.min(3, 'Barcode must be at least 3 characters.').max(64),
    classSessionId: z.string().uuid('Invalid class session ID.').optional(),
    instituteId: z.string().uuid('Invalid institute ID.'),
    source: z.enum(['BARCODE', 'QR']).default('BARCODE'),
    overrideReason: z.string().trim().min(3, 'Give a reason of at least 3 characters.').max(300).optional(),
  })
  .refine((scan) => scan.overrideReason === undefined || scan.classSessionId !== undefined, {
    message: 'An override reason needs a chosen class session.',
    path: ['overrideReason'],
  });

export type ScanBarcodeInput = z.infer<typeof scanBarcodeSchema>;

// ─── Zoom Webhook Payload ────────────────────────────────────
// Zoom sends different field names depending on the event type.
// We accept the meeting ID and identify the student by email or user ID.
export const zoomWebhookPayloadSchema = z.object({
  event: z.string().min(1),
  payload: z.object({
    object: z.object({
      id: z.union([z.string(), z.number()]).transform(String),
      participant: z.object({
        user_id: z.string().optional(),
        user_name: z.string().optional(),
        email: z.string().email().optional(),
        join_time: z.coerce.date().optional(),
      }),
    }),
  }),
});

export type ZoomWebhookPayload = z.infer<typeof zoomWebhookPayloadSchema>;

// ─── Manual Attendance ───────────────────────────────────────
// Admin/Super Admin can manually mark attendance for a student
// A mark is PRESENT unless the staff member says LATE or EXCUSED; who may set which, and for how long, is the correction policy.
export const manualAttendanceSchema = z.object({
  userId: z.string().uuid('Invalid user ID.'),
  classSessionId: z.string().uuid('Invalid class session ID.'),
  status: z.enum(['PRESENT', 'LATE', 'EXCUSED']).optional(),
  // Where the desk is marking from; checked against the session like a scan. The class page sends none.
  instituteId: z.string().uuid('Invalid institute ID.').optional(),
});

export type ManualAttendanceInput = z.infer<typeof manualAttendanceSchema>;

// The minimum reason length is the owner's setting (checked in the service, 422); the schema only bounds it.
export const voidAttendanceSchema = z.object({
  reason: z.string().trim().min(1, 'Give a reason.').max(300),
});

export type VoidAttendanceInput = z.infer<typeof voidAttendanceSchema>;

export const attendanceIdParamSchema = z.object({
  id: z.string().uuid('Invalid attendance ID.'),
});

// ─── Video Attendance ────────────────────────────────────────
// Attendance logged when a student watches a recorded video
export const videoAttendanceSchema = z.object({
  classSessionId: z.string().uuid('Invalid class session ID.'),
});

export type VideoAttendanceInput = z.infer<typeof videoAttendanceSchema>;

// ─── Query / Params ──────────────────────────────────────────
export const attendanceClassParamsSchema = z.object({
  classId: z.string().uuid('Invalid class ID.'),
});

export const attendanceSessionParamsSchema = z.object({
  sessionId: z.string().uuid('Invalid session ID.'),
});

export const attendanceStudentParamsSchema = z.object({
  userId: z.string().uuid('Invalid user ID.'),
});

export const attendanceQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export type AttendanceQuery = z.infer<typeof attendanceQuerySchema>;
