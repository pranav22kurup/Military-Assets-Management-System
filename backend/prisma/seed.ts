import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {
  AssignmentStatus,
  EquipmentCategory,
  MovementType,
  PrismaClient,
  Role,
  ThemePreference,
  TransferStatus,
} from '@prisma/client';

const prisma = new PrismaClient();

function daysAgo(days: number, hour = 10): Date {
  const date = new Date();
  date.setUTCHours(hour, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

async function seed() {
  const shouldReset = process.env.SEED_RESET === 'true';

  if (shouldReset) {
    console.log('Resetting existing data (SEED_RESET=true)...');
    await prisma.auditLog.deleteMany();
    await prisma.inventoryLedger.deleteMany();
    await prisma.expenditure.deleteMany();
    await prisma.assignment.deleteMany();
    await prisma.transfer.deleteMany();
    await prisma.purchase.deleteMany();
    await prisma.baseInventory.deleteMany();
    await prisma.personnel.deleteMany();
    await prisma.user.deleteMany();
    await prisma.equipmentType.deleteMany();
    await prisma.base.deleteMany();
  }

  const existingBaseCount = await prisma.base.count();
  if (existingBaseCount > 0) {
    console.log('Database already seeded. Set SEED_RESET=true to rebuild demo records.');
    return;
  }

  console.log('Seeding bases...');
  const [alpha, bravo, charlie] = await Promise.all([
    prisma.base.create({
      data: { code: 'BASE-A', name: 'Fort Alpha', location: 'Northern Sector, Sector 1' },
    }),
    prisma.base.create({
      data: { code: 'BASE-B', name: 'Camp Bravo', location: 'Eastern Sector, Sector 4' },
    }),
    prisma.base.create({
      data: { code: 'BASE-C', name: 'Outpost Charlie', location: 'Southern Sector, Sector 7' },
    }),
  ]);

  console.log('Seeding equipment types...');
  const equipmentDefs = [
    { code: 'VEH-JLTV', name: 'JLTV Armored Vehicle', category: EquipmentCategory.VEHICLE, unit: 'vehicles', description: 'Joint Light Tactical Vehicle (4x4 armored utility)' },
    { code: 'VEH-LMTV', name: 'LMTV Cargo Truck', category: EquipmentCategory.VEHICLE, unit: 'vehicles', description: 'Light Medium Tactical logistics carrier' },
    { code: 'WPN-M4A1', name: 'M4A1 Carbine', category: EquipmentCategory.WEAPON, unit: 'units', description: '5.56mm standard issue modular carbine' },
    { code: 'WPN-M249', name: 'M249 SAW', category: EquipmentCategory.WEAPON, unit: 'units', description: 'Squad Automatic Weapon, belt-fed' },
    { code: 'AMM-556', name: '5.56mm NATO Rounds', category: EquipmentCategory.AMMUNITION, unit: 'rounds', description: 'M855A1 standard ball ammunition' },
    { code: 'AMM-762', name: '7.62mm NATO Rounds', category: EquipmentCategory.AMMUNITION, unit: 'rounds', description: 'M80A1 linked rifle ammunition' },
    { code: 'COM-PRC152', name: 'AN/PRC-152 Radio', category: EquipmentCategory.COMMUNICATION, unit: 'units', description: 'Multiband handheld encrypted transceiver' },
    { code: 'OPT-NVG14', name: 'AN/PVS-14 NVG', category: EquipmentCategory.OPTICS, unit: 'units', description: 'Monocular night vision device' },
  ];

  const equipmentMap = new Map<string, string>();
  for (const def of equipmentDefs) {
    const record = await prisma.equipmentType.create({ data: def });
    equipmentMap.set(def.code, record.id);
  }
  const eq = (code: string) => equipmentMap.get(code)!;

  console.log('Seeding users...');
  const [adminHash, commanderHash, logisticsHash] = await Promise.all([
    bcrypt.hash('Admin@12345', 10),
    bcrypt.hash('Commander@12345', 10),
    bcrypt.hash('Logistics@12345', 10),
  ]);

  const admin = await prisma.user.create({
    data: {
      email: 'admin@mams.mil',
      passwordHash: adminHash,
      fullName: 'Gen. Elena Vance',
      rank: 'Brigadier General',
      role: Role.ADMIN,
      baseId: null,
      themePreference: ThemePreference.LIGHT,
    },
  });

  const cmdAlpha = await prisma.user.create({
    data: {
      email: 'cmd.alpha@mams.mil',
      passwordHash: commanderHash,
      fullName: 'Col. Marcus Hale',
      rank: 'Colonel',
      role: Role.BASE_COMMANDER,
      baseId: alpha.id,
      themePreference: ThemePreference.LIGHT,
    },
  });

  const cmdBravo = await prisma.user.create({
    data: {
      email: 'cmd.bravo@mams.mil',
      passwordHash: commanderHash,
      fullName: 'Col. Priya Nair',
      rank: 'Colonel',
      role: Role.BASE_COMMANDER,
      baseId: bravo.id,
      themePreference: ThemePreference.LIGHT,
    },
  });

  const logistics = await prisma.user.create({
    data: {
      email: 'logistics@mams.mil',
      passwordHash: logisticsHash,
      fullName: 'Maj. Daniel Ortiz',
      rank: 'Major',
      role: Role.LOGISTICS_OFFICER,
      baseId: null,
      themePreference: ThemePreference.LIGHT,
    },
  });

  console.log('Seeding personnel...');
  const personnelRows = await Promise.all([
    prisma.personnel.create({ data: { serviceNumber: 'SVC-1001', fullName: 'Sgt. Liam Carter', rank: 'Sergeant', unitName: '1st Recon Platoon', baseId: alpha.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-1002', fullName: 'Cpl. Hannah Brooks', rank: 'Corporal', unitName: '1st Recon Platoon', baseId: alpha.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-1003', fullName: 'Lt. Rohan Verma', rank: 'Lieutenant', unitName: 'Alpha Motor Pool', baseId: alpha.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-2001', fullName: 'Sgt. Maya Lin', rank: 'Sergeant', unitName: 'Bravo Security Co.', baseId: bravo.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-2002', fullName: 'Spc. Owen Gallagher', rank: 'Specialist', unitName: 'Bravo Signals', baseId: bravo.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-2003', fullName: 'Lt. Samuel Adeyemi', rank: 'Lieutenant', unitName: 'Bravo Logistics Det.', baseId: bravo.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-3001', fullName: 'Sgt. Sofia Morales', rank: 'Sergeant', unitName: 'Charlie Overwatch', baseId: charlie.id } }),
    prisma.personnel.create({ data: { serviceNumber: 'SVC-3002', fullName: 'Cpl. Arjun Mehta', rank: 'Corporal', unitName: 'Charlie Rapid Resp.', baseId: charlie.id } }),
  ]);
  const [pA1, pA2, pA3, pB1, pB2, , pC1] = personnelRows;

  // In-memory inventory mirror so base_inventory reconciles identically with ledger
  const stockKey = (b: string, e: string) => `${b}:${e}`;
  const onHand = new Map<string, number>();
  const assigned = new Map<string, number>();
  const addOnHand = (b: string, e: string, delta: number) => {
    const k = stockKey(b, e);
    onHand.set(k, (onHand.get(k) ?? 0) + delta);
  };
  const addAssigned = (b: string, e: string, delta: number) => {
    const k = stockKey(b, e);
    assigned.set(k, (assigned.get(k) ?? 0) + delta);
  };

  console.log('Seeding historical purchases (Days -58 to -35 establish Opening Balance)...');
  const purchases = [
    // Opening period (> 30 days ago)
    { ref: 'PO-2026-0001', baseId: alpha.id, code: 'VEH-JLTV', qty: 18, cost: '390000.00', supplier: 'Oshkosh Defense', serials: 'JLTV-A01..A18', days: 58, by: admin.id },
    { ref: 'PO-2026-0002', baseId: alpha.id, code: 'VEH-LMTV', qty: 12, cost: '215000.00', supplier: 'Oshkosh Defense', serials: 'LMTV-A01..A12', days: 57, by: logistics.id },
    { ref: 'PO-2026-0003', baseId: alpha.id, code: 'WPN-M4A1', qty: 180, cost: '1250.00', supplier: 'Colt Defense', serials: 'M4-1001..1180', days: 56, by: logistics.id },
    { ref: 'PO-2026-0004', baseId: alpha.id, code: 'WPN-M249', qty: 30, cost: '4100.00', supplier: 'FN America', serials: 'SAW-201..230', days: 55, by: admin.id },
    { ref: 'PO-2026-0005', baseId: alpha.id, code: 'AMM-556', qty: 40000, cost: '0.62', supplier: 'Lake City Army Plant', serials: 'LOT-LC556-01', days: 54, by: logistics.id },
    { ref: 'PO-2026-0006', baseId: alpha.id, code: 'AMM-762', qty: 18000, cost: '1.08', supplier: 'Lake City Army Plant', serials: 'LOT-LC762-01', days: 54, by: logistics.id },
    { ref: 'PO-2026-0007', baseId: alpha.id, code: 'COM-PRC152', qty: 65, cost: '6800.00', supplier: 'L3Harris Tactical', serials: 'RAD-A01..A65', days: 52, by: logistics.id },
    { ref: 'PO-2026-0008', baseId: alpha.id, code: 'OPT-NVG14', qty: 70, cost: '3600.00', supplier: 'Elbit Night Vision', serials: 'NVG-A01..A70', days: 50, by: admin.id },

    { ref: 'PO-2026-0009', baseId: bravo.id, code: 'VEH-JLTV', qty: 10, cost: '390000.00', supplier: 'Oshkosh Defense', serials: 'JLTV-B01..B10', days: 53, by: admin.id },
    { ref: 'PO-2026-0010', baseId: bravo.id, code: 'WPN-M4A1', qty: 120, cost: '1250.00', supplier: 'Colt Defense', serials: 'M4-2001..2120', days: 51, by: cmdBravo.id },
    { ref: 'PO-2026-0011', baseId: bravo.id, code: 'AMM-556', qty: 24000, cost: '0.62', supplier: 'Lake City Army Plant', serials: 'LOT-LC556-02', days: 48, by: logistics.id },
    { ref: 'PO-2026-0012', baseId: bravo.id, code: 'COM-PRC152', qty: 40, cost: '6800.00', supplier: 'L3Harris Tactical', serials: 'RAD-B01..B40', days: 46, by: logistics.id },

    { ref: 'PO-2026-0013', baseId: charlie.id, code: 'WPN-M4A1', qty: 75, cost: '1250.00', supplier: 'Colt Defense', serials: 'M4-3001..3075', days: 49, by: admin.id },
    { ref: 'PO-2026-0014', baseId: charlie.id, code: 'AMM-556', qty: 15000, cost: '0.62', supplier: 'Lake City Army Plant', serials: 'LOT-LC556-03', days: 47, by: logistics.id },
    { ref: 'PO-2026-0015', baseId: charlie.id, code: 'OPT-NVG14', qty: 28, cost: '3600.00', supplier: 'Elbit Night Vision', serials: 'NVG-C01..C28', days: 44, by: logistics.id },

    // Current 30-day window purchases
    { ref: 'PO-2026-0016', baseId: alpha.id, code: 'VEH-JLTV', qty: 4, cost: '395000.00', supplier: 'Oshkosh Defense', serials: 'JLTV-A19..A22', days: 24, by: admin.id },
    { ref: 'PO-2026-0017', baseId: alpha.id, code: 'AMM-556', qty: 12000, cost: '0.64', supplier: 'Lake City Army Plant', serials: 'LOT-LC556-09', days: 19, by: logistics.id },
    { ref: 'PO-2026-0018', baseId: bravo.id, code: 'VEH-LMTV', qty: 6, cost: '218000.00', supplier: 'Oshkosh Defense', serials: 'LMTV-B01..B06', days: 16, by: logistics.id },
    { ref: 'PO-2026-0019', baseId: bravo.id, code: 'AMM-762', qty: 8000, cost: '1.10', supplier: 'Lake City Army Plant', serials: 'LOT-LC762-04', days: 12, by: cmdBravo.id },
    { ref: 'PO-2026-0020', baseId: charlie.id, code: 'WPN-M249', qty: 10, cost: '4150.00', supplier: 'FN America', serials: 'SAW-301..310', days: 8, by: logistics.id },
    { ref: 'PO-2026-0021', baseId: alpha.id, code: 'OPT-NVG14', qty: 15, cost: '3650.00', supplier: 'Elbit Night Vision', serials: 'NVG-A71..A85', days: 4, by: cmdAlpha.id },
  ];

  for (const p of purchases) {
    const eqId = eq(p.code);
    const occurredAt = daysAgo(p.days, 9);
    const created = await prisma.purchase.create({
      data: {
        referenceNo: p.ref,
        baseId: p.baseId,
        equipmentTypeId: eqId,
        quantity: p.qty,
        unitCost: p.cost,
        supplier: p.supplier,
        assetSerials: p.serials,
        notes: 'Scheduled procurement replenishment',
        purchasedAt: occurredAt,
        createdById: p.by,
      },
    });
    await prisma.inventoryLedger.create({
      data: {
        baseId: p.baseId,
        equipmentTypeId: eqId,
        movementType: MovementType.PURCHASE,
        quantityDelta: p.qty,
        sourceTable: 'purchases',
        sourceId: created.id,
        referenceNo: p.ref,
        occurredAt,
        createdById: p.by,
      },
    });
    addOnHand(p.baseId, eqId, p.qty);
  }

  console.log('Seeding transfers (completed + pending approval queue)...');
  const completedTransfers = [
    // Opening period transfer
    { ref: 'TRF-2026-0001', from: alpha.id, to: charlie.id, code: 'VEH-JLTV', qty: 3, reqDays: 42, appDays: 41, reqBy: logistics.id, appBy: cmdAlpha.id, notes: 'Forward deployment support' },
    { ref: 'TRF-2026-0002', from: alpha.id, to: bravo.id, code: 'AMM-556', qty: 5000, reqDays: 39, appDays: 38, reqBy: logistics.id, appBy: admin.id, notes: 'Quarterly reserve rebalancing' },

    // Current 30-day window completed transfers
    { ref: 'TRF-2026-0003', from: alpha.id, to: bravo.id, code: 'WPN-M4A1', qty: 20, reqDays: 22, appDays: 21, reqBy: logistics.id, appBy: cmdAlpha.id, notes: 'Security company expansion' },
    { ref: 'TRF-2026-0004', from: alpha.id, to: charlie.id, code: 'COM-PRC152', qty: 12, reqDays: 18, appDays: 17, reqBy: logistics.id, appBy: admin.id, notes: 'Comms redundancy upgrade' },
    { ref: 'TRF-2026-0005', from: bravo.id, to: charlie.id, code: 'AMM-556', qty: 4000, reqDays: 14, appDays: 13, reqBy: cmdBravo.id, appBy: admin.id, notes: 'Live-fire exercise supply' },
    { ref: 'TRF-2026-0006', from: alpha.id, to: bravo.id, code: 'OPT-NVG14', qty: 10, reqDays: 9, appDays: 8, reqBy: logistics.id, appBy: cmdAlpha.id, notes: 'Night patrol kit allocation' },
    { ref: 'TRF-2026-0007', from: bravo.id, to: alpha.id, code: 'VEH-LMTV', qty: 2, reqDays: 5, appDays: 4, reqBy: cmdBravo.id, appBy: admin.id, notes: 'Temporary heavy haul support' },
  ];

  for (const t of completedTransfers) {
    const eqId = eq(t.code);
    const reqAt = daysAgo(t.reqDays, 11);
    const appAt = daysAgo(t.appDays, 15);
    const created = await prisma.transfer.create({
      data: {
        referenceNo: t.ref,
        fromBaseId: t.from,
        toBaseId: t.to,
        equipmentTypeId: eqId,
        quantity: t.qty,
        status: TransferStatus.COMPLETED,
        notes: t.notes,
        decisionNotes: 'Verified stock availability and authorized dispatch.',
        requestedAt: reqAt,
        approvedAt: appAt,
        createdById: t.reqBy,
        approvedById: t.appBy,
      },
    });
    await prisma.inventoryLedger.createMany({
      data: [
        {
          baseId: t.from,
          equipmentTypeId: eqId,
          movementType: MovementType.TRANSFER_OUT,
          quantityDelta: -t.qty,
          sourceTable: 'transfers',
          sourceId: created.id,
          referenceNo: t.ref,
          occurredAt: appAt,
          createdById: t.appBy,
        },
        {
          baseId: t.to,
          equipmentTypeId: eqId,
          movementType: MovementType.TRANSFER_IN,
          quantityDelta: t.qty,
          sourceTable: 'transfers',
          sourceId: created.id,
          referenceNo: t.ref,
          occurredAt: appAt,
          createdById: t.appBy,
        },
      ],
    });
    addOnHand(t.from, eqId, -t.qty);
    addOnHand(t.to, eqId, t.qty);
  }

  // Pending transfers ready to demonstrate two-step approval workflow
  const pendingTransfers = [
    { ref: 'TRF-2026-0008', from: alpha.id, to: charlie.id, code: 'AMM-762', qty: 2500, reqDays: 2, reqBy: logistics.id, notes: 'Requested for perimeter readiness drill' },
    { ref: 'TRF-2026-0009', from: bravo.id, to: charlie.id, code: 'WPN-M4A1', qty: 10, reqDays: 1, reqBy: logistics.id, notes: 'Replacement rifles for incoming squad' },
    { ref: 'TRF-2026-0010', from: alpha.id, to: bravo.id, code: 'VEH-JLTV', qty: 2, reqDays: 1, reqBy: cmdAlpha.id, notes: 'Cross-sector convoy escort tasking' },
  ];

  for (const t of pendingTransfers) {
    await prisma.transfer.create({
      data: {
        referenceNo: t.ref,
        fromBaseId: t.from,
        toBaseId: t.to,
        equipmentTypeId: eq(t.code),
        quantity: t.qty,
        status: TransferStatus.PENDING,
        notes: t.notes,
        requestedAt: daysAgo(t.reqDays, 12),
        createdById: t.reqBy,
      },
    });
  }

  console.log('Seeding rejected historical transfer...');
  await prisma.transfer.create({
    data: {
      referenceNo: 'TRF-2026-0011',
      fromBaseId: charlie.id,
      toBaseId: bravo.id,
      equipmentTypeId: eq('OPT-NVG14'),
      quantity: 12,
      status: TransferStatus.REJECTED,
      notes: 'Requested redeployment to Eastern Sector',
      decisionNotes: 'Denied — Outpost Charlie requires minimum NVG reserve.',
      requestedAt: daysAgo(11, 8),
      approvedAt: daysAgo(10, 14),
      createdById: logistics.id,
      approvedById: admin.id,
    },
  });

  console.log('Seeding assignments & expenditures...');
  const assignmentDefs = [
    { ref: 'ASG-2026-0001', baseId: alpha.id, code: 'WPN-M4A1', person: pA1.id, qty: 12, ret: 0, exp: 0, status: AssignmentStatus.ACTIVE, days: 25, serial: 'M4-1001..1012', by: cmdAlpha.id, notes: '1st Recon platoon issue' },
    { ref: 'ASG-2026-0002', baseId: alpha.id, code: 'OPT-NVG14', person: pA2.id, qty: 8, ret: 3, exp: 0, status: AssignmentStatus.PARTIAL_RETURN, days: 20, serial: 'NVG-A01..A08', by: cmdAlpha.id, notes: 'Night recon kit' },
    { ref: 'ASG-2026-0003', baseId: alpha.id, code: 'VEH-JLTV', person: pA3.id, qty: 4, ret: 0, exp: 0, status: AssignmentStatus.ACTIVE, days: 15, serial: 'JLTV-A05..A08', by: cmdAlpha.id, notes: 'Sector 1 patrol detachment' },
    { ref: 'ASG-2026-0004', baseId: alpha.id, code: 'AMM-556', person: pA1.id, qty: 4000, ret: 0, exp: 1500, status: AssignmentStatus.PARTIAL_RETURN, days: 10, serial: 'LOT-LC556-09', by: cmdAlpha.id, notes: 'Range qualification allocation' },
    { ref: 'ASG-2026-0005', baseId: bravo.id, code: 'WPN-M4A1', person: pB1.id, qty: 15, ret: 0, exp: 0, status: AssignmentStatus.ACTIVE, days: 18, serial: 'M4-2001..2015', by: cmdBravo.id, notes: 'Gate security roster' },
    { ref: 'ASG-2026-0006', baseId: bravo.id, code: 'COM-PRC152', person: pB2.id, qty: 10, ret: 10, exp: 0, status: AssignmentStatus.RETURNED, days: 28, serial: 'RAD-B01..B10', by: cmdBravo.id, notes: 'Completed comms field test' },
    { ref: 'ASG-2026-0007', baseId: charlie.id, code: 'WPN-M4A1', person: pC1.id, qty: 10, ret: 0, exp: 0, status: AssignmentStatus.ACTIVE, days: 6, serial: 'M4-3001..3010', by: admin.id, notes: 'Overwatch team standard issue' },
  ];

  const createdAssignments = new Map<string, string>();
  for (const a of assignmentDefs) {
    const eqId = eq(a.code);
    const created = await prisma.assignment.create({
      data: {
        referenceNo: a.ref,
        baseId: a.baseId,
        equipmentTypeId: eqId,
        personnelId: a.person,
        quantity: a.qty,
        returnedQty: a.ret,
        expendedQty: a.exp,
        serialNo: a.serial,
        status: a.status,
        notes: a.notes,
        assignedAt: daysAgo(a.days, 8),
        returnedAt: a.status === AssignmentStatus.RETURNED ? daysAgo(15, 16) : null,
        createdById: a.by,
      },
    });
    createdAssignments.set(a.ref, created.id);
    const activeOutstanding = a.qty - a.ret - a.exp;
    if (activeOutstanding > 0) {
      addAssigned(a.baseId, eqId, activeOutstanding);
    }
  }

  const expenditureDefs = [
    // Opening period expenditure
    { ref: 'EXP-2026-0001', baseId: alpha.id, code: 'AMM-556', qty: 6500, reason: 'Live-fire marksmanship qualification', days: 40, by: cmdAlpha.id, asgRef: null },
    { ref: 'EXP-2026-0002', baseId: bravo.id, code: 'AMM-556', qty: 3000, reason: 'Quarterly defense readiness drill', days: 36, by: cmdBravo.id, asgRef: null },
    // Current 30-day window expenditures
    { ref: 'EXP-2026-0003', baseId: alpha.id, code: 'AMM-556', qty: 1500, reason: 'Range qualification (from assignment)', days: 7, by: cmdAlpha.id, asgRef: 'ASG-2026-0004' },
    { ref: 'EXP-2026-0004', baseId: alpha.id, code: 'AMM-762', qty: 2200, reason: 'M249 crew-served weapon drill', days: 11, by: cmdAlpha.id, asgRef: null },
    { ref: 'EXP-2026-0005', baseId: bravo.id, code: 'AMM-556', qty: 2800, reason: 'Tactical cordon training', days: 6, by: cmdBravo.id, asgRef: null },
    { ref: 'EXP-2026-0006', baseId: charlie.id, code: 'AMM-556', qty: 1900, reason: 'Perimeter security exercise', days: 3, by: admin.id, asgRef: null },
    { ref: 'EXP-2026-0007', baseId: alpha.id, code: 'COM-PRC152', qty: 1, reason: 'Irreparable field damage during storm', days: 13, by: cmdAlpha.id, asgRef: null },
  ];

  for (const x of expenditureDefs) {
    const eqId = eq(x.code);
    const occurredAt = daysAgo(x.days, 17);
    const created = await prisma.expenditure.create({
      data: {
        referenceNo: x.ref,
        baseId: x.baseId,
        equipmentTypeId: eqId,
        assignmentId: x.asgRef ? createdAssignments.get(x.asgRef) : null,
        quantity: x.qty,
        reason: x.reason,
        notes: 'Verified by unit supply officer',
        expendedAt: occurredAt,
        createdById: x.by,
      },
    });
    await prisma.inventoryLedger.create({
      data: {
        baseId: x.baseId,
        equipmentTypeId: eqId,
        movementType: MovementType.EXPENDITURE,
        quantityDelta: -x.qty,
        sourceTable: 'expenditures',
        sourceId: created.id,
        referenceNo: x.ref,
        occurredAt,
        createdById: x.by,
      },
    });
    addOnHand(x.baseId, eqId, -x.qty);
  }

  console.log('Materializing reconciled base_inventory snapshot...');
  const allBaseIds = [alpha.id, bravo.id, charlie.id];
  for (const bId of allBaseIds) {
    for (const eqId of equipmentMap.values()) {
      const k = stockKey(bId, eqId);
      const qtyOnHand = onHand.get(k) ?? 0;
      const qtyAssigned = assigned.get(k) ?? 0;
      if (qtyOnHand > 0 || qtyAssigned > 0) {
        await prisma.baseInventory.create({
          data: {
            baseId: bId,
            equipmentTypeId: eqId,
            onHandQty: qtyOnHand,
            assignedQty: qtyAssigned,
          },
        });
      }
    }
  }

  console.log('Seeding initial audit log entries...');
  await prisma.auditLog.createMany({
    data: [
      {
        userId: admin.id,
        userEmail: admin.email,
        userRole: admin.role,
        method: 'POST',
        path: '/api/v1/system/seed',
        action: 'SYSTEM_SEED',
        entityType: 'System',
        entityId: null,
        requestBody: { bases: 3, equipmentTypes: 8, purchases: purchases.length, transfers: completedTransfers.length + pendingTransfers.length + 1 },
        statusCode: 201,
        ipAddress: '127.0.0.1',
        userAgent: 'prisma-seed',
        durationMs: 0,
        createdAt: daysAgo(1, 7),
      },
      {
        userId: logistics.id,
        userEmail: logistics.email,
        userRole: logistics.role,
        method: 'POST',
        path: '/api/v1/transfers',
        action: 'TRANSFER_REQUESTED',
        entityType: 'Transfer',
        entityId: 'TRF-2026-0008',
        requestBody: { fromBase: 'BASE-A', toBase: 'BASE-C', equipment: 'AMM-762', quantity: 2500 },
        statusCode: 201,
        ipAddress: '10.12.0.14',
        userAgent: 'MAMS-Web',
        durationMs: 42,
        createdAt: daysAgo(2, 12),
      },
    ],
  });

  console.log('Seed completed cleanly.');
  console.log('Demo credentials:');
  console.log('  Admin:             admin@mams.mil / Admin@12345');
  console.log('  Commander Alpha:   cmd.alpha@mams.mil / Commander@12345');
  console.log('  Commander Bravo:   cmd.bravo@mams.mil / Commander@12345');
  console.log('  Logistics Officer: logistics@mams.mil / Logistics@12345');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
