/**
 * Lightweight SVG JARVIS Core Visualizer & State Telemetry Strip
 *
 * Syncs crisply with the 9 runtime operational states:
 * IDLE | LISTENING | THINKING | PLANNING | EXECUTING |
 * WAITING_FOR_APPROVAL | SPEAKING | COMPLETED | ERROR
 *
 * Honors `prefers-reduced-motion` and avoids decorative status dots or neon clutter.
 */

import type { AiJarvisState } from '../../shared/types/aiAdmin.ts';

interface JarvisCoreVisualProps {
  state: AiJarvisState;
  activeModel?: string;
  compact?: boolean;
}

const STATE_META: Record<
  AiJarvisState,
  {
    label: string;
    ringStroke: string;
    coreFill: string;
    badgeClass: string;
    barsActive: boolean;
  }
> = {
  IDLE: {
    label: 'Standby Ready',
    ringStroke: 'stroke-slate-400 dark:stroke-slate-600',
    coreFill: 'fill-slate-600 dark:fill-slate-400',
    badgeClass: 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300',
    barsActive: false,
  },
  LISTENING: {
    label: 'Listening to Voice',
    ringStroke: 'stroke-sky-600 dark:stroke-sky-400',
    coreFill: 'fill-sky-600 dark:fill-sky-400',
    badgeClass: 'border-sky-400 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200',
    barsActive: true,
  },
  THINKING: {
    label: 'Reasoning via Groq',
    ringStroke: 'stroke-blue-600 dark:stroke-blue-400',
    coreFill: 'fill-blue-700 dark:fill-blue-400',
    badgeClass: 'border-blue-400 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200',
    barsActive: true,
  },
  PLANNING: {
    label: 'Planning Workflow',
    ringStroke: 'stroke-indigo-600 dark:stroke-indigo-400',
    coreFill: 'fill-indigo-600 dark:fill-indigo-400',
    badgeClass: 'border-indigo-400 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200',
    barsActive: true,
  },
  EXECUTING: {
    label: 'Executing App Tool',
    ringStroke: 'stroke-cyan-600 dark:stroke-cyan-400',
    coreFill: 'fill-cyan-600 dark:fill-cyan-400',
    badgeClass: 'border-cyan-400 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-200',
    barsActive: true,
  },
  WAITING_FOR_APPROVAL: {
    label: 'Awaiting Admin Approval',
    ringStroke: 'stroke-amber-600 dark:stroke-amber-400',
    coreFill: 'fill-amber-600 dark:fill-amber-400',
    badgeClass: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
    barsActive: false,
  },
  SPEAKING: {
    label: 'Speaking Response',
    ringStroke: 'stroke-emerald-600 dark:stroke-emerald-400',
    coreFill: 'fill-emerald-600 dark:fill-emerald-400',
    badgeClass: 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200',
    barsActive: true,
  },
  INTERRUPTED: {
    label: 'Speech Interrupted',
    ringStroke: 'stroke-amber-500 dark:stroke-amber-400',
    coreFill: 'fill-amber-500 dark:fill-amber-400',
    badgeClass: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
    barsActive: false,
  },
  COMPLETED: {
    label: 'Operation Complete',
    ringStroke: 'stroke-emerald-600 dark:stroke-emerald-400',
    coreFill: 'fill-emerald-700 dark:fill-emerald-400',
    badgeClass: 'border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300',
    barsActive: false,
  },
  ERROR: {
    label: 'Attention Required',
    ringStroke: 'stroke-rose-600 dark:stroke-rose-400',
    coreFill: 'fill-rose-600 dark:fill-rose-400',
    badgeClass: 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
    barsActive: false,
  },
};

export function JarvisCoreVisual({ state, activeModel, compact = false }: JarvisCoreVisualProps) {
  const meta = STATE_META[state] ?? STATE_META.IDLE;
  const size = compact ? 44 : 60;

  return (
    <div
      data-testid="jarvis-core"
      data-jarvis-state={state}
      role="status"
      aria-live="polite"
      className="flex items-center gap-3"
    >
      <div className="relative shrink-0 flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="overflow-visible"
        >
          {/* Outer segmented orbit ring */}
          <circle
            cx="32"
            cy="32"
            r="27"
            fill="none"
            strokeWidth="2.5"
            strokeDasharray="16 7 8 7"
            className={`${meta.ringStroke} ${
              meta.barsActive ? 'motion-safe:animate-[spin_8s_linear_infinite]' : ''
            } origin-center`}
          />
          {/* Inner precision ring */}
          <circle
            cx="32"
            cy="32"
            r="19"
            fill="none"
            strokeWidth="1.75"
            strokeDasharray="6 4"
            className={`${meta.ringStroke} opacity-75 ${
              meta.barsActive ? 'motion-safe:animate-[spin_5s_linear_infinite_reverse]' : ''
            } origin-center`}
          />
          {/* Central nucleus */}
          <circle cx="32" cy="32" r="9" className={`${meta.coreFill} opacity-90`} />
        </svg>
      </div>

      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${meta.badgeClass}`}>
            {state}
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {meta.label}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span>Brain: {activeModel || 'openai/gpt-oss-20b'}</span>
          {meta.barsActive && (
            <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
              <span className="w-0.5 h-1.5 bg-current motion-safe:animate-pulse" />
              <span className="w-0.5 h-3 bg-current motion-safe:animate-pulse" />
              <span className="w-0.5 h-2 bg-current motion-safe:animate-pulse" />
              <span className="w-0.5 h-2.5 bg-current motion-safe:animate-pulse" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
