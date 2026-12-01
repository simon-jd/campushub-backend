import type { NextFunction, Request, Response } from 'express';
import { loadAuthConfig } from '../config/auth';
import type { AuthLocals } from '../interfaces/auth.interface';
import { verifyAccessToken } from '../services/token.service';
import type { ErrorResponse, UserRole } from '../types/reservation';
import { readActor } from '../validation/auth.validation';

// Generic over route parameters so the same middleware composes with any Controller's params.
type AuthRequest<P> = Request<P, ErrorResponse, unknown>;
type AuthResponse = Response<ErrorResponse, AuthLocals>;
type AuthMiddleware = <P>(
  request: AuthRequest<P>,
  response: AuthResponse,
  next: NextFunction,
) => void;

const BEARER = /^Bearer ([A-Za-z0-9._-]+)$/;

// Verifies `Authorization: Bearer <JWT>` and stores the caller on `response.locals.actor`.
// Every failure is the same 401, so clients cannot probe which part of a token was wrong.
export function requireAuth<P>(
  request: AuthRequest<P>,
  response: AuthResponse,
  next: NextFunction,
): void {
  const header = request.get('authorization');
  const token = header === undefined ? undefined : BEARER.exec(header)?.[1];
  // The secret is read per request through src/config so a missing JWT_SECRET fails closed (500).
  const claims =
    token === undefined ? null : verifyAccessToken(token, loadAuthConfig(process.env).jwtSecret);
  if (claims === null) {
    response
      .status(401)
      .set('WWW-Authenticate', 'Bearer realm="campushub"')
      .json({ code: 'UNAUTHORIZED', message: 'A valid bearer token is required.' });
    return;
  }
  response.locals.actor = { userId: claims.sub, role: claims.role };
  next();
}

// Role-based access control for staff-only routes such as confirming a reservation.
export function requireRole(role: UserRole): AuthMiddleware {
  return <P>(_request: AuthRequest<P>, response: AuthResponse, next: NextFunction): void => {
    if (readActor(response.locals).role !== role) {
      forbid(response);
      return;
    }
    next();
  };
}

// Blocks IDOR on routes addressed by `:userId`: the token's subject must be that user, unless
// the caller is an ADMIN. Ownership of an individual reservation needs its stored owner, so the
// cancel route enforces that inside the Service's conditional update instead (see
// updateReservationStatus), which also closes the check-then-act race.
export function requireSelfOrAdmin(
  request: AuthRequest<Record<string, string>>,
  response: AuthResponse,
  next: NextFunction,
): void {
  const actor = readActor(response.locals);
  if (actor.role !== 'ADMIN' && request.params.userId !== actor.userId) {
    forbid(response);
    return;
  }
  next();
}

function forbid(response: AuthResponse): void {
  response
    .status(403)
    .json({ code: 'FORBIDDEN', message: 'You are not allowed to access this resource.' });
}
