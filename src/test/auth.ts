import { createHmac } from 'node:crypto';
import { loadAuthConfig } from '../config/auth';
import { signAccessToken } from '../services/token.service';
import type { UserRole } from '../types/reservation';
import { isIdentifier, isRecord } from '../validation/reservation.validation';

// Test-only signing secret. It never reaches a real deployment: suites install it into
// process.env before the app reads JWT_SECRET through src/config/auth.ts.
export const TEST_JWT_SECRET = 'test-only-jwt-secret-0123456789abcdef';

export function useTestAuthSecret(): void {
  // ProcessEnv is declared readonly for application code; tests set it deliberately.
  Object.assign(process.env, { JWT_SECRET: TEST_JWT_SECRET });
}

// The Authorization header value for a token whose subject is `userId`.
export function bearer(userId: string, role: UserRole = 'STUDENT'): string {
  useTestAuthSecret();
  return `Bearer ${signAccessToken(userId, role, loadAuthConfig(process.env)).token}`;
}

export const TEST_ADMIN_ID = 'staff-1';

const USER_LISTING = '/reservations/user/';

// The Authorization header for a contract-suite request that acts as the user it concerns: the
// listed `:userId`, else the JSON body's userId. A request naming no valid user (an invalid body
// or path under test) acts as an ADMIN, who may address any user, so the ownership checks never
// mask the validation outcome being asserted. Status transitions name no user; pass their actor
// explicitly instead.
export function bearerFor(path: string, body: unknown): string {
  const route = path.split('?')[0] ?? '';
  const listed = route.startsWith(USER_LISTING)
    ? decodeURIComponent(route.slice(USER_LISTING.length))
    : undefined;
  const owner = listed ?? (isRecord(body) ? body.userId : undefined);
  return isIdentifier(owner) ? bearer(owner) : bearer(TEST_ADMIN_ID, 'ADMIN');
}

// The parts of a hand-built JWT. Security tests use it to produce tokens the server never issues:
// a foreign secret, a different `alg`, a doctored payload, or no signature at all.
export interface ForgedToken {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  // HMAC-SHA256 key for the signature segment; null leaves it empty, as an `alg: none` token does.
  secret: string | null;
}

export const HS256_HEADER: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' };

export function encodeSegment(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function forgeToken({ header, payload, secret }: ForgedToken): string {
  const unsigned = `${encodeSegment(header)}.${encodeSegment(payload)}`;
  const signature =
    secret === null ? '' : createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

// Claims shaped exactly like the ones the server issues, valid for an hour from `now`.
export function claimsFor(
  userId: string,
  role: UserRole = 'STUDENT',
  now: Date = new Date(),
): Record<string, unknown> {
  const iat = Math.floor(now.getTime() / 1000);
  return { iss: 'campushub', sub: userId, role, iat, exp: iat + 3600 };
}

// A correctly signed token whose lifetime ended a minute ago.
export function expiredBearer(userId: string, role: UserRole = 'STUDENT'): string {
  useTestAuthSecret();
  const config = loadAuthConfig(process.env);
  const issued = new Date(Date.now() - (config.tokenTtlSeconds + 60) * 1000);
  return `Bearer ${signAccessToken(userId, role, config, issued).token}`;
}
