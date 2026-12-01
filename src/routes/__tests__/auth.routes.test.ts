import request from 'supertest';
import { app } from '../../app';
import { assertResponse } from '../../tests/contract.helper';
import { bodyRecord, createUser } from '../../test/factories';

// POST /api/v1/auth/login over real HTTP against the in-memory database. Every response is also
// checked against docs/openapi.json, so an undeclared status or body shape fails the test.
const LOGIN = '/api/v1/auth/login';
const PASSWORD = 'correct horse battery staple';

async function login(body: object): Promise<request.Response> {
  const response = await request(app).post(LOGIN).send(body);
  assertResponse(
    { status: response.status, body: response.body as unknown },
    '/auth/login',
    'post',
  );
  return response;
}

async function loginRaw(raw: string, contentType = 'application/json'): Promise<request.Response> {
  const response = await request(app).post(LOGIN).set('Content-Type', contentType).send(raw);
  assertResponse(
    { status: response.status, body: response.body as unknown },
    '/auth/login',
    'post',
  );
  return response;
}

beforeEach(async () => {
  await createUser({ id: 'alice', name: 'Alice Student', role: 'STUDENT', password: PASSWORD });
  await createUser({ id: 'staff-1', name: 'Front Desk', role: 'ADMIN', password: PASSWORD });
});

describe('POST /api/v1/auth/login — success', () => {
  it('returns 200 with a bearer token, its expiry and the public user fields', async () => {
    const before = Date.now();

    const response = await login({ userId: 'alice', password: PASSWORD });

    expect(response.status).toBe(200);
    const body = bodyRecord(response.body);
    expect(body).toEqual({
      token: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/) as unknown,
      tokenType: 'Bearer',
      expiresAt: expect.any(String) as unknown,
      user: { id: 'alice', name: 'Alice Student', role: 'STUDENT' },
    });
    // Default lifetime is one hour; allow for the request's own duration.
    const expiresAt = Date.parse(String(body.expiresAt));
    expect(expiresAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + 3_600_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 3_600_000);
    expect(response.get('Cache-Control')).toBe('no-store');
    expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|scrypt|horse/);
  });

  it('issues a token that authorizes the user on a protected route', async () => {
    const { token } = bodyRecord((await login({ userId: 'alice', password: PASSWORD })).body);

    const listed = await request(app)
      .get('/api/v1/reservations/user/alice')
      .set('Authorization', `Bearer ${String(token)}`);

    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([]);
  });

  it('issues a token limited to its own user for a STUDENT', async () => {
    const { token } = bodyRecord((await login({ userId: 'alice', password: PASSWORD })).body);

    const foreign = await request(app)
      .get('/api/v1/reservations/user/bob')
      .set('Authorization', `Bearer ${String(token)}`);

    expect(foreign.status).toBe(403);
  });

  it('carries the ADMIN role into the token for staff accounts', async () => {
    const response = await login({ userId: 'staff-1', password: PASSWORD });
    const { token, user } = bodyRecord(response.body);
    expect(bodyRecord(user).role).toBe('ADMIN');

    const foreign = await request(app)
      .get('/api/v1/reservations/user/bob')
      .set('Authorization', `Bearer ${String(token)}`);

    expect(foreign.status).toBe(200);
  });
});

describe('POST /api/v1/auth/login — 401 INVALID_CREDENTIALS', () => {
  it('rejects a wrong password and an unknown user with identical bodies', async () => {
    const wrongPassword = await login({ userId: 'alice', password: 'not the password' });
    const unknownUser = await login({ userId: 'mallory', password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'The user ID or password is incorrect.',
    });
    // No account enumeration: the two failures are indistinguishable to the client.
    expect(unknownUser.body).toEqual(wrongPassword.body);
    expect(unknownUser.headers['content-type']).toBe(wrongPassword.headers['content-type']);
  });

  it.each([
    ['a password differing only in case', PASSWORD.toUpperCase()],
    ['the password with a trailing space', `${PASSWORD} `],
    ['a prefix of the password', PASSWORD.slice(0, -1)],
  ])('rejects %s', async (_label, password) => {
    const response = await login({ userId: 'alice', password });

    expect(response.status).toBe(401);
    expect(bodyRecord(response.body).code).toBe('INVALID_CREDENTIALS');
  });

  it('treats the userId as case-sensitive', async () => {
    const response = await login({ userId: 'ALICE', password: PASSWORD });

    expect(response.status).toBe(401);
  });
});

describe('POST /api/v1/auth/login — 400 VALIDATION_ERROR', () => {
  it('rejects an operator object as the userId instead of matching any user', async () => {
    const response = await loginRaw('{"userId":{"$ne":null},"password":"x"}');

    expect(response.status).toBe(400);
    expect(bodyRecord(response.body).code).toBe('VALIDATION_ERROR');
  });

  it.each<[string, object]>([
    ['an operator object as the password', { userId: 'alice', password: { $gt: '' } }],
    ['a $regex userId', { userId: { $regex: '.*' }, password: PASSWORD }],
    ['an extra field', { userId: 'alice', password: PASSWORD, role: 'ADMIN' }],
    ['a missing password', { userId: 'alice' }],
    ['a missing userId', { password: PASSWORD }],
    ['an empty password', { userId: 'alice', password: '' }],
    ['a password over 128 characters', { userId: 'alice', password: 'x'.repeat(129) }],
    ['a non-string password', { userId: 'alice', password: 12345 }],
    ['an operator-shaped string userId', { userId: '{"$ne":null}', password: PASSWORD }],
    ['an array userId', { userId: ['alice'], password: PASSWORD }],
    ['a JSON array body', [{ userId: 'alice', password: PASSWORD }]],
  ])('rejects %s', async (_label, body) => {
    const response = await login(body);

    expect(response.status).toBe(400);
    expect(bodyRecord(response.body).code).toBe('VALIDATION_ERROR');
  });

  it('rejects a __proto__ key sent as raw JSON', async () => {
    const response = await loginRaw(
      `{"userId":"alice","password":${JSON.stringify(PASSWORD)},"__proto__":{"role":"ADMIN"}}`,
    );

    expect(response.status).toBe(400);
  });

  it('rejects malformed JSON', async () => {
    const response = await loginRaw('{"userId": ');

    expect(response.status).toBe(400);
    expect(bodyRecord(response.body).code).toBe('VALIDATION_ERROR');
  });

  it('rejects query parameters, which could otherwise smuggle credentials into logs', async () => {
    const response = await request(app)
      .post(`${LOGIN}?password=${encodeURIComponent(PASSWORD)}`)
      .send({ userId: 'alice', password: PASSWORD });

    expect(response.status).toBe(400);
  });
});

describe('POST /api/v1/auth/login — transport errors', () => {
  it('returns 415 for a non-JSON body', async () => {
    const response = await loginRaw(`userId=alice&password=${PASSWORD}`, 'text/plain');

    expect(response.status).toBe(415);
    expect(bodyRecord(response.body).code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('returns 415 for a form-encoded body', async () => {
    const response = await loginRaw(
      `userId=alice&password=${encodeURIComponent(PASSWORD)}`,
      'application/x-www-form-urlencoded',
    );

    expect(response.status).toBe(415);
  });

  it('returns 413 for a body over 16 KiB', async () => {
    const response = await login({ userId: 'alice', password: 'x'.repeat(20_000) });

    expect(response.status).toBe(413);
    expect(bodyRecord(response.body).code).toBe('PAYLOAD_TOO_LARGE');
  });
});
