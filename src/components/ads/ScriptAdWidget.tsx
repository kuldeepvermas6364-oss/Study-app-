/**
 * ScriptAdWidget component for rendering script-based ad units (Units 1, 2, 3, 4)
 * with robust script injection, container reservation, and sponsored labeling.
 */

import { useEffect, useRef, useState } from 'react';
import { SCRIPT_ADS, type ScriptAdConfig } from './AdUnits.ts';

interface ScriptAdWidgetProps {
  scriptId: keyof typeof SCRIPT_ADS;
  className?: string;
  label?: string;
}

export function ScriptAdWidget({ scriptId, className = '', label = 'Sponsored Partner Content' }: ScriptAdWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const config: ScriptAdConfig = SCRIPT_ADS[scriptId] || SCRIPT_ADS.script1;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = '';

    try {
      if (config.containerId && scriptId === 'script4') {
        const subContainer = document.createElement('div');
        subContainer.id = config.containerId;
        container.appendChild(subContainer);
      }

      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.async = true;
      script.dataset.cfasync = 'false';
      if (scriptId === 'script4') {
        script.setAttribute('fetchpriority', 'high');
      }

      if (config.isLink) {
        // Link-based ad unit fallback or iframe
        setLoadFailed(true);
        return;
      }

      script.src = config.src;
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
  }, [config, scriptId]);

  if (loadFailed || config.isLink) {
    return (
      <div
        className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-center text-xs text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center gap-1.5 ${className}`}
      >
        <span className="font-mono uppercase tracking-wider text-[10px] opacity-75">{label}</span>
        {config.isLink ? (
          <a
            href={config.src}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 hover:underline font-semibold text-xs"
          >
            Explore Sponsored Resource →
          </a>
        ) : (
          <span>Sponsored content unit</span>
        )}
      </div>
    );
  }

  return (
    <div className={`my-4 flex flex-col items-center justify-center w-full ${className}`}>
      <div className="flex items-center justify-between w-full max-w-full px-1 mb-1">
        <span className="text-[10px] font-mono tracking-wider uppercase text-slate-400 dark:text-slate-500">
          {label}
        </span>
        <span className="text-[9px] font-mono text-slate-300 dark:text-slate-600">Sponsored</span>
      </div>
      <div
        ref={containerRef}
        className="overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2 shadow-xs w-full flex items-center justify-center min-h-[90px]"
      />
    </div>
  );
}
