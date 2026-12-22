import { useState, type FormEvent } from 'react';
import { Monitor, Moon, Shield, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, ApiError } from '@/api/client';
import { Badge, Button, Field, Input, Modal } from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { cn, formatRole } from '@/lib/utils';
import type { ThemePreference } from '@/types/api';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; desc: string; icon: typeof Sun }> = [
  { value: 'LIGHT', label: 'Light', desc: 'Crisp high-contrast daylight UI', icon: Sun },
  { value: 'DARK', label: 'Dark', desc: 'Low-glare tactical dark mode', icon: Moon },
  { value: 'SYSTEM', label: 'System', desc: 'Match OS appearance setting', icon: Monitor },
];

export function ProfileSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, updateThemePreference } = useAuth();
  const { preference } = useTheme();
  const [savingTheme, setSavingTheme] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  if (!user) return null;

  async function handleThemeSelect(next: ThemePreference) {
    if (next === preference) return;
    setSavingTheme(true);
    try {
      await updateThemePreference(next);
      toast.success(`Appearance updated to ${next.toLowerCase()} mode`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to save theme preference');
    } finally {
      setSavingTheme(false);
    }
  }

  async function handlePasswordChange(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated successfully');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update password');
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Profile & Settings"
      subtitle="Manage your account details, display appearance, and credentials."
      maxWidth="max-w-xl"
    >
      <div className="space-y-6">
        {/* Identity Summary */}
        <div className="flex items-start gap-3.5 rounded-xl border border-border bg-surface-elevated p-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">{user.fullName}</p>
              <Badge tone="accent">{formatRole(user.role)}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              {user.rank} · {user.email}
            </p>
            <p className="mt-1 text-xs text-muted">
              Scope:{' '}
              <span className="font-medium text-foreground">
                {user.base ? `${user.base.name} (${user.base.code})` : 'All Bases (Cross-Base Access)'}
              </span>
            </p>
          </div>
        </div>

        {/* Theme Preference */}
        <div>
          <h3 className="text-sm font-semibold text-foreground">Appearance</h3>
          <p className="mt-0.5 text-xs text-muted">
            Your selected theme is saved to your user profile across sessions.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = preference === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={savingTheme}
                  onClick={() => void handleThemeSelect(opt.value)}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all',
                    active
                      ? 'border-accent bg-accent-soft ring-1 ring-accent/40'
                      : 'border-border bg-surface hover:bg-surface-elevated',
                  )}
                >
                  <Icon className={cn('h-4 w-4', active ? 'text-accent' : 'text-muted')} />
                  <div>
                    <p className="text-xs font-semibold text-foreground">{opt.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Password Change */}
        <form onSubmit={handlePasswordChange} className="space-y-3 border-t border-border pt-5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Change Password</h3>
            <p className="mt-0.5 text-xs text-muted">Use at least 8 characters for account security.</p>
          </div>
          <Field label="Current Password">
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="New Password">
              <Input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirm New Password">
              <Input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex justify-end pt-1">
            <Button type="submit" disabled={savingPassword}>
              {savingPassword ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
