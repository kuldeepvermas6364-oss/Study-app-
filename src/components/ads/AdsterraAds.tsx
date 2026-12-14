/**
 * Professional Adsterra Advertisement Architecture & Components
 * Strictly adheres to student learning experience rules:
 * - NO ads on login, signup, app entry, or dashboard.
 * - Non-intrusive banner placement (Ad Unit 1: 300x250 container, Ad Unit 2: 300x250 iframe, Ad Unit 3: 320x50 iframe).
 * - Frequency capping & session limits.
 * - Graceful fallback & error handling when adblockers or network errors occur.
 */

import React, { useEffect, useRef, useState } from 'react';

export interface AdsterraConfig {
  adsEnabled: boolean;
  banner300x250Enabled: boolean;
  banner320x50Enabled: boolean;
  maxAdsPerSession: number;
  minIntervalSeconds: number;
}

const DEFAULT_AD_CONFIG: AdsterraConfig = {
  adsEnabled: true,
  banner300x250Enabled: true,
  banner320x50Enabled: true,
  maxAdsPerSession: 8,
  minIntervalSeconds: 30,
};

let sessionAdCount = 0;
let lastAdTimestamp = 0;

export function canShowAd(config?: Partial<AdsterraConfig>): boolean {
  const cfg = { ...DEFAULT_AD_CONFIG, ...(config || {}) };
  if (!cfg.adsEnabled) return false;
  if (sessionAdCount >= cfg.maxAdsPerSession) return false;
  const now = Date.now();
  if (now - lastAdTimestamp < cfg.minIntervalSeconds * 1000) return false;
  return true;
}

export function recordAdImpression() {
  sessionAdCount += 1;
  lastAdTimestamp = Date.now();
}

/**
 * AD UNIT 1 — 300x250 Container Script Component
 * Script: https://bicea.org/21/1bc1af0a695b6032f01072b6b2415799
 */
export function AdBanner300x250Container({ className = '' }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!canShowAd()) return;
    const containerId = 'container-1bc1af0a695b6032f01072b6b2415799';
    const targetEl = document.getElementById(containerId);

    if (targetEl && targetEl.childElementCount > 0) {
      setLoaded(true);
      recordAdImpression();
      return;
    }

    try {
      recordAdImpression();
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://bicea.org/21/1bc1af0a695b6032f01072b6b2415799';
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('fetchpriority', 'high');

      script.onload = () => setLoaded(true);
      script.onerror = () => setHasError(true);

      if (containerRef.current) {
        containerRef.current.appendChild(script);
      }
    } catch {
      setHasError(true);
    }
  }, []);

  if (hasError) return null;

  return (
    <div
      className={`my-3 mx-auto flex flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200/60 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/30 p-2 text-center text-[10px] text-slate-400 dark:text-slate-500 ${className}`}
      style={{ minWidth: 300, minHeight: 250 }}
    >
      <span className="mb-1 uppercase tracking-wider font-mono opacity-60">Advertisement</span>
      <div id="container-1bc1af0a695b6032f01072b6b2415799" ref={containerRef} className="w-[300px] h-[250px]" />
    </div>
  );
}

/**
 * AD UNIT 2 — 300x250 Iframe Script Component
 * Script: https://bicea.org/22/17ecf114ae3b36aff8de400b9ad9d128
 */
export function AdBanner300x250Iframe({ className = '' }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!canShowAd()) return;
    try {
      recordAdImpression();
      if (!containerRef.current) return;
      containerRef.current.innerHTML = '';

      const s1 = document.createElement('script');
      s1.text = `
        atOptions = {
          'key' : '17ecf114ae3b36aff8de400b9ad9d128',
          'format' : 'iframe',
          'height' : 250,
          'width' : 300,
          'params' : {}
        };
      `;
      const s2 = document.createElement('script');
      s2.src = 'https://bicea.org/22/17ecf114ae3b36aff8de400b9ad9d128';
      s2.setAttribute('data-cfasync', 'false');
      s2.onerror = () => setHasError(true);

      containerRef.current.appendChild(s1);
      containerRef.current.appendChild(s2);
    } catch {
      setHasError(true);
    }
  }, []);

  if (hasError) return null;

  return (
    <div
      className={`my-3 mx-auto flex flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200/60 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/30 p-2 text-center text-[10px] text-slate-400 dark:text-slate-500 ${className}`}
      style={{ minWidth: 300, minHeight: 250 }}
    >
      <span className="mb-1 uppercase tracking-wider font-mono opacity-60">Sponsored</span>
      <div ref={containerRef} className="w-[300px] h-[250px]" />
    </div>
  );
}

/**
 * AD UNIT 3 — 320x50 Banner / Sticky Bottom Ad Component
 * Script: https://bicea.org/22/f854264787e16552a95204fada1aa1c7
 */
export function AdBanner320x50({
  sticky = false,
  className = '',
}: {
  sticky?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!canShowAd() || dismissed) return;
    try {
      recordAdImpression();
      if (!containerRef.current) return;
      containerRef.current.innerHTML = '';

      const s1 = document.createElement('script');
      s1.text = `
        atOptions = {
          'key' : 'f854264787e16552a95204fada1aa1c7',
          'format' : 'iframe',
          'height' : 50,
          'width' : 320,
          'params' : {}
        };
      `;
      const s2 = document.createElement('script');
      s2.src = 'https://bicea.org/22/f854264787e16552a95204fada1aa1c7';
      s2.setAttribute('data-cfasync', 'false');
      s2.onerror = () => setHasError(true);

      containerRef.current.appendChild(s1);
      containerRef.current.appendChild(s2);
    } catch {
      setHasError(true);
    }
  }, [dismissed]);

  if (dismissed || hasError) return null;

  const content = (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-lg border border-slate-200/60 dark:border-slate-800/60 bg-slate-50/80 dark:bg-slate-900/50 py-1 px-2 ${className}`}
      style={{ minWidth: 320, minHeight: 50 }}
    >
      <div ref={containerRef} className="w-[320px] h-[50px]" />
      {sticky && (
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Close ad"
          className="absolute right-1 top-1 w-4 h-4 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[10px] font-bold cursor-pointer hover:bg-red-500 hover:text-white"
        >
          ×
        </button>
      )}
    </div>
  );

  if (sticky) {
    return (
      <div className="fixed bottom-16 left-0 right-0 z-30 flex justify-center px-2 pointer-events-auto">
        <div className="shadow-lg backdrop-blur-md rounded-lg">{content}</div>
      </div>
    );
  }

  return <div className="my-2 flex justify-center">{content}</div>;
}
