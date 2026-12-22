import { useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ClipboardList,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  X,
} from 'lucide-react';
import { apiRequest } from '@/api/client';
import { ProfileSettingsModal } from '@/components/modals/ProfileSettingsModal';
import { Badge } from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { cn, formatRole } from '@/lib/utils';
import type { PaginatedResponse, Role, Transfer } from '@/types/api';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Role[];
  badge?: number;
}

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Command Dashboard',
  '/purchases': 'Purchases',
  '/transfers': 'Base Transfers',
  '/assignments': 'Assignments & Expenditures',
  '/admin': 'Administration',
  '/audit-logs': 'Audit Logs',
};

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const pendingQuery = useQuery({
    queryKey: ['pending-transfers-count'],
    queryFn: () =>
      apiRequest<PaginatedResponse<Transfer>>('/transfers?status=PENDING&limit=1').then(
        (r) => r.meta.total,
      ),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  if (!user) return null;

  const allNavItems: NavItem[] = [
    {
      to: '/dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      roles: ['ADMIN', 'BASE_COMMANDER', 'LOGISTICS_OFFICER'],
    },
    {
      to: '/purchases',
      label: 'Purchases',
      icon: ShoppingCart,
      roles: ['ADMIN', 'BASE_COMMANDER', 'LOGISTICS_OFFICER'],
    },
    {
      to: '/transfers',
      label: 'Transfers',
      icon: ArrowLeftRight,
      roles: ['ADMIN', 'BASE_COMMANDER', 'LOGISTICS_OFFICER'],
      badge: pendingQuery.data || 0,
    },
    {
      to: '/assignments',
      label: 'Assignments & Expended',
      icon: ClipboardList,
      roles: ['ADMIN', 'BASE_COMMANDER'],
    },
    {
      to: '/admin',
      label: 'Administration',
      icon: Database,
      roles: ['ADMIN'],
    },
    {
      to: '/audit-logs',
      label: 'Audit Logs',
      icon: ScrollText,
      roles: ['ADMIN'],
    },
  ];
  const navItems = allNavItems.filter((item) => item.roles.includes(user.role));

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-16 items-center gap-3 border-b border-border px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-foreground shadow-sm">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-foreground">MAMS</p>
          <p className="truncate text-[10px] font-medium uppercase tracking-widest text-muted">
            Asset Command
          </p>
        </div>
        <button
          className="ml-auto rounded-lg p-1 text-muted hover:bg-surface-elevated lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-muted">
          Operations
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-accent-soft text-accent'
                    : 'text-muted hover:bg-surface-elevated hover:text-foreground',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.badge && item.badge > 0 ? (
                <span className="ml-auto rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold text-warning tabular-nums">
                  {item.badge}
                </span>
              ) : null}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-border p-3 space-y-2">
        <div className="rounded-xl bg-surface-elevated p-3">
          <p className="truncate text-xs font-semibold text-foreground">{user.fullName}</p>
          <p className="truncate text-[11px] text-muted">{user.base ? user.base.name : 'All Bases'}</p>
          <Badge tone="accent" className="mt-2">
            {formatRole(user.role)}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setSettingsOpen(true);
            }}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-elevated"
          >
            <Settings className="h-3.5 w-3.5 text-muted" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs font-medium text-danger transition-colors hover:bg-rose-50 dark:hover:bg-rose-950/30"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-950/50 backdrop-blur-[1px] lg:hidden animate-fade-in"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="h-full w-72 max-w-[85vw] border-r border-border shadow-panel">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-border p-2 text-foreground hover:bg-surface-elevated lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-foreground sm:text-lg">
                {PAGE_TITLES[location.pathname] ?? 'MAMS'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {user.base ? (
              <Badge tone="neutral" className="hidden sm:inline-flex">
                {user.base.code} · {user.base.name}
              </Badge>
            ) : (
              <Badge tone="info" className="hidden sm:inline-flex">
                Cross-Base Scope
              </Badge>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-elevated"
              aria-label="Open profile and theme settings"
            >
              <Settings className="h-3.5 w-3.5 text-muted" />
              <span className="hidden sm:inline">Profile & Theme</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">{children}</main>
      </div>

      <ProfileSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
