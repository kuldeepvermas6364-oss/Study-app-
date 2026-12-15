/**
 * NativeAd & DirectLinkAd Components
 * - NativeAd (Ad Unit 4): Mounts #container-1aa062814ca0d65039a79a7f1157a9b5 BEFORE loading script,
 *   guards against duplicate script injection, observes DOM insertion, and collapses cleanly when empty.
 * - SponsoredDirectLink (Ad Unit 3): Renders a crisp, optional user-initiated Sponsored Resource link.
 */

import { ExternalLink } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { SCRIPT_AD_UNITS } from '../../shared/domain/ads.ts';
import { AdFallback, type AdLoadStatus } from './AdFallback.tsx';

export const NativeAd = React.memo(function NativeAd({
  label = 'Sponsored Learning Partner',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  const unit = SCRIPT_AD_UNITS.script4;
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<AdLoadStatus>('loading');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    setStatus('loading');

    // Ensure container element exists BEFORE script executes
    let targetEl = document.getElementById(unit.containerId!);
    if (!targetEl) {
      targetEl = document.createElement('div');
      targetEl.id = unit.containerId!;
      host.appendChild(targetEl);
    } else if (!host.contains(targetEl)) {
      host.appendChild(targetEl);
    }

    const hasRenderedContent = () => {
      if (!targetEl) return false;
      const children = Array.from(targetEl.children).filter(
        (el) => el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE'
      );
      if (children.length === 0) return false;
      return children.some((el) => {
        const rect = el.getBoundingClientRect();
        return rect.height >= 12 || el.textContent?.trim().length;
      });
    };

    if (hasRenderedContent()) {
      setStatus('loaded');
      return;
    }

    const observer = new MutationObserver(() => {
      if (!cancelled && hasRenderedContent()) {
        setStatus('loaded');
      }
    });
    observer.observe(targetEl, { childList: true, subtree: true });

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[data-vidya-ad-id="${unit.id}"]`
    );

    if (!existingScript) {
      const script = document.createElement('script');
      script.async = true;
      script.setAttribute('fetchpriority', 'high');
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('data-vidya-ad-id', unit.id);
      script.src = unit.src;
      script.onerror = () => {
        if (!cancelled) setStatus('blocked');
      };
      document.body.appendChild(script);
    }

    const timer = window.setTimeout(() => {
      if (!cancelled && !hasRenderedContent()) {
        setStatus('empty');
      }
    }, 3200);

    return () => {
      cancelled = true;
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [unit.containerId, unit.id, unit.src]);

  if (status === 'empty' || status === 'blocked' || status === 'error') {
    return <AdFallback unitId={unit.id} status={status} />;
  }

  const isVisible = status === 'loaded';

  return (
    <aside
      aria-label={label}
      data-vidya-ad-unit={unit.id}
      data-vidya-ad-status={status}
      className={
        isVisible
          ? `my-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs space-y-1.5 ${className}`
          : 'pointer-events-none fixed -left-[9999px] top-0 opacity-0'
      }
    >
      {isVisible && (
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </span>
          <span className="text-[9px] font-mono text-slate-400 dark:text-slate-500">
            Sponsored
          </span>
        </div>
      )}
      <div ref={hostRef} className="w-full min-h-px" />
    </aside>
  );
});

export const SponsoredDirectLink = React.memo(function SponsoredDirectLink({
  title = 'Recommended Student Learning Resource',
  subtitle = 'Curated educational partner offer · Opens in a new tab',
  className = '',
}: {
  title?: string;
  subtitle?: string;
  className?: string;
}) {
  const unit = SCRIPT_AD_UNITS.script3;

  return (
    <aside
      aria-label="Sponsored partner resource"
      data-vidya-ad-unit={unit.id}
      data-vidya-ad-status="ready"
      className={`my-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="space-y-0.5 min-w-0">
        <span className="inline-block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Sponsored
        </span>
        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
          {title}
        </p>
        <p className="text-[11px] text-slate-600 dark:text-slate-300">{subtitle}</p>
      </div>
      <a
        href={unit.src}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="min-h-10 px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
      >
        <span>Visit Partner</span>
        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
      </a>
    </aside>
  );
});
