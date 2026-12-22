import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { allowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { auditLogger } from './middleware/auditLogger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { referenceRouter } from './modules/reference/reference.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { purchasesRouter } from './modules/purchases/purchases.routes.js';
import { transfersRouter } from './modules/transfers/transfers.routes.js';
import { assignmentsRouter } from './modules/assignments/assignments.routes.js';
import { expendituresRouter } from './modules/expenditures/expenditures.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
    }),
  );

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Basic rate limiting (generous in dev/test, protective in prod)
  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: env.NODE_ENV === 'production' ? 300 : 2000,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'mams-api', timestamp: new Date().toISOString() });
  });

  // Persistent audit logging for all mutating API calls & security events
  app.use('/api/v1', auditLogger);

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', referenceRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/purchases', purchasesRouter);
  app.use('/api/v1/transfers', transfersRouter);
  app.use('/api/v1/assignments', assignmentsRouter);
  app.use('/api/v1/expenditures', expendituresRouter);
  app.use('/api/v1/audit-logs', auditRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
