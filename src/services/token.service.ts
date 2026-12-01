import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AuthConfig } from '../config/auth';
import type { AccessTokenClaims, IssuedToken } from '../interfaces/auth.interface';
import type { UserRole } from '../types/reservation';
import { isIdentifier, isRecord } from '../validation/reservation.validation';

// Minimal HS256 JSON Web Tokens built on node:crypto, so authentication adds no dependency.
// Only the one algorithm this server issues is accepted; the header's `alg` is checked against
// it rather than trusted, which rules out `alg: none` and algorithm-confusion tokens.
const ISSUER = 'campushub';
const HEADER = encodeSegment({ alg: 'HS256', typ: 'JWT' });
const MAX_TOKEN_LENGTH = 2048;

export function signAccessToken(
  userId: string,
  role: UserRole,
  config: AuthConfig,
  now: Date = new Date(),
): IssuedToken {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const claims: AccessTokenClaims = {
    iss: ISSUER,
    sub: userId,
    role,
    iat: issuedAt,
    exp: issuedAt + config.tokenTtlSeconds,
  };
  const unsigned = `${HEADER}.${encodeSegment(claims)}`;
  return {
    token: `${unsigned}.${sign(unsigned, config.jwtSecret)}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  };
}

// Returns the verified claims, or null for anything malformed, forged, or expired. Callers map
// null to 401 without learning which check failed.
export function verifyAccessToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): AccessTokenClaims | null {
  if (token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (header !== HEADER || payload === undefined || signature === undefined) return null;
  if (!signatureMatches(sign(`${header}.${payload}`, secret), signature)) return null;

  const claims = decodeSegment(payload);
  if (!isAccessTokenClaims(claims)) return null;
  const seconds = Math.floor(now.getTime() / 1000);
  if (claims.exp <= seconds || claims.iat > seconds + 60) return null;
  return claims;
}

function sign(input: string, secret: string): string {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

// Constant-time comparison, so response timing does not reveal how much of a forged signature
// was correct.
function signatureMatches(expected: string, actual: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return expectedBytes.length === actualBytes.length && timingSafeEqual(expectedBytes, actualBytes);
}

function encodeSegment(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeSegment(segment: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as unknown;
  } catch {
    return null;
  }
}

function isAccessTokenClaims(value: unknown): value is AccessTokenClaims {
  return (
    isRecord(value) &&
    value.iss === ISSUER &&
    isIdentifier(value.sub) &&
    (value.role === 'STUDENT' || value.role === 'ADMIN') &&
    Number.isSafeInteger(value.iat) &&
    Number.isSafeInteger(value.exp)
  );
}
