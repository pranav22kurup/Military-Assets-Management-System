import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { EquipmentCategory, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { Errors } from '../../lib/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { assertBaseWriteAccess, authorizeRoles, resolveScopedBaseId } from '../../middleware/rbac.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const referenceRouter = Router();

referenceRouter.use(authenticate);

const createBaseSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  name: z.string().trim().min(2).max(80),
  location: z.string().trim().min(2).max(160),
});

const createEquipmentSchema = z.object({
  code: z.string().trim().min(2).max(24).toUpperCase(),
  name: z.string().trim().min(2).max(100),
  category: z.nativeEnum(EquipmentCategory),
  unit: z.string().trim().min(1).max(24).default('units'),
  description: z.string().trim().max(250).optional(),
});

const createPersonnelSchema = z.object({
  serviceNumber: z.string().trim().min(3).max(32).toUpperCase(),
  fullName: z.string().trim().min(2).max(100),
  rank: z.string().trim().min(2).max(50),
  unitName: z.string().trim().min(2).max(100),
  baseId: z.string().uuid(),
});

const createUserSchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    fullName: z.string().trim().min(2).max(100),
    rank: z.string().trim().min(2).max(50).default('Officer'),
    role: z.nativeEnum(Role),
    baseId: z.string().uuid().optional().nullable(),
  })
  .refine((data) => data.role !== Role.BASE_COMMANDER || Boolean(data.baseId), {
    message: 'Base Commander accounts must be assigned to a base',
    path: ['baseId'],
  });

referenceRouter.get(
  '/bases',
  asyncHandler(async (_req, res) => {
    const bases = await prisma.base.findMany({ orderBy: { code: 'asc' } });
    res.json({ data: bases });
  }),
);

referenceRouter.post(
  '/bases',
  authorizeRoles(Role.ADMIN),
  validateBody(createBaseSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBaseSchema>;
    const created = await prisma.base.create({ data: body });
    req.auditMeta = { action: 'BASE_CREATED', entityType: 'Base', entityId: created.id };
    res.status(201).json({ data: created });
  }),
);

referenceRouter.get(
  '/equipment-types',
  asyncHandler(async (_req, res) => {
    const items = await prisma.equipmentType.findMany({
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    res.json({ data: items });
  }),
);

referenceRouter.post(
  '/equipment-types',
  authorizeRoles(Role.ADMIN),
  validateBody(createEquipmentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createEquipmentSchema>;
    const created = await prisma.equipmentType.create({ data: body });
    req.auditMeta = {
      action: 'EQUIPMENT_TYPE_CREATED',
      entityType: 'EquipmentType',
      entityId: created.id,
    };
    res.status(201).json({ data: created });
  }),
);

referenceRouter.get(
  '/personnel',
  authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER),
  asyncHandler(async (req, res) => {
    const requestedBaseId = typeof req.query.baseId === 'string' ? req.query.baseId : undefined;
    const baseId = resolveScopedBaseId(req, requestedBaseId);
    const people = await prisma.personnel.findMany({
      where: { isActive: true, ...(baseId ? { baseId } : {}) },
      include: { base: { select: { id: true, code: true, name: true } } },
      orderBy: [{ base: { code: 'asc' } }, { fullName: 'asc' }],
    });
    res.json({ data: people });
  }),
);

referenceRouter.post(
  '/personnel',
  authorizeRoles(Role.ADMIN, Role.BASE_COMMANDER),
  validateBody(createPersonnelSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPersonnelSchema>;
    assertBaseWriteAccess(req, body.baseId);
    const created = await prisma.personnel.create({
      data: body,
      include: { base: { select: { id: true, code: true, name: true } } },
    });
    req.auditMeta = {
      action: 'PERSONNEL_CREATED',
      entityType: 'Personnel',
      entityId: created.id,
    };
    res.status(201).json({ data: created });
  }),
);

referenceRouter.get(
  '/inventory',
  asyncHandler(async (req, res) => {
    const requestedBaseId = typeof req.query.baseId === 'string' ? req.query.baseId : undefined;
    const equipmentTypeId = typeof req.query.equipmentTypeId === 'string' ? req.query.equipmentTypeId : undefined;
    const isLogistics = req.user!.role === Role.LOGISTICS_OFFICER;
    const baseId = isLogistics ? requestedBaseId || undefined : resolveScopedBaseId(req, requestedBaseId);

    const rows = await prisma.baseInventory.findMany({
      where: {
        ...(baseId ? { baseId } : {}),
        ...(equipmentTypeId ? { equipmentTypeId } : {}),
      },
      include: {
        base: { select: { id: true, code: true, name: true } },
        equipmentType: { select: { id: true, code: true, name: true, category: true, unit: true } },
      },
      orderBy: [{ base: { code: 'asc' } }, { equipmentType: { name: 'asc' } }],
    });

    // Logistics Officers need availableQty to plan valid transfers without exposing assignedQty breakdown directly.
    const data = rows.map((row) => ({
      id: row.id,
      baseId: row.baseId,
      equipmentTypeId: row.equipmentTypeId,
      onHandQty: row.onHandQty,
      assignedQty: isLogistics ? null : row.assignedQty,
      availableQty: row.onHandQty - row.assignedQty,
      base: row.base,
      equipmentType: row.equipmentType,
      updatedAt: row.updatedAt,
    }));

    res.json({ data });
  }),
);

referenceRouter.get(
  '/users',
  authorizeRoles(Role.ADMIN),
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        rank: true,
        role: true,
        baseId: true,
        themePreference: true,
        isActive: true,
        createdAt: true,
        base: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });
    res.json({ data: users });
  }),
);

referenceRouter.post(
  '/users',
  authorizeRoles(Role.ADMIN),
  validateBody(createUserSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createUserSchema>;
    const normalizedBaseId = body.role === Role.BASE_COMMANDER ? body.baseId! : body.baseId || null;

    if (normalizedBaseId) {
      const baseExists = await prisma.base.findUnique({
        where: { id: normalizedBaseId },
        select: { id: true },
      });
      if (!baseExists) {
        throw Errors.badRequest('Selected base does not exist');
      }
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const created = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        fullName: body.fullName,
        rank: body.rank,
        role: body.role,
        baseId: normalizedBaseId,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        rank: true,
        role: true,
        baseId: true,
        themePreference: true,
        isActive: true,
        createdAt: true,
        base: { select: { id: true, code: true, name: true } },
      },
    });

    req.auditMeta = { action: 'USER_CREATED', entityType: 'User', entityId: created.id };
    res.status(201).json({ data: created });
  }),
);
