import type { Role } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  rank: string;
  role: Role;
  baseId: string | null;
}

export interface AuditMeta {
  action: string;
  entityType?: string;
  entityId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      auditMeta?: AuditMeta;
      requestId?: string;
    }
  }
}

export {};
