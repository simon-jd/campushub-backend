import { createHmac } from 'node:crypto';
import type { AuthConfig } from '../../config/auth';
import {
  claimsFor,
  encodeSegment,
  forgeToken,
  HS256_HEADER,
  TEST_JWT_SECRET,
} from '../../test/auth';
import { signAccessToken, verifyAccessToken } from '../token.service';

// Unit tests for the hand-rolled HS256 JWT implementation. A fixed clock makes expiry exact.
const CONFIG: AuthConfig = { jwtSecret: TEST_JWT_SECRET, tokenTtlSeconds: 900 };
const NOW = new Date('2099-06-01T12:00:00.000Z');
const NOW_SECONDS = NOW.getTime() / 1000;

// Signs raw header and payload segments, for payloads that are not valid JSON objects.
function signedRaw(payload: string): string {
  const unsigned = `${encodeSegment(HS256_HEADER)}.${payload}`;
  return `${unsigned}.${createHmac('sha256', TEST_JWT_SECRET).update(unsigned).digest('base64url')}`;
}

function forged(payload: Record<string, unknown>, header = HS256_HEADER): string {
  return forgeToken({ header, payload, secret: TEST_JWT_SECRET });
}

describe('signAccessToken / verifyAccessToken — round trip', () => {
  it('verifies its own token and returns exactly the issued claims', () => {
    const issued = signAccessToken('alice', 'STUDENT', CONFIG, NOW);

    expect(verifyAccessToken(issued.token, TEST_JWT_SECRET, NOW)).toEqual({
      iss: 'campushub',
      sub: 'alice',
      role: 'STUDENT',
      iat: NOW_SECONDS,
      exp: NOW_SECONDS + 900,
    });
    expect(issued.expiresAt).toBe('2099-06-01T12:15:00.000Z');
  });

  it('carries the ADMIN role', () => {
    const issued = signAccessToken('staff-1', 'ADMIN', CONFIG, NOW);

    expect(verifyAccessToken(issued.token, TEST_JWT_SECRET, NOW)?.role).toBe('ADMIN');
  });

  it('produces three base64url segments with the fixed HS256 header', () => {
    const [header, payload, signature] = signAccessToken(
      'alice',
      'STUDENT',
      CONFIG,
      NOW,
    ).token.split('.');

    expect(header).toBe(encodeSegment({ alg: 'HS256', typ: 'JWT' }));
    expect(payload).toMatch(/^[\w-]+$/);
    expect(signature).toMatch(/^[\w-]{43}$/);
  });

  it('accepts a token built independently with the same secret (positive control for forgeries)', () => {
    expect(
      verifyAccessToken(forged(claimsFor('alice', 'STUDENT', NOW)), TEST_JWT_SECRET, NOW),
    ).toEqual(claimsFor('alice', 'STUDENT', NOW));
  });

  it('truncates a sub-second clock to whole seconds', () => {
    const issued = signAccessToken('alice', 'STUDENT', CONFIG, new Date(NOW.getTime() + 999));

    expect(verifyAccessToken(issued.token, TEST_JWT_SECRET, NOW)?.iat).toBe(NOW_SECONDS);
  });
});

describe('verifyAccessToken — expiry and clock skew', () => {
  const token = signAccessToken('alice', 'STUDENT', CONFIG, NOW).token;
  const at = (offsetSeconds: number): Date => new Date((NOW_SECONDS + offsetSeconds) * 1000);

  it('accepts the token one second before it expires', () => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(899))).not.toBeNull();
  });

  it('accepts the token 999 ms before the expiry second', () => {
    expect(
      verifyAccessToken(token, TEST_JWT_SECRET, new Date(at(900).getTime() - 1)),
    ).not.toBeNull();
  });

  it('rejects the token at exactly its exp second', () => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(900))).toBeNull();
  });

  it('rejects the token after it expires', () => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(901))).toBeNull();
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(86_400))).toBeNull();
  });

  it('tolerates up to 60 s of clock skew for a token issued in the future', () => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(-60))).not.toBeNull();
  });

  it('rejects a token issued more than 60 s in the future', () => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, at(-61))).toBeNull();
  });
});

describe('verifyAccessToken — forged and malformed tokens', () => {
  const valid = signAccessToken('alice', 'STUDENT', CONFIG, NOW).token;

  it('rejects a token signed with a different secret', () => {
    const other = signAccessToken(
      'alice',
      'STUDENT',
      {
        ...CONFIG,
        jwtSecret: 'a-completely-different-secret-0123456789',
      },
      NOW,
    ).token;

    expect(verifyAccessToken(other, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it('rejects its own token when verified with a different secret', () => {
    expect(verifyAccessToken(valid, `${TEST_JWT_SECRET}x`, NOW)).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['alg none', { alg: 'none', typ: 'JWT' }],
    ['alg NONE', { alg: 'NONE', typ: 'JWT' }],
    ['alg HS512', { alg: 'HS512', typ: 'JWT' }],
    ['alg RS256 (algorithm confusion)', { alg: 'RS256', typ: 'JWT' }],
    ['no alg', { typ: 'JWT' }],
    ['the same fields in another order', { typ: 'JWT', alg: 'HS256' }],
    ['an extra kid field', { alg: 'HS256', typ: 'JWT', kid: '../../dev/null' }],
  ])('rejects a correctly signed token whose header has %s', (_label, header) => {
    expect(
      verifyAccessToken(forged(claimsFor('alice', 'STUDENT', NOW), header), TEST_JWT_SECRET, NOW),
    ).toBeNull();
  });

  it('rejects an alg: none token with an empty signature', () => {
    const token = forgeToken({
      header: { alg: 'none', typ: 'JWT' },
      payload: claimsFor('alice', 'ADMIN', NOW),
      secret: null,
    });

    expect(verifyAccessToken(token, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it('rejects a payload changed to ADMIN without re-signing', () => {
    const [header, , signature] = valid.split('.');
    const tampered = `${String(header)}.${encodeSegment(claimsFor('alice', 'ADMIN', NOW))}.${String(signature)}`;

    expect(verifyAccessToken(tampered, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it('rejects a signature with one character changed', () => {
    const last = valid.at(-1) === 'A' ? 'B' : 'A';

    expect(verifyAccessToken(`${valid.slice(0, -1)}${last}`, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it.each([
    ['an empty string', ''],
    ['one segment', 'abc'],
    ['two segments', 'abc.def'],
    ['four segments', `${valid}.extra`],
    ['empty segments', '..'],
    ['a missing signature', valid.slice(0, valid.lastIndexOf('.') + 1)],
    ['a truncated signature', valid.slice(0, -4)],
    ['an over-long signature', `${valid}AAAA`],
    ['whitespace around the token', ` ${valid} `],
  ])('rejects %s', (_label, token) => {
    expect(verifyAccessToken(token, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it.each([
    ['standard base64 characters', 'eyJ+/='],
    ['non-JSON content', Buffer.from('not json').toString('base64url')],
    ['a JSON array', encodeSegment([claimsFor('alice', 'STUDENT', NOW)])],
    ['JSON null', encodeSegment(null)],
  ])('rejects a correctly signed payload made of %s', (_label, payload) => {
    // The signature is valid, so only decoding the payload can fail.
    expect(verifyAccessToken(signedRaw(payload), TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['another issuer', { iss: 'evil' }],
    ['no issuer', { iss: undefined }],
    ['an unknown role', { role: 'SUPERUSER' }],
    ['a lower-case role', { role: 'admin' }],
    ['a subject that is not an identifier', { sub: '{"$ne":null}' }],
    ['an empty subject', { sub: '' }],
    ['a numeric subject', { sub: 42 }],
    ['a string exp', { exp: String(NOW_SECONDS + 900) }],
    ['a fractional exp', { exp: NOW_SECONDS + 900.5 }],
    ['a missing exp', { exp: undefined }],
    ['a string iat', { iat: String(NOW_SECONDS) }],
  ])('rejects correctly signed claims with %s', (_label, changes) => {
    const payload = { ...claimsFor('alice', 'STUDENT', NOW), ...changes };

    expect(verifyAccessToken(forged(payload), TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it('rejects an otherwise valid token longer than 2048 characters', () => {
    const padded = forged({ ...claimsFor('alice', 'STUDENT', NOW), pad: 'x'.repeat(2_000) });

    expect(padded.length).toBeGreaterThan(2048);
    expect(verifyAccessToken(padded, TEST_JWT_SECRET, NOW)).toBeNull();
  });

  it('accepts the same extra claim when the token stays under the limit', () => {
    const padded = forged({ ...claimsFor('alice', 'STUDENT', NOW), pad: 'x'.repeat(100) });

    expect(padded.length).toBeLessThan(2048);
    expect(verifyAccessToken(padded, TEST_JWT_SECRET, NOW)?.sub).toBe('alice');
  });

  it('rejects a megabyte-long token quickly instead of hashing it', () => {
    const huge = `${valid}${'A'.repeat(1_000_000)}`;
    const started = Date.now();

    expect(verifyAccessToken(huge, TEST_JWT_SECRET, NOW)).toBeNull();
    expect(Date.now() - started).toBeLessThan(250);
  });
});
