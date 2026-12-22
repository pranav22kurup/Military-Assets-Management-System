import type { Role } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { Errors } from '../lib/errors.js';

export function authorizeRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(Errors.unauthorized());
    }
    if (!allowedRoles.includes(req.user.role)) {
      req.auditMeta = {
        action: 'ACCESS_DENIED',
        entityType: 'Authorization',
      };
      return next(Errors.forbidden(`Role ${req.user.role} is not permitted for this operation`));
    }
    next();
  };
}

/**
 * Resolves the effective baseId filter for read endpoints:
 * - BASE_COMMANDER is always locked to their assigned base (403 if requesting another base).
 * - ADMIN and cross-base LOGISTICS_OFFICER can query any base or all bases (undefined).
 */
export function resolveScopedBaseId(req: Request, requestedBaseId?: string): string | undefined {
  const user = req.user;
  if (!user) {
    throw Errors.unauthorized();
  }
  if (user.role === 'BASE_COMMANDER') {
    if (!user.baseId) {
      throw Errors.forbidden('Base Commander account is missing an assigned base');
    }
    if (requestedBaseId && requestedBaseId !== user.baseId) {
      req.auditMeta = {
        action: 'BASE_SCOPE_DENIED',
        entityType: 'Base',
        entityId: requestedBaseId,
      };
      throw Errors.forbidden('Base Commanders may only access data for their assigned base');
    }
    return user.baseId;
  }
  return requestedBaseId || undefined;
}

/**
 * Verifies a user may mutate records targeting `targetBaseId`.
 */
export function assertBaseWriteAccess(req: Request, targetBaseId: string): void {
  const user = req.user;
  if (!user) {
    throw Errors.unauthorized();
  }
  if (user.role === 'BASE_COMMANDER') {
    if (!user.baseId || user.baseId !== targetBaseId) {
      req.auditMeta = {
        action: 'BASE_SCOPE_DENIED',
        entityType: 'Base',
        entityId: targetBaseId,
      };
      throw Errors.forbidden('Base Commanders may only perform operations for their assigned base');
    }
  }
}
