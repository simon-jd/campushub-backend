import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../app';

const clientDist = path.join(__dirname, 'fixtures/client');

describe('built client on the API origin', () => {
  const client = request(createApp({ clientDist }));

  it('serves index.html for /', async () => {
    const response = await client.get('/');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/html/);
    expect(response.text).toContain('CampusHub fixture');
  });

  it('serves a static asset', async () => {
    const response = await client.get('/asset.txt');

    expect(response.status).toBe(200);
    expect(response.text).toContain('fixture-asset');
  });

  it('falls back to index.html for a client path', async () => {
    const response = await client.get('/bookings');

    expect(response.status).toBe(200);
    expect(response.text).toContain('CampusHub fixture');
  });

  it('keeps unknown API paths on the JSON 404 handler', async () => {
    const response = await client.get('/api/v1/missing');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/json/);
    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    });
  });

  it('does not serve the client for POST /', async () => {
    const response = await client.post('/');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('still returns health as JSON', async () => {
    const response = await client.get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });
});
