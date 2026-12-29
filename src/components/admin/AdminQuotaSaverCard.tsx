/**
 * Admin Overview Quota Saver Usage Card
 * Tracks real Pacific-day Firestore reads, writes, cache hits, estimated reads saved,
 * skipped writes, and provides one-click live version push / cache clear.
 */

import { Database, RefreshCw, Zap } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { clearPublicClientApiCache } from '../../services/apiClient.ts';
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
      clearPublicClientApiCache();
      const msg =
        body?.message ??
        'Live version bumped & server caches cleared. Students will pull fresh updates immediately.';
      setFeedback(msg);
      onAnnounce?.(msg);
    } catch {
      setFeedback('Unable to push live update right now.');
    } finally {
      setPushing(false);
    }
  };

  const statusInfo = usage ? STATUS_META[usage.status] : STATUS_META.nominal;
  const cf = usage?.cloudflareCache;
  const cfWriteReady = Boolean(cf?.serverWriteTokenConfigured && cf?.workerHealth?.writeConfigured);

  return (
    <section
      aria-label="Firestore Quota Saver Monitor"
      className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Firestore Quota &amp; Cloudflare Public Cache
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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Stats
          </button>
          <button
            type="button"
            disabled={pushing}
            onClick={() => void handlePushLiveUpdate()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
          >
            <Zap className="h-3.5 w-3.5" />
            {pushing ? 'Pushing...' : 'Push Live Update'}
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Server Reads Measured (Cap 50k)
          </p>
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
            {usage ? `${usage.readPercent}% used (this instance)` : '0% used'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Server Writes Measured (Cap 40k)
          </p>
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
            {usage ? `${usage.writePercent}% used (this instance)` : '0% used'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Estimated Reads Saved
          </p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {usage ? usage.estimatedReadsSaved.toLocaleString() : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {usage ? `${usage.cacheHits.toLocaleString()} memory/CF hits` : 'Tracking live'}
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

      {cf && (
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Cloudflare KV Public Cache
              <span aria-hidden="true"> · </span>
              <span
                className={
                  cf.workerHealth?.reachable
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {cf.workerHealth?.reachable
                  ? `Worker v${cf.workerHealth.version ?? '?'} Online`
                  : 'Worker status pending'}
              </span>
            </p>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Write token:{' '}
              <span
                className={
                  cfWriteReady
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {cfWriteReady ? 'Configured' : 'Needs ADMIN_CACHE_TOKEN setup'}
              </span>
            </span>
          </div>

          <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
              <p className="text-slate-500 dark:text-slate-400">KV Hits / Misses / Errors</p>
              <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {cf.hits} / {cf.misses} / {cf.errors}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
              <p className="text-slate-500 dark:text-slate-400">KV Writes (OK / Fail / Skip)</p>
              <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {cf.writeSuccesses} / {cf.writeFailures} / {cf.writeSkipped}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
              <p className="text-slate-500 dark:text-slate-400">Invalidations (OK / Fail / Skip)</p>
              <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {cf.deleteSuccesses} / {cf.deleteFailures} / {cf.deleteSkipped}
              </p>
            </div>
          </div>

          {(cf.lastUpdatedAt || cf.lastInvalidatedAt) && (
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              {cf.lastUpdatedAt ? `Last populated: ${new Date(cf.lastUpdatedAt).toLocaleString()}` : ''}
              {cf.lastUpdatedAt && cf.lastInvalidatedAt ? ' · ' : ''}
              {cf.lastInvalidatedAt
                ? `Last invalidated: ${new Date(cf.lastInvalidatedAt).toLocaleString()}`
                : ''}
            </p>
          )}

          {!cfWriteReady && (
            <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
              Secure write/invalidation inactive: set matching <code>ADMIN_CACHE_TOKEN</code> on
              both the Cloudflare Worker secret and your server environment (never in frontend code).
              Read-through stays safely enabled and falls back server-side to Firestore.
            </p>
          )}
        </div>
      )}

      {feedback && (
        <p className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </p>
      )}
    </section>
  );
}
