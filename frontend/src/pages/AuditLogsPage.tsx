import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, ScrollText, Search } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, buildQuery } from '@/api/client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PaginationBar,
  Select,
  Skeleton,
  type BadgeTone,
} from '@/components/ui/Primitives';
import { exportToCsv, formatDateTime, formatRole } from '@/lib/utils';
import type { AuditLog, PaginatedResponse } from '@/types/api';

function statusTone(code: number): BadgeTone {
  if (code >= 500) return 'danger';
  if (code >= 400) return 'warning';
  if (code >= 200) return 'success';
  return 'neutral';
}

export function AuditLogsPage() {
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['audit-logs', { search, method, startDate, endDate, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<AuditLog>>(
        `/audit-logs${buildQuery({ search, method, startDate, endDate, page, limit: 20 })}`,
      ),
  });

  function handleExport() {
    const rows = listQuery.data?.data ?? [];
    if (!rows.length) {
      toast.error('No audit logs to export');
      return;
    }
    exportToCsv(
      `mams-audit-logs-page-${page}.csv`,
      [
        { label: 'Timestamp', value: (r) => r.createdAt },
        { label: 'Action', value: (r) => r.action },
        { label: 'Actor Email', value: (r) => r.userEmail ?? '' },
        { label: 'Role', value: (r) => r.userRole ?? '' },
        { label: 'Method', value: (r) => r.method },
        { label: 'Path', value: (r) => r.path },
        { label: 'Status', value: (r) => r.statusCode },
        { label: 'IP Address', value: (r) => r.ipAddress ?? '' },
        { label: 'Duration (ms)', value: (r) => r.durationMs },
      ],
      rows,
    );
    toast.success('Exported audit logs CSV');
  }

  const rows = listQuery.data?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Immutable log of all mutating API transactions and authentication/authorization events
          (secrets redacted).
        </p>
        <Button variant="outline" onClick={handleExport}>
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input
              className="pl-9"
              placeholder="Search logs..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Methods</option>
            <option value="POST">POST</option>
            <option value="PATCH">PATCH</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
            <option value="GET">GET (security events)</option>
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

      <Card className="overflow-hidden">
        {listQuery.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-5 w-5" />}
            title="No audit events match your filter"
            description="Every purchase, transfer, assignment, expenditure, and denied request appears here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] table-fixed text-left text-xs">
              <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="w-8 px-2 py-3" />
                  <th className="w-[140px] px-2.5 py-3 font-medium">Timestamp</th>
                  <th className="w-[190px] px-2.5 py-3 font-medium">Action</th>
                  <th className="w-[165px] px-2.5 py-3 font-medium">Actor</th>
                  <th className="px-2.5 py-3 font-medium">Endpoint</th>
                  <th className="w-[74px] px-2.5 py-3 font-medium">Status</th>
                  <th className="w-[74px] px-3 py-3 text-right font-medium">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((log) => {
                  const expanded = expandedId === log.id;
                  return (
                    <Fragment key={log.id}>
                      <tr
                        className="cursor-pointer transition-colors hover:bg-surface-elevated/60"
                        onClick={() => setExpandedId(expanded ? null : log.id)}
                      >
                        <td className="px-2 py-3 text-muted">
                          {expanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-muted">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="truncate px-2.5 py-3 font-mono font-medium text-foreground" title={log.action}>
                          {log.action}
                        </td>
                        <td className="px-2.5 py-3">
                          <p className="truncate text-foreground" title={log.user?.fullName ?? log.userEmail ?? 'Anonymous'}>
                            {log.user?.fullName ?? log.userEmail ?? 'Anonymous'}
                          </p>
                          <p className="truncate text-[11px] text-muted">
                            {log.userRole ? formatRole(log.userRole) : 'Unauthenticated'}
                          </p>
                        </td>
                        <td className="truncate px-2.5 py-3 font-mono text-[11px] text-muted" title={`${log.method} ${log.path}`}>
                          <span className="mr-1.5 font-semibold text-foreground">{log.method}</span>
                          {log.path.replace('/api/v1', '')}
                        </td>
                        <td className="px-2.5 py-3">
                          <Badge tone={statusTone(log.statusCode)}>{log.statusCode}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-muted tabular-nums">
                          {log.durationMs}ms
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-surface-elevated/70">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                              <div className="space-y-1 text-muted">
                                <p>
                                  Entity:{' '}
                                  <span className="font-mono text-foreground">
                                    {log.entityType ?? '—'} {log.entityId ? `(${log.entityId})` : ''}
                                  </span>
                                </p>
                                <p>
                                  IP Address:{' '}
                                  <span className="font-mono text-foreground">
                                    {log.ipAddress ?? '—'}
                                  </span>
                                </p>
                                <p className="break-all">
                                  User-Agent:{' '}
                                  <span className="font-mono text-foreground">
                                    {log.userAgent ?? '—'}
                                  </span>
                                </p>
                              </div>
                              <div>
                                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                                  Redacted Request Payload
                                </p>
                                <pre className="max-h-40 overflow-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-[11px] text-foreground">
                                  {log.requestBody
                                    ? JSON.stringify(log.requestBody, null, 2)
                                    : '(empty body)'}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <PaginationBar meta={listQuery.data?.meta} onPageChange={setPage} />
      </Card>
    </div>
  );
}
