import express, { json } from 'express';
import type { Request, Response } from 'express';
import request from 'supertest';
import { rejectUnsafeInput } from '../sanitize';

// rejectUnsafeInput in isolation: a fixture app runs the same JSON parser as the real routes, then
// the guard, then a handler that only reports that the request got through.
interface Passed {
  passed: true;
}

const fixture = express();
fixture.use(json({ limit: '16kb' }), rejectUnsafeInput);
fixture.all('/echo', (_request: Request, response: Response<Passed>): void => {
  response.json({ passed: true });
});

// Builds `count` nested objects: { next: { next: ... { leaf: true } } }.
function nest(count: number): object {
  let value: object = { leaf: true };
  for (let level = 1; level < count; level += 1) value = { next: value };
  return value;
}

async function postBody(body: object): Promise<request.Response> {
  return request(fixture).post('/echo').send(body);
}

describe('rejectUnsafeInput — JSON bodies', () => {
  it.each<[string, object]>([
    ['a flat reservation-shaped body', { resourceId: 'abc', userId: 'alice', note: '$5 deposit' }],
    ['values that look like operators', { userId: '$ne', filter: '{"$gt":""}', path: 'a.b' }],
    ['arrays of plain values', { tags: ['a', 'b', 1, null] }],
    ['keys that merely contain $ or proto words', { price$: 1, protoType: 2, my__proto__x: 3 }],
    ['eight nested objects', nest(8)],
  ])('lets %s through', async (_label, body) => {
    const response = await postBody(body);

    expect(response.status).toBe(200);
  });

  it.each<[string, object]>([
    ['a top-level operator key', { $where: '1' }],
    ['an operator key nested in an object', { a: { b: { $ne: null } } }],
    ['an operator key inside an array element', { list: [{ ok: 1 }, { $gt: '' }] }],
    ['an operator key in a top-level array', [{ $or: [] }]],
    ['a dotted key', { 'profile.role': 'ADMIN' }],
    ['a dotted key deep in the body', { a: [{ 'b.c': 1 }] }],
    ['a constructor key', { constructor: { prototype: { polluted: true } } }],
    ['a prototype key', { prototype: {} }],
  ])('rejects %s', async (_label, body) => {
    const response = await postBody(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'JSON field names must not start with $, contain ., or name an object prototype.',
    });
  });

  it('rejects a __proto__ key, which only raw JSON can carry', async () => {
    const response = await request(fixture)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"safe":1,"__proto__":{"polluted":true}}');

    expect(response.status).toBe(400);
    const probe: Record<string, unknown> = {};
    expect(probe.polluted).toBeUndefined();
  });

  it('rejects nine nested objects as too deep', async () => {
    const response = await postBody(nest(9));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The JSON body is nested too deeply.',
    });
  });

  it('counts arrays toward the depth limit', async () => {
    const response = await request(fixture)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('[[[[[[[[[1]]]]]]]]]');

    expect(response.status).toBe(400);
  });

  it('ignores a request with no body at all', async () => {
    expect((await request(fixture).get('/echo')).status).toBe(200);
  });
});

describe('rejectUnsafeInput — query strings', () => {
  it.each(['', '?status=PENDING', '?type=ROOM&isAvailable=true', '?q=%24ne', '?q=a.b'])(
    'lets %j through',
    async (query) => {
      expect((await request(fixture).get(`/echo${query}`)).status).toBe(200);
    },
  );

  it.each([
    ['?$where=1', 'Query parameter names must not contain $ or . characters.'],
    ['?%24where=1', 'Query parameter names must not contain $ or . characters.'],
    ['?a.b=1', 'Query parameter names must not contain $ or . characters.'],
    ['?__proto__=1', 'Query parameter names must not contain $ or . characters.'],
    ['?constructor=1', 'Query parameter names must not contain $ or . characters.'],
    ['?status=A&status=B', 'Each query parameter may appear only once.'],
    ['?status=A&status=A', 'Each query parameter may appear only once.'],
  ])('rejects %s', async (query, message) => {
    const response = await request(fixture).get(`/echo${query}`);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'VALIDATION_ERROR', message });
  });

  it('checks the query before the body', async () => {
    const response = await request(fixture).post('/echo?a=1&a=2').send({ $where: '1' });

    expect(bodyMessage(response.body)).toBe('Each query parameter may appear only once.');
  });
});

function bodyMessage(body: unknown): unknown {
  return typeof body === 'object' && body !== null && 'message' in body ? body.message : undefined;
}
