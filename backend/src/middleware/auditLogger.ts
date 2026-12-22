import type { NextFunction, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { logger } from '../config/logger.js';
import { redactSensitive } from '../lib/redact.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function inferAction(req: Request, statusCode: number): string {
  if (req.auditMeta?.action) return req.auditMeta.action;
  if (statusCode === 401) return 'UNAUTHORIZED_REQUEST';
  if (statusCode === 403) return 'FORBIDDEN_REQUEST';
  return `${req.method}_${req.baseUrl}${req.path}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 64);
}

/**
 * Records all mutating API requests (and denied/unauthorized security events)
 * into `audit_logs` with sensitive fields redacted.
 */
export function auditLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = Date.now();

  res.on('finish', () => {
    const isMutating = MUTATING_METHODS.has(req.method);
    const isSecurityEvent = res.statusCode === 401 || res.statusCode === 403;
    const isExplicitlyTagged = Boolean(req.auditMeta?.action);

    if (!isMutating && !isSecurityEvent && !isExplicitlyTagged) {
      return;
    }

    const durationMs = Date.now() - startedAt;
    const sanitizedBody = req.body && Object.keys(req.body as object).length > 0
      ? (redactSensitive(req.body) as Prisma.InputJsonValue)
      : undefined;

    const action = inferAction(req, res.statusCode);
    const fullPath = `${req.originalUrl || req.path}`.split('?')[0];

    void prisma.auditLog
      .create({
        data: {
          userId: req.user?.id ?? null,
          userEmail: req.user?.email ?? (typeof (req.body as Record<string, unknown>)?.email === 'string'
            ? String((req.body as Record<string, unknown>).email)
            : null),
          userRole: req.user?.role ?? null,
          method: req.method,
          path: fullPath.slice(0, 255),
          action,
          entityType: req.auditMeta?.entityType ?? null,
          entityId: req.auditMeta?.entityId ?? null,
          requestBody: sanitizedBody,
          statusCode: res.statusCode,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
          durationMs,
        },
      })
      .catch((err) => {
        logger.error({ err, action, path: fullPath }, 'Failed to persist audit log');
      });
  });

  next();
}
