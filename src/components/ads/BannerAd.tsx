/**
 * Isolated Same-Origin Iframe Banner Renderer
 * Prevents global window.atOptions collisions across concurrent banners,
 * executes invoke.js synchronously so document.write() succeeds natively,
 * and collapses cleanly when the provider returns 0 bytes or is blocked.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BANNER_AD_UNITS,
  buildBannerIframeSrcDoc,
  type BannerUnitId,
} from '../../shared/domain/ads.ts';
import { AdFallback, type AdLoadStatus } from './AdFallback.tsx';

export interface BannerAdProps {
  bannerId: BannerUnitId;
  label?: string;
  className?: string;
  showDimensionsBadge?: boolean;
}

const CREATIVE_TAGS = new Set(['IFRAME', 'IMG', 'A', 'INS', 'CANVAS', 'SVG', 'OBJECT', 'EMBED', 'VIDEO']);

function inspectIframeForCreative(iframe: HTMLIFrameElement): boolean {
  try {
    const doc = iframe.contentDocument;
    if (!doc || !doc.body) return false;

    const elements = Array.from(doc.body.querySelectorAll('*'));
    for (const el of elements) {
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') {
        continue;
      }
      if (CREATIVE_TAGS.has(el.tagName)) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 16 && rect.height >= 16) {
          return true;
        }
        // Nested ad iframe might still be loading cross-origin dimensions
        if (el.tagName === 'IFRAME') {
          return true;
        }
      }
      if (el.tagName === 'DIV' || el.tagName === 'SPAN') {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 40 && rect.height >= 20) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

export const BannerAd = React.memo(function BannerAd({
  bannerId,
  label = 'Sponsored',
  className = '',
  showDimensionsBadge = false,
}: BannerAdProps) {
  const unit = BANNER_AD_UNITS[bannerId];
  const srcDoc = useMemo(() => buildBannerIframeSrcDoc(unit), [unit]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<AdLoadStatus>('loading');

  useEffect(() => {
    setStatus('loading');
    let cancelled = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;

    const verifyCreative = () => {
      if (cancelled || !iframeRef.current) return false;
      if (inspectIframeForCreative(iframeRef.current)) {
        setStatus('loaded');
        return true;
      }
      return false;
    };

    const startPolling = () => {
      if (cancelled) return;
      if (verifyCreative()) return;

      let attempts = 0;
      pollTimer = window.setInterval(() => {
        attempts += 1;
        if (verifyCreative() || attempts >= 8) {
          if (pollTimer !== null) window.clearInterval(pollTimer);
        }
      }, 250);

      timeoutTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (pollTimer !== null) window.clearInterval(pollTimer);
        setStatus((prev) => (prev === 'loaded' ? 'loaded' : 'empty'));
      }, 2200);
    };

    const iframeEl = iframeRef.current;
    if (iframeEl) {
      iframeEl.addEventListener('load', startPolling, { once: true });
    }

    // Fallback ceiling in case iframe load event itself stalls
    const hardCeiling = window.setTimeout(() => {
      if (cancelled) return;
      setStatus((prev) => (prev === 'loaded' ? 'loaded' : 'empty'));
    }, 4500);

    return () => {
      cancelled = true;
      if (iframeEl) {
        iframeEl.removeEventListener('load', startPolling);
      }
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
      window.clearTimeout(hardCeiling);
    };
  }, [unit.key]);

  if (status === 'empty' || status === 'blocked' || status === 'error') {
    return <AdFallback unitId={unit.id} status={status} />;
  }

  const isVisible = status === 'loaded';

  return (
    <aside
      aria-label={`${label} (${unit.width}x${unit.height})`}
      data-vidya-ad-unit={unit.id}
      data-vidya-ad-status={status}
      className={
        isVisible
          ? `my-3 flex flex-col items-center justify-center w-full max-w-full ${className}`
          : 'pointer-events-none fixed -left-[9999px] top-0 opacity-0'
      }
    >
      {isVisible && (
        <div className="flex items-center justify-between w-full max-w-fit gap-3 px-1 mb-1">
          <span className="text-[10px] font-mono tracking-wider uppercase text-slate-500 dark:text-slate-400">
            {label}
          </span>
          {showDimensionsBadge && (
            <span className="text-[9px] font-mono text-slate-400 dark:text-slate-500">
              {unit.width}×{unit.height}
            </span>
          )}
        </div>
      )}
      <div
        className={
          isVisible
            ? 'max-w-full overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex items-center justify-center'
            : ''
        }
        style={{ width: unit.width, height: unit.height, maxWidth: '100%' }}
      >
        <iframe
          ref={iframeRef}
          title={`${unit.name} Advertisement`}
          srcDoc={srcDoc}
          width={unit.width}
          height={unit.height}
          scrolling="no"
          frameBorder={0}
          referrerPolicy="no-referrer-when-downgrade"
          onError={() => setStatus('error')}
          style={{
            width: `${unit.width}px`,
            height: `${unit.height}px`,
            border: 'none',
            display: 'block',
          }}
        />
      </div>
    </aside>
  );
});
