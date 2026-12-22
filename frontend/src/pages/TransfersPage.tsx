import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Download,
  Plus,
  Search,
  XCircle,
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
import { exportToCsv, formatDate, formatDateTime, formatNumber, formatUnit } from '@/lib/utils';
import type {
  BaseRef,
  EquipmentTypeRef,
  InventoryRow,
  PaginatedResponse,
  Transfer,
  TransferStatus,
} from '@/types/api';

const STATUS_TONE: Record<TransferStatus, BadgeTone> = {
  PENDING: 'warning',
  COMPLETED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

type DecisionAction = 'approve' | 'reject' | 'cancel';

export function TransfersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const isCommander = user?.role === 'BASE_COMMANDER';
  const isAdmin = user?.role === 'ADMIN';

  const [baseId, setBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [equipmentTypeId, setEquipmentTypeId] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [direction, setDirection] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [requestOpen, setRequestOpen] = useState(false);
  const [fromBaseId, setFromBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [toBaseId, setToBaseId] = useState('');
  const [formEqId, setFormEqId] = useState('');
  const [formQty, setFormQty] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const [decisionTarget, setDecisionTarget] = useState<{
    transfer: Transfer;
    action: DecisionAction;
  } | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');

  const basesQuery = useQuery({
    queryKey: ['bases'],
    queryFn: () => apiRequest<{ data: BaseRef[] }>('/bases').then((r) => r.data),
  });
  const equipmentQuery = useQuery({
    queryKey: ['equipment-types'],
    queryFn: () => apiRequest<{ data: EquipmentTypeRef[] }>('/equipment-types').then((r) => r.data),
  });
  const inventoryQuery = useQuery({
    queryKey: ['inventory', fromBaseId],
    queryFn: () =>
      apiRequest<{ data: InventoryRow[] }>(`/inventory${buildQuery({ baseId: fromBaseId })}`).then(
        (r) => r.data,
      ),
    enabled: Boolean(requestOpen && fromBaseId),
  });

  const listQuery = useQuery({
    queryKey: ['transfers', { baseId, equipmentTypeId, status, direction, startDate, endDate, search, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<Transfer>>(
        `/transfers${buildQuery({
          baseId: isCommander ? user?.baseId ?? '' : baseId,
          equipmentTypeId,
          status,
          direction,
          startDate,
          endDate,
          search,
          page,
          limit: 15,
        })}`,
      ),
  });

  const selectedStock = (inventoryQuery.data ?? []).find((r) => r.equipmentTypeId === formEqId);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['transfers'] });
    void queryClient.invalidateQueries({ queryKey: ['pending-transfers-count'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
  };

  const requestMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: Transfer }>('/transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromBaseId: isCommander ? user?.baseId : fromBaseId,
          toBaseId,
          equipmentTypeId: formEqId,
          quantity: Number(formQty),
          notes: formNotes || undefined,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Transfer ${res.data.referenceNo} submitted for approval`);
      setRequestOpen(false);
      setFormQty('');
      setFormNotes('');
      invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create transfer request');
    },
  });

  const decisionMutation = useMutation({
    mutationFn: async () => {
      if (!decisionTarget) throw new Error('No transfer selected');
      return apiRequest<{ data: Transfer }>(
        `/transfers/${decisionTarget.transfer.id}/${decisionTarget.action}`,
        {
          method: 'POST',
          body: JSON.stringify({ decisionNotes: decisionNotes || undefined }),
        },
      );
    },
    onSuccess: (res) => {
      const verb =
        decisionTarget?.action === 'approve'
          ? 'approved & completed'
          : decisionTarget?.action === 'reject'
            ? 'rejected'
            : 'cancelled';
      toast.success(`Transfer ${res.data.referenceNo} ${verb}`);
      setDecisionTarget(null);
      setDecisionNotes('');
      invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Action failed');
    },
  });

  function canApproveOrReject(t: Transfer): boolean {
    if (t.status !== 'PENDING' || !user) return false;
    if (isAdmin) return true;
    if (isCommander && t.fromBaseId === user.baseId && t.createdById !== user.id) return true;
    return false;
  }

  function canCancel(t: Transfer): boolean {
    if (t.status !== 'PENDING' || !user) return false;
    return isAdmin || t.createdById === user.id;
  }

  function handleExport() {
    const rows = listQuery.data?.data ?? [];
    if (!rows.length) {
      toast.error('No transfers available to export');
      return;
    }
    exportToCsv(
      `mams-transfers-page-${page}.csv`,
      [
        { label: 'Reference', value: (r) => r.referenceNo },
        { label: 'Status', value: (r) => r.status },
        { label: 'From Base', value: (r) => `${r.fromBase.code} - ${r.fromBase.name}` },
        { label: 'To Base', value: (r) => `${r.toBase.code} - ${r.toBase.name}` },
        { label: 'Equipment', value: (r) => r.equipmentType.name },
        { label: 'Quantity', value: (r) => r.quantity },
        { label: 'Requested At', value: (r) => r.requestedAt },
        { label: 'Requested By', value: (r) => r.createdBy.fullName },
        { label: 'Approved/Decided At', value: (r) => r.approvedAt ?? '' },
        { label: 'Decided By', value: (r) => r.approvedBy?.fullName ?? '' },
      ],
      rows,
    );
    toast.success('Exported transfers CSV');
  }

  function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    requestMutation.mutate();
  }

  const rows = listQuery.data?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Two-step workflow: requests stay <strong className="text-foreground">PENDING</strong> until
          an Admin or the source Base Commander approves dispatch.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button
            onClick={() => {
              const allBases = basesQuery.data ?? [];
              if (!isCommander && !fromBaseId && allBases[0]) setFromBaseId(allBases[0].id);
              if (!toBaseId) {
                const candidate = allBases.find(
                  (b) => b.id !== (isCommander ? user?.baseId : fromBaseId || allBases[0]?.id),
                );
                if (candidate) setToBaseId(candidate.id);
              }
              if (!formEqId && equipmentQuery.data?.[0]) setFormEqId(equipmentQuery.data[0].id);
              setRequestOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Request Transfer
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input
              className="pl-9"
              placeholder="Search transfers..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={isCommander ? user?.baseId ?? '' : baseId}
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
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending Approval</option>
            <option value="COMPLETED">Completed</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
          <Select
            value={direction}
            disabled={!baseId && !isCommander}
            onChange={(e) => {
              setDirection(e.target.value);
              setPage(1);
            }}
          >
            <option value="">In &amp; Out</option>
            <option value="in">Inbound Only</option>
            <option value="out">Outbound Only</option>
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
          {(startDate || endDate || status || direction || equipmentTypeId || search) && (
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setStatus('');
                setDirection('');
                setEquipmentTypeId('');
                setSearch('');
                if (!isCommander) setBaseId('');
                setPage(1);
              }}
            >
              Reset filters
            </Button>
          )}
        </div>
      </Card>

      {/* Transfers table */}
      <Card className="overflow-hidden">
        {listQuery.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight className="h-5 w-5" />}
            title="No transfers found"
            description="Submit a transfer request or clear your active status/base filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] table-fixed text-left text-xs">
              <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="w-[125px] px-2.5 py-3 font-medium">Reference</th>
                  <th className="w-[96px] px-2 py-3 font-medium">Status</th>
                  <th className="w-[126px] px-2 py-3 font-medium">Route</th>
                  <th className="w-[138px] px-2 py-3 font-medium">Equipment</th>
                  <th className="w-[82px] px-2 py-3 text-right font-medium">Qty</th>
                  <th className="px-2 py-3 font-medium">Audit Trail</th>
                  <th className="w-[162px] px-2.5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((t) => {
                  const approvable = canApproveOrReject(t);
                  const cancellable = canCancel(t);
                  const selfCreatedPending =
                    t.status === 'PENDING' &&
                    isCommander &&
                    t.fromBaseId === user?.baseId &&
                    t.createdById === user?.id;
                  return (
                    <tr key={t.id} className="transition-colors hover:bg-surface-elevated/60">
                      <td className="px-2.5 py-3">
                        <p className="truncate font-mono font-medium text-foreground" title={t.referenceNo}>
                          {t.referenceNo}
                        </p>
                        {t.notes && (
                          <p className="truncate text-[10px] text-muted" title={t.notes}>
                            {t.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <Badge tone={STATUS_TONE[t.status]}>{t.status}</Badge>
                      </td>
                      <td
                        className="truncate whitespace-nowrap px-2 py-3"
                        title={`${t.fromBase.name} → ${t.toBase.name}`}
                      >
                        <span className="font-mono font-medium text-foreground">{t.fromBase.code}</span>
                        <span className="mx-1 text-muted">→</span>
                        <span className="font-mono font-medium text-foreground">{t.toBase.code}</span>
                      </td>
                      <td className="px-2 py-3">
                        <p className="truncate font-medium text-foreground" title={t.equipmentType.name}>
                          {t.equipmentType.name}
                        </p>
                        <p className="font-mono text-[10px] text-muted">{t.equipmentType.code}</p>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                        {formatNumber(t.quantity)}
                        <p className="font-sans text-[10px] font-normal text-muted">
                          {formatUnit(t.quantity, t.equipmentType.unit)}
                        </p>
                      </td>
                      <td className="px-2 py-3 text-muted">
                        <p className="truncate text-[11px]" title={`Requested by ${t.createdBy.fullName} on ${formatDateTime(t.requestedAt)}`}>
                          <span className="font-medium text-foreground">Req:</span>{' '}
                          {t.createdBy.fullName} · {formatDate(t.requestedAt)}
                        </p>
                        {t.approvedBy ? (
                          <p className="truncate text-[11px]" title={`Decided by ${t.approvedBy.fullName} on ${formatDateTime(t.approvedAt)}`}>
                            <span className="font-medium text-foreground">Dec:</span>{' '}
                            {t.approvedBy.fullName} · {formatDate(t.approvedAt)}
                          </p>
                        ) : (
                          <p className="truncate text-[11px] italic">
                            {selfCreatedPending ? 'Needs Admin approval' : 'Awaiting approval'}
                          </p>
                        )}
                      </td>
                      <td className="px-2.5 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {approvable && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                className="h-7 px-2 text-[11px]"
                                title="Approve transfer"
                                onClick={() => {
                                  setDecisionTarget({ transfer: t, action: 'approve' });
                                  setDecisionNotes('');
                                }}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 w-7 p-0 text-danger hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                title="Reject transfer"
                                aria-label="Reject transfer"
                                onClick={() => {
                                  setDecisionTarget({ transfer: t, action: 'reject' });
                                  setDecisionNotes('');
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                          {cancellable && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0"
                              title="Cancel request"
                              aria-label="Cancel request"
                              onClick={() => {
                                setDecisionTarget({ transfer: t, action: 'cancel' });
                                setDecisionNotes('');
                              }}
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <PaginationBar meta={listQuery.data?.meta} onPageChange={setPage} />
      </Card>

      {/* Step 1: Request Transfer Modal */}
      <Modal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Request Asset Transfer"
        subtitle="Creates a pending transfer awaiting approval from Admin or the source Base Commander."
      >
        <form onSubmit={handleSubmitRequest} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="From Base (Origin)">
              <Select
                required
                disabled={isCommander}
                value={isCommander ? user?.baseId ?? '' : fromBaseId}
                onChange={(e) => setFromBaseId(e.target.value)}
              >
                <option value="">Select origin...</option>
                {(basesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="To Base (Destination)">
              <Select required value={toBaseId} onChange={(e) => setToBaseId(e.target.value)}>
                <option value="">Select destination...</option>
                {(basesQuery.data ?? [])
                  .filter((b) => b.id !== (isCommander ? user?.baseId : fromBaseId))
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Equipment Type">
              <Select required value={formEqId} onChange={(e) => setFormEqId(e.target.value)}>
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
                selectedStock
                  ? `Available: ${formatNumber(selectedStock.availableQty)}`
                  : 'Check stock'
              }
            >
              <Input
                type="number"
                min={1}
                max={selectedStock ? selectedStock.availableQty : undefined}
                required
                value={formQty}
                onChange={(e) => setFormQty(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Justification / Notes" hint="Optional">
            <Textarea
              placeholder="Explain deployment or replenishment reason..."
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRequestOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={requestMutation.isPending}>
              {requestMutation.isPending ? 'Submitting...' : 'Submit for Approval'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Step 2: Approve / Reject / Cancel Modal */}
      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={
          decisionTarget?.action === 'approve'
            ? 'Approve & Dispatch Transfer'
            : decisionTarget?.action === 'reject'
              ? 'Reject Transfer Request'
              : 'Cancel Transfer Request'
        }
        subtitle={
          decisionTarget
            ? `${decisionTarget.transfer.referenceNo}: ${decisionTarget.transfer.fromBase.name} → ${decisionTarget.transfer.toBase.name}`
            : undefined
        }
      >
        {decisionTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface-elevated p-3.5 text-xs">
              <p className="font-semibold text-foreground">
                {formatNumber(decisionTarget.transfer.quantity)}{' '}
                {decisionTarget.transfer.equipmentType.unit} ·{' '}
                {decisionTarget.transfer.equipmentType.name}
              </p>
              <p className="mt-1 text-muted">
                {decisionTarget.action === 'approve'
                  ? 'Approving atomically debits the origin base, credits the destination base, and records TRANSFER_OUT / TRANSFER_IN entries on the inventory ledger.'
                  : 'No inventory balances will be changed.'}
              </p>
            </div>
            <Field label="Decision Notes" hint="Optional">
              <Textarea
                placeholder="Authorization reference or reason..."
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setDecisionTarget(null)}>
                Close
              </Button>
              <Button
                variant={decisionTarget.action === 'reject' ? 'danger' : 'primary'}
                disabled={decisionMutation.isPending}
                onClick={() => decisionMutation.mutate()}
              >
                {decisionMutation.isPending
                  ? 'Processing...'
                  : decisionTarget.action === 'approve'
                    ? 'Confirm Approval'
                    : decisionTarget.action === 'reject'
                      ? 'Confirm Rejection'
                      : 'Confirm Cancel'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
