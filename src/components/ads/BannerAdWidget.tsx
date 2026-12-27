/**
 * BannerAdWidget component for rendering banner ads (728x90, 320x50, 160x600, 160x300, 300x250, 468x60)
 * with robust error handling and Ad labeling.
 */

import { useEffect, useRef, useState } from 'react';
import { BANNER_ADS, type BannerAdConfig } from './AdUnits.ts';

interface BannerAdWidgetProps {
  bannerId: keyof typeof BANNER_ADS;
  className?: string;
  label?: string;
}

declare global {
  interface Window {
    atOptions?: {
      key: string;
      format: string;
      height: number;
      width: number;
      [key: string]: unknown;
    };
  }
}

export function BannerAdWidget({ bannerId, className = '', label = 'Sponsored Advertisement' }: BannerAdWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const config: BannerAdConfig = BANNER_ADS[bannerId] || BANNER_ADS.banner5;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Clear previous contents
    container.innerHTML = '';

    try {
      // Set atOptions globally for this banner unit
      window.atOptions = {
        key: config.key,
        format: 'iframe',
        height: config.height,
        width: config.width,
      };

      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.async = true;
      script.setAttribute('data-cfasync', 'false');
      script.src = config.scriptUrl;

      script.onerror = () => {
        setLoadFailed(true);
      };

      container.appendChild(script);
    } catch {
      setLoadFailed(true);
    }

    return () => {
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [config]);

  if (loadFailed) {
    return (
      <div
        className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-center text-xs text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center gap-1 ${className}`}
        style={{ minWidth: config.width > 320 ? 300 : config.width, minHeight: Math.min(config.height, 150) }}
      >
        <span className="font-mono uppercase tracking-wider text-[10px] opacity-75">{label}</span>
        <span>Ad unit unavailable</span>
      </div>
    );
  }

  return (
    <div className={`my-3 flex flex-col items-center justify-center ${className}`}>
      <div className="flex items-center justify-between w-full max-w-full px-1 mb-1">
        <span className="text-[10px] font-mono tracking-wider uppercase text-slate-400 dark:text-slate-500">
          {label}
        </span>
        <span className="text-[9px] font-mono text-slate-300 dark:text-slate-600">
          {config.width}×{config.height}
        </span>
      </div>
      <div
        ref={containerRef}
        className="overflow-hidden rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex items-center justify-center"
        style={{
          minWidth: Math.min(config.width, 320),
          minHeight: Math.min(config.height, 250),
          maxWidth: '100%',
        }}
      />
    </div>
  );
}
