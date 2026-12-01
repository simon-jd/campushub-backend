import express from 'express';
import type { Request, Response } from 'express';
import request from 'supertest';
import type { Actor, AuthLocals } from '../../interfaces/auth.interface';
import { bearer, expiredBearer } from '../../test/auth';
import { errorHandler } from '../errorHandler';
import { requireAuth, requireRole, requireSelfOrAdmin } from '../auth';

// The auth middleware in isolation. Each fixture route reports the actor requireAuth stored, so
// the tests can see exactly who the middleware decided the caller is.
function reportActor(_request: Request, response: Response<Actor, AuthLocals>): void {
  response.json(response.locals.actor);
}

const fixture = express();
fixture.get('/me', requireAuth, reportActor);
fixture.get('/staff', requireAuth, requireRole('ADMIN'), reportActor);
fixture.get('/users/:userId', requireAuth, requireSelfOrAdmin, reportActor);
// A route that forgot requireAuth: the role check must fail closed, not run anonymously.
fixture.get('/misconfigured', requireRole('ADMIN'), reportActor);
fixture.use(errorHandler);

describe('requireAuth', () => {
  it('stores the verified subject and role on response.locals.actor', async () => {
    const response = await request(fixture).get('/me').set('Authorization', bearer('alice'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ userId: 'alice', role: 'STUDENT' });
  });

  it.each([
    ['a missing header', undefined],
    ['an empty header', ''],
    ['a lone scheme', 'Bearer'],
    ['a double space after the scheme', `Bearer  ${bearer('alice').slice('Bearer '.length)}`],
    ['characters outside base64url', 'Bearer abc.def.gh+/'],
  ])('answers 401 for %s', async (_label, header) => {
    let pending = request(fixture).get('/me');
    if (header !== undefined) pending = pending.set('Authorization', header);

    const response = await pending;

    expect(response.status).toBe(401);
    expect(response.get('WWW-Authenticate')).toBe('Bearer realm="campushub"');
  });

  it('answers 401 for an expired token', async () => {
    const response = await request(fixture).get('/me').set('Authorization', expiredBearer('alice'));

    expect(response.status).toBe(401);
  });

  it('returns one identical body for every failure, so callers cannot probe which check failed', async () => {
    const bodies = await Promise.all(
      [undefined, 'Bearer x.y.z', expiredBearer('alice')].map(async (header) => {
        let pending = request(fixture).get('/me');
        if (header !== undefined) pending = pending.set('Authorization', header);
        return (await pending).body as unknown;
      }),
    );

    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
  });
});

describe('requireRole', () => {
  it('lets the named role through', async () => {
    const response = await request(fixture)
      .get('/staff')
      .set('Authorization', bearer('staff-1', 'ADMIN'));

    expect(response.status).toBe(200);
  });

  it('answers 403 FORBIDDEN for another role', async () => {
    const response = await request(fixture).get('/staff').set('Authorization', bearer('alice'));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      code: 'FORBIDDEN',
      message: 'You are not allowed to access this resource.',
    });
  });

  it('fails closed with 500 when mounted without requireAuth', async () => {
    jest.spyOn(console, 'error').mockImplementation((): void => undefined);

    const response = await request(fixture)
      .get('/misconfigured')
      .set('Authorization', bearer('staff-1', 'ADMIN'));

    expect(response.status).toBe(500);
  });
});

describe('requireSelfOrAdmin', () => {
  it('lets a student address their own :userId', async () => {
    const response = await request(fixture)
      .get('/users/alice')
      .set('Authorization', bearer('alice'));

    expect(response.status).toBe(200);
  });

  it('answers 403 when a student addresses another :userId', async () => {
    const response = await request(fixture).get('/users/bob').set('Authorization', bearer('alice'));

    expect(response.status).toBe(403);
  });

  it('compares the decoded path parameter, so encoding cannot bypass the check', async () => {
    const response = await request(fixture)
      .get('/users/%61lice')
      .set('Authorization', bearer('bob'));

    expect(response.status).toBe(403);
  });

  it('lets an ADMIN address any :userId', async () => {
    const response = await request(fixture)
      .get('/users/bob')
      .set('Authorization', bearer('staff-1', 'ADMIN'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ userId: 'staff-1', role: 'ADMIN' });
  });
});
