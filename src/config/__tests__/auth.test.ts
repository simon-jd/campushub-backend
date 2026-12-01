import { loadAuthConfig, loadSeedAuthConfig } from '../auth';

// JWT_SECRET has no default and must be long enough that it cannot be guessed; token lifetimes are
// bounded because bearer tokens cannot be revoked. Errors must never echo the secret.
const SECRET = 's'.repeat(32);

describe('loadAuthConfig', () => {
  it('reads the secret and defaults the lifetime to one hour', () => {
    expect(loadAuthConfig({ JWT_SECRET: SECRET })).toEqual({
      jwtSecret: SECRET,
      tokenTtlSeconds: 3600,
    });
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['31 characters', 's'.repeat(31)],
  ])('refuses a JWT_SECRET that is %s', (_label, secret) => {
    const env = secret === undefined ? {} : { JWT_SECRET: secret };

    expect(() => loadAuthConfig(env)).toThrow(/JWT_SECRET/);
  });

  it('does not echo a rejected secret in the error', () => {
    const secret = 'short-but-secret-value';

    let message = '';
    try {
      loadAuthConfig({ JWT_SECRET: secret });
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain(secret);
  });

  it.each(['60', '900', '86400'])('accepts JWT_TTL_SECONDS=%s', (ttl) => {
    expect(loadAuthConfig({ JWT_SECRET: SECRET, JWT_TTL_SECONDS: ttl }).tokenTtlSeconds).toBe(
      Number(ttl),
    );
  });

  it.each(['59', '86401', '0', '-60', '3600.5', '1e3', ' 3600', '', 'one hour'])(
    'refuses JWT_TTL_SECONDS=%j',
    (ttl) => {
      expect(() => loadAuthConfig({ JWT_SECRET: SECRET, JWT_TTL_SECONDS: ttl })).toThrow(
        /JWT_TTL_SECONDS/,
      );
    },
  );
});

describe('loadSeedAuthConfig', () => {
  it('accepts a 12-character demo password', () => {
    expect(loadSeedAuthConfig({ DEMO_USER_PASSWORD: 'p'.repeat(12) })).toEqual({
      demoUserPassword: 'p'.repeat(12),
    });
  });

  it.each([undefined, 'p'.repeat(11), 'p'.repeat(129)])(
    'refuses a demo password of %p',
    (password) => {
      const env = password === undefined ? {} : { DEMO_USER_PASSWORD: password };
      expect(() => loadSeedAuthConfig(env)).toThrow(/DEMO_USER_PASSWORD/);
    },
  );
});
