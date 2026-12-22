import type { Prisma } from '@prisma/client';
import { Errors } from './errors.js';

export type TxClient = Prisma.TransactionClient;

/**
 * Ensures a `base_inventory` row exists for (baseId, equipmentTypeId) and acquires
 * a PostgreSQL row-level write lock (FOR UPDATE) inside the active transaction so
 * concurrent transfers, assignments, and expenditures cannot oversell stock.
 */
export async function lockInventoryRow(
  tx: TxClient,
  baseId: string,
  equipmentTypeId: string,
): Promise<{ id: string; onHandQty: number; assignedQty: number }> {
  await tx.baseInventory.upsert({
    where: { baseId_equipmentTypeId: { baseId, equipmentTypeId } },
    update: {},
    create: { baseId, equipmentTypeId, onHandQty: 0, assignedQty: 0 },
  });

  const rows = await tx.$queryRaw<
    Array<{ id: string; on_hand_qty: number; assigned_qty: number }>
  >`
    SELECT id, on_hand_qty, assigned_qty
    FROM base_inventory
    WHERE base_id = ${baseId} AND equipment_type_id = ${equipmentTypeId}
    FOR UPDATE
  `;

  const row = rows[0];
  if (!row) {
    throw Errors.conflict('Inventory record could not be locked');
  }

  return {
    id: row.id,
    onHandQty: row.on_hand_qty,
    assignedQty: row.assigned_qty,
  };
}

export function assertAvailableStock(
  row: { onHandQty: number; assignedQty: number },
  requiredQty: number,
  label = 'stock',
): void {
  const available = row.onHandQty - row.assignedQty;
  if (available < requiredQty) {
    throw Errors.conflict(
      `Insufficient available ${label}. Available: ${available}, requested: ${requiredQty}`,
      { available, requested: requiredQty, onHand: row.onHandQty, assigned: row.assignedQty },
    );
  }
}
