import { clsx, type ClassValue } from 'clsx';
import { format, subDays } from 'date-fns';
import { twMerge } from 'tailwind-merge';
import type { Role } from '@/types/api';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatUnit(quantity: number, unit: string): string {
  if (quantity === 1 && unit.endsWith('s') && unit.length > 1) {
    return unit.slice(0, -1);
  }
  return unit;
}

export function formatCurrency(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  try {
    return format(new Date(value), 'dd MMM yyyy');
  } catch {
    return value;
  }
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  try {
    return format(new Date(value), 'dd MMM yyyy, HH:mm');
  } catch {
    return value;
  }
}

export function formatRole(role: Role | string | null | undefined): string {
  switch (role) {
    case 'ADMIN':
      return 'Admin (HQ)';
    case 'BASE_COMMANDER':
      return 'Base Commander';
    case 'LOGISTICS_OFFICER':
      return 'Logistics Officer';
    default:
      return role ?? 'Unknown';
  }
}

export function defaultDateRange(days = 30): { startDate: string; endDate: string } {
  const end = new Date();
  const start = subDays(end, days - 1);
  return {
    startDate: format(start, 'yyyy-MM-dd'),
    endDate: format(end, 'yyyy-MM-dd'),
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and escapes RFC 4180 CSV cells.
 */
function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToCsv<T>(
  filename: string,
  headers: Array<{ label: string; value: (row: T) => unknown }>,
  rows: T[],
): void {
  const headerLine = headers.map((h) => escapeCsvCell(h.label)).join(',');
  const dataLines = rows.map((row) => headers.map((h) => escapeCsvCell(h.value(row))).join(','));
  const csv = [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
