import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardList,
  Download,
  Flame,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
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
  PaginationBar,
  Select,
  Skeleton,
  Textarea,
  type BadgeTone,
} from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { cn, exportToCsv, formatDateTime, formatNumber, formatUnit } from '@/lib/utils';
import type {
  Assignment,
  AssignmentStatus,
  BaseRef,
  EquipmentTypeRef,
  Expenditure,
  InventoryRow,
  PaginatedResponse,
  PersonnelRef,
} from '@/types/api';

const ASSIGNMENT_TONE: Record<AssignmentStatus, BadgeTone> = {
  ACTIVE: 'info',
  PARTIAL_RETURN: 'warning',
  RETURNED: 'success',
};

type WorkspaceTab = 'assignments' | 'expenditures';

export function AssignmentsExpendituresPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isCommander = user?.role === 'BASE_COMMANDER';

  const [tab, setTab] = useState<WorkspaceTab>('assignments');
  const [baseId, setBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [equipmentTypeId, setEquipmentTypeId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  // Assign modal
  const [assignOpen, setAssignOpen] = useState(false);
  const [aBaseId, setABaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [aEqId, setAEqId] = useState('');
  const [aPersonnelId, setAPersonnelId] = useState('');
  const [aQty, setAQty] = useState('');
  const [aSerial, setASerial] = useState('');
  const [aNotes, setANotes] = useState('');

  // Return modal
  const [returnTarget, setReturnTarget] = useState<Assignment | null>(null);
  const [returnQty, setReturnQty] = useState('');
  const [returnNotes, setReturnNotes] = useState('');

  // Expenditure modal
  const [expOpen, setExpOpen] = useState(false);
  const [eBaseId, setEBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [eEqId, setEEqId] = useState('');
  const [eAssignmentId, setEAssignmentId] = useState('');
  const [eQty, setEQty] = useState('');
  const [eReason, setEReason] = useState('');
  const [eNotes, setENotes] = useState('');

  const scopedFilterBase = isCommander ? user?.baseId ?? '' : baseId;

  const basesQuery = useQuery({
    queryKey: ['bases'],
    queryFn: () => apiRequest<{ data: BaseRef[] }>('/bases').then((r) => r.data),
  });
  const equipmentQuery = useQuery({
    queryKey: ['equipment-types'],
    queryFn: () => apiRequest<{ data: EquipmentTypeRef[] }>('/equipment-types').then((r) => r.data),
  });
  const personnelQuery = useQuery({
    queryKey: ['personnel', isCommander ? user?.baseId : aBaseId],
    queryFn: () =>
      apiRequest<{ data: PersonnelRef[] }>(
        `/personnel${buildQuery({ baseId: isCommander ? user?.baseId ?? '' : aBaseId })}`,
      ).then((r) => r.data),
    enabled: assignOpen && Boolean(isCommander ? user?.baseId : aBaseId),
  });
  const assignInvQuery = useQuery({
    queryKey: ['inventory', isCommander ? user?.baseId : aBaseId],
    queryFn: () =>
      apiRequest<{ data: InventoryRow[] }>(
        `/inventory${buildQuery({ baseId: isCommander ? user?.baseId ?? '' : aBaseId })}`,
      ).then((r) => r.data),
    enabled: assignOpen && Boolean(isCommander ? user?.baseId : aBaseId),
  });
  const activeAssignmentsForExpQuery = useQuery({
    queryKey: ['assignments-open-for-exp', isCommander ? user?.baseId : eBaseId, eEqId],
    queryFn: () =>
      apiRequest<PaginatedResponse<Assignment>>(
        `/assignments${buildQuery({
          baseId: isCommander ? user?.baseId ?? '' : eBaseId,
          equipmentTypeId: eEqId,
          limit: 50,
        })}`,
      ).then((r) => r.data.filter((a) => a.outstandingQty > 0)),
    enabled: expOpen && Boolean(isCommander ? user?.baseId : eBaseId) && Boolean(eEqId),
  });

  const assignmentsQuery = useQuery({
    queryKey: ['assignments', { scopedFilterBase, equipmentTypeId, statusFilter, startDate, endDate, search, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<Assignment>>(
        `/assignments${buildQuery({
          baseId: scopedFilterBase,
          equipmentTypeId,
          status: statusFilter,
          startDate,
          endDate,
          search,
          page,
          limit: 15,
        })}`,
      ),
    enabled: tab === 'assignments',
  });

  const expendituresQuery = useQuery({
    queryKey: ['expenditures', { scopedFilterBase, equipmentTypeId, startDate, endDate, search, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<Expenditure>>(
        `/expenditures${buildQuery({
          baseId: scopedFilterBase,
          equipmentTypeId,
          startDate,
          endDate,
          search,
          page,
          limit: 15,
        })}`,
      ),
    enabled: tab === 'expenditures',
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['assignments'] });
    void queryClient.invalidateQueries({ queryKey: ['expenditures'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
  };

  const assignMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: Assignment }>('/assignments', {
        method: 'POST',
        body: JSON.stringify({
          baseId: isCommander ? user?.baseId : aBaseId,
          equipmentTypeId: aEqId,
          personnelId: aPersonnelId,
          quantity: Number(aQty),
          serialNo: aSerial || undefined,
          notes: aNotes || undefined,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Issued assignment ${res.data.referenceNo}`);
      setAssignOpen(false);
      setAQty('');
      setASerial('');
      setANotes('');
      invalidate();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to assign asset');
    },
  });

  const returnMutation = useMutation({
    mutationFn: () => {
      if (!returnTarget) throw new Error('No assignment selected');
      return apiRequest<{ data: Assignment }>(`/assignments/${returnTarget.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ quantity: Number(returnQty), notes: returnNotes || undefined }),
      });
    },
    onSuccess: (res) => {
      toast.success(`Returned stock for ${res.data.referenceNo}`);
      setReturnTarget(null);
      setReturnQty('');
      setReturnNotes('');
      invalidate();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to return asset');
    },
  });

  const expMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: Expenditure }>('/expenditures', {
        method: 'POST',
        body: JSON.stringify({
          baseId: isCommander ? user?.baseId : eBaseId,
          equipmentTypeId: eEqId,
          assignmentId: eAssignmentId || null,
          quantity: Number(eQty),
          reason: eReason,
          notes: eNotes || undefined,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Recorded expenditure ${res.data.referenceNo}`);
      setExpOpen(false);
      setEAssignmentId('');
      setEQty('');
      setEReason('');
      setENotes('');
      invalidate();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to record expenditure');
    },
  });

  function handleExport() {
    if (tab === 'assignments') {
      const rows = assignmentsQuery.data?.data ?? [];
      if (!rows.length) {
        toast.error('No assignments to export');
        return;
      }
      exportToCsv(
        `mams-assignments-page-${page}.csv`,
        [
          { label: 'Reference', value: (r) => r.referenceNo },
          { label: 'Status', value: (r) => r.status },
          { label: 'Base', value: (r) => r.base.name },
          { label: 'Personnel', value: (r) => `${r.personnel.rank} ${r.personnel.fullName}` },
          { label: 'Service No', value: (r) => r.personnel.serviceNumber },
          { label: 'Equipment', value: (r) => r.equipmentType.name },
          { label: 'Issued', value: (r) => r.quantity },
          { label: 'Returned', value: (r) => r.returnedQty },
          { label: 'Expended', value: (r) => r.expendedQty },
          { label: 'Outstanding', value: (r) => r.outstandingQty },
          { label: 'Assigned At', value: (r) => r.assignedAt },
        ],
        rows,
      );
      toast.success('Exported assignments CSV');
      return;
    }
    const rows = expendituresQuery.data?.data ?? [];
    if (!rows.length) {
      toast.error('No expenditures to export');
      return;
    }
    exportToCsv(
      `mams-expenditures-page-${page}.csv`,
      [
        { label: 'Reference', value: (r) => r.referenceNo },
        { label: 'Expended At', value: (r) => r.expendedAt },
        { label: 'Base', value: (r) => r.base.name },
        { label: 'Equipment', value: (r) => r.equipmentType.name },
        { label: 'Quantity', value: (r) => r.quantity },
        { label: 'Reason', value: (r) => r.reason },
        { label: 'Linked Assignment', value: (r) => r.assignment?.referenceNo ?? '' },
        { label: 'Recorded By', value: (r) => r.createdBy.fullName },
      ],
      rows,
    );
    toast.success('Exported expenditures CSV');
  }

  const selectedAssignStock = (assignInvQuery.data ?? []).find(
    (r) => r.equipmentTypeId === aEqId,
  );

  return (
    <div className="space-y-5">
      {/* Tabs + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => {
              setTab('assignments');
              setPage(1);
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors',
              tab === 'assignments'
                ? 'bg-accent text-accent-foreground'
                : 'text-muted hover:text-foreground',
            )}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Assignments
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('expenditures');
              setPage(1);
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors',
              tab === 'expenditures'
                ? 'bg-accent text-accent-foreground'
                : 'text-muted hover:text-foreground',
            )}
          >
            <Flame className="h-3.5 w-3.5" />
            Expenditures
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              if (!isCommander && !eBaseId && basesQuery.data?.[0]) setEBaseId(basesQuery.data[0].id);
              if (!eEqId && equipmentQuery.data?.[0]) setEEqId(equipmentQuery.data[0].id);
              setExpOpen(true);
            }}
          >
            <Flame className="h-4 w-4" />
            Record Expenditure
          </Button>
          <Button
            onClick={() => {
              if (!isCommander && !aBaseId && basesQuery.data?.[0]) setABaseId(basesQuery.data[0].id);
              if (!aEqId && equipmentQuery.data?.[0]) setAEqId(equipmentQuery.data[0].id);
              setAssignOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Assign Asset
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input
              className="pl-9"
              placeholder={
                tab === 'assignments'
                  ? 'Search assignments...'
                  : 'Search expenditures...'
              }
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={scopedFilterBase}
            disabled={isCommander}
            onChange={(e) => {
              setBaseId(e.target.value);
              setPage(1);
            }}
          >
            {!isCommander && <option value="">All Bases</option>}
            {(basesQuery.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </Select>
          <Select
            value={equipmentTypeId}
            onChange={(e) => {
              setEquipmentTypeId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Equipment</option>
            {(equipmentQuery.data ?? []).map((eq) => (
              <option key={eq.id} value={eq.id}>
                {eq.name}
              </option>
            ))}
          </Select>
          {tab === 'assignments' && (
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="PARTIAL_RETURN">Partial Return</option>
              <option value="RETURNED">Returned / Closed</option>
            </Select>
          )}
          <Input
            type="date"
            aria-label="Start date"
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
          <Input
            type="date"
            aria-label="End date"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Active tab table */}
      {tab === 'assignments' ? (
        <Card className="overflow-hidden">
          {assignmentsQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : (assignmentsQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No asset assignments found"
              description="Assign equipment to personnel to track custody and returns."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Personnel</th>
                    <th className="px-4 py-3 font-medium">Base</th>
                    <th className="px-4 py-3 font-medium">Equipment</th>
                    <th className="px-4 py-3 text-right font-medium">Issued / Ret / Exp</th>
                    <th className="px-4 py-3 text-right font-medium">Active</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(assignmentsQuery.data?.data ?? []).map((a) => (
                    <tr key={a.id} className="hover:bg-surface-elevated/60">
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className="font-mono font-medium text-foreground">{a.referenceNo}</p>
                        <p className="text-[11px] text-muted">{formatDateTime(a.assignedAt)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={ASSIGNMENT_TONE[a.status]}>
                          {a.status.replace('_', ' ')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{a.personnel.fullName}</p>
                        <p className="font-mono text-[11px] text-muted">
                          {a.personnel.serviceNumber} · {a.personnel.unitName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="neutral">{a.base.code}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{a.equipmentType.name}</p>
                        {a.serialNo && <p className="text-[11px] text-muted">{a.serialNo}</p>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-muted tabular-nums">
                        {formatNumber(a.quantity)} / {formatNumber(a.returnedQty)} /{' '}
                        {formatNumber(a.expendedQty)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                        {formatNumber(a.outstandingQty)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {a.outstandingQty > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReturnTarget(a);
                              setReturnQty(String(a.outstandingQty));
                              setReturnNotes('');
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Return
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar meta={assignmentsQuery.data?.meta} onPageChange={setPage} />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {expendituresQuery.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : (expendituresQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              icon={<Flame className="h-5 w-5" />}
              title="No expenditures recorded"
              description="Expended assets permanently deduct from base inventory and Closing Balance."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Base</th>
                    <th className="px-4 py-3 font-medium">Equipment</th>
                    <th className="px-4 py-3 font-medium">Reason</th>
                    <th className="px-4 py-3 font-medium">Source</th>
                    <th className="px-4 py-3 text-right font-medium">Quantity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(expendituresQuery.data?.data ?? []).map((x) => (
                    <tr key={x.id} className="hover:bg-surface-elevated/60">
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-foreground">
                        {x.referenceNo}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted">
                        {formatDateTime(x.expendedAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge tone="neutral">{x.base.code}</Badge>
                        <span className="ml-1.5">{x.base.name}</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                        {x.equipmentType.name}
                      </td>
                      <td className="px-4 py-3 text-muted">{x.reason}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {x.assignment ? (
                          <Badge tone="info">{x.assignment.referenceNo}</Badge>
                        ) : (
                          <span className="text-[11px] text-muted">Base Stock</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-danger tabular-nums">
                        −{formatNumber(x.quantity)}{' '}
                        <span className="font-sans text-[10px] font-normal text-muted">
                          {formatUnit(x.quantity, x.equipmentType.unit)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar meta={expendituresQuery.data?.meta} onPageChange={setPage} />
        </Card>
      )}

      {/* Assign Asset Modal */}
      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign Asset to Personnel"
        subtitle="Moves stock from unassigned pool into active custody without reducing total owned balance."
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            assignMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Base">
              <Select
                required
                disabled={isCommander}
                value={isCommander ? user?.baseId ?? '' : aBaseId}
                onChange={(e) => {
                  setABaseId(e.target.value);
                  setAPersonnelId('');
                }}
              >
                <option value="">Select base...</option>
                {(basesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Personnel">
              <Select
                required
                value={aPersonnelId}
                onChange={(e) => setAPersonnelId(e.target.value)}
              >
                <option value="">Select personnel...</option>
                {(personnelQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.rank} {p.fullName} ({p.serviceNumber})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Equipment Type">
              <Select required value={aEqId} onChange={(e) => setAEqId(e.target.value)}>
                <option value="">Select equipment...</option>
                {(equipmentQuery.data ?? []).map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name} ({eq.unit})
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Quantity"
              hint={
                selectedAssignStock
                  ? `Available: ${formatNumber(selectedAssignStock.availableQty)}`
                  : undefined
              }
            >
              <Input
                type="number"
                min={1}
                max={selectedAssignStock?.availableQty}
                required
                value={aQty}
                onChange={(e) => setAQty(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Serial / Lot No" hint="Optional">
            <Input value={aSerial} onChange={(e) => setASerial(e.target.value)} />
          </Field>
          <Field label="Notes" hint="Optional">
            <Textarea value={aNotes} onChange={(e) => setANotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={assignMutation.isPending}>
              {assignMutation.isPending ? 'Assigning...' : 'Confirm Assignment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Return Modal */}
      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title="Return Assigned Assets"
        subtitle={
          returnTarget
            ? `${returnTarget.referenceNo} · Outstanding: ${formatNumber(returnTarget.outstandingQty)} ${returnTarget.equipmentType.unit}`
            : undefined
        }
      >
        {returnTarget && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              returnMutation.mutate();
            }}
            className="space-y-4"
          >
            <Field label="Quantity to Return">
              <Input
                type="number"
                min={1}
                max={returnTarget.outstandingQty}
                required
                value={returnQty}
                onChange={(e) => setReturnQty(e.target.value)}
              />
            </Field>
            <Field label="Condition / Notes" hint="Optional">
              <Textarea value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReturnTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={returnMutation.isPending}>
                {returnMutation.isPending ? 'Returning...' : 'Confirm Return'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Record Expenditure Modal */}
      <Modal
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Record Expended Assets"
        subtitle="Permanently deducts consumed, destroyed, or expended stock from the ledger."
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            expMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Base">
              <Select
                required
                disabled={isCommander}
                value={isCommander ? user?.baseId ?? '' : eBaseId}
                onChange={(e) => {
                  setEBaseId(e.target.value);
                  setEAssignmentId('');
                }}
              >
                <option value="">Select base...</option>
                {(basesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Equipment Type">
              <Select
                required
                value={eEqId}
                onChange={(e) => {
                  setEEqId(e.target.value);
                  setEAssignmentId('');
                }}
              >
                <option value="">Select equipment...</option>
                {(equipmentQuery.data ?? []).map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name} ({eq.unit})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Source Pool / Linked Assignment" hint="Optional">
            <Select value={eAssignmentId} onChange={(e) => setEAssignmentId(e.target.value)}>
              <option value="">Unassigned base stock</option>
              {(activeAssignmentsForExpQuery.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.referenceNo} — {a.personnel.fullName} ({formatNumber(a.outstandingQty)} active)
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Quantity Expended">
              <Input
                type="number"
                min={1}
                required
                value={eQty}
                onChange={(e) => setEQty(e.target.value)}
              />
            </Field>
            <Field label="Reason">
              <Input
                required
                placeholder="e.g. Live-fire training drill"
                value={eReason}
                onChange={(e) => setEReason(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Notes" hint="Optional">
            <Textarea value={eNotes} onChange={(e) => setENotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExpOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={expMutation.isPending}>
              {expMutation.isPending ? 'Recording...' : 'Record Expenditure'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
