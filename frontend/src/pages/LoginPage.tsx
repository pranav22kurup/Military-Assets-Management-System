import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { Badge, Button, Card, Field, Input } from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';

const DEMO_ACCOUNTS = [
  { role: 'Admin (HQ)', email: 'admin@mams.mil', password: 'Admin@12345', scope: 'Full access · All bases' },
  { role: 'Base Commander', email: 'cmd.alpha@mams.mil', password: 'Commander@12345', scope: 'Fort Alpha only' },
  { role: 'Base Commander', email: 'cmd.bravo@mams.mil', password: 'Commander@12345', scope: 'Camp Bravo only' },
  { role: 'Logistics Officer', email: 'logistics@mams.mil', password: 'Logistics@12345', scope: 'Cross-base · Buy & Transfer' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('admin@mams.mil');
  const [password, setPassword] = useState('Admin@12345');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, password);
      toast.success(`Signed in as ${user.fullName}`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach server. Is the API running?');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-4xl grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Brand Panel */}
        <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-border bg-surface p-7 shadow-card">
          <div>
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-foreground shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="mt-5 text-2xl font-bold tracking-tight text-foreground">
              Military Asset Management System
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Centralized multi-base accountability for vehicles, weapons, ammunition, and field
              equipment. Every movement is recorded on an immutable transactional ledger with strict
              role-based access control and audit logging.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 border-t border-border pt-5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted">
              Seeded Demo Accounts (click to pre-fill)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword(acct.password);
                    setError('');
                  }}
                  className="rounded-xl border border-border bg-surface-elevated p-2.5 text-left transition-all hover:border-accent/60 hover:bg-accent-soft/40"
                >
                  <Badge tone="accent" className="text-[10px] px-2 py-0">
                    {acct.role}
                  </Badge>
                  <p className="mt-1.5 truncate font-mono text-[11px] font-medium text-foreground">
                    {acct.email}
                  </p>
                  <p className="truncate text-[10px] text-muted">{acct.scope}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sign-in Form */}
        <Card className="lg:col-span-6 flex flex-col justify-center p-7">
          <div className="mb-6">
            <div className="flex items-center gap-2 text-accent">
              <Lock className="h-4 w-4" />
              <span className="text-xs font-semibold uppercase tracking-wider">Secure Access</span>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-foreground">Sign in to Command Portal</h2>
            <p className="mt-1 text-xs text-muted">
              Enter your assigned military email and password.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="Email Address">
              <Input
                type="email"
                required
                autoComplete="email"
                placeholder="officer@mams.mil"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>

            {error && (
              <div className="rounded-lg border border-danger/30 bg-rose-50 px-3 py-2 text-xs text-danger dark:bg-rose-950/40">
                {error}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Authenticating...' : 'Sign In'}
            </Button>
          </form>

          <p className="mt-6 text-center text-[11px] text-muted">
            Dark and light display modes can be configured inside Profile &amp; Theme after sign-in.
          </p>
        </Card>
      </div>
    </div>
  );
}
