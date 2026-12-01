// Authentication settings. Like environment.ts, this is the only place that reads these
// variables. JWT_SECRET has no default: a guessable fallback would let anyone mint tokens.
const DEFAULT_TOKEN_TTL_SECONDS = '3600';
const MIN_SECRET_LENGTH = 32;

export interface AuthConfig {
  jwtSecret: string;
  tokenTtlSeconds: number;
}

export interface SeedAuthConfig {
  demoUserPassword: string;
}

export function loadAuthConfig(env: NodeJS.ProcessEnv): AuthConfig {
  return {
    jwtSecret: parseSecret(env.JWT_SECRET),
    tokenTtlSeconds: parseTtl(env.JWT_TTL_SECONDS ?? DEFAULT_TOKEN_TTL_SECONDS),
  };
}

// Only `npm run seed` needs the demo password, so the API itself starts without it.
export function loadSeedAuthConfig(env: NodeJS.ProcessEnv): SeedAuthConfig {
  const password = env.DEMO_USER_PASSWORD;
  if (password === undefined || password.length < 12 || password.length > 128) {
    // Never echo the value: it is a credential.
    throw new Error('Invalid or missing DEMO_USER_PASSWORD: expected 12-128 characters.');
  }
  return { demoUserPassword: password };
}

function parseSecret(value: string | undefined): string {
  if (value === undefined || value.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `Invalid or missing JWT_SECRET: expected at least ${String(MIN_SECRET_LENGTH)} characters.`,
    );
  }
  return value;
}

function parseTtl(value: string): number {
  const ttl = Number(value);
  // Between one minute and one day: long-lived bearer tokens cannot be revoked.
  if (!/^\d+$/.test(value) || !Number.isInteger(ttl) || ttl < 60 || ttl > 86_400) {
    throw new Error('Invalid JWT_TTL_SECONDS: expected an integer between 60 and 86400.');
  }
  return ttl;
}
