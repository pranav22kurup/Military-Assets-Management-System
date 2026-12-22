import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Download, ExternalLink, ShoppingCart } from 'lucide-react';
import { apiRequest, buildQuery } from '@/api/client';
import { Badge, Button, EmptyState, Modal, Skeleton } from '@/components/ui/Primitives';
import { cn, exportToCsv, formatDateTime, formatNumber } from '@/lib/utils';
import type { NetMovementDetails } from '@/types/api';

type Tab = 'purchases' | 'transfersIn' | 'transfersOut';

export function NetMovementModal({
  open,
  onClose,
  filters,
}: {
  open: boolean;
  onClose: () => void;
  filters: { startDate: string; endDate: string; baseId: string; equipmentTypeId: string };
}) {
  const [tab, setTab] = useState<Tab>('purchases');

  const query = useQuery({
    queryKey: ['net-movement-details', filters],
    queryFn: () =>
      apiRequest<{ data: NetMovementDetails }>(
        `/dashboard/net-movement-details${buildQuery(filters)}`,
      ).then((r) => r.data),
    enabled: open,
  });

  const data = query.data;

  function handleExport() {
    if (!data) return;
    if (tab === 'purchases') {
      exportToCsv(
        'net-movement-purchases.csv',
        [
          { label: 'Reference', value: (r) => r.referenceNo },
          { label: 'Date', value: (r) => r.purchasedAt },
          { label: 'Base', value: (r) => r.base.name },
          { label: 'Equipment', value: (r) => r.equipmentType.name },
          { label: 'Quantity', value: (r) => r.quantity },
          { label: 'Supplier', value: (r) => r.supplier },
          { label: 'Recorded By', value: (r) => r.createdBy.fullName },
        ],
        data.purchases,
      );
      return;
    }
    const rows = tab === 'transfersIn' ? data.transfersIn : data.transfersOut;
    exportToCsv(
      `net-movement-${tab}.csv`,
      [
        { label: 'Reference', value: (r) => r.referenceNo },
        { label: 'Approved At', value: (r) => r.approvedAt ?? '' },
        { label: 'From Base', value: (r) => r.fromBase.name },
        { label: 'To Base', value: (r) => r.toBase.name },
        { label: 'Equipment', value: (r) => r.equipmentType.name },
        { label: 'Quantity', value: (r) => r.quantity },
        { label: 'Approved By', value: (r) => r.approvedBy?.fullName ?? '' },
      ],
      rows,
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Net Movement Breakdown"
      subtitle={`Purchases + Transfer In − Transfer Out (${filters.startDate} to ${filters.endDate})`}
      maxWidth="max-w-4xl"
    >
      {query.isLoading ? (
        <div className="space-y-3 py-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : query.isError ? (
        <p className="py-8 text-center text-sm text-danger">
          Unable to load movement details. Please try again.
        </p>
      ) : data ? (
        <div className="space-y-4">
          {/* Formula strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-border bg-surface-elevated p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">+ Purchases</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatNumber(data.summary.purchases)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-elevated p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">+ Transfer In</p>
              <p className="mt-1 font-mono text-lg font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                {formatNumber(data.summary.transfersIn)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-elevated p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">− Transfer Out</p>
              <p className="mt-1 font-mono text-lg font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                {formatNumber(data.summary.transfersOut)}
              </p>
            </div>
            <div className="rounded-xl border border-accent/40 bg-accent-soft p-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-accent">= Net Movement</p>
              <p className="mt-1 font-mono text-lg font-semibold text-accent tabular-nums">
                {data.summary.netMovement >= 0 ? '+' : ''}
                {formatNumber(data.summary.netMovement)}
              </p>
            </div>
          </div>

          {/* Tab selector + actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'purchases', label: 'Purchases', count: data.purchases.length, icon: ShoppingCart },
                  { id: 'transfersIn', label: 'Transfer In', count: data.transfersIn.length, icon: ArrowDownLeft },
                  { id: 'transfersOut', label: 'Transfer Out', count: data.transfersOut.length, icon: ArrowUpRight },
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
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-accent text-accent-foreground'
                        : 'bg-surface-elevated text-muted hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.2 text-[10px] tabular-nums',
                        active ? 'bg-white/20' : 'bg-border/60 text-foreground',
                      )}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleExport}>
                <Download className="h-3.5 w-3.5" />
                CSV
              </Button>
              <Link
                to={tab === 'purchases' ? '/purchases' : '/transfers'}
                onClick={onClose}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                Open page
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {/* Table view */}
          {tab === 'purchases' ? (
            data.purchases.length === 0 ? (
              <EmptyState
                icon={<ShoppingCart className="h-5 w-5" />}
                title="No purchases in this period"
                description="Try expanding your date range or clearing equipment/base filters."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Reference</th>
                      <th className="px-3.5 py-2.5 font-medium">Date</th>
                      <th className="px-3.5 py-2.5 font-medium">Base</th>
                      <th className="px-3.5 py-2.5 font-medium">Equipment</th>
                      <th className="px-3.5 py-2.5 font-medium">Supplier</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.purchases.map((p) => (
                      <tr key={p.id} className="hover:bg-surface-elevated/60">
                        <td className="px-3.5 py-2.5 font-mono font-medium text-foreground">{p.referenceNo}</td>
                        <td className="px-3.5 py-2.5 text-muted">{formatDateTime(p.purchasedAt)}</td>
                        <td className="px-3.5 py-2.5">{p.base.name}</td>
                        <td className="px-3.5 py-2.5 font-medium">{p.equipmentType.name}</td>
                        <td className="px-3.5 py-2.5 text-muted">{p.supplier}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          +{formatNumber(p.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (() => {
            const list = tab === 'transfersIn' ? data.transfersIn : data.transfersOut;
            const isInbound = tab === 'transfersIn';
            if (list.length === 0) {
              return (
                <EmptyState
                  icon={isInbound ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                  title={`No completed ${isInbound ? 'inbound' : 'outbound'} transfers`}
                  description="Only approved/completed transfers affect Net Movement balances."
                />
              );
            }
            return (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Reference</th>
                      <th className="px-3.5 py-2.5 font-medium">Approved</th>
                      <th className="px-3.5 py-2.5 font-medium">Route</th>
                      <th className="px-3.5 py-2.5 font-medium">Equipment</th>
                      <th className="px-3.5 py-2.5 font-medium">Approved By</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {list.map((t) => (
                      <tr key={t.id} className="hover:bg-surface-elevated/60">
                        <td className="px-3.5 py-2.5 font-mono font-medium text-foreground">{t.referenceNo}</td>
                        <td className="px-3.5 py-2.5 text-muted">{formatDateTime(t.approvedAt)}</td>
                        <td className="px-3.5 py-2.5">
                          <Badge tone={isInbound ? 'info' : 'warning'}>
                            {t.fromBase.code} → {t.toBase.code}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5 font-medium">{t.equipmentType.name}</td>
                        <td className="px-3.5 py-2.5 text-muted">{t.approvedBy?.fullName ?? '—'}</td>
                        <td
                          className={cn(
                            'px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums',
                            isInbound
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-amber-600 dark:text-amber-400',
                          )}
                        >
                          {isInbound ? '+' : '−'}
                          {formatNumber(t.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      ) : null}
    </Modal>
  );
}
