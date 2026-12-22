import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Clock,
  Flame,
  Lock,
  PackageCheck,
  Scale,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, buildQuery } from '@/api/client';
import { NetMovementModal } from '@/components/modals/NetMovementModal';
import { Badge, Button, Card, Input, Select, Skeleton } from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { cn, defaultDateRange, formatNumber } from '@/lib/utils';
import type { BaseRef, DashboardMetrics, EquipmentTypeRef } from '@/types/api';

const PRESETS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
];

export function DashboardPage() {
  const { user } = useAuth();
  const isCommander = user?.role === 'BASE_COMMANDER';
  const initialRange = defaultDateRange(30);

  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [baseId, setBaseId] = useState(isCommander ? user?.baseId ?? '' : '');
  const [equipmentTypeId, setEquipmentTypeId] = useState('');
  const [netModalOpen, setNetModalOpen] = useState(false);

  const basesQuery = useQuery({
    queryKey: ['bases'],
    queryFn: () => apiRequest<{ data: BaseRef[] }>('/bases').then((r) => r.data),
  });

  const equipmentQuery = useQuery({
    queryKey: ['equipment-types'],
    queryFn: () => apiRequest<{ data: EquipmentTypeRef[] }>('/equipment-types').then((r) => r.data),
  });

  const filters = {
    startDate,
    endDate,
    baseId: isCommander ? user?.baseId ?? '' : baseId,
    equipmentTypeId,
  };

  const metricsQuery = useQuery({
    queryKey: ['dashboard-metrics', filters],
    queryFn: () =>
      apiRequest<{ data: DashboardMetrics }>(`/dashboard/metrics${buildQuery(filters)}`).then(
        (r) => r.data,
      ),
  });

  const data = metricsQuery.data;
  const canViewOperational = data?.permissions.canViewOperationalMetrics ?? user?.role !== 'LOGISTICS_OFFICER';

  function applyPreset(days: number) {
    const next = defaultDateRange(days);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
  }

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                Start Date
              </span>
              <Input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                End Date
              </span>
              <Input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                Base
              </span>
              <Select
                value={filters.baseId}
                disabled={isCommander}
                onChange={(e) => setBaseId(e.target.value)}
              >
                {!isCommander && <option value="">All Bases</option>}
                {(basesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                Equipment Type
              </span>
              <Select
                value={equipmentTypeId}
                onChange={(e) => setEquipmentTypeId(e.target.value)}
              >
                <option value="">All Equipment</option>
                {(equipmentQuery.data ?? []).map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name} ({eq.category})
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                variant="outline"
                size="sm"
                onClick={() => applyPreset(p.days)}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      {/* Pending transfer approval banner */}
      {data && data.pendingTransfersCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/35 bg-amber-50/70 px-4 py-3 dark:bg-amber-950/25">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-warning" />
            <p className="text-xs font-medium text-foreground sm:text-sm">
              <strong className="tabular-nums">{data.pendingTransfersCount}</strong> transfer{' '}
              {data.pendingTransfersCount === 1 ? 'request is' : 'requests are'} awaiting two-step
              approval.
            </p>
          </div>
          <Link
            to="/transfers?status=PENDING"
            className="inline-flex items-center gap-1 text-xs font-semibold text-warning hover:underline"
          >
            Review queue
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* KPI Metrics Grid */}
      {metricsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {/* Opening Balance */}
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Opening Balance</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-foreground tabular-nums">
              {formatNumber(data.metrics.openingBalance)}
            </p>
            <p className="mt-1.5 text-[11px] text-muted">Stock prior to {startDate}</p>
          </Card>

          {/* Closing Balance */}
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Closing Balance</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <PackageCheck className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-foreground tabular-nums">
              {formatNumber(data.metrics.closingBalance)}
            </p>
            <p className="mt-1.5 text-[11px] text-muted">
              Cumulative on-hand as of {endDate}
            </p>
          </Card>

          {/* Net Movement — Interactive Bonus Trigger */}
          <button
            type="button"
            onClick={() => setNetModalOpen(true)}
            className="group flex flex-col justify-between rounded-xl border border-accent/40 bg-accent-soft/45 p-5 text-left shadow-card transition-all hover:border-accent hover:bg-accent-soft hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="flex w-full items-center justify-between">
              <span className="text-xs font-semibold text-accent">Net Movement</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                <Scale className="h-4 w-4" />
              </div>
            </div>
            <p
              className={cn(
                'mt-3 font-mono text-2xl font-bold tabular-nums',
                data.metrics.netMovement >= 0
                  ? 'text-accent'
                  : 'text-amber-600 dark:text-amber-400',
              )}
            >
              {data.metrics.netMovement >= 0 ? '+' : ''}
              {formatNumber(data.metrics.netMovement)}
            </p>
            <div className="mt-1.5 flex w-full flex-col gap-1 text-[10.5px] leading-snug text-accent">
              <span className="tabular-nums">
                +{formatNumber(data.metrics.purchases)} P · +{formatNumber(data.metrics.transfersIn)} In · −{formatNumber(data.metrics.transfersOut)} Out
              </span>
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold group-hover:translate-x-0.5 transition-transform">
                View details <ArrowRight className="h-3 w-3" />
              </span>
            </div>
          </button>

          {/* Assigned Assets */}
          <Card className={cn('p-5', !canViewOperational && 'opacity-75')}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Assigned Assets</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                {canViewOperational ? <UserCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              </div>
            </div>
            {canViewOperational && data.metrics.assigned ? (
              <>
                <p className="mt-3 font-mono text-2xl font-bold text-foreground tabular-nums">
                  {formatNumber(data.metrics.assigned.activeTotal)}
                </p>
                <p className="mt-1.5 text-[11px] text-muted tabular-nums">
                  {formatNumber(data.metrics.assigned.availableBalance)} unassigned available
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 text-sm font-semibold text-muted">Restricted</p>
                <p className="mt-1.5 text-[11px] text-muted">
                  Command &amp; Admin access only
                </p>
              </>
            )}
          </Card>

          {/* Expended Assets */}
          <Card className={cn('p-5', !canViewOperational && 'opacity-75')}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Expended Assets</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                {canViewOperational ? <Flame className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              </div>
            </div>
            {canViewOperational && data.metrics.expended !== null ? (
              <>
                <p className="mt-3 font-mono text-2xl font-bold text-foreground tabular-nums">
                  {formatNumber(data.metrics.expended)}
                </p>
                <p className="mt-1.5 text-[11px] text-muted">Consumed in selected period</p>
              </>
            ) : (
              <>
                <p className="mt-3 text-sm font-semibold text-muted">Restricted</p>
                <p className="mt-1.5 text-[11px] text-muted">
                  Command &amp; Admin access only
                </p>
              </>
            )}
          </Card>
        </div>
      ) : (
        <Card className="p-6 text-center text-sm text-danger">
          Failed to load dashboard metrics. Confirm the backend API and PostgreSQL database are running.
        </Card>
      )}

      {/* Charts & Base Stock Distribution */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Movement by Category</h2>
              <p className="text-xs text-muted">
                {canViewOperational
                  ? 'Aggregated purchases, transfers, and expenditures for the selected window.'
                  : 'Aggregated purchases and transfers for the selected window.'}
              </p>
            </div>
            <Activity className="h-4 w-4 text-muted" />
          </div>
          {data && data.movementByCategory.length > 0 ? (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.movementByCategory} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis
                    dataKey="category"
                    interval={0}
                    tickFormatter={(v: string) => (v === 'COMMUNICATION' ? 'COMMS' : v)}
                    tick={{ fill: 'hsl(var(--muted))', fontSize: 10 }}
                    axisLine={{ stroke: 'hsl(var(--border))' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: 'hsl(var(--muted))', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--surface))',
                      borderColor: 'hsl(var(--border))',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="purchases" name="Purchases" fill="#1f6f50" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="transfersIn" name="Transfer In" fill="#0284c7" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="transfersOut" name="Transfer Out" fill="#d97706" radius={[4, 4, 0, 0]} />
                  {canViewOperational && (
                    <Bar dataKey="expended" name="Expended" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-72 items-center justify-center text-xs text-muted">
              No movement entries match the selected filters.
            </div>
          )}
        </Card>

        <Card className="p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Current Stock by Base</h2>
              <p className="text-xs text-muted">Live reconciled inventory snapshot across bases.</p>
            </div>
            <Badge tone="neutral">{data?.stockByBase.length ?? 0} bases</Badge>
          </div>
          <div className="space-y-3">
            {(data?.stockByBase ?? []).map((b) => {
              const availableRatio = b.onHandQty > 0 ? Math.round((b.availableQty / b.onHandQty) * 100) : 0;
              return (
                <div
                  key={b.baseId}
                  className="rounded-xl border border-border bg-surface-elevated p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">{b.name}</p>
                      <p className="font-mono text-[11px] text-muted">{b.code}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-base font-bold text-foreground tabular-nums">
                        {formatNumber(b.onHandQty)}
                      </p>
                      <p className="text-[11px] text-muted">on hand</p>
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-border/60">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, availableRatio))}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted tabular-nums">
                    <span>Available: {formatNumber(b.availableQty)}</span>
                    {canViewOperational && b.assignedQty !== null ? (
                      <span>Assigned: {formatNumber(b.assignedQty)}</span>
                    ) : (
                      <span>{availableRatio}% ready</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Role-scope info note for Logistics Officer */}
      {!canViewOperational && (
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface px-4 py-3 text-xs text-muted">
          <Lock className="h-4 w-4 shrink-0 text-accent" />
          <span>
            As a <strong className="text-foreground">Logistics Officer</strong>, you have cross-base
            visibility into stock balances, purchases, and transfers. Personnel assignments,
            expenditures, and audit logs are restricted to Command and Admin roles.
          </span>
        </div>
      )}

      <NetMovementModal
        open={netModalOpen}
        onClose={() => setNetModalOpen(false)}
        filters={filters}
      />
    </div>
  );
}
