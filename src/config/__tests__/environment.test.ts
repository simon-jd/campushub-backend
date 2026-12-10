import { loadConfig } from '../environment';

describe('loadConfig', () => {
  it('defaults the bind address to loopback and leaves the client build unset', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      host: '127.0.0.1',
      database: {
        uri: 'mongodb://127.0.0.1:27017',
        dbName: 'campushub',
      },
    });
  });

  it('accepts an IPv4 HOST and a client build directory', () => {
    expect(loadConfig({ HOST: '0.0.0.0', CLIENT_DIST: 'client/dist' }).host).toBe('0.0.0.0');
    expect(loadConfig({ HOST: 'localhost', CLIENT_DIST: 'client/dist' })).toMatchObject({
      host: 'localhost',
      clientDist: 'client/dist',
    });
  });

  it.each(['example.com', '256.0.0.1', '127.0.0.01', '::'])(
    'refuses HOST %s without echoing it',
    (host) => {
      let message = '';
      try {
        loadConfig({ HOST: host });
      } catch (error: unknown) {
        message = error instanceof Error ? error.message : '';
      }

      expect(message).toMatch(/HOST/);
      expect(message).not.toContain(host);
    },
  );

  it('treats an empty CLIENT_DIST as unset', () => {
    expect(loadConfig({ CLIENT_DIST: '' }).clientDist).toBeUndefined();
  });
});
