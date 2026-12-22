import { Router } from 'express';
import { z } from 'zod';
import { AssignmentStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { Errors } from '../../lib/errors.js';
import { assertAvailableStock, lockInventoryRow } from '../../lib/ledger.js';
import { buildPaginationMeta, paginationQuerySchema, parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { generateReference } from '../../lib/reference.js';
import { authenticate } from '../../middleware/auth.js';
import { assertBaseWriteAccess, authorizeRoles, resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const assignmentsRouter = Router();

assignmentsRouter.use(authenticate);
assignmentsRouter.use(authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER));

const createAssignmentSchema = z.object({
  baseId: z.string().uuid(),
  equipmentTypeId: z.string().uuid(),
  personnelId: z.string().uuid(),
  quantity: z.coerce.number().int().positive('Quantity must be greater than zero').max(1_000_000),
  serialNo: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional(),
  assignedAt: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

const returnAssignmentSchema = z.object({
  quantity: z.coerce.number().int().positive('Return quantity must be greater than zero').max(1_000_000),
  notes: z.string().trim().max(400).optional(),
});

const assignmentInclude = {
  base: { select: { id: true, code: true, name: true } },
  equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
  personnel: { select: { id: true, serviceNumber: true, fullName: true, rank: true, unitName: true } },
  createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
} as const;

assignmentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const requestedBaseId = typeof req.query.baseId === 'string' && req.query.baseId ? req.query.baseId : undefined;
    const baseId = resolveScopedBaseId(req, requestedBaseId);
    const equipmentTypeId =
      typeof req.query.equipmentTypeId === 'string' && req.query.equipmentTypeId
        ? req.query.equipmentTypeId
        : undefined;
    const statusParam = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const status =
      statusParam && Object.values(AssignmentStatus).includes(statusParam as AssignmentStatus)
        ? (statusParam as AssignmentStatus)
        : undefined;
    const startDate = parseDateStart(typeof req.query.startDate === 'string' ? req.query.startDate : undefined);
    const endDate = parseDateEnd(typeof req.query.endDate === 'string' ? req.query.endDate : undefined);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const where = {
      ...(baseId ? { baseId } : {}),
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
      ...(status ? { status } : {}),
      ...(startDate || endDate
        ? { assignedAt: { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { referenceNo: { contains: search, mode: 'insensitive' as const } },
              { serialNo: { contains: search, mode: 'insensitive' as const } },
              { personnel: { fullName: { contains: search, mode: 'insensitive' as const } } },
              { personnel: { serviceNumber: { contains: search, mode: 'insensitive' as const } } },
              { equipmentType: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.assignment.count({ where }),
      prisma.assignment.findMany({
        where,
        include: assignmentInclude,
        orderBy: [{ assignedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const enriched = items.map((item) => ({
      ...item,
      outstandingQty: Math.max(0, item.quantity - item.returnedQty - item.expendedQty),
    }));

    res.json({ data: enriched, meta: buildPaginationMeta(page, limit, total) });
  }),
);

assignmentsRouter.post(
  '/',
  validateBody(createAssignmentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createAssignmentSchema>;
    assertBaseWriteAccess(req, body.baseId);

    const personnel = await prisma.personnel.findUnique({ where: { id: body.personnelId } });
    if (!personnel || !personnel.isActive) {
      throw Errors.notFound('Personnel record not found');
    }
    if (personnel.baseId !== body.baseId) {
      throw Errors.badRequest('Selected personnel member is not stationed at the specified base');
    }

    const assignedAt = body.assignedAt
      ? parseDateStart(body.assignedAt) ?? new Date(body.assignedAt)
      : new Date();
    const referenceNo = generateReference('ASG', assignedAt);

    const created = await prisma.$transaction(async (tx) => {
      const inv = await lockInventoryRow(tx, body.baseId, body.equipmentTypeId);
      assertAvailableStock(inv, body.quantity, 'unassigned stock');

      await tx.baseInventory.update({
        where: { baseId_equipmentTypeId: { baseId: body.baseId, equipmentTypeId: body.equipmentTypeId } },
        data: { assignedQty: { increment: body.quantity } },
      });

      return tx.assignment.create({
        data: {
          referenceNo,
          baseId: body.baseId,
          equipmentTypeId: body.equipmentTypeId,
          personnelId: body.personnelId,
          quantity: body.quantity,
          serialNo: body.serialNo || null,
          notes: body.notes || null,
          assignedAt,
          status: AssignmentStatus.ACTIVE,
          createdById: req.user!.id,
        },
        include: assignmentInclude,
      });
    });

    req.auditMeta = { action: 'ASSET_ASSIGNED', entityType: 'Assignment', entityId: created.id };
    res.status(201).json({ data: { ...created, outstandingQty: created.quantity } });
  }),
);

assignmentsRouter.post(
  '/:id/return',
  validateBody(returnAssignmentSchema),
  asyncHandler(async (req, res) => {
    const assignmentId = req.params.id;
    const { quantity, notes } = req.body as z.infer<typeof returnAssignmentSchema>;

    const existing = await prisma.assignment.findUnique({ where: { id: assignmentId } });
    if (!existing) throw Errors.notFound('Assignment record not found');

    assertBaseWriteAccess(req, existing.baseId);

    const updated = await prisma.$transaction(async (tx) => {
      await lockInventoryRow(tx, existing.baseId, existing.equipmentTypeId);

      const current = await tx.assignment.findUniqueOrThrow({ where: { id: assignmentId } });
      const outstanding = current.quantity - current.returnedQty - current.expendedQty;
      if (outstanding <= 0) {
        throw Errors.conflict('This assignment has no outstanding items to return');
      }
      if (quantity > outstanding) {
        throw Errors.conflict(
          `Return quantity (${quantity}) exceeds outstanding assigned quantity (${outstanding})`,
        );
      }

      const newReturnedQty = current.returnedQty + quantity;
      const newOutstanding = current.quantity - newReturnedQty - current.expendedQty;
      const newStatus =
        newOutstanding === 0 ? AssignmentStatus.RETURNED : AssignmentStatus.PARTIAL_RETURN;

      await tx.baseInventory.update({
        where: {
          baseId_equipmentTypeId: {
            baseId: current.baseId,
            equipmentTypeId: current.equipmentTypeId,
          },
        },
        data: { assignedQty: { decrement: quantity } },
      });

      return tx.assignment.update({
        where: { id: assignmentId },
        data: {
          returnedQty: newReturnedQty,
          status: newStatus,
          returnedAt: newStatus === AssignmentStatus.RETURNED ? new Date() : current.returnedAt,
          notes: notes ? `${current.notes ? `${current.notes} | ` : ''}Return: ${notes}` : current.notes,
        },
        include: assignmentInclude,
      });
    });

    req.auditMeta = { action: 'ASSIGNMENT_RETURNED', entityType: 'Assignment', entityId: updated.id };
    res.json({
      data: {
        ...updated,
        outstandingQty: Math.max(0, updated.quantity - updated.returnedQty - updated.expendedQty),
      },
    });
  }),
);
