import { Role } from '@prisma/client';

/** Payload encoded inside the JWT access token */
export interface JwtPayload {
  userId: string;
  role: Role;
  /** `User.tokenVersion` read with the credential; any later bump makes this token dead. Absent on tokens issued before the field existed (read as 0). */
  tokenVersion?: number;
  /** The organization the token was issued for. Absent on tokens issued before the field existed (read as the default one). */
  organizationId?: string;
}

/** Authenticated user attached to req.user by verifyToken middleware */
export interface AuthenticatedUser {
  userId: string;
  role: Role;
  /** The account's profile-complete flag, read with the session check. Set by `verifyToken`; only `requireSetupCompleted` reads it. */
  setupCompleted?: boolean;
  /** Set by `verifyToken`, after it matched the organization being served. Never taken from request input. */
  organizationId?: string;
}

/**
 * Extends Express Request to include the authenticated user.
 * After verifyToken middleware runs, req.user is guaranteed to exist.
 */
declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      rawBody?: string;
    }
  }
}
