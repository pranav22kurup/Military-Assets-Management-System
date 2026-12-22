import { Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { buildPaginationMeta, paginationQuerySchema, parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { authenticate } from '../../middleware/auth.js';
import { authorizeRoles } from '../../middleware/rbac.js';
import { asyncHandler } from '../../middleware/validate.js';

export const auditRouter = Router();

auditRouter.use(authenticate);
auditRouter.use(authorizeRoles(Role.ADMIN));

auditRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const action = typeof req.query.action === 'string' && req.query.action ? req.query.action.trim() : undefined;
    const method = typeof req.query.method === 'string' && req.query.method ? req.query.method.toUpperCase() : undefined;
    const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : undefined;
    const startDate = parseDateStart(typeof req.query.startDate === 'string' ? req.query.startDate : undefined);
    const endDate = parseDateEnd(typeof req.query.endDate === 'string' ? req.query.endDate : undefined);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const where = {
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
      ...(method ? { method } : {}),
      ...(userId ? { userId } : {}),
      ...(startDate || endDate
        ? { createdAt: { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' as const } },
              { path: { contains: search, mode: 'insensitive' as const } },
              { userEmail: { contains: search, mode: 'insensitive' as const } },
              { entityType: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: {
          user: { select: { id: true, fullName: true, rank: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  }),
);
