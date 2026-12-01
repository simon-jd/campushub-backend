import request from 'supertest';
import { app } from '../../app';
import {
  bearer,
  claimsFor,
  encodeSegment,
  expiredBearer,
  forgeToken,
  HS256_HEADER,
  TEST_JWT_SECRET,
  useTestAuthSecret,
} from '../../test/auth';
import {
  absentId,
  at,
  bodyId,
  bodyRecord,
  createResource,
  HOUR,
  seedReservation,
} from '../../test/factories';
import { assertResponse } from '../../tests/contract.helper';
import type { CreateReservationRequest, Reservation } from '../../types/reservation';

// Lab 10 security regression suite: authentication, object-level authorization (IDOR) and
// NoSQL-injection / parameter-pollution defenses, exercised over real HTTP. Each response is also
// checked against docs/openapi.json, so a status the contract does not declare fails the test.
const API = '/api/v1';
const RESERVATIONS = `${API}/reservations`;
const ADMIN = 'staff-1';
const UNAUTHORIZED = { code: 'UNAUTHORIZED', message: 'A valid bearer token is required.' };
const FORBIDDEN_CODE = 'FORBIDDEN';

type Method = 'get' | 'post' | 'patch';

interface ProtectedRoute {
  label: string;
  method: Method;
  path: string;
  contractPath: string;
}

function checked(response: request.Response, contractPath: string, method: Method): void {
  assertResponse({ status: response.status, body: response.body as unknown }, contractPath, method);
}

function start(method: Method, path: string): request.Test {
  switch (method) {
    case 'get':
      return request(app).get(path);
    case 'post':
      return request(app).post(path);
    case 'patch':
      return request(app).patch(path);
  }
}

function booking(resourceId: string, userId: string, start = 0): CreateReservationRequest {
  return { resourceId, userId, startTime: at(start), endTime: at(start + HOUR) };
}

async function create(body: object, authorization: string): Promise<request.Response> {
  const response = await request(app)
    .post(RESERVATIONS)
    .set('Authorization', authorization)
    .send(body);
  checked(response, '/reservations', 'post');
  return response;
}

async function createRaw(raw: string, authorization: string): Promise<request.Response> {
  const response = await request(app)
    .post(RESERVATIONS)
    .set('Authorization', authorization)
    .set('Content-Type', 'application/json')
    .send(raw);
  checked(response, '/reservations', 'post');
  return response;
}

async function list(userId: string, authorization: string, query = ''): Promise<request.Response> {
  const response = await request(app)
    .get(`${RESERVATIONS}/user/${userId}${query}`)
    .set('Authorization', authorization);
  checked(response, '/reservations/user/{userId}', 'get');
  return response;
}

async function transition(
  id: string,
  action: 'cancel' | 'confirm',
  authorization: string,
  query = '',
): Promise<request.Response> {
  const response = await request(app)
    .patch(`${RESERVATIONS}/${id}/${action}${query}`)
    .set('Authorization', authorization);
  checked(response, `/reservations/{id}/${action}`, 'patch');
  return response;
}

async function statusOf(userId: string, id: string): Promise<string> {
  const response = await list(userId, bearer(userId));
  const found = (response.body as unknown[]).map(bodyRecord).find((item) => item.id === id);
  return String(found?.status);
}

describe('authentication — every reservation route rejects a bad or missing token', () => {
  const routes: readonly ProtectedRoute[] = [
    {
      label: 'POST /reservations',
      method: 'post',
      path: RESERVATIONS,
      contractPath: '/reservations',
    },
    {
      label: 'GET /reservations/user/:userId',
      method: 'get',
      path: `${RESERVATIONS}/user/alice`,
      contractPath: '/reservations/user/{userId}',
    },
    {
      label: 'PATCH /reservations/:id/cancel',
      method: 'patch',
      path: `${RESERVATIONS}/${absentId()}/cancel`,
      contractPath: '/reservations/{id}/cancel',
    },
    {
      label: 'PATCH /reservations/:id/confirm',
      method: 'patch',
      path: `${RESERVATIONS}/${absentId()}/confirm`,
      contractPath: '/reservations/{id}/confirm',
    },
  ];

  // A valid alice token whose payload is swapped for one claiming ADMIN, keeping the signature.
  function tamperedToken(): string {
    const [header, , signature] = bearer('alice').slice('Bearer '.length).split('.');
    return `Bearer ${String(header)}.${encodeSegment(claimsFor('alice', 'ADMIN'))}.${String(signature)}`;
  }

  const badHeaders: readonly [string, () => string | undefined][] = [
    ['no Authorization header', (): undefined => undefined],
    ['a Basic scheme', (): string => `Basic ${Buffer.from('alice:password').toString('base64')}`],
    ['the Bearer scheme with no token', (): string => 'Bearer '],
    ['a token without the Bearer scheme', (): string => bearer('alice').slice('Bearer '.length)],
    ['a garbage token', (): string => 'Bearer not.a.jwt'],
    ['a random string', (): string => 'Bearer abcdef'],
    [
      'a token signed with another secret',
      (): string =>
        `Bearer ${forgeToken({
          header: HS256_HEADER,
          payload: claimsFor('alice'),
          secret: 'another-secret-that-is-at-least-32-characters',
        })}`,
    ],
    ['an expired token', (): string => expiredBearer('alice')],
    [
      'an alg: none token',
      (): string =>
        `Bearer ${forgeToken({
          header: { alg: 'none', typ: 'JWT' },
          payload: claimsFor('alice', 'ADMIN'),
          secret: null,
        })}`,
    ],
    [
      'a token whose header names another algorithm',
      (): string =>
        `Bearer ${forgeToken({
          header: { alg: 'HS512', typ: 'JWT' },
          payload: claimsFor('alice'),
          secret: TEST_JWT_SECRET,
        })}`,
    ],
    ['a payload changed to ADMIN without re-signing', tamperedToken],
    [
      'a correctly signed token from another issuer',
      (): string =>
        `Bearer ${forgeToken({
          header: HS256_HEADER,
          payload: { ...claimsFor('alice'), iss: 'evil' },
          secret: TEST_JWT_SECRET,
        })}`,
    ],
    ['two tokens in one header', (): string => `${bearer('alice')}, ${bearer('alice')}`],
  ];

  describe.each(routes)('$label', ({ method, path, contractPath }) => {
    it.each(badHeaders)('returns 401 with WWW-Authenticate for %s', async (_label, header) => {
      const value = header();
      let pending = start(method, path);
      if (value !== undefined) pending = pending.set('Authorization', value);

      const response = await pending;

      expect(response.status).toBe(401);
      expect(response.body).toEqual(UNAUTHORIZED);
      expect(response.get('WWW-Authenticate')).toBe('Bearer realm="campushub"');
      checked(response, contractPath, method);
    });
  });

  it('authenticates before validating, so an anonymous invalid body is 401, not 400', async () => {
    const response = await request(app).post(RESERVATIONS).send({ nonsense: true });

    expect(response.status).toBe(401);
    checked(response, '/reservations', 'post');
  });

  it('accepts a valid token so the 401s above are not false positives', async () => {
    const response = await list('alice', bearer('alice'));

    expect(response.status).toBe(200);
  });

  it('accepts a hand-built token signed with the server secret, so the forgeries fail for their flaw alone', async () => {
    const token = forgeToken({
      header: HS256_HEADER,
      payload: claimsFor('alice'),
      secret: TEST_JWT_SECRET,
    });

    const response = await list('alice', `Bearer ${token}`);

    expect(response.status).toBe(200);
  });

  it('keeps the catalog and health check public', async () => {
    expect((await request(app).get(`${API}/resources`)).status).toBe(200);
    expect((await request(app).get(`${API}/health`)).status).toBe(200);
  });

  it('fails closed with 500 when JWT_SECRET is missing, rather than skipping verification', async () => {
    const authorization = bearer('alice');
    jest.spyOn(console, 'error').mockImplementation((): void => undefined);
    Reflect.deleteProperty(process.env, 'JWT_SECRET');
    try {
      const response = await list('alice', authorization);

      expect(response.status).toBe(500);
      expect(bodyRecord(response.body).code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(response.body)).not.toContain('JWT_SECRET');
    } finally {
      useTestAuthSecret();
    }
  });
});

describe('authorization — students reach only their own reservations (IDOR)', () => {
  let resourceId: string;
  let bobsReservation: Reservation;

  beforeEach(async () => {
    resourceId = (await createResource()).id;
    const created = await create(booking(resourceId, 'bob'), bearer('bob'));
    expect(created.status).toBe(201);
    bobsReservation = {
      ...booking(resourceId, 'bob'),
      id: bodyId(created.body),
      status: 'CONFIRMED',
    };
  });

  it('forbids listing another student’s reservations (403)', async () => {
    const response = await list('bob', bearer('alice'));

    expect(response.status).toBe(403);
    expect(bodyRecord(response.body).code).toBe(FORBIDDEN_CODE);
    expect(JSON.stringify(response.body)).not.toContain(bobsReservation.id);
  });

  it('forbids listing with a status filter too', async () => {
    const response = await list('bob', bearer('alice'), '?status=CONFIRMED');

    expect(response.status).toBe(403);
  });

  it('treats the user id as case-sensitive when checking ownership', async () => {
    const response = await list('ALICE', bearer('alice'));

    expect(response.status).toBe(403);
  });

  it('forbids creating a reservation under another userId (403) and stores nothing', async () => {
    const response = await create(booking(resourceId, 'bob', 4 * HOUR), bearer('alice'));

    expect(response.status).toBe(403);
    expect(bodyRecord(response.body).code).toBe(FORBIDDEN_CODE);
    expect((await list('bob', bearer('bob'))).body).toEqual([bobsReservation]);
  });

  it('still reports an invalid body as 400 before checking the userId', async () => {
    const response = await create(
      { ...booking(resourceId, 'bob', 4 * HOUR), endTime: at(0) },
      bearer('alice'),
    );

    expect(response.status).toBe(400);
  });

  it('does not let even an ADMIN book under another user’s id', async () => {
    const response = await create(booking(resourceId, 'bob', 4 * HOUR), bearer(ADMIN, 'ADMIN'));

    expect(response.status).toBe(403);
  });

  it('hides another student’s reservation on cancel (404) and leaves it CONFIRMED', async () => {
    const response = await transition(bobsReservation.id, 'cancel', bearer('alice'));

    expect(response.status).toBe(404);
    expect(bodyRecord(response.body).code).toBe('RESERVATION_NOT_FOUND');
    expect(await statusOf('bob', bobsReservation.id)).toBe('CONFIRMED');
  });

  it('answers a foreign reservation exactly like an absent one, so ids cannot be probed', async () => {
    const foreign = await transition(bobsReservation.id, 'cancel', bearer('alice'));
    const absent = await transition(absentId(), 'cancel', bearer('alice'));

    expect(foreign.status).toBe(absent.status);
    expect(foreign.body).toEqual(absent.body);
  });

  it('hides a foreign reservation even after its owner cancelled it (404, not 409)', async () => {
    expect((await transition(bobsReservation.id, 'cancel', bearer('bob'))).status).toBe(200);

    const response = await transition(bobsReservation.id, 'cancel', bearer('alice'));

    expect(response.status).toBe(404);
  });

  it('lets the owner cancel their own reservation', async () => {
    const response = await transition(bobsReservation.id, 'cancel', bearer('bob'));

    expect(response.status).toBe(200);
    expect(bodyRecord(response.body).status).toBe('CANCELLED');
  });

  it('lets an ADMIN list another user’s reservations', async () => {
    const response = await list('bob', bearer(ADMIN, 'ADMIN'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual([bobsReservation]);
  });

  it('lets an ADMIN cancel another user’s reservation', async () => {
    const response = await transition(bobsReservation.id, 'cancel', bearer(ADMIN, 'ADMIN'));

    expect(response.status).toBe(200);
    expect(bodyRecord(response.body)).toEqual({ ...bobsReservation, status: 'CANCELLED' });
  });

  it('forbids a STUDENT from confirming, even their own PENDING reservation (403)', async () => {
    const pending = await seedReservation(resourceId, {
      userId: 'alice',
      startTime: at(6 * HOUR),
      endTime: at(7 * HOUR),
    });

    const response = await transition(pending.id, 'confirm', bearer('alice'));

    expect(response.status).toBe(403);
    expect(bodyRecord(response.body).code).toBe(FORBIDDEN_CODE);
    expect(await statusOf('alice', pending.id)).toBe('PENDING');
  });

  it('checks the role before anything else on confirm, so a student learns nothing about ids', async () => {
    const response = await transition(absentId(), 'confirm', bearer('alice'));

    expect(response.status).toBe(403);
  });

  it('lets an ADMIN confirm a PENDING reservation', async () => {
    const pending = await seedReservation(resourceId, {
      userId: 'alice',
      startTime: at(6 * HOUR),
      endTime: at(7 * HOUR),
    });

    const response = await transition(pending.id, 'confirm', bearer(ADMIN, 'ADMIN'));

    expect(response.status).toBe(200);
    expect(bodyRecord(response.body)).toEqual({ ...pending, status: 'CONFIRMED' });
  });
});

describe('NoSQL injection and parameter pollution', () => {
  const JSON_KEY_MESSAGE =
    'JSON field names must not start with $, contain ., or name an object prototype.';
  let resourceId: string;

  beforeEach(async () => {
    resourceId = (await createResource()).id;
  });

  afterEach(async () => {
    // Nothing that was rejected may have been stored.
    expect((await list('alice', bearer('alice'))).body).toEqual([]);
  });

  it.each<[string, object]>([
    ['a top-level $where key', { $where: 'sleep(1000)' }],
    ['a top-level $set key', { $set: { status: 'CONFIRMED' } }],
    ['a dotted key', { 'userId.x': 'alice' }],
    ['a nested operator', { meta: { $ne: null } }],
    ['an operator inside an array', { tags: [{ $gt: '' }] }],
  ])('rejects a body with %s (400)', async (_label, extra) => {
    const response = await create({ ...booking(resourceId, 'alice'), ...extra }, bearer('alice'));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'VALIDATION_ERROR', message: JSON_KEY_MESSAGE });
  });

  it.each<[string, object]>([
    ['userId', { userId: { $ne: null } }],
    ['resourceId', { resourceId: { $gt: '' } }],
    ['startTime', { startTime: { $lt: at(0) } }],
  ])('rejects an operator object as the %s (400)', async (_label, override) => {
    const response = await create(
      { ...booking(resourceId, 'alice'), ...override },
      bearer('alice'),
    );

    expect(response.status).toBe(400);
    expect(bodyRecord(response.body).code).toBe('VALIDATION_ERROR');
  });

  it.each([
    ['__proto__', '"__proto__":{"isAdmin":true}'],
    ['constructor', '"constructor":{"prototype":{"isAdmin":true}}'],
    ['nested __proto__', '"meta":{"__proto__":{"isAdmin":true}}'],
  ])('rejects a raw JSON body carrying a %s key (400)', async (_label, fragment) => {
    const json = JSON.stringify(booking(resourceId, 'alice'));
    const raw = `${json.slice(0, -1)},${fragment}}`;

    const response = await createRaw(raw, bearer('alice'));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'VALIDATION_ERROR', message: JSON_KEY_MESSAGE });
    const probe: Record<string, unknown> = {};
    expect(probe.isAdmin).toBeUndefined();
  });

  it('rejects a deeply nested body (400) without crashing', async () => {
    let nested: object = { leaf: true };
    for (let depth = 0; depth < 20; depth += 1) nested = { next: nested };

    const response = await create({ ...booking(resourceId, 'alice'), nested }, bearer('alice'));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The JSON body is nested too deeply.',
    });
  });

  it('survives thousands of nested arrays within the size limit (400, not 500)', async () => {
    const levels = 5_000;

    const response = await createRaw(`${'['.repeat(levels)}${']'.repeat(levels)}`, bearer('alice'));

    expect(response.status).toBe(400);
  });

  it.each([
    ['?status[$ne]=CANCELLED', 'an operator in brackets'],
    ['?$where=1', 'a $where parameter'],
    ['?status=PENDING&status=CONFIRMED', 'a duplicated parameter'],
    ['?status.x=PENDING', 'a dotted parameter name'],
    ['?__proto__=PENDING', 'a __proto__ parameter'],
    ['?status=CONFIRMED&$gt=', 'an operator next to a valid filter'],
  ])('rejects %s on the user listing (%s)', async (query) => {
    const response = await list('alice', bearer('alice'), query);

    expect(response.status).toBe(400);
    expect(bodyRecord(response.body).code).toBe('VALIDATION_ERROR');
  });

  it.each(['?type[$ne]=ROOM', '?$where=1', '?type=ROOM&type=LAB', '?isAvailable.x=true'])(
    'rejects %s on the public catalog',
    async (query) => {
      const response = await request(app).get(`${API}/resources${query}`);

      expect(response.status).toBe(400);
      checked(response, '/resources', 'get');
    },
  );

  it.each(['?$where=1', '?force=1&force=2'])('rejects %s on a status transition', async (query) => {
    const response = await transition(absentId(), 'cancel', bearer('alice'), query);

    expect(response.status).toBe(400);
  });

  it('rejects an operator query on create', async () => {
    const response = await request(app)
      .post(`${RESERVATIONS}?$where=1`)
      .set('Authorization', bearer('alice'))
      .send(booking(resourceId, 'alice'));

    expect(response.status).toBe(400);
    checked(response, '/reservations', 'post');
  });
});
