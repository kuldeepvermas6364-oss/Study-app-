import { Lock, LogIn, LogOut, Mail, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

export function AdminAuthGate({
  highContrast,
  onReturnStudent,
  onAuthorizedAdmin,
}: {
  highContrast: boolean;
  onReturnStudent?: () => void;
  onAuthorizedAdmin?: () => void;
}) {
  const {
    user,
    adminProfile,
    authReady,
    authBusy,
    adminError,
    refreshAdminSession,
    signInWithGoogle,
    loginWithEmail,
    logout,
  } = useAuth();
  const [authError, setAuthError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const forcedCheckUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady || !user || adminProfile) return;
    if (forcedCheckUidRef.current === user.uid) return;
    forcedCheckUidRef.current = user.uid;
    void refreshAdminSession();
  }, [authReady, user, adminProfile, refreshAdminSession]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle('admin');
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to complete Google sign-in.'
      );
    }
  };

  const handleEmailSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      await loginWithEmail(email, password, 'admin');
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to complete email sign-in.'
      );
    }
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <SurfacePanel highContrast={highContrast} className="space-y-6">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
              Restricted Administrator Access
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
              VidyaSetu Admin Login
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Only verified administrator accounts authorized by a Super Admin on the backend can
              access the Admin Panel. Public admin registration is disabled.
            </p>
          </div>
        </div>

        {!authReady ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Verifying administrator permissions...
          </p>
        ) : user && adminProfile ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-3 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Administrator Verified</p>
                <p>Signed in as {adminProfile.email} ({adminProfile.role}).</p>
              </div>
            </div>
            {onAuthorizedAdmin && (
              <Button variant="primary" fullWidth onClick={onAuthorizedAdmin}>
                Enter Admin Panel
              </Button>
            )}
          </div>
        ) : user ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3"
            >
              <ShieldAlert
                className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1 text-xs sm:text-sm text-red-900 dark:text-red-200">
                <p className="font-semibold">Access Denied — Unauthorized Account</p>
                <p>
                  Signed in as <strong>{user.email}</strong>, which does not have an active
                  administrator role. Ordinary student accounts cannot access the Admin Panel.
                </p>
                {adminError && <p className="font-mono text-xs opacity-90">{adminError}</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => void logout()} disabled={authBusy}>
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Sign Out &amp; Switch Account</span>
              </Button>
              {onReturnStudent && (
                <Button variant="primary" onClick={onReturnStudent}>
                  Return to Student Learning Mode
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
              >
                {authError}
              </div>
            )}

            <form onSubmit={(e) => void handleEmailSignIn(e)} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="admin-login-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Authorized Admin Email
                </label>
                <input
                  id="admin-login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@institution.org"
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-login-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <input
                  id="admin-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <Button type="submit" variant="secondary" fullWidth disabled={authBusy}>
                <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{authBusy ? 'Verifying...' : 'Sign In with Admin Email & Password'}</span>
              </Button>
            </form>

            <div className="relative flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              <span className="border-t border-slate-200 dark:border-slate-800 flex-1" />
              <span className="px-3">OR</span>
              <span className="border-t border-slate-200 dark:border-slate-800 flex-1" />
            </div>

            <Button
              variant="primary"
              fullWidth
              onClick={() => void handleGoogleSignIn()}
              disabled={authBusy}
            >
              <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{authBusy ? 'Signing In...' : 'Sign In with Authorized Google Account'}</span>
            </Button>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <ShieldCheck
                className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                All <code className="font-mono">/api/admin/*</code> routes enforce cryptographic
                Firebase ID token verification and 4-role RBAC checks on every request.
              </span>
            </div>
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
