import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma.js';
import { Errors } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/tokens.js';

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return next(Errors.unauthorized('Missing Bearer access token'));
    }

    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        rank: true,
        role: true,
        baseId: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return next(Errors.unauthorized('Account is inactive or no longer exists'));
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role,
      baseId: user.baseId,
    };

    next();
  } catch {
    next(Errors.unauthorized('Invalid or expired access token'));
  }
}
