/**
 * Global Graceful 429 Offline Fallback Banner
 * Displays a calm bilingual Hindi/English banner whenever Firestore daily free quota is reached.
 */

import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  QUOTA_EXCEEDED_EVENT_NAME,
  type QuotaExceededEventDetail,
} from '../../shared/domain/quota.ts';

export function QuotaFallbackBanner() {
  const [notice, setNotice] = useState<QuotaExceededEventDetail | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<QuotaExceededEventDetail>;
      if (custom.detail?.message) {
        setNotice(custom.detail);
      }
    };
    window.addEventListener(QUOTA_EXCEEDED_EVENT_NAME, handler);
    return () => {
      window.removeEventListener(QUOTA_EXCEEDED_EVENT_NAME, handler);
    };
  }, []);

  if (!notice) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-100"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
          <p className="leading-snug">
            <span className="font-semibold">
              {notice.usingCache ? 'Offline Cache Active:' : 'Daily Limit Reached:'}
            </span>{' '}
            {notice.message}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 whitespace-nowrap transition-colors hover:bg-amber-100 dark:border-amber-600 dark:bg-slate-900 dark:text-amber-100 dark:hover:bg-amber-900/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss quota notice"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-transparent text-amber-800 transition-colors hover:bg-amber-200/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
