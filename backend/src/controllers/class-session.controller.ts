import { Request, Response } from 'express';
import { asyncHandler } from '@/utils/async-handler';
import { extractAuditContext } from '@/utils/audit-context';
import * as ClassSessionService from '@/services/class-session.service';
import * as CancellationService from '@/services/class-session-cancel.service';
import * as AuditService from '@/services/audit.service';
import { AUDIT_ACTION } from '@/utils/constants';
import {
  classSessionParamsSchema,
  createClassSessionSchema,
  listClassSessionsQuerySchema,
  sessionReasonSchema,
  updateClassSessionSchema,
} from '@/schemas/class-session.schema';
import { classIdParamSchema } from '@/schemas/class.schema';

export const createClassSession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId } = classIdParamSchema.parse(req.params);
    const input = createClassSessionSchema.parse(req.body);
    const session = await ClassSessionService.createClassSession(classId, input, req.user!);

    void AuditService.log({
      action: AUDIT_ACTION.SESSION_CREATED,
      description: `Session "${session.title}" created`,
      targetType: 'ClassSession',
      targetId: session.id,
      context: extractAuditContext(req),
    });

    res.status(201).json({
      status: 'success',
      data: session,
      message: 'Class session created successfully.',
    });
  },
);

export const listClassSessions = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId } = classIdParamSchema.parse(req.params);
    const query = listClassSessionsQuerySchema.parse(req.query);
    const sessions = await ClassSessionService.listClassSessions(classId, query, req.user!);

    res.status(200).json({
      status: 'success',
      data: sessions,
      count: sessions.length,
    });
  },
);

export const getClassSessionById = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId, sessionId } = classSessionParamsSchema.parse(req.params);
    const session = await ClassSessionService.getClassSessionById(
      classId,
      sessionId,
      req.user!,
    );

    res.status(200).json({
      status: 'success',
      data: session,
    });
  },
);

export const updateClassSession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId, sessionId } = classSessionParamsSchema.parse(req.params);
    const input = updateClassSessionSchema.parse(req.body);
    const session = await ClassSessionService.updateClassSession(classId, sessionId, input, req.user!, extractAuditContext(req));

    void AuditService.log({
      action: AUDIT_ACTION.SESSION_UPDATED,
      targetType: 'ClassSession',
      targetId: sessionId,
      context: extractAuditContext(req),
    });

    res.status(200).json({
      status: 'success',
      data: session,
      message: 'Class session updated successfully.',
    });
  },
);

export const deleteClassSession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId, sessionId } = classSessionParamsSchema.parse(req.params);
    const session = await ClassSessionService.deleteClassSession(classId, sessionId, req.user!);

    void AuditService.log({
      action: AUDIT_ACTION.SESSION_DELETED,
      description: `Session "${session.title}" soft-deleted`,
      targetType: 'ClassSession',
      targetId: sessionId,
      context: extractAuditContext(req),
    });

    res.status(200).json({
      status: 'success',
      data: session,
      message: 'Class session deleted successfully.',
    });
  },
);

export const cancelClassSession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId, sessionId } = classSessionParamsSchema.parse(req.params);
    const { reason } = sessionReasonSchema.parse(req.body);
    const session = await CancellationService.cancelClassSession(classId, sessionId, reason, req.user!, extractAuditContext(req));

    res.status(200).json({ status: 'success', data: session, message: 'Class session cancelled.' });
  },
);

export const restoreClassSession = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { classId, sessionId } = classSessionParamsSchema.parse(req.params);
    const { reason } = sessionReasonSchema.parse(req.body);
    const session = await CancellationService.restoreClassSession(classId, sessionId, reason, req.user!, extractAuditContext(req));

    res.status(200).json({ status: 'success', data: session, message: 'Class session restored.' });
  },
);
