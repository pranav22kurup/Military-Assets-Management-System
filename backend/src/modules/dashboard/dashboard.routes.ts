import { Router } from 'express';
import { z } from 'zod';
import { AssignmentStatus, MovementType, Role, TransferStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { parseDateEnd, parseDateStart } from '../../lib/pagination.js';
import { authenticate } from '../../middleware/auth.js';
import { resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler } from '../../middleware/validate.js';

export const dashboardRouter = Router();

dashboardRouter.use(authenticate);

const filterQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  baseId: z.string().uuid().optional().or(z.literal('')),
  equipmentTypeId: z.string().uuid().optional().or(z.literal('')),
});

function resolveFilterDates(startStr?: string, endStr?: string): { startDate: Date; endDate: Date } {
  const defaultEnd = new Date();
  defaultEnd.setUTCHours(23, 59, 59, 999);
  const defaultStart = new Date(defaultEnd);
  defaultStart.setUTCDate(defaultStart.getUTCDate() - 29);
  defaultStart.setUTCHours(0, 0, 0, 0);

  return {
    startDate: parseDateStart(startStr) ?? defaultStart,
    endDate: parseDateEnd(endStr) ?? defaultEnd,
  };
}

dashboardRouter.get(
  '/metrics',
  asyncHandler(async (req, res) => {
    const query = filterQuerySchema.parse(req.query);
    const baseId = resolveScopedBaseId(req, query.baseId || undefined);
    const equipmentTypeId = query.equipmentTypeId || undefined;
    const { startDate, endDate } = resolveFilterDates(query.startDate, query.endDate);
    const isLogistics = req.user!.role === Role.LOGISTICS_OFFICER;

    const baseLedgerWhere = {
      ...(baseId ? { baseId } : {}),
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
    };

    const [
      openingAgg,
      periodGrouped,
      pendingTransfersCount,
      equipmentTypes,
      categoryLedger,
      baseRows,
      inventoryByBase,
    ] = await Promise.all([
      prisma.inventoryLedger.aggregate({
        where: { ...baseLedgerWhere, occurredAt: { lt: startDate } },
        _sum: { quantityDelta: true },
      }),
      prisma.inventoryLedger.groupBy({
        by: ['movementType'],
        where: { ...baseLedgerWhere, occurredAt: { gte: startDate, lte: endDate } },
        _sum: { quantityDelta: true },
      }),
      prisma.transfer.count({
        where: {
          status: TransferStatus.PENDING,
          ...(baseId ? { OR: [{ fromBaseId: baseId }, { toBaseId: baseId }] } : {}),
          ...(equipmentTypeId ? { equipmentTypeId } : {}),
        },
      }),
      prisma.equipmentType.findMany({
        select: { id: true, name: true, code: true, category: true, unit: true },
      }),
      prisma.inventoryLedger.groupBy({
        by: ['equipmentTypeId', 'movementType'],
        where: { ...baseLedgerWhere, occurredAt: { gte: startDate, lte: endDate } },
        _sum: { quantityDelta: true },
      }),
      prisma.base.findMany({
        where: baseId ? { id: baseId } : undefined,
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      prisma.baseInventory.groupBy({
        by: ['baseId'],
        where: {
          ...(baseId ? { baseId } : {}),
          ...(equipmentTypeId ? { equipmentTypeId } : {}),
        },
        _sum: { onHandQty: true, assignedQty: true },
      }),
    ]);

    const movementTotals: Record<MovementType, number> = {
      PURCHASE: 0,
      TRANSFER_IN: 0,
      TRANSFER_OUT: 0,
      EXPENDITURE: 0,
    };
    for (const row of periodGrouped) {
      movementTotals[row.movementType] = row._sum.quantityDelta ?? 0;
    }

    const openingBalance = openingAgg._sum.quantityDelta ?? 0;
    const purchases = movementTotals.PURCHASE;
    const transfersIn = movementTotals.TRANSFER_IN;
    const transfersOut = Math.abs(movementTotals.TRANSFER_OUT);
    const actualExpended = Math.abs(movementTotals.EXPENDITURE);
    const netMovement = purchases + transfersIn - transfersOut;
    const closingBalance = openingBalance + netMovement - actualExpended;

    let assignedMetric: { activeTotal: number; periodIssued: number; availableBalance: number } | null = null;
    if (!isLogistics) {
      const [activeAssignments, periodAssignments] = await Promise.all([
        prisma.assignment.findMany({
          where: {
            ...baseLedgerWhere,
            status: { in: [AssignmentStatus.ACTIVE, AssignmentStatus.PARTIAL_RETURN] },
          },
          select: { quantity: true, returnedQty: true, expendedQty: true },
        }),
        prisma.assignment.aggregate({
          where: { ...baseLedgerWhere, assignedAt: { gte: startDate, lte: endDate } },
          _sum: { quantity: true },
        }),
      ]);

      const activeTotal = activeAssignments.reduce(
        (sum, row) => sum + Math.max(0, row.quantity - row.returnedQty - row.expendedQty),
        0,
      );
      assignedMetric = {
        activeTotal,
        periodIssued: periodAssignments._sum.quantity ?? 0,
        availableBalance: closingBalance - activeTotal,
      };
    }

    // Movement breakdown by equipment category (for charts)
    const eqCategoryMap = new Map(equipmentTypes.map((e) => [e.id, e.category]));
    const categoryBuckets = new Map<
      string,
      { category: string; purchases: number; transfersIn: number; transfersOut: number; expended: number }
    >();
    for (const row of categoryLedger) {
      const cat = eqCategoryMap.get(row.equipmentTypeId) ?? 'OTHER';
      const bucket = categoryBuckets.get(cat) ?? {
        category: cat,
        purchases: 0,
        transfersIn: 0,
        transfersOut: 0,
        expended: 0,
      };
      const val = row._sum.quantityDelta ?? 0;
      if (row.movementType === MovementType.PURCHASE) bucket.purchases += val;
      if (row.movementType === MovementType.TRANSFER_IN) bucket.transfersIn += val;
      if (row.movementType === MovementType.TRANSFER_OUT) bucket.transfersOut += Math.abs(val);
      if (row.movementType === MovementType.EXPENDITURE && !isLogistics) bucket.expended += Math.abs(val);
      categoryBuckets.set(cat, bucket);
    }

    const invMap = new Map(inventoryByBase.map((row) => [row.baseId, row._sum]));
    const stockByBase = baseRows.map((b) => {
      const sums = invMap.get(b.id);
      const onHandQty = sums?.onHandQty ?? 0;
      const assignedQty = sums?.assignedQty ?? 0;
      return {
        baseId: b.id,
        code: b.code,
        name: b.name,
        onHandQty,
        assignedQty: isLogistics ? null : assignedQty,
        availableQty: onHandQty - assignedQty,
      };
    });

    res.json({
      data: {
        filters: {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          baseId: baseId ?? null,
          equipmentTypeId: equipmentTypeId ?? null,
        },
        permissions: {
          canViewOperationalMetrics: !isLogistics,
        },
        metrics: {
          openingBalance,
          closingBalance,
          netMovement,
          purchases,
          transfersIn,
          transfersOut,
          assigned: assignedMetric,
          expended: isLogistics ? null : actualExpended,
        },
        pendingTransfersCount,
        movementByCategory: Array.from(categoryBuckets.values()),
        stockByBase,
      },
    });
  }),
);

dashboardRouter.get(
  '/net-movement-details',
  asyncHandler(async (req, res) => {
    const query = filterQuerySchema.parse(req.query);
    const baseId = resolveScopedBaseId(req, query.baseId || undefined);
    const equipmentTypeId = query.equipmentTypeId || undefined;
    const { startDate, endDate } = resolveFilterDates(query.startDate, query.endDate);

    const [purchases, transfersIn, transfersOut] = await Promise.all([
      prisma.purchase.findMany({
        where: {
          ...(baseId ? { baseId } : {}),
          ...(equipmentTypeId ? { equipmentTypeId } : {}),
          purchasedAt: { gte: startDate, lte: endDate },
        },
        include: {
          base: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          createdBy: { select: { id: true, fullName: true, rank: true } },
        },
        orderBy: { purchasedAt: 'desc' },
        take: 100,
      }),
      prisma.transfer.findMany({
        where: {
          status: TransferStatus.COMPLETED,
          ...(baseId ? { toBaseId: baseId } : {}),
          ...(equipmentTypeId ? { equipmentTypeId } : {}),
          approvedAt: { gte: startDate, lte: endDate },
        },
        include: {
          fromBase: { select: { id: true, code: true, name: true } },
          toBase: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          createdBy: { select: { id: true, fullName: true, rank: true } },
          approvedBy: { select: { id: true, fullName: true, rank: true } },
        },
        orderBy: { approvedAt: 'desc' },
        take: 100,
      }),
      prisma.transfer.findMany({
        where: {
          status: TransferStatus.COMPLETED,
          ...(baseId ? { fromBaseId: baseId } : {}),
          ...(equipmentTypeId ? { equipmentTypeId } : {}),
          approvedAt: { gte: startDate, lte: endDate },
        },
        include: {
          fromBase: { select: { id: true, code: true, name: true } },
          toBase: { select: { id: true, code: true, name: true } },
          equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
          createdBy: { select: { id: true, fullName: true, rank: true } },
          approvedBy: { select: { id: true, fullName: true, rank: true } },
        },
        orderBy: { approvedAt: 'desc' },
        take: 100,
      }),
    ]);

    const sumPurchases = purchases.reduce((acc, p) => acc + p.quantity, 0);
    const sumIn = transfersIn.reduce((acc, t) => acc + t.quantity, 0);
    const sumOut = transfersOut.reduce((acc, t) => acc + t.quantity, 0);

    res.json({
      data: {
        summary: {
          purchases: sumPurchases,
          transfersIn: sumIn,
          transfersOut: sumOut,
          netMovement: sumPurchases + sumIn - sumOut,
        },
        purchases,
        transfersIn,
        transfersOut,
      },
    });
  }),
);
