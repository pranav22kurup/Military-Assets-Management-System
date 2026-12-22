import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Search, ShoppingCart } from 'lucide-react';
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
} from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { exportToCsv, formatCurrency, formatDateTime, formatNumber, formatUnit } from '@/lib/utils';
import type { BaseRef, EquipmentTypeRef, PaginatedResponse, Purchase } from '@/types/api';

export function PurchasesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isCommander = user?.role === 'BASE_COMMANDER';

  const [baseId, setBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [equipmentTypeId, setEquipmentTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);

  // Create form state
  const [formBaseId, setFormBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [formEqId, setFormEqId] = useState('');
  const [formQty, setFormQty] = useState('');
  const [formUnitCost, setFormUnitCost] = useState('');
  const [formSupplier, setFormSupplier] = useState('');
  const [formSerials, setFormSerials] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formNotes, setFormNotes] = useState('');

  const basesQuery = useQuery({
    queryKey: ['bases'],
    queryFn: () => apiRequest<{ data: BaseRef[] }>('/bases').then((r) => r.data),
  });
  const equipmentQuery = useQuery({
    queryKey: ['equipment-types'],
    queryFn: () => apiRequest<{ data: EquipmentTypeRef[] }>('/equipment-types').then((r) => r.data),
  });

  const listQuery = useQuery({
    queryKey: ['purchases', { baseId, equipmentTypeId, startDate, endDate, search, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<Purchase>>(
        `/purchases${buildQuery({
          baseId: isCommander ? user?.baseId ?? '' : baseId,
          equipmentTypeId,
          startDate,
          endDate,
          search,
          page,
          limit: 15,
        })}`,
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ data: Purchase }>('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          baseId: isCommander ? user?.baseId : formBaseId,
          equipmentTypeId: formEqId,
          quantity: Number(formQty),
          unitCost: formUnitCost ? Number(formUnitCost) : undefined,
          supplier: formSupplier,
          assetSerials: formSerials || undefined,
          purchasedAt: formDate || undefined,
          notes: formNotes || undefined,
        }),
      }),
    onSuccess: (res) => {
      toast.success(`Recorded purchase ${res.data.referenceNo}`);
      setModalOpen(false);
      setFormQty('');
      setFormUnitCost('');
      setFormSupplier('');
      setFormSerials('');
      setFormNotes('');
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to record purchase');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  function handleExport() {
    const rows = listQuery.data?.data ?? [];
    if (!rows.length) {
      toast.error('No purchases available to export');
      return;
    }
    exportToCsv(
      `mams-purchases-page-${page}.csv`,
      [
        { label: 'Reference', value: (r) => r.referenceNo },
        { label: 'Purchased At', value: (r) => r.purchasedAt },
        { label: 'Base', value: (r) => `${r.base.code} - ${r.base.name}` },
        { label: 'Equipment', value: (r) => r.equipmentType.name },
        { label: 'Category', value: (r) => r.equipmentType.category },
        { label: 'Quantity', value: (r) => r.quantity },
        { label: 'Unit', value: (r) => r.equipmentType.unit },
        { label: 'Unit Cost (USD)', value: (r) => r.unitCost ?? '' },
        { label: 'Supplier', value: (r) => r.supplier },
        { label: 'Serials / Lot', value: (r) => r.assetSerials ?? '' },
        { label: 'Recorded By', value: (r) => r.createdBy.fullName },
      ],
      rows,
    );
    toast.success('Exported purchases CSV');
  }

  const rows = listQuery.data?.data ?? [];

  return (
    <div className="space-y-5">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted">
            Record incoming asset acquisitions and review historical procurement entries.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button
            onClick={() => {
              if (!formBaseId && !isCommander && basesQuery.data?.[0]) {
                setFormBaseId(basesQuery.data[0].id);
              }
              if (!formEqId && equipmentQuery.data?.[0]) {
                setFormEqId(equipmentQuery.data[0].id);
              }
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Record Purchase
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input
              className="pl-9"
              placeholder="Search..."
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
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
          <Input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        {listQuery.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart className="h-5 w-5" />}
            title="No purchases found"
            description="Adjust your filters or record a new purchase to update base stock."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-3 font-medium">Reference</th>
                  <th className="px-2.5 py-3 font-medium">Date</th>
                  <th className="px-2.5 py-3 font-medium">Base</th>
                  <th className="px-2.5 py-3 font-medium">Equipment</th>
                  <th className="px-2.5 py-3 font-medium">Supplier</th>
                  <th className="px-2.5 py-3 font-medium">Unit Cost</th>
                  <th className="px-2.5 py-3 text-right font-medium">Quantity</th>
                  <th className="px-3 py-3 font-medium">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-surface-elevated/60">
                    <td className="px-3 py-3 whitespace-nowrap">
                      <p className="font-mono font-medium text-foreground">{p.referenceNo}</p>
                      {p.assetSerials && (
                        <p className="max-w-[125px] truncate text-[11px] text-muted" title={p.assetSerials}>
                          {p.assetSerials}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-3 text-muted">
                      {formatDateTime(p.purchasedAt)}
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap" title={p.base.name}>
                      <Badge tone="neutral">{p.base.code}</Badge>
                      <p className="mt-0.5 text-[11px] text-muted">{p.base.name}</p>
                    </td>
                    <td className="px-2.5 py-3 max-w-[155px]">
                      <p className="truncate font-medium text-foreground" title={p.equipmentType.name}>
                        {p.equipmentType.name}
                      </p>
                      <p className="text-[10px] text-muted">{p.equipmentType.category}</p>
                    </td>
                    <td className="px-2.5 py-3 max-w-[130px] truncate text-muted" title={p.supplier}>
                      {p.supplier}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-3 font-mono text-muted tabular-nums">
                      {formatCurrency(p.unitCost)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{formatNumber(p.quantity)}{' '}
                      <span className="font-sans text-[10px] font-normal text-muted">
                        {formatUnit(p.quantity, p.equipmentType.unit)}
                      </span>
                    </td>
                    <td className="px-3 py-3 max-w-[120px] truncate text-muted" title={p.createdBy.fullName}>
                      {p.createdBy.fullName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PaginationBar meta={listQuery.data?.meta} onPageChange={setPage} />
      </Card>

      {/* Create Purchase Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record New Purchase"
        subtitle="Purchases immediately credit base inventory and append to the movement ledger."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Receiving Base">
              <Select
                required
                disabled={isCommander}
                value={isCommander ? user?.baseId ?? '' : formBaseId}
                onChange={(e) => setFormBaseId(e.target.value)}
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
                value={formEqId}
                onChange={(e) => setFormEqId(e.target.value)}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Quantity">
              <Input
                type="number"
                min={1}
                required
                value={formQty}
                onChange={(e) => setFormQty(e.target.value)}
              />
            </Field>
            <Field label="Unit Cost (USD)" hint="Optional">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={formUnitCost}
                onChange={(e) => setFormUnitCost(e.target.value)}
              />
            </Field>
            <Field label="Purchase Date">
              <Input
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Supplier / Vendor">
              <Input
                required
                placeholder="e.g. Oshkosh Defense"
                value={formSupplier}
                onChange={(e) => setFormSupplier(e.target.value)}
              />
            </Field>
            <Field label="Serials / Lot Ref" hint="Optional">
              <Input
                placeholder="e.g. LOT-LC556-12"
                value={formSerials}
                onChange={(e) => setFormSerials(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Notes" hint="Optional">
            <Textarea
              placeholder="Contract or invoice notes..."
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Recording...' : 'Record Purchase'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
