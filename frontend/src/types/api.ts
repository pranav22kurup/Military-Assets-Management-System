export type Role = 'ADMIN' | 'BASE_COMMANDER' | 'LOGISTICS_OFFICER';
export type ThemePreference = 'LIGHT' | 'DARK' | 'SYSTEM';
export type EquipmentCategory =
  | 'VEHICLE'
  | 'WEAPON'
  | 'AMMUNITION'
  | 'COMMUNICATION'
  | 'OPTICS'
  | 'OTHER';
export type TransferStatus = 'PENDING' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';
export type AssignmentStatus = 'ACTIVE' | 'PARTIAL_RETURN' | 'RETURNED';

export interface BaseRef {
  id: string;
  code: string;
  name: string;
  location?: string;
}

export interface EquipmentTypeRef {
  id: string;
  code: string;
  name: string;
  category: EquipmentCategory;
  unit: string;
  description?: string | null;
}

export interface PersonnelRef {
  id: string;
  serviceNumber: string;
  fullName: string;
  rank: string;
  unitName: string;
  baseId?: string;
  base?: BaseRef;
}

export interface UserSummary {
  id: string;
  fullName: string;
  rank: string;
  role?: Role;
  email?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  rank: string;
  role: Role;
  baseId: string | null;
  themePreference: ThemePreference;
  base: BaseRef | null;
}

export interface AdminUserRecord extends AuthUser {
  isActive: boolean;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface InventoryRow {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  onHandQty: number;
  assignedQty: number | null;
  availableQty: number;
  base: BaseRef;
  equipmentType: EquipmentTypeRef;
  updatedAt: string;
}

export interface Purchase {
  id: string;
  referenceNo: string;
  baseId: string;
  equipmentTypeId: string;
  quantity: number;
  unitCost: string | null;
  supplier: string;
  assetSerials: string | null;
  notes: string | null;
  purchasedAt: string;
  createdAt: string;
  base: BaseRef;
  equipmentType: EquipmentTypeRef;
  createdBy: UserSummary;
}

export interface Transfer {
  id: string;
  referenceNo: string;
  fromBaseId: string;
  toBaseId: string;
  equipmentTypeId: string;
  quantity: number;
  status: TransferStatus;
  notes: string | null;
  decisionNotes: string | null;
  requestedAt: string;
  approvedAt: string | null;
  createdById: string;
  approvedById: string | null;
  fromBase: BaseRef;
  toBase: BaseRef;
  equipmentType: EquipmentTypeRef;
  createdBy: UserSummary;
  approvedBy: UserSummary | null;
}

export interface Assignment {
  id: string;
  referenceNo: string;
  baseId: string;
  equipmentTypeId: string;
  personnelId: string;
  quantity: number;
  returnedQty: number;
  expendedQty: number;
  outstandingQty: number;
  serialNo: string | null;
  status: AssignmentStatus;
  notes: string | null;
  assignedAt: string;
  returnedAt: string | null;
  base: BaseRef;
  equipmentType: EquipmentTypeRef;
  personnel: PersonnelRef;
  createdBy: UserSummary;
}

export interface Expenditure {
  id: string;
  referenceNo: string;
  baseId: string;
  equipmentTypeId: string;
  assignmentId: string | null;
  quantity: number;
  reason: string;
  notes: string | null;
  expendedAt: string;
  base: BaseRef;
  equipmentType: EquipmentTypeRef;
  assignment: {
    id: string;
    referenceNo: string;
    personnel: { fullName: string; rank: string; serviceNumber: string };
  } | null;
  createdBy: UserSummary;
}

export interface AuditLog {
  id: string;
  userId: string | null;
  userEmail: string | null;
  userRole: string | null;
  method: string;
  path: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  requestBody: Record<string, unknown> | null;
  statusCode: number;
  ipAddress: string | null;
  userAgent: string | null;
  durationMs: number;
  createdAt: string;
  user: UserSummary | null;
}

export interface DashboardMetrics {
  filters: {
    startDate: string;
    endDate: string;
    baseId: string | null;
    equipmentTypeId: string | null;
  };
  permissions: {
    canViewOperationalMetrics: boolean;
  };
  metrics: {
    openingBalance: number;
    closingBalance: number;
    netMovement: number;
    purchases: number;
    transfersIn: number;
    transfersOut: number;
    assigned: {
      activeTotal: number;
      periodIssued: number;
      availableBalance: number;
    } | null;
    expended: number | null;
  };
  pendingTransfersCount: number;
  movementByCategory: Array<{
    category: string;
    purchases: number;
    transfersIn: number;
    transfersOut: number;
    expended: number;
  }>;
  stockByBase: Array<{
    baseId: string;
    code: string;
    name: string;
    onHandQty: number;
    assignedQty: number | null;
    availableQty: number;
  }>;
}

export interface NetMovementDetails {
  summary: {
    purchases: number;
    transfersIn: number;
    transfersOut: number;
    netMovement: number;
  };
  purchases: Purchase[];
  transfersIn: Transfer[];
  transfersOut: Transfer[];
}
