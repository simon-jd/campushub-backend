import fs from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { createApp, connectDatabase, disconnectDatabase } from './app';
import { loadAuthConfig } from './config/auth';
import { loadConfig } from './config/environment';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function closeDatabase(): void {
  disconnectDatabase().catch((error: unknown): void => {
    console.error('Unable to close the database connection:', describeError(error));
    process.exitCode = 1;
  });
}

function shutdown(server: Server): void {
  server.close((): void => {
    closeDatabase();
  });
}

// The security lint only accepts literal filenames. These are the two builds this process serves:
// `client/dist` from the repo working directory, and `/app/client/dist` inside the image.
function indexHtmlExists(
  indexHtml: 'client/dist/index.html' | '/app/client/dist/index.html',
): boolean {
  try {
    return indexHtml === 'client/dist/index.html'
      ? fs.statSync('client/dist/index.html').isFile()
      : fs.statSync('/app/client/dist/index.html').isFile();
  } catch {
    return false;
  }
}

function resolveClientDist(clientDist: string): string {
  const requested = path.resolve(clientDist);
  if (requested === path.resolve('client/dist') && indexHtmlExists('client/dist/index.html')) {
    return requested;
  }
  if (requested === '/app/client/dist' && indexHtmlExists('/app/client/dist/index.html')) {
    return requested;
  }
  throw new Error(
    'Invalid CLIENT_DIST: expected client/dist or /app/client/dist, and that directory must contain index.html.',
  );
}

async function start(): Promise<void> {
  const config = loadConfig(process.env);
  // Validated at startup so a missing JWT_SECRET stops the server instead of failing each request.
  loadAuthConfig(process.env);
  const clientDist =
    config.clientDist === undefined ? undefined : resolveClientDist(config.clientDist);
  const application = clientDist === undefined ? createApp() : createApp({ clientDist });
  // Connect first so the server never accepts requests it cannot persist.
  await connectDatabase(config.database);

  const server = application.listen(config.port, config.host);

  server.once('listening', (): void => {
    console.log(`CampusHub listening at http://${config.host}:${config.port}`);
  });

  server.on('error', (error: NodeJS.ErrnoException): void => {
    console.error('Unable to start CampusHub:', error.message);
    process.exitCode = 1;
    // An open database connection would otherwise keep the failed process alive.
    closeDatabase();
  });

  process.once('SIGINT', (): void => shutdown(server));
  process.once('SIGTERM', (): void => shutdown(server));
}

start().catch((error: unknown): void => {
  console.error('Unable to start CampusHub:', describeError(error));
  process.exitCode = 1;
  closeDatabase();
});
