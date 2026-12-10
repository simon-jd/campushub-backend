import os from 'node:os';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import type { DatabaseConfig } from './config/environment';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './routes/auth.routes';
import { healthRouter } from './routes/health.routes';
import { reservationRouter } from './routes/reservation.routes';
import { resourceRouter } from './routes/resource.routes';

export interface AppOptions {
  // Absolute or relative directory containing the built client's index.html.
  clientDist?: string;
}

export function createApp(options: AppOptions = {}): Express {
  const application = express();
  // Do not advertise the framework and version to scanners.
  application.disable('x-powered-by');
  application.use('/api/v1', healthRouter);
  application.use('/api/v1', authRouter);
  application.use('/api/v1', resourceRouter);
  application.use('/api/v1', reservationRouter);
  if (options.clientDist !== undefined) {
    mountClient(application, options.clientDist);
  }
  application.use(notFoundHandler);
  application.use(errorHandler);
  return application;
}

// Same origin as the API, so the browser does not need CORS. API routes are already mounted.
function mountClient(application: Express, clientDist: string): void {
  application.use(express.static(clientDist, { index: false, redirect: false }));
  application.use((request: Request, response: Response, next: NextFunction): void => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      next();
      return;
    }
    if (request.path.startsWith('/api/')) {
      next();
      return;
    }
    response.sendFile(path.join(clientDist, 'index.html'), (error): void => {
      if (error !== undefined) {
        next(error);
      }
    });
  });
}

// Tests and local Vite dev use the default app, which does not serve a client build.
export const app = createApp();

// Database connection shell. Importing this module never connects; entry points call it with
// values from src/config so tests and scripts can choose an isolated database.
export async function connectDatabase(database: DatabaseConfig): Promise<void> {
  await mongoose.connect(database.uri, {
    dbName: database.dbName,
    serverSelectionTimeoutMS: 5000,
    // The driver otherwise loads `os` with a dynamic import() while building its handshake
    // metadata. That import fails inside Jest's VM sandbox, the handshake then omits the required
    // `driver` field, and MongoDB refuses the connection. Passing the module avoids the import.
    runtimeAdapters: { os },
  });
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
