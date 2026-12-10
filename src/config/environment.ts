// The only module that reads environment variables. Defaults are local development values.
const DEFAULT_PORT = '3000';
const DEFAULT_MONGODB_URI = 'mongodb://127.0.0.1:27017';
const DEFAULT_MONGODB_DB_NAME = 'campushub';

export interface DatabaseConfig {
  uri: string;
  dbName: string;
}

export interface AppConfig {
  port: number;
  // Loopback unless a container or host sets HOST. Never default to every interface.
  host: string;
  database: DatabaseConfig;
  // Built Vite client to serve on this same origin. Unset during Vite dev.
  clientDist?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const clientDist = parseClientDist(env.CLIENT_DIST);
  return {
    port: parsePort(env.PORT ?? DEFAULT_PORT),
    host: parseHost(env.HOST ?? '127.0.0.1'),
    database: {
      uri: parseMongoUri(env.MONGODB_URI ?? DEFAULT_MONGODB_URI),
      dbName: parseDbName(env.MONGODB_DB_NAME ?? DEFAULT_MONGODB_DB_NAME),
    },
    ...(clientDist === undefined ? {} : { clientDist }),
  };
}

function isIpv4Octet(value: string | undefined): boolean {
  if (value === undefined || !/^(0|[1-9]\d{0,2})$/.test(value)) {
    return false;
  }
  return Number(value) <= 255;
}

function parseHost(value: string): string {
  if (value === 'localhost') {
    return value;
  }
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  const valid =
    match !== null &&
    isIpv4Octet(match[1]) &&
    isIpv4Octet(match[2]) &&
    isIpv4Octet(match[3]) &&
    isIpv4Octet(match[4]);
  // Do not echo the rejected value: it may have been copied from a connection string.
  if (!valid) {
    throw new Error('Invalid HOST: expected localhost or an IPv4 address.');
  }
  return value;
}

function parseClientDist(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  if (/[\0\r\n]/.test(value)) {
    throw new Error('Invalid CLIENT_DIST: expected a filesystem path.');
  }
  return value;
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid PORT: expected an integer between 1 and 65535.');
  }
  return port;
}

function parseMongoUri(value: string): string {
  // The URI may contain credentials, so the error never echoes it.
  if (!/^mongodb(\+srv)?:\/\/\S+$/.test(value)) {
    throw new Error(
      'Invalid MONGODB_URI: expected a mongodb:// or mongodb+srv:// connection string.',
    );
  }
  return value;
}

function parseDbName(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(value)) {
    throw new Error(
      'Invalid MONGODB_DB_NAME: expected 1-63 letters, digits, underscores, or hyphens.',
    );
  }
  return value;
}
