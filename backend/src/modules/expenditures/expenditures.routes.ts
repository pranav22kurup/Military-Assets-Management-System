import { Router } from 'express';
import { z } from 'zod';
import { AssignmentStatus, MovementType, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { Errors } from '../../lib/errors.js';
import { assertAvailableStock, lockInventoryRow } from '../../lib/ledger.js';
import { buildPaginationMeta, paginationQuerySchema, parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { generateReference } from '../../lib/reference.js';
import { authenticate } from '../../middleware/auth.js';
import { assertBaseWriteAccess, authorizeRoles, resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const expendituresRouter = Router();

expendituresRouter.use(authenticate);
expendituresRouter.use(authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER));

const createExpenditureSchema = z.object({
  baseId: z.string().uuid(),
  equipmentTypeId: z.string().uuid(),
  assignmentId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().int().positive('Quantity must be greater than zero').max(1_000_000),
  reason: z.string().trim().min(3, 'Please specify a reason for expenditure').max(180),
  notes: z.string().trim().max(400).optional(),
  expendedAt: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

expendituresRouter.get(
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
        ? { expendedAt: { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { referenceNo: { contains: search, mode: 'insensitive' as const } },
              { reason: { contains: search, mode: 'insensitive' as const } },
              { equipmentType: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.expenditure.count({ where }),
      prisma.expenditure.findMany({
        where,
        include: {
          base: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          assignment: {
            select: {
              id: true,
              referenceNo: true,
              personnel: { select: { fullName: true, rank: true, serviceNumber: true } },
            },
          },
          createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
        },
        orderBy: [{ expendedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  }),
);

expendituresRouter.post(
  '/',
  validateBody(createExpenditureSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createExpenditureSchema>;
    assertBaseWriteAccess(req, body.baseId);

    const occurredAt = body.expendedAt
      ? parseDateStart(body.expendedAt) ?? new Date(body.expendedAt)
      : new Date();
    const referenceNo = generateReference('EXP', occurredAt);

    const created = await prisma.$transaction(async (tx) => {
      const inv = await lockInventoryRow(tx, body.baseId, body.equipmentTypeId);

      if (body.assignmentId) {
        const assignment = await tx.assignment.findUnique({ where: { id: body.assignmentId } });
        if (!assignment) throw Errors.notFound('Linked assignment record not found');
        if (assignment.baseId !== body.baseId || assignment.equipmentTypeId !== body.equipmentTypeId) {
          throw Errors.badRequest('Linked assignment must match the selected base and equipment type');
        }
        const outstanding = assignment.quantity - assignment.returnedQty - assignment.expendedQty;
        if (body.quantity > outstanding) {
          throw Errors.conflict(
            `Expenditure quantity (${body.quantity}) exceeds outstanding assigned quantity (${outstanding})`,
          );
        }

        const newExpendedQty = assignment.expendedQty + body.quantity;
        const remaining = assignment.quantity - assignment.returnedQty - newExpendedQty;
        await tx.assignment.update({
          where: { id: assignment.id },
          data: {
            expendedQty: newExpendedQty,
            status: remaining === 0 ? AssignmentStatus.RETURNED : AssignmentStatus.PARTIAL_RETURN,
            returnedAt: remaining === 0 ? occurredAt : assignment.returnedAt,
          },
        });

        await tx.baseInventory.update({
          where: { baseId_equipmentTypeId: { baseId: body.baseId, equipmentTypeId: body.equipmentTypeId } },
          data: {
            onHandQty: { decrement: body.quantity },
            assignedQty: { decrement: body.quantity },
          },
        });
      } else {
        assertAvailableStock(inv, body.quantity, 'unassigned stock');
        await tx.baseInventory.update({
          where: { baseId_equipmentTypeId: { baseId: body.baseId, equipmentTypeId: body.equipmentTypeId } },
          data: { onHandQty: { decrement: body.quantity } },
        });
      }

      const expenditure = await tx.expenditure.create({
        data: {
          referenceNo,
          baseId: body.baseId,
          equipmentTypeId: body.equipmentTypeId,
          assignmentId: body.assignmentId || null,
          quantity: body.quantity,
          reason: body.reason,
          notes: body.notes || null,
          expendedAt: occurredAt,
          createdById: req.user!.id,
        },
        include: {
          base: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          assignment: {
            select: {
              id: true,
              referenceNo: true,
              personnel: { select: { fullName: true, rank: true, serviceNumber: true } },
            },
          },
          createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
        },
      });

      await tx.inventoryLedger.create({
        data: {
          baseId: body.baseId,
          equipmentTypeId: body.equipmentTypeId,
          movementType: MovementType.EXPENDITURE,
          quantityDelta: -body.quantity,
          sourceTable: 'expenditures',
          sourceId: expenditure.id,
          referenceNo,
          occurredAt,
          createdById: req.user!.id,
        },
      });

      return expenditure;
    });

    req.auditMeta = { action: 'ASSET_EXPENDED', entityType: 'Expenditure', entityId: created.id };
    res.status(201).json({ data: created });
  }),
);
