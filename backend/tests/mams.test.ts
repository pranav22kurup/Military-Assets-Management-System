import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';

const app = createApp();

interface Session {
  token: string;
  userId: string;
  baseId: string | null;
}

async function login(email: string, password: string): Promise<Session> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return {
    token: res.body.data.accessToken as string,
    userId: res.body.data.user.id as string,
    baseId: (res.body.data.user.baseId as string | null) ?? null,
  };
}

describe('MAMS API Integration Tests', () => {
  let admin: Session;
  let cmdAlpha: Session;
  let cmdBravo: Session;
  let logistics: Session;
  let alphaId: string;
  let bravoId: string;
  let charlieId: string;
  let eqAmmoId: string;
  let personAlphaId: string;

  const createdPurchaseIds: string[] = [];
  const createdTransferIds: string[] = [];
  const createdAssignmentIds: string[] = [];
  const createdExpenditureIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    admin = await login('admin@mams.mil', 'Admin@12345');
    cmdAlpha = await login('cmd.alpha@mams.mil', 'Commander@12345');
    cmdBravo = await login('cmd.bravo@mams.mil', 'Commander@12345');
    logistics = await login('logistics@mams.mil', 'Logistics@12345');

    const bases = await prisma.base.findMany();
    alphaId = bases.find((b) => b.code === 'BASE-A')!.id;
    bravoId = bases.find((b) => b.code === 'BASE-B')!.id;
    charlieId = bases.find((b) => b.code === 'BASE-C')!.id;

    const eq = await prisma.equipmentType.findUniqueOrThrow({ where: { code: 'AMM-556' } });
    eqAmmoId = eq.id;

    const person = await prisma.personnel.findFirstOrThrow({ where: { baseId: alphaId } });
    personAlphaId = person.id;
  });

  afterAll(async () => {
    // Roll back synthetic records created during tests so demo seed remains clean
    for (const id of createdExpenditureIds) {
      await prisma.inventoryLedger.deleteMany({ where: { sourceTable: 'expenditures', sourceId: id } });
      await prisma.expenditure.deleteMany({ where: { id } });
    }
    for (const id of createdAssignmentIds) {
      await prisma.assignment.deleteMany({ where: { id } });
    }
    for (const id of createdTransferIds) {
      await prisma.inventoryLedger.deleteMany({ where: { sourceTable: 'transfers', sourceId: id } });
      await prisma.transfer.deleteMany({ where: { id } });
    }
    for (const id of createdPurchaseIds) {
      await prisma.inventoryLedger.deleteMany({ where: { sourceTable: 'purchases', sourceId: id } });
      await prisma.purchase.deleteMany({ where: { id } });
    }
    for (const id of createdUserIds) {
      await prisma.user.deleteMany({ where: { id } });
    }

    // Reconcile base_inventory back from inventory_ledger + active assignments
    const ledgerSums = await prisma.inventoryLedger.groupBy({
      by: ['baseId', 'equipmentTypeId'],
      _sum: { quantityDelta: true },
    });
    const activeAssignments = await prisma.assignment.findMany({
      where: { status: { in: ['ACTIVE', 'PARTIAL_RETURN'] } },
      select: { baseId: true, equipmentTypeId: true, quantity: true, returnedQty: true, expendedQty: true },
    });
    const assignedMap = new Map<string, number>();
    for (const a of activeAssignments) {
      const k = `${a.baseId}:${a.equipmentTypeId}`;
      assignedMap.set(k, (assignedMap.get(k) ?? 0) + (a.quantity - a.returnedQty - a.expendedQty));
    }
    for (const row of ledgerSums) {
      const k = `${row.baseId}:${row.equipmentTypeId}`;
      await prisma.baseInventory.upsert({
        where: { baseId_equipmentTypeId: { baseId: row.baseId, equipmentTypeId: row.equipmentTypeId } },
        update: { onHandQty: row._sum.quantityDelta ?? 0, assignedQty: assignedMap.get(k) ?? 0 },
        create: {
          baseId: row.baseId,
          equipmentTypeId: row.equipmentTypeId,
          onHandQty: row._sum.quantityDelta ?? 0,
          assignedQty: assignedMap.get(k) ?? 0,
        },
      });
    }

    await prisma.$disconnect();
  });

  it('exposes health endpoint', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/v1/dashboard/metrics');
    expect(res.status).toBe(401);
  });

  it('redacts passwords in audit logs on failed login', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@mams.mil', password: 'WrongPassword!' });
    expect(res.status).toBe(401);

    // Give async finish listener a moment to write
    await new Promise((r) => setTimeout(r, 150));
    const log = await prisma.auditLog.findFirst({
      where: { action: 'LOGIN_FAILED', userEmail: 'admin@mams.mil' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log).not.toBeNull();
    expect((log?.requestBody as Record<string, unknown>)?.password).toBe('[REDACTED]');
  });

  it('reconciles Opening + Net Movement - Expended === Closing across bases', async () => {
    const start = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
    const end = new Date().toISOString().slice(0, 10);

    for (const baseParam of ['', alphaId, bravoId]) {
      const qs = new URLSearchParams({ startDate: start, endDate: end });
      if (baseParam) qs.set('baseId', baseParam);
      const res = await request(app)
        .get(`/api/v1/dashboard/metrics?${qs.toString()}`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      const m = res.body.data.metrics;
      expect(m.netMovement).toBe(m.purchases + m.transfersIn - m.transfersOut);
      expect(m.closingBalance).toBe(m.openingBalance + m.netMovement - m.expended);
    }
  });

  it('restricts Logistics Officer operational dashboard metrics and routes', async () => {
    const dash = await request(app)
      .get('/api/v1/dashboard/metrics')
      .set('Authorization', `Bearer ${logistics.token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.permissions.canViewOperationalMetrics).toBe(false);
    expect(dash.body.data.metrics.assigned).toBeNull();
    expect(dash.body.data.metrics.expended).toBeNull();

    const assignments = await request(app)
      .get('/api/v1/assignments')
      .set('Authorization', `Bearer ${logistics.token}`);
    expect(assignments.status).toBe(403);

    const expenditures = await request(app)
      .get('/api/v1/expenditures')
      .set('Authorization', `Bearer ${logistics.token}`);
    expect(expenditures.status).toBe(403);

    const audit = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${logistics.token}`);
    expect(audit.status).toBe(403);
  });

  it('enforces base isolation for Base Commanders', async () => {
    const crossDash = await request(app)
      .get(`/api/v1/dashboard/metrics?baseId=${bravoId}`)
      .set('Authorization', `Bearer ${cmdAlpha.token}`);
    expect(crossDash.status).toBe(403);

    const crossPurchase = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({
        baseId: bravoId,
        equipmentTypeId: eqAmmoId,
        quantity: 100,
        supplier: 'Unauthorized Test',
      });
    expect(crossPurchase.status).toBe(403);

    const audit = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${cmdAlpha.token}`);
    expect(audit.status).toBe(403);
  });

  it('supports two-step transfer approval with RBAC, separation of duties, and atomic ledger writes', async () => {
    // 1. Purchase 500 rounds into Alpha first (baseline for test isolation)
    const pRes = await request(app)
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${logistics.token}`)
      .send({
        baseId: alphaId,
        equipmentTypeId: eqAmmoId,
        quantity: 500,
        supplier: 'Test Supply Corp',
      });
    expect(pRes.status).toBe(201);
    createdPurchaseIds.push(pRes.body.data.id);

    const beforeAlpha = await prisma.baseInventory.findUniqueOrThrow({
      where: { baseId_equipmentTypeId: { baseId: alphaId, equipmentTypeId: eqAmmoId } },
    });
    const beforeCharlie = await prisma.baseInventory.findUniqueOrThrow({
      where: { baseId_equipmentTypeId: { baseId: charlieId, equipmentTypeId: eqAmmoId } },
    });

    // 2. Logistics Officer requests transfer Alpha -> Charlie (200 rounds)
    const reqRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${logistics.token}`)
      .send({
        fromBaseId: alphaId,
        toBaseId: charlieId,
        equipmentTypeId: eqAmmoId,
        quantity: 200,
        notes: 'Integration test transfer',
      });
    expect(reqRes.status).toBe(201);
    expect(reqRes.body.data.status).toBe('PENDING');
    const transferId = reqRes.body.data.id as string;
    createdTransferIds.push(transferId);

    // Stock must NOT change while PENDING
    const midAlpha = await prisma.baseInventory.findUniqueOrThrow({
      where: { baseId_equipmentTypeId: { baseId: alphaId, equipmentTypeId: eqAmmoId } },
    });
    expect(midAlpha.onHandQty).toBe(beforeAlpha.onHandQty);

    // 3. Logistics Officer cannot approve
    const logApprove = await request(app)
      .post(`/api/v1/transfers/${transferId}/approve`)
      .set('Authorization', `Bearer ${logistics.token}`)
      .send({});
    expect(logApprove.status).toBe(403);

    // 4. Commander Bravo cannot approve Alpha's departure
    const bravoApprove = await request(app)
      .post(`/api/v1/transfers/${transferId}/approve`)
      .set('Authorization', `Bearer ${cmdBravo.token}`)
      .send({});
    expect(bravoApprove.status).toBe(403);

    // 5. Commander Alpha approves -> atomic debit & credit
    const alphaApprove = await request(app)
      .post(`/api/v1/transfers/${transferId}/approve`)
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({ decisionNotes: 'Cleared for dispatch' });
    expect(alphaApprove.status).toBe(200);
    expect(alphaApprove.body.data.status).toBe('COMPLETED');

    const afterAlpha = await prisma.baseInventory.findUniqueOrThrow({
      where: { baseId_equipmentTypeId: { baseId: alphaId, equipmentTypeId: eqAmmoId } },
    });
    const afterCharlie = await prisma.baseInventory.findUniqueOrThrow({
      where: { baseId_equipmentTypeId: { baseId: charlieId, equipmentTypeId: eqAmmoId } },
    });
    expect(afterAlpha.onHandQty).toBe(beforeAlpha.onHandQty - 200);
    expect(afterCharlie.onHandQty).toBe(beforeCharlie.onHandQty + 200);

    // 6. Double-approval rejected with 409 + explicit audit action label
    const doubleApprove = await request(app)
      .post(`/api/v1/transfers/${transferId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({});
    expect(doubleApprove.status).toBe(409);

    await new Promise((r) => setTimeout(r, 150));
    const conflictLog = await prisma.auditLog.findFirst({
      where: { action: 'TRANSFER_APPROVAL_CONFLICT', entityId: transferId },
      orderBy: { createdAt: 'desc' },
    });
    expect(conflictLog).not.toBeNull();
    expect(conflictLog?.statusCode).toBe(409);

    // 7. Separation of duties: Commander Alpha cannot self-approve own request
    const selfReq = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({
        fromBaseId: alphaId,
        toBaseId: bravoId,
        equipmentTypeId: eqAmmoId,
        quantity: 50,
      });
    expect(selfReq.status).toBe(201);
    createdTransferIds.push(selfReq.body.data.id);

    const selfApprove = await request(app)
      .post(`/api/v1/transfers/${selfReq.body.data.id}/approve`)
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({});
    expect(selfApprove.status).toBe(403);
  });

  it('rejects transfers exceeding available stock and handles assignment return + expenditure', async () => {
    const overTransfer = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${logistics.token}`)
      .send({
        fromBaseId: alphaId,
        toBaseId: bravoId,
        equipmentTypeId: eqAmmoId,
        quantity: 999999,
      });
    expect(overTransfer.status).toBe(409);

    await new Promise((r) => setTimeout(r, 150));
    const reqConflictLog = await prisma.auditLog.findFirst({
      where: { action: 'TRANSFER_REQUEST_STOCK_CONFLICT', entityId: alphaId },
      orderBy: { createdAt: 'desc' },
    });
    expect(reqConflictLog).not.toBeNull();
    expect(reqConflictLog?.statusCode).toBe(409);

    const asgRes = await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({
        baseId: alphaId,
        equipmentTypeId: eqAmmoId,
        personnelId: personAlphaId,
        quantity: 100,
        notes: 'Test squad issue',
      });
    expect(asgRes.status).toBe(201);
    const asgId = asgRes.body.data.id as string;
    createdAssignmentIds.push(asgId);

    const retRes = await request(app)
      .post(`/api/v1/assignments/${asgId}/return`)
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({ quantity: 40 });
    expect(retRes.status).toBe(200);
    expect(retRes.body.data.outstandingQty).toBe(60);
    expect(retRes.body.data.status).toBe('PARTIAL_RETURN');

    const expRes = await request(app)
      .post('/api/v1/expenditures')
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({
        baseId: alphaId,
        equipmentTypeId: eqAmmoId,
        assignmentId: asgId,
        quantity: 60,
        reason: 'Integration test range firing',
      });
    expect(expRes.status).toBe(201);
    createdExpenditureIds.push(expRes.body.data.id);

    const closedAsg = await prisma.assignment.findUniqueOrThrow({ where: { id: asgId } });
    expect(closedAsg.status).toBe('RETURNED');
    expect(closedAsg.returnedQty).toBe(40);
    expect(closedAsg.expendedQty).toBe(60);
  });

  it('persists user theme preference via profile settings endpoint', async () => {
    const patch = await request(app)
      .patch('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ themePreference: 'DARK' });
    expect(patch.status).toBe(200);
    expect(patch.body.data.themePreference).toBe('DARK');

    // Restore default light preference
    const restore = await request(app)
      .patch('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ themePreference: 'LIGHT' });
    expect(restore.status).toBe(200);
  });

  it('allows Admin to provision users with RBAC, base validation, and redacted audit logs', async () => {
    const nonAdmin = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${cmdAlpha.token}`)
      .send({
        email: 'unauth.user@mams.mil',
        password: 'TestPassword@123',
        fullName: 'Unauthorized Attempt',
        rank: 'Captain',
        role: 'LOGISTICS_OFFICER',
      });
    expect(nonAdmin.status).toBe(403);

    const missingBase = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: 'nobase.cmd@mams.mil',
        password: 'TestPassword@123',
        fullName: 'No Base Commander',
        rank: 'Colonel',
        role: 'BASE_COMMANDER',
      });
    expect(missingBase.status).toBe(422);

    const createdEmail = `test.officer.${Date.now()}@mams.mil`;
    const created = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: createdEmail,
        password: 'TestPassword@123',
        fullName: 'Capt. Test Officer',
        rank: 'Captain',
        role: 'BASE_COMMANDER',
        baseId: alphaId,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.passwordHash).toBeUndefined();
    const userId = created.body.data.id as string;
    createdUserIds.push(userId);

    await new Promise((r) => setTimeout(r, 150));
    const log = await prisma.auditLog.findFirst({
      where: { action: 'USER_CREATED', entityId: userId },
      orderBy: { createdAt: 'desc' },
    });
    expect(log).not.toBeNull();
    expect((log?.requestBody as Record<string, unknown>)?.password).toBe('[REDACTED]');
  });
});
