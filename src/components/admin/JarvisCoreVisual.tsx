/**
 * JARVIS Arc Reactor Visualizer & Live Equalizer Telemetry Strip
 *
 * Layered GPU-composited SVG/CSS reactor synced with all runtime states:
 * IDLE | LISTENING | THINKING | PLANNING | EXECUTING |
 * WAITING_FOR_APPROVAL | SPEAKING | INTERRUPTED | COMPLETED | ERROR
 *
 * Respects `prefers-reduced-motion`.
 */

import type { AiJarvisState } from '../../shared/types/aiAdmin.ts';

interface JarvisCoreVisualProps {
  state: AiJarvisState;
  activeModel?: string;
  voiceLabel?: string;
  compact?: boolean;
  orbOnly?: boolean;
}

const STATE_META: Record<
  AiJarvisState,
  {
    label: string;
    ringStroke: string;
    accentStroke: string;
    coreHex: string;
    glowClass: string;
    barClass: string;
    badgeClass: string;
    active: boolean;
    fastSpin: boolean;
    waveActive: boolean;
  }
> = {
  IDLE: {
    label: 'Online · Ready',
    ringStroke: 'stroke-sky-500/70 dark:stroke-sky-400/70',
    accentStroke: 'stroke-slate-300 dark:stroke-slate-700',
    coreHex: '#0ea5e9',
    glowClass: 'shadow-[0_0_24px_rgba(14,165,233,0.22)]',
    barClass: 'bg-sky-500/50',
    badgeClass: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
    active: false,
    fastSpin: false,
    waveActive: false,
  },
  LISTENING: {
    label: 'Listening Live',
    ringStroke: 'stroke-sky-500 dark:stroke-sky-400',
    accentStroke: 'stroke-cyan-400 dark:stroke-cyan-300',
    coreHex: '#06b6d4',
    glowClass: 'shadow-[0_0_32px_rgba(6,182,212,0.45)]',
    barClass: 'bg-cyan-500 dark:bg-cyan-400',
    badgeClass: 'border-cyan-400 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-200',
    active: true,
    fastSpin: false,
    waveActive: true,
  },
  THINKING: {
    label: 'Analyzing Request',
    ringStroke: 'stroke-blue-600 dark:stroke-blue-400',
    accentStroke: 'stroke-indigo-400 dark:stroke-indigo-300',
    coreHex: '#3b82f6',
    glowClass: 'shadow-[0_0_32px_rgba(59,130,246,0.42)]',
    barClass: 'bg-blue-600 dark:bg-blue-400',
    badgeClass: 'border-blue-400 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200',
    active: true,
    fastSpin: true,
    waveActive: true,
  },
  PLANNING: {
    label: 'Planning Action',
    ringStroke: 'stroke-indigo-600 dark:stroke-indigo-400',
    accentStroke: 'stroke-violet-400 dark:stroke-violet-300',
    coreHex: '#6366f1',
    glowClass: 'shadow-[0_0_30px_rgba(99,102,241,0.4)]',
    barClass: 'bg-indigo-600 dark:bg-indigo-400',
    badgeClass: 'border-indigo-400 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200',
    active: true,
    fastSpin: true,
    waveActive: true,
  },
  EXECUTING: {
    label: 'Executing On Screen',
    ringStroke: 'stroke-cyan-600 dark:stroke-cyan-400',
    accentStroke: 'stroke-teal-400 dark:stroke-teal-300',
    coreHex: '#0891b2',
    glowClass: 'shadow-[0_0_34px_rgba(8,145,178,0.48)]',
    barClass: 'bg-cyan-600 dark:bg-cyan-400',
    badgeClass: 'border-cyan-400 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-200',
    active: true,
    fastSpin: true,
    waveActive: true,
  },
  WAITING_FOR_APPROVAL: {
    label: 'Approval Needed',
    ringStroke: 'stroke-amber-500 dark:stroke-amber-400',
    accentStroke: 'stroke-orange-300 dark:stroke-orange-500',
    coreHex: '#f59e0b',
    glowClass: 'shadow-[0_0_24px_rgba(245,158,11,0.32)]',
    barClass: 'bg-amber-500',
    badgeClass: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
    active: false,
    fastSpin: false,
    waveActive: false,
  },
  SPEAKING: {
    label: 'Speaking',
    ringStroke: 'stroke-emerald-500 dark:stroke-emerald-400',
    accentStroke: 'stroke-teal-400 dark:stroke-teal-300',
    coreHex: '#10b981',
    glowClass: 'shadow-[0_0_36px_rgba(16,185,129,0.45)]',
    barClass: 'bg-emerald-500 dark:bg-emerald-400',
    badgeClass: 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200',
    active: true,
    fastSpin: false,
    waveActive: true,
  },
  INTERRUPTED: {
    label: 'Paused',
    ringStroke: 'stroke-amber-500 dark:stroke-amber-400',
    accentStroke: 'stroke-slate-300 dark:stroke-slate-700',
    coreHex: '#f59e0b',
    glowClass: 'shadow-[0_0_18px_rgba(245,158,11,0.22)]',
    barClass: 'bg-amber-500',
    badgeClass: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
    active: false,
    fastSpin: false,
    waveActive: false,
  },
  COMPLETED: {
    label: 'Task Complete',
    ringStroke: 'stroke-emerald-500 dark:stroke-emerald-400',
    accentStroke: 'stroke-sky-400/70 dark:stroke-sky-500/70',
    coreHex: '#10b981',
    glowClass: 'shadow-[0_0_24px_rgba(16,185,129,0.28)]',
    barClass: 'bg-emerald-500',
    badgeClass: 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    active: false,
    fastSpin: false,
    waveActive: false,
  },
  ERROR: {
    label: 'Attention Needed',
    ringStroke: 'stroke-rose-500 dark:stroke-rose-400',
    accentStroke: 'stroke-rose-300 dark:stroke-rose-700',
    coreHex: '#f43f5e',
    glowClass: 'shadow-[0_0_24px_rgba(244,63,94,0.3)]',
    barClass: 'bg-rose-500',
    badgeClass: 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
    active: false,
    fastSpin: false,
    waveActive: false,
  },
};

const WAVE_DELAYS = [0, 0.12, 0.24, 0.08, 0.3, 0.16, 0.04, 0.22, 0.14, 0.28, 0.1, 0.2];
const WAVE_HEIGHTS = [10, 18, 14, 22, 16, 24, 18, 20, 12, 22, 15, 11];

const TICK_ANGLES = Array.from({ length: 12 }, (_, idx) => idx * 30);

export function JarvisCoreVisual({
  state,
  activeModel,
  voiceLabel,
  compact = false,
  orbOnly = false,
}: JarvisCoreVisualProps) {
  const meta = STATE_META[state] ?? STATE_META.IDLE;
  const size = orbOnly ? 38 : compact ? 52 : 76;
  const gradId = `jarvis-core-grad-${state}`;

  const orb = (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center transition-shadow duration-300 ${meta.glowClass}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 80 80"
        aria-hidden="true"
        className="overflow-visible"
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="45%" stopColor={meta.coreHex} stopOpacity="0.9" />
            <stop offset="100%" stopColor={meta.coreHex} stopOpacity="0.08" />
          </radialGradient>
        </defs>

        {/* Outer tick dial */}
        <g className={meta.fastSpin ? 'jarvis-spin-fast' : 'jarvis-spin-slow'}>
          {TICK_ANGLES.map((deg) => (
            <line
              key={deg}
              x1="40"
              y1="4"
              x2="40"
              y2={deg % 90 === 0 ? '10' : '7.5'}
              strokeWidth={deg % 90 === 0 ? '2' : '1.25'}
              strokeLinecap="round"
              transform={`rotate(${deg} 40 40)`}
              className={meta.accentStroke}
            />
          ))}
        </g>

        {/* Outer segmented Arc Reactor ring */}
        <circle
          cx="40"
          cy="40"
          r="31"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="24 10 12 10 30 12"
          className={`${meta.ringStroke} ${meta.fastSpin ? 'jarvis-spin-fast' : 'jarvis-spin-slow'}`}
        />

        {/* Counter-rotating precision inner ring */}
        <circle
          cx="40"
          cy="40"
          r="22.5"
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="10 7 6 7"
          className={`${meta.ringStroke} opacity-80 jarvis-spin-reverse`}
        />

        {/* Radar sweep arc during reasoning / executing */}
        {meta.active && (
          <path
            d="M40 12 A28 28 0 0 1 65 28"
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            className={`${meta.accentStroke} opacity-90 jarvis-spin-fast`}
          />
        )}

        {/* Glowing Arc Reactor core */}
        <circle
          cx="40"
          cy="40"
          r="15"
          fill={`url(#${gradId})`}
          className={meta.active ? 'jarvis-core-pulse-fast' : 'jarvis-core-pulse'}
        />
        <circle cx="40" cy="40" r="6" fill="#ffffff" opacity="0.92" />
      </svg>
    </div>
  );

  if (orbOnly) {
    return (
      <div
        data-testid="jarvis-core"
        data-jarvis-state={state}
        aria-label={`VIDYA AI ${meta.label}`}
        className="inline-flex items-center justify-center"
      >
        {orb}
      </div>
    );
  }

  return (
    <div
      data-testid="jarvis-core"
      data-jarvis-state={state}
      role="status"
      aria-live="polite"
      className="flex items-center gap-3.5"
    >
      {orb}

      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${meta.badgeClass}`}>
            {state}
          </span>
          <span className="text-sm font-bold text-slate-900 dark:text-slate-50">
            {meta.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          {!compact && <span>Engine: {activeModel || 'Instant + Groq/Gemini'}</span>}
          {voiceLabel && <span>Voice: {voiceLabel}</span>}

          {/* 12-bar audio-reactive waveform equalizer */}
          <span
            className="inline-flex items-end gap-[2.5px] h-6"
            aria-hidden="true"
            data-testid="jarvis-waveform"
          >
            {WAVE_DELAYS.map((delay, i) => (
              <span
                key={i}
                className={`w-[3px] rounded-full transition-opacity duration-200 ${meta.barClass} ${
                  meta.waveActive ? 'jarvis-wave-bar' : 'opacity-30'
                }`}
                style={{
                  height: meta.waveActive ? `${WAVE_HEIGHTS[i]}px` : '5px',
                  animationDelay: `${delay}s`,
                }}
              />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
