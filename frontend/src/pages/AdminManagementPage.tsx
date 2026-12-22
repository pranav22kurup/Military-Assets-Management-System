import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Download,
  Package,
  Plus,
  Shield,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, ApiError, buildQuery } from '@/api/client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from '@/components/ui/Primitives';
import { cn, exportToCsv, formatDateTime, formatRole } from '@/lib/utils';
import type {
  AdminUserRecord,
  BaseRef,
  EquipmentCategory,
  EquipmentTypeRef,
  PersonnelRef,
  Role,
} from '@/types/api';

type AdminTab = 'bases' | 'equipment' | 'personnel' | 'users';

const CATEGORIES: EquipmentCategory[] = [
  'VEHICLE',
  'WEAPON',
  'AMMUNITION',
  'COMMUNICATION',
  'OPTICS',
  'OTHER',
];

const ROLES: Role[] = ['ADMIN', 'BASE_COMMANDER', 'LOGISTICS_OFFICER'];

export function AdminManagementPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('bases');
  const [personnelBaseFilter, setPersonnelBaseFilter] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);

  // Base form
  const [baseCode, setBaseCode] = useState('');
  const [baseName, setBaseName] = useState('');
  const [baseLocation, setBaseLocation] = useState('');

  // Equipment form
  const [eqCode, setEqCode] = useState('');
  const [eqName, setEqName] = useState('');
  const [eqCategory, setEqCategory] = useState<EquipmentCategory>('WEAPON');
  const [eqUnit, setEqUnit] = useState('units');
  const [eqDesc, setEqDesc] = useState('');

  // Personnel form
  const [pServiceNo, setPServiceNo] = useState('');
  const [pFullName, setPFullName] = useState('');
  const [pRank, setPRank] = useState('');
  const [pUnitName, setPUnitName] = useState('');
  const [pBaseId, setPBaseId] = useState('');

  // User form
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uRank, setURank] = useState('');
  const [uRole, setURole] = useState<Role>('BASE_COMMANDER');
  const [uBaseId, setUBaseId] = useState('');

  const basesQuery = useQuery({
    queryKey: ['bases'],
    queryFn: () => apiRequest<{ data: BaseRef[] }>('/bases').then((r) => r.data),
  });
  const equipmentQuery = useQuery({
    queryKey: ['equipment-types'],
    queryFn: () => apiRequest<{ data: EquipmentTypeRef[] }>('/equipment-types').then((r) => r.data),
  });
  const personnelQuery = useQuery({
    queryKey: ['personnel', personnelBaseFilter],
    queryFn: () =>
      apiRequest<{ data: PersonnelRef[] }>(
        `/personnel${buildQuery({ baseId: personnelBaseFilter })}`,
      ).then((r) => r.data),
    enabled: tab === 'personnel',
  });
  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiRequest<{ data: AdminUserRecord[] }>('/users').then((r) => r.data),
    enabled: tab === 'users',
  });

  const createBaseMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: BaseRef }>('/bases', {
        method: 'POST',
        body: JSON.stringify({
          code: baseCode,
          name: baseName,
          location: baseLocation,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Created base ${res.data.code} — ${res.data.name}`);
      setBaseCode('');
      setBaseName('');
      setBaseLocation('');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['bases'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to create base'),
  });

  const createEqMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: EquipmentTypeRef }>('/equipment-types', {
        method: 'POST',
        body: JSON.stringify({
          code: eqCode,
          name: eqName,
          category: eqCategory,
          unit: eqUnit,
          description: eqDesc || undefined,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Created equipment type ${res.data.code}`);
      setEqCode('');
      setEqName('');
      setEqUnit('units');
      setEqDesc('');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['equipment-types'] });
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Failed to create equipment type'),
  });

  const createPersonnelMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: PersonnelRef }>('/personnel', {
        method: 'POST',
        body: JSON.stringify({
          serviceNumber: pServiceNo,
          fullName: pFullName,
          rank: pRank,
          unitName: pUnitName,
          baseId: pBaseId,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Added personnel ${res.data.serviceNumber}`);
      setPServiceNo('');
      setPFullName('');
      setPRank('');
      setPUnitName('');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['personnel'] });
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Failed to add personnel'),
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: AdminUserRecord }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: uEmail,
          password: uPassword,
          fullName: uFullName,
          rank: uRank || 'Officer',
          role: uRole,
          baseId: uRole === 'BASE_COMMANDER' ? uBaseId : uBaseId || null,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Created user ${res.data.email}`);
      setUEmail('');
      setUPassword('');
      setUFullName('');
      setURank('');
      setUBaseId('');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed to create user'),
  });

  function openCreateModal() {
    const firstBaseId = basesQuery.data?.[0]?.id ?? '';
    if (!pBaseId && firstBaseId) setPBaseId(firstBaseId);
    if (!uBaseId && firstBaseId) setUBaseId(firstBaseId);
    setModalOpen(true);
  }

  function handleExport() {
    if (tab === 'bases') {
      const rows = basesQuery.data ?? [];
      if (!rows.length) return toast.error('No bases to export');
      exportToCsv(
        'mams-bases.csv',
        [
          { label: 'Code', value: (r) => r.code },
          { label: 'Name', value: (r) => r.name },
          { label: 'Location', value: (r) => r.location ?? '' },
        ],
        rows,
      );
      return toast.success('Exported bases CSV');
    }
    if (tab === 'equipment') {
      const rows = equipmentQuery.data ?? [];
      if (!rows.length) return toast.error('No equipment types to export');
      exportToCsv(
        'mams-equipment-types.csv',
        [
          { label: 'Code', value: (r) => r.code },
          { label: 'Name', value: (r) => r.name },
          { label: 'Category', value: (r) => r.category },
          { label: 'Unit', value: (r) => r.unit },
          { label: 'Description', value: (r) => r.description ?? '' },
        ],
        rows,
      );
      return toast.success('Exported equipment types CSV');
    }
    if (tab === 'personnel') {
      const rows = personnelQuery.data ?? [];
      if (!rows.length) return toast.error('No personnel to export');
      exportToCsv(
        'mams-personnel.csv',
        [
          { label: 'Service Number', value: (r) => r.serviceNumber },
          { label: 'Full Name', value: (r) => r.fullName },
          { label: 'Rank', value: (r) => r.rank },
          { label: 'Unit', value: (r) => r.unitName },
          { label: 'Base', value: (r) => r.base?.name ?? '' },
        ],
        rows,
      );
      return toast.success('Exported personnel CSV');
    }
    const rows = usersQuery.data ?? [];
    if (!rows.length) return toast.error('No users to export');
    exportToCsv(
      'mams-users.csv',
      [
        { label: 'Email', value: (r) => r.email },
        { label: 'Full Name', value: (r) => r.fullName },
        { label: 'Rank', value: (r) => r.rank },
        { label: 'Role', value: (r) => r.role },
        { label: 'Base', value: (r) => r.base?.name ?? 'All Bases' },
        { label: 'Active', value: (r) => r.isActive },
        { label: 'Created At', value: (r) => r.createdAt },
      ],
      rows,
    );
    return toast.success('Exported users CSV');
  }

  const createLabel =
    tab === 'bases'
      ? 'Add Base'
      : tab === 'equipment'
        ? 'Add Equipment'
        : tab === 'personnel'
          ? 'Add Personnel'
          : 'Add User';

  const modalTitle =
    tab === 'bases'
      ? 'Register New Base'
      : tab === 'equipment'
        ? 'Add Equipment Type'
        : tab === 'personnel'
          ? 'Add Personnel Record'
          : 'Create User Account';

  const modalSubtitle =
    tab === 'bases'
      ? 'Creates a new military installation available across purchases, transfers, and assignments.'
      : tab === 'equipment'
        ? 'Defines a new asset catalog entry tracked in the inventory ledger.'
        : tab === 'personnel'
          ? 'Registers a soldier or officer eligible to receive assigned equipment at their stationed base.'
          : 'Provisions a new portal account with role-based permissions. Base Commanders require an assigned base.';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-border bg-surface p-1">
          {(
            [
              { id: 'bases', label: 'Bases', icon: Building2 },
              { id: 'equipment', label: 'Equipment Types', icon: Package },
              { id: 'personnel', label: 'Personnel', icon: Users },
              { id: 'users', label: 'Users', icon: Shield },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            {createLabel}
          </Button>
        </div>
      </div>

      {/* Optional base filter for Personnel */}
      {tab === 'personnel' && (
        <Card className="p-4">
          <div className="max-w-xs">
            <Select
              value={personnelBaseFilter}
              onChange={(e) => setPersonnelBaseFilter(e.target.value)}
            >
              <option value="">All Bases</option>
              {(basesQuery.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </Select>
          </div>
        </Card>
      )}

      {/* Bases Table */}
      {tab === 'bases' && (
        <Card className="overflow-hidden">
          {basesQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (basesQuery.data ?? []).length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" />}
              title="No bases registered"
              description="Add a military base to start tracking asset balances."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Code</th>
                    <th className="px-4 py-3 font-medium">Base Name</th>
                    <th className="px-4 py-3 font-medium">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(basesQuery.data ?? []).map((b) => (
                    <tr key={b.id} className="hover:bg-surface-elevated/60">
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge tone="neutral">{b.code}</Badge>
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">{b.name}</td>
                      <td className="px-4 py-3 text-muted">{b.location ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Equipment Types Table */}
      {tab === 'equipment' && (
        <Card className="overflow-hidden">
          {equipmentQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (equipmentQuery.data ?? []).length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title="No equipment types registered"
              description="Add vehicles, weapons, ammunition, or tactical gear."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Code</th>
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Unit</th>
                    <th className="px-4 py-3 font-medium">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(equipmentQuery.data ?? []).map((eq) => (
                    <tr key={eq.id} className="hover:bg-surface-elevated/60">
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-foreground">
                        {eq.code}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">{eq.name}</td>
                      <td className="px-4 py-3">
                        <Badge tone="accent">{eq.category}</Badge>
                      </td>
                      <td className="px-4 py-3 text-muted">{eq.unit}</td>
                      <td className="max-w-sm truncate px-4 py-3 text-muted" title={eq.description ?? ''}>
                        {eq.description ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Personnel Table */}
      {tab === 'personnel' && (
        <Card className="overflow-hidden">
          {personnelQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (personnelQuery.data ?? []).length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No personnel found"
              description="Add stationed personnel so equipment can be assigned to them."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Service No</th>
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Rank</th>
                    <th className="px-4 py-3 font-medium">Unit</th>
                    <th className="px-4 py-3 font-medium">Base</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(personnelQuery.data ?? []).map((p) => (
                    <tr key={p.id} className="hover:bg-surface-elevated/60">
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-foreground">
                        {p.serviceNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">{p.fullName}</td>
                      <td className="px-4 py-3 text-muted">{p.rank}</td>
                      <td className="px-4 py-3 text-muted">{p.unitName}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.base ? (
                          <>
                            <Badge tone="neutral">{p.base.code}</Badge>
                            <span className="ml-1.5 text-muted">{p.base.name}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Users Table */}
      {tab === 'users' && (
        <Card className="overflow-hidden">
          {usersQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (usersQuery.data ?? []).length === 0 ? (
            <EmptyState
              icon={<Shield className="h-5 w-5" />}
              title="No users found"
              description="Provision accounts for commanders and logistics officers."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-3 font-medium">User</th>
                    <th className="px-3 py-3 font-medium">Role</th>
                    <th className="px-3 py-3 font-medium">Scope / Base</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(usersQuery.data ?? []).map((u) => (
                    <tr key={u.id} className="hover:bg-surface-elevated/60">
                      <td className="px-3 py-3">
                        <p className="font-medium text-foreground">{u.fullName}</p>
                        <p className="font-mono text-[11px] text-muted">{u.email}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge tone="accent">{formatRole(u.role)}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted">
                        {u.base ? `${u.base.code} — ${u.base.name}` : 'All Bases'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge tone={u.isActive ? 'success' : 'danger'}>
                          {u.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted">
                        {formatDateTime(u.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Contextual Create Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={modalTitle} subtitle={modalSubtitle}>
        {tab === 'bases' && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createBaseMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Base Code" hint="e.g. BASE-D">
                <Input
                  required
                  minLength={2}
                  maxLength={20}
                  placeholder="BASE-D"
                  value={baseCode}
                  onChange={(e) => setBaseCode(e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Base Name">
                <Input
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Fort Delta"
                  value={baseName}
                  onChange={(e) => setBaseName(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Location">
              <Input
                required
                minLength={2}
                maxLength={160}
                placeholder="Western Sector, Sector 9"
                value={baseLocation}
                onChange={(e) => setBaseLocation(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createBaseMutation.isPending}>
                {createBaseMutation.isPending ? 'Creating...' : 'Create Base'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'equipment' && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createEqMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Code" hint="e.g. WPN-M17">
                <Input
                  required
                  minLength={2}
                  maxLength={24}
                  placeholder="WPN-M17"
                  value={eqCode}
                  onChange={(e) => setEqCode(e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Category">
                <Select
                  value={eqCategory}
                  onChange={(e) => setEqCategory(e.target.value as EquipmentCategory)}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Field label="Equipment Name">
                  <Input
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder="M17 Modular Handgun"
                    value={eqName}
                    onChange={(e) => setEqName(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Unit">
                <Input
                  required
                  maxLength={24}
                  placeholder="units"
                  value={eqUnit}
                  onChange={(e) => setEqUnit(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Description" hint="Optional">
              <Textarea
                maxLength={250}
                placeholder="Specifications or NATO stock details..."
                value={eqDesc}
                onChange={(e) => setEqDesc(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createEqMutation.isPending}>
                {createEqMutation.isPending ? 'Creating...' : 'Create Equipment'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'personnel' && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createPersonnelMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Service Number">
                <Input
                  required
                  minLength={3}
                  maxLength={32}
                  placeholder="SVC-4001"
                  value={pServiceNo}
                  onChange={(e) => setPServiceNo(e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Stationed Base">
                <Select required value={pBaseId} onChange={(e) => setPBaseId(e.target.value)}>
                  <option value="">Select base...</option>
                  {(basesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Full Name">
                <Input
                  required
                  minLength={2}
                  maxLength={100}
                  placeholder="Sgt. Tara Patel"
                  value={pFullName}
                  onChange={(e) => setPFullName(e.target.value)}
                />
              </Field>
              <Field label="Rank">
                <Input
                  required
                  minLength={2}
                  maxLength={50}
                  placeholder="Sergeant"
                  value={pRank}
                  onChange={(e) => setPRank(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Unit Name">
              <Input
                required
                minLength={2}
                maxLength={100}
                placeholder="2nd Signals Platoon"
                value={pUnitName}
                onChange={(e) => setPUnitName(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createPersonnelMutation.isPending}>
                {createPersonnelMutation.isPending ? 'Adding...' : 'Add Personnel'}
              </Button>
            </div>
          </form>
        )}

        {tab === 'users' && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createUserMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Email Address">
                <Input
                  type="email"
                  required
                  placeholder="officer@mams.mil"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                />
              </Field>
              <Field label="Temporary Password" hint="Min 8 chars">
                <Input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder="Enter secure password"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Full Name">
                <Input
                  required
                  minLength={2}
                  maxLength={100}
                  placeholder="Col. Vikram Singh"
                  value={uFullName}
                  onChange={(e) => setUFullName(e.target.value)}
                />
              </Field>
              <Field label="Rank">
                <Input
                  required
                  minLength={2}
                  maxLength={50}
                  placeholder="Colonel"
                  value={uRank}
                  onChange={(e) => setURank(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Role">
                <Select value={uRole} onChange={(e) => setURole(e.target.value as Role)}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {formatRole(r)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Assigned Base"
                hint={uRole === 'BASE_COMMANDER' ? 'Required' : 'Optional'}
              >
                <Select
                  required={uRole === 'BASE_COMMANDER'}
                  value={uBaseId}
                  onChange={(e) => setUBaseId(e.target.value)}
                >
                  <option value="">
                    {uRole === 'BASE_COMMANDER' ? 'Select base...' : 'All Bases (Cross-Base)'}
                  </option>
                  {(basesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createUserMutation.isPending}>
                {createUserMutation.isPending ? 'Creating...' : 'Create User'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
