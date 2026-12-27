/**
 * Admin Overview Quota Saver Usage Card
 * Tracks real Pacific-day Firestore reads, writes, cache hits, estimated reads saved,
 * skipped writes, and provides one-click live version push / cache clear.
 */

import { Database, RefreshCw, Zap } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { QuotaUsageSnapshot } from '../../shared/domain/quota.ts';

interface AdminQuotaSaverCardProps {
  getFreshToken: () => Promise<string | null>;
  onAnnounce?: (msg: string) => void;
}

const STATUS_META: Record<
  QuotaUsageSnapshot['status'],
  { label: string; textClass: string; barClass: string }
> = {
  nominal: {
    label: 'Nominal',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
  },
  approaching: {
    label: 'Approaching Limit',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-600 dark:bg-amber-500',
  },
  reached: {
    label: 'Quota Reached',
    textClass: 'text-red-700 dark:text-red-400',
    barClass: 'bg-red-600 dark:bg-red-500',
  },
};

export function AdminQuotaSaverCard({
  getFreshToken,
  onAnnounce,
}: AdminQuotaSaverCardProps) {
  const [usage, setUsage] = useState<QuotaUsageSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadUsage = useCallback(
    async (forceRefresh: boolean = false) => {
      setLoading(true);
      try {
        const token = await getFreshToken();
        if (!token) return;
        const res = await fetch(`/api/admin/quota/usage${forceRefresh ? '?refresh=1' : ''}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const body = (await res.json()) as { usage?: QuotaUsageSnapshot };
        if (body?.usage) {
          setUsage(body.usage);
        }
      } catch {
        // Silent degrade — keep previous stats visible
      } finally {
        setLoading(false);
      }
    },
    [getFreshToken]
  );

  useEffect(() => {
    void loadUsage(false);
  }, [loadUsage]);

  const handlePushLiveUpdate = async () => {
    setPushing(true);
    setFeedback(null);
    try {
      const token = await getFreshToken();
      if (!token) return;
      const res = await fetch('/api/admin/quota/push-update', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json()) as { usage?: QuotaUsageSnapshot; message?: string; error?: string };
      if (!res.ok) {
        setFeedback(body?.error ?? 'Unable to push live update.');
        return;
      }
      if (body?.usage) {
        setUsage(body.usage);
      }
      const msg = 'Live version bumped & server caches cleared. Students will pull fresh updates immediately.';
      setFeedback(msg);
      onAnnounce?.(msg);
    } catch {
      setFeedback('Unable to push live update right now.');
    } finally {
      setPushing(false);
    }
  };

  const statusInfo = usage ? STATUS_META[usage.status] : STATUS_META.nominal;

  return (
    <section
      aria-label="Firestore Quota Saver Monitor"
      className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Firestore Quota Saver
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Status: <span className={`font-semibold ${statusInfo.textClass}`}>{statusInfo.label}</span>
            <span aria-hidden="true"> · </span>
            Pacific Day: <span className="font-mono tabular-nums">{usage?.datePacific ?? 'Loading'}</span>
            <span aria-hidden="true"> · </span>
            Version:{' '}
            <span className="font-mono tabular-nums">
              v{usage?.versions.curriculumVersion ?? 1}
            </span>
            <span aria-hidden="true"> · </span>
            Resets midnight PT
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadUsage(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Stats
          </button>
          <button
            type="button"
            disabled={pushing}
            onClick={() => void handlePushLiveUpdate()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <Zap className="h-3.5 w-3.5" />
            {pushing ? 'Pushing...' : 'Push Live Update'}
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Daily Reads (Free Cap 50k)</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {usage ? usage.readOps.toLocaleString() : '—'}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${statusInfo.barClass}`}
              style={{ width: `${Math.min(100, usage?.readPercent ?? 0)}%` }}
            />
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {usage ? `${usage.readPercent}% used` : '0% used'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Daily Writes (Free Cap 40k)</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {usage ? usage.writeOps.toLocaleString() : '—'}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${statusInfo.barClass}`}
              style={{ width: `${Math.min(100, usage?.writePercent ?? 0)}%` }}
            />
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {usage ? `${usage.writePercent}% used` : '0% used'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Reads Saved by Cache</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {usage ? usage.estimatedReadsSaved.toLocaleString() : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {usage ? `${usage.cacheHits.toLocaleString()} cache hits today` : 'Tracking live'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Skipped Writes / 429 Hits</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {usage ? `${usage.skippedWrites} / ${usage.quota429Hits}` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Versions: PYQ v{usage?.versions.pyqVersion ?? 1} · Ads v{usage?.versions.adControlsVersion ?? 1}
          </p>
        </div>
      </div>

      {feedback && (
        <p className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </p>
      )}
    </section>
  );
}
