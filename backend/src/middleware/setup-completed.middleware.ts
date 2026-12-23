import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { AppError } from '@/utils/app-error';

/**
 * Stops a student whose profile is incomplete (nobody can be reached, or a minor has no guardian who consented) from enrolling,
 * joining a live class, playing a recording or sitting an exam (decision D-IDENTITY-1). The flag arrives with the session
 * check, so this costs no query. It is the control; the browser redirect to the profile page is only a convenience.
 * Never put it on payment initiation: a parent must always be able to pay. Staff are not gated.
 */
export const requireSetupCompleted = (req: Request, _res: Response, next: NextFunction): void => {
  const user = req.user;
  if (!user) {
    next(new AppError('UNAUTHORIZED', 401, 'Authentication required. Please log in.'));
    return;
  }
  if (user.role === Role.STUDENT && user.setupCompleted !== true) {
    next(new AppError('PROFILE_INCOMPLETE', 403, 'Please complete your profile first: add a mobile number, and for a student under 18 ask the front desk to record a guardian.'));
    return;
  }
  next();
};
