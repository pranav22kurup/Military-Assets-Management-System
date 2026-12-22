import { Router } from 'express';
import { z } from 'zod';
import { MovementType, Role, TransferStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { Errors } from '../../lib/errors.js';
import { assertAvailableStock, lockInventoryRow } from '../../lib/ledger.js';
import { buildPaginationMeta, paginationQuerySchema, parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { generateReference } from '../../lib/reference.js';
import { authenticate } from '../../middleware/auth.js';
import { assertBaseWriteAccess, authorizeRoles, resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const transfersRouter = Router();

transfersRouter.use(authenticate);
transfersRouter.use(authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER, Role.LOGISTICS_OFFICER));

const createTransferSchema = z
  .object({
    fromBaseId: z.string().uuid(),
    toBaseId: z.string().uuid(),
    equipmentTypeId: z.string().uuid(),
    quantity: z.coerce.number().int().positive('Quantity must be greater than zero').max(1_000_000),
    notes: z.string().trim().max(400).optional(),
  })
  .refine((data) => data.fromBaseId !== data.toBaseId, {
    message: 'Source base and destination base must be different',
    path: ['toBaseId'],
  });

const decisionSchema = z.object({
  decisionNotes: z.string().trim().max(400).optional(),
});

const transferInclude = {
  fromBase: { select: { id: true, code: true, name: true } },
  toBase: { select: { id: true, code: true, name: true } },
  equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
  createdBy: { select: { id: true, fullName: true, rank: true, role: true } },
  approvedBy: { select: { id: true, fullName: true, rank: true, role: true } },
} as const;

transfersRouter.get(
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
    const direction = typeof req.query.direction === 'string' ? req.query.direction.toLowerCase() : '';
    const startDate = parseDateStart(typeof req.query.startDate === 'string' ? req.query.startDate : undefined);
    const endDate = parseDateEnd(typeof req.query.endDate === 'string' ? req.query.endDate : undefined);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const status =
      statusParam && Object.values(TransferStatus).includes(statusParam as TransferStatus)
        ? (statusParam as TransferStatus)
        : undefined;

    const baseFilter = baseId
      ? direction === 'in'
        ? { toBaseId: baseId }
        : direction === 'out'
          ? { fromBaseId: baseId }
          : { OR: [{ fromBaseId: baseId }, { toBaseId: baseId }] }
      : {};

    const where = {
      ...baseFilter,
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
      ...(status ? { status } : {}),
      ...(startDate || endDate
        ? { requestedAt: { ...(startDate ? { gte: startDate } : {}), ...(endDate ? { lte: endDate } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { referenceNo: { contains: search, mode: 'insensitive' as const } },
              { notes: { contains: search, mode: 'insensitive' as const } },
              { equipmentType: { name: { contains: search, mode: 'insensitive' as const } } },
              { fromBase: { name: { contains: search, mode: 'insensitive' as const } } },
              { toBase: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.transfer.count({ where }),
      prisma.transfer.findMany({
        where,
        include: transferInclude,
        orderBy: [{ requestedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  }),
);

/**
 * Step 1 of Two-Step Transfer Approval:
 * Creates a PENDING transfer request after validating available stock at the source base.
 * Inventory and ledger balances only move when an Admin or source Base Commander approves it.
 */
transfersRouter.post(
  '/',
  validateBody(createTransferSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createTransferSchema>;
    assertBaseWriteAccess(req, body.fromBaseId);

    const stock = await prisma.baseInventory.findUnique({
      where: {
        baseId_equipmentTypeId: {
          baseId: body.fromBaseId,
          equipmentTypeId: body.equipmentTypeId,
        },
      },
    });
    req.auditMeta = {
      action: 'TRANSFER_REQUEST_STOCK_CONFLICT',
      entityType: 'Transfer',
      entityId: body.fromBaseId,
    };
    assertAvailableStock(
      { onHandQty: stock?.onHandQty ?? 0, assignedQty: stock?.assignedQty ?? 0 },
      body.quantity,
      'stock at source base',
    );

    const referenceNo = generateReference('TRF');
    const created = await prisma.transfer.create({
      data: {
        referenceNo,
        fromBaseId: body.fromBaseId,
        toBaseId: body.toBaseId,
        equipmentTypeId: body.equipmentTypeId,
        quantity: body.quantity,
        status: TransferStatus.PENDING,
        notes: body.notes || null,
        requestedAt: new Date(),
        createdById: req.user!.id,
      },
      include: transferInclude,
    });

    req.auditMeta = { action: 'TRANSFER_REQUESTED', entityType: 'Transfer', entityId: created.id };
    res.status(201).json({ data: created });
  }),
);

/**
 * Step 2 (Approve): Atomic debit from source, credit to destination, and dual ledger append.
 * Permitted for ADMIN (any base) or BASE_COMMANDER (transfers departing their assigned base).
 * Non-admin requesters cannot approve their own transfer (separation of duties).
 */
transfersRouter.post(
  '/:id/approve',
  authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER),
  validateBody(decisionSchema),
  asyncHandler(async (req, res) => {
    const transferId = req.params.id;
    const { decisionNotes } = req.body as z.infer<typeof decisionSchema>;

    const existing = await prisma.transfer.findUnique({ where: { id: transferId } });
    if (!existing) throw Errors.notFound('Transfer request not found');

    assertBaseWriteAccess(req, existing.fromBaseId);

    if (req.user!.role !== Role.ADMIN && existing.createdById === req.user!.id) {
      req.auditMeta = { action: 'TRANSFER_SELF_APPROVAL_DENIED', entityType: 'Transfer', entityId: transferId };
      throw Errors.forbidden('Separation of duties: requesters cannot approve their own transfer request');
    }

    if (existing.status !== TransferStatus.PENDING) {
      req.auditMeta = { action: 'TRANSFER_APPROVAL_CONFLICT', entityType: 'Transfer', entityId: transferId };
      throw Errors.conflict(`Transfer is already ${existing.status} and cannot be approved`);
    }

    const approvedAt = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      // Conditional state transition prevents double-approval race conditions.
      const transition = await tx.transfer.updateMany({
        where: { id: transferId, status: TransferStatus.PENDING },
        data: {
          status: TransferStatus.COMPLETED,
          approvedAt,
          approvedById: req.user!.id,
          decisionNotes: decisionNotes || null,
        },
      });
      if (transition.count !== 1) {
        req.auditMeta = { action: 'TRANSFER_APPROVAL_CONFLICT', entityType: 'Transfer', entityId: transferId };
        throw Errors.conflict('Transfer has already been processed by another user');
      }

      // Lock inventory rows in deterministic baseId order to avoid deadlocks.
      const orderedBases = [existing.fromBaseId, existing.toBaseId].sort();
      const lockedMap = new Map<string, { onHandQty: number; assignedQty: number }>();
      for (const bId of orderedBases) {
        lockedMap.set(bId, await lockInventoryRow(tx, bId, existing.equipmentTypeId));
      }

      const sourceRow = lockedMap.get(existing.fromBaseId)!;
      req.auditMeta = {
        action: 'TRANSFER_APPROVAL_STOCK_CONFLICT',
        entityType: 'Transfer',
        entityId: transferId,
      };
      assertAvailableStock(sourceRow, existing.quantity, 'stock at source base');

      await tx.baseInventory.update({
        where: {
          baseId_equipmentTypeId: {
            baseId: existing.fromBaseId,
            equipmentTypeId: existing.equipmentTypeId,
          },
        },
        data: { onHandQty: { decrement: existing.quantity } },
      });

      await tx.baseInventory.update({
        where: {
          baseId_equipmentTypeId: {
            baseId: existing.toBaseId,
            equipmentTypeId: existing.equipmentTypeId,
          },
        },
        data: { onHandQty: { increment: existing.quantity } },
      });

      await tx.inventoryLedger.createMany({
        data: [
          {
            baseId: existing.fromBaseId,
            equipmentTypeId: existing.equipmentTypeId,
            movementType: MovementType.TRANSFER_OUT,
            quantityDelta: -existing.quantity,
            sourceTable: 'transfers',
            sourceId: existing.id,
            referenceNo: existing.referenceNo,
            occurredAt: approvedAt,
            createdById: req.user!.id,
          },
          {
            baseId: existing.toBaseId,
            equipmentTypeId: existing.equipmentTypeId,
            movementType: MovementType.TRANSFER_IN,
            quantityDelta: existing.quantity,
            sourceTable: 'transfers',
            sourceId: existing.id,
            referenceNo: existing.referenceNo,
            occurredAt: approvedAt,
            createdById: req.user!.id,
          },
        ],
      });

      return tx.transfer.findUniqueOrThrow({
        where: { id: transferId },
        include: transferInclude,
      });
    });

    req.auditMeta = { action: 'TRANSFER_APPROVED', entityType: 'Transfer', entityId: updated.id };
    res.json({ data: updated });
  }),
);

transfersRouter.post(
  '/:id/reject',
  authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER),
  validateBody(decisionSchema),
  asyncHandler(async (req, res) => {
    const transferId = req.params.id;
    const { decisionNotes } = req.body as z.infer<typeof decisionSchema>;

    const existing = await prisma.transfer.findUnique({ where: { id: transferId } });
    if (!existing) throw Errors.notFound('Transfer request not found');

    assertBaseWriteAccess(req, existing.fromBaseId);

    const transition = await prisma.transfer.updateMany({
      where: { id: transferId, status: TransferStatus.PENDING },
      data: {
        status: TransferStatus.REJECTED,
        approvedAt: new Date(),
        approvedById: req.user!.id,
        decisionNotes: decisionNotes || null,
      },
    });
    if (transition.count !== 1) {
      req.auditMeta = { action: 'TRANSFER_REJECTION_CONFLICT', entityType: 'Transfer', entityId: transferId };
      throw Errors.conflict(`Transfer is already ${existing.status} and cannot be rejected`);
    }

    const updated = await prisma.transfer.findUniqueOrThrow({
      where: { id: transferId },
      include: transferInclude,
    });
    req.auditMeta = { action: 'TRANSFER_REJECTED', entityType: 'Transfer', entityId: updated.id };
    res.json({ data: updated });
  }),
);

transfersRouter.post(
  '/:id/cancel',
  validateBody(decisionSchema),
  asyncHandler(async (req, res) => {
    const transferId = req.params.id;
    const { decisionNotes } = req.body as z.infer<typeof decisionSchema>;

    const existing = await prisma.transfer.findUnique({ where: { id: transferId } });
    if (!existing) throw Errors.notFound('Transfer request not found');

    if (req.user!.role !== Role.ADMIN && existing.createdById !== req.user!.id) {
      req.auditMeta = { action: 'TRANSFER_CANCEL_DENIED', entityType: 'Transfer', entityId: transferId };
      throw Errors.forbidden('Only the requester or an Admin may cancel a pending transfer');
    }

    const transition = await prisma.transfer.updateMany({
      where: { id: transferId, status: TransferStatus.PENDING },
      data: {
        status: TransferStatus.CANCELLED,
        decisionNotes: decisionNotes || null,
      },
    });
    if (transition.count !== 1) {
      req.auditMeta = { action: 'TRANSFER_CANCEL_CONFLICT', entityType: 'Transfer', entityId: transferId };
      throw Errors.conflict(`Transfer is already ${existing.status} and cannot be cancelled`);
    }

    const updated = await prisma.transfer.findUniqueOrThrow({
      where: { id: transferId },
      include: transferInclude,
    });
    req.auditMeta = { action: 'TRANSFER_CANCELLED', entityType: 'Transfer', entityId: updated.id };
    res.json({ data: updated });
  }),
);
