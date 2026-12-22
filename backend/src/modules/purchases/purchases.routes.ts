import { Router } from 'express';
import { z } from 'zod';
import { MovementType, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { lockInventoryRow } from '../../lib/ledger.js';
import { buildPaginationMeta, paginationQuerySchema, parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { generateReference } from '../../lib/reference.js';
import { authenticate } from '../../middleware/auth.js';
import { assertBaseWriteAccess, authorizeRoles, resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const purchasesRouter = Router();

purchasesRouter.use(authenticate);
purchasesRouter.use(authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER, Role.LOGISTICS_OFFICER));

const createPurchaseSchema = z.object({
  baseId: z.string().uuid(),
  equipmentTypeId: z.string().uuid(),
  quantity: z.coerce.number().int().positive('Quantity must be greater than zero').max(1_000_000),
  unitCost: z.coerce.number().nonnegative().max(100_000_000).optional(),
  supplier: z.string().trim().min(2).max(120),
  assetSerials: z.string().trim().max(240).optional(),
  notes: z.string().trim().max(400).optional(),
  purchasedAt: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

purchasesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const requestedBaseId = typeof req.query.baseId === 'string' && req.query.baseId ? req.query.baseId : undefined;
    const baseId = resolveScopedBaseId(req, requestedBaseId);
    const equipmentTypeId =
      typeof req.query.equipmentTypeId === 'string' && req.query.equipmentTypeId
        ? req.query.equipmentTypeId
        : undefined;
    const startDate = parseDateStart(typeof req.query.startDate === 'string' ? req.query.startDate : undefined);
    const endDate = parseDateEnd(typeof req.query.endDate === 'string' ? req.query.endDate : undefined);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const where = {
      ...(baseId ? { baseId } : {}),
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
      ...(startDate || endDate
        ? { purchasedAt: { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { referenceNo: { contains: search, mode: 'insensitive' as const } },
              { supplier: { contains: search, mode: 'insensitive' as const } },
              { assetSerials: { contains: search, mode: 'insensitive' as const } },
              { equipmentType: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.purchase.count({ where }),
      prisma.purchase.findMany({
        where,
        include: {
          base: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
        },
        orderBy: [{ purchasedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  }),
);

purchasesRouter.post(
  '/',
  validateBody(createPurchaseSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPurchaseSchema>;
    assertBaseWriteAccess(req, body.baseId);

    const occurredAt = body.purchasedAt
      ? parseDateStart(body.purchasedAt) ?? new Date(body.purchasedAt)
      : new Date();
    const referenceNo = generateReference('PO', occurredAt);

    const created = await prisma.$transaction(async (tx) => {
      await lockInventoryRow(tx, body.baseId, body.equipmentTypeId);

      const purchase = await tx.purchase.create({
        data: {
          referenceNo,
          baseId: body.baseId,
          equipmentTypeId: body.equipmentTypeId,
          quantity: body.quantity,
          unitCost: body.unitCost !== undefined ? body.unitCost.toFixed(2) : null,
          supplier: body.supplier,
          assetSerials: body.assetSerials || null,
          notes: body.notes || null,
          purchasedAt: occurredAt,
          createdById: req.user!.id,
        },
        include: {
          base: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
        },
      });

      await tx.inventoryLedger.create({
        data: {
          baseId: body.baseId,
          equipmentTypeId: body.equipmentTypeId,
          movementType: MovementType.PURCHASE,
          quantityDelta: body.quantity,
          sourceTable: 'purchases',
          sourceId: purchase.id,
          referenceNo,
          occurredAt,
          createdById: req.user!.id,
        },
      });

      await tx.baseInventory.update({
        where: { baseId_equipmentTypeId: { baseId: body.baseId, equipmentTypeId: body.equipmentTypeId } },
        data: { onHandQty: { increment: body.quantity } },
      });

      return purchase;
    });

    req.auditMeta = { action: 'PURCHASE_RECORDED', entityType: 'Purchase', entityId: created.id };
    res.status(201).json({ data: created });
  }),
);
