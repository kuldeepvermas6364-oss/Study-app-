import { Lock, LogIn, UserPlus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useOptionalAuth } from '../../context/AuthContext.tsx';
import { Button } from '../design-system/Button.tsx';

interface AuthRequiredDownloadModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onAuthenticated: () => void;
}

export function AuthRequiredDownloadModal({
  open,
  title,
  onClose,
  onAuthenticated,
}: AuthRequiredDownloadModalProps) {
  const auth = useOptionalAuth();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    if (!auth) return;
    setErr(null);
    setBusy(true);
    try {
      await auth.signInWithGoogle('student');
      onAuthenticated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth) return;
    setErr(null);
    setBusy(true);
    try {
      if (mode === 'signup') {
        if (fullName.trim().length < 2) {
          throw new Error('Apna poora naam likhein (at least 2 characters).');
        }
        await auth.registerStudentWithEmail({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          classLevel: 12,
          boardId: 'board-54321-i1xgyc',
          streamId: 'stream-12-science-cnna6r',
          preferredMode: 'normal',
        });
      } else {
        await auth.loginWithEmail(email.trim(), password, 'student');
      }
      onAuthenticated();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sign up required to download PYQ"
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 inline-flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Download ke liye Sign Up zaroori hai
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                Free account banakar turant PDF download karein: {title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign up prompt"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <Button
          type="button"
          variant="primary"
          disabled={busy || auth?.authBusy}
          onClick={() => void handleGoogle()}
          className="w-full min-h-11 justify-center"
        >
          <span>{busy ? 'Please wait...' : 'Continue with Google (Fastest)'}</span>
        </Button>

        <div className="relative flex items-center py-1">
          <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
          <span className="px-3 text-[11px] font-medium text-slate-500 uppercase">ya email se</span>
          <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErr(null);
            }}
            className={`min-h-10 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'signup'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Up</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErr(null);
            }}
            className={`min-h-10 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'login'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign In</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
          {mode === 'signup' && (
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name (Poora Naam)"
              className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          )}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 6 chars)"
            className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
          {err && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
              {err}
            </p>
          )}
          <Button type="submit" variant="secondary" disabled={busy} className="w-full min-h-11 justify-center">
            <span>{busy ? 'Submitting...' : mode === 'signup' ? 'Create Free Account & Download' : 'Sign In & Download'}</span>
          </Button>
        </form>
      </div>
    </div>
  );
}
