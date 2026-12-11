import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { DatabaseClient } from './db/client.js';
import { createAuthRouter } from './routes/auth.js';
import { createOpeningsRouter } from './routes/openings.js';
import { createApplicationsRouter } from './routes/applications.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createAlertsRouter } from './routes/alerts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(db: DatabaseClient) {
  const app = express();

  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, dialect: db.dialect });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/openings', createOpeningsRouter(db));
  app.use('/api/applications', createApplicationsRouter(db));
  app.use('/api/dashboard', createDashboardRouter(db));
  app.use('/api/alerts', createAlertsRouter(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve built client assets in production when client/dist is present
  const clientDistPath = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    const message =
      err instanceof Error ? err.message : 'An unexpected server error occurred.';
    res.status(500).json({ error: message });
  });

  return app;
}
