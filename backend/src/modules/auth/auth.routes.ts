import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { Errors } from '../../lib/errors.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../../lib/tokens.js';
import { authenticate } from '../../middleware/auth.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';

export const authRouter = Router();

const REFRESH_COOKIE = 'mams_refresh_token';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const preferencesSchema = z.object({
  themePreference: z.enum(['LIGHT', 'DARK', 'SYSTEM']),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const userSelect = {
  id: true,
  email: true,
  fullName: true,
  rank: true,
  role: true,
  baseId: true,
  themePreference: true,
  isActive: true,
  base: {
    select: { id: true, code: true, name: true, location: true },
  },
} as const;

function setRefreshCookie(res: import('express').Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

authRouter.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const normalizedEmail = email.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        base: { select: { id: true, code: true, name: true, location: true } },
      },
    });

    if (!user || !user.isActive) {
      req.auditMeta = { action: 'LOGIN_FAILED', entityType: 'User' };
      throw Errors.unauthorized('Invalid email or password');
    }

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      req.auditMeta = { action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id };
      throw Errors.unauthorized('Invalid email or password');
    }

    const tokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      baseId: user.baseId,
    };

    const accessToken = signAccessToken(tokenPayload);
    const refreshToken = signRefreshToken(tokenPayload);
    setRefreshCookie(res, refreshToken);

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role,
      baseId: user.baseId,
    };
    req.auditMeta = { action: 'LOGIN_SUCCESS', entityType: 'User', entityId: user.id };

    res.json({
      data: {
        accessToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          rank: user.rank,
          role: user.role,
          baseId: user.baseId,
          themePreference: user.themePreference,
          base: user.base,
        },
      },
    });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) {
      throw Errors.unauthorized('No refresh token provided');
    }

    let payload;
    try {
      payload = verifyRefreshToken(token);
    } catch {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
      throw Errors.unauthorized('Invalid or expired refresh token');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: userSelect,
    });

    if (!user || !user.isActive) {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
      throw Errors.unauthorized('Account is inactive or no longer exists');
    }

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      baseId: user.baseId,
    });

    req.auditMeta = { action: 'TOKEN_REFRESH', entityType: 'User', entityId: user.id };
    res.json({ data: { accessToken, user } });
  }),
);

authRouter.post('/logout', (req, res) => {
  req.auditMeta = { action: 'LOGOUT', entityType: 'User', entityId: req.user?.id };
  res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  res.json({ data: { loggedOut: true } });
});

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: userSelect,
    });
    if (!user) throw Errors.notFound('User not found');
    res.json({ data: user });
  }),
);

authRouter.patch(
  '/preferences',
  authenticate,
  validateBody(preferencesSchema),
  asyncHandler(async (req, res) => {
    const { themePreference } = req.body as z.infer<typeof preferencesSchema>;
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: { themePreference },
      select: userSelect,
    });
    req.auditMeta = {
      action: 'PROFILE_PREFERENCES_UPDATED',
      entityType: 'User',
      entityId: updated.id,
    };
    res.json({ data: updated });
  }),
);

authRouter.patch(
  '/password',
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;
    const existing = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, passwordHash: true },
    });
    if (!existing) throw Errors.notFound('User not found');

    const ok = await bcrypt.compare(currentPassword, existing.passwordHash);
    if (!ok) {
      throw Errors.badRequest('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: existing.id },
      data: { passwordHash },
    });

    req.auditMeta = { action: 'PASSWORD_CHANGED', entityType: 'User', entityId: existing.id };
    res.json({ data: { updated: true } });
  }),
);
