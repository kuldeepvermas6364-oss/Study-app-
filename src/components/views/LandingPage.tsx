import {
  ArrowRight,
  BookOpen,
  Database,
  Headphones,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchPlatformHealth, type PlatformHealthResponse } from '../../services/apiClient.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { AppViewRoute } from '../layout/TopBar.tsx';

interface LandingPageProps {
  highContrast: boolean;
  onNavigate: (view: AppViewRoute) => void;
}

const HIERARCHY_LEVELS = [
  'Education Board (CBSE, UP, Bihar, MP, Custom)',
  'Class Level (Strictly Class 10 or Class 12)',
  'Stream & Category (Science, Arts / Humanities, Commerce, Music, Board-Specific)',
  'Subject & Chapter & Topic',
  'Unified Resources (Study Notes, PDFs, 5-Year PYQs, Audio Lessons, Practice & Mock Tests)',
];

export function LandingPage({ highContrast, onNavigate }: LandingPageProps) {
  const [health, setHealth] = useState<PlatformHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [heroImageError, setHeroImageError] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPlatformHealth()
      .then((data) => {
        if (active) {
          setHealth(data);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : 'Unable to reach backend health endpoint.');
        }
      })
      .finally(() => {
        if (active) setHealthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-16">
      {/* Hero Split */}
      <section aria-labelledby="hero-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
              Class 10 &amp; Class 12 Unified Accessible Education
            </p>
            <h1
              id="hero-heading"
              className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.12] text-balance"
            >
              One education ecosystem for visual and voice-first learning.
            </h1>
            <p className="text-base sm:text-lg leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
              VidyaSetu serves sighted students and blind or visually impaired learners on the same
              account system, board curriculum, study notes, and verified 5-year previous year question
              archive without duplicating content.
            </p>
          </div>

          {/* Two Student Mode Entry Points */}
          <div className="space-y-4">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Select your student learning mode
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Button variant="primary" onClick={() => onNavigate('normal')}>
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Enter Normal Learning Mode</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>
              <Button variant="audio" onClick={() => onNavigate('audio')}>
                <Headphones className="w-4 h-4" aria-hidden="true" />
                <span>Enter Audio Learning Mode</span>
              </Button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Built for WCAG 2.2 AA accessibility · Compatible with Android TalkBack, VoiceOver, NVDA, and JAWS.
            </p>
          </div>
        </div>

        {/* Hero Visual */}
        <div className="lg:col-span-5">
          {!heroImageError ? (
            <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
              <img
                src="/src/assets/images/hero_accessible_learning_1796877349544.jpg"
                alt="Study desk showing academic notebooks, tactile braille study cards, over-ear headphones, and a high-contrast laptop screen"
                referrerPolicy="no-referrer"
                onError={() => setHeroImageError(true)}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="h-full min-h-[280px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-8 flex flex-col justify-end gap-3">
              <Headphones className="w-8 h-8 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Normal &amp; Audio Learning Shell
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Shared curriculum foundation for Class 10 and Class 12 students.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Architectural Scope Strip (Factual Structure Only — No Fake Stats) */}
      <section aria-label="Platform foundation scope" className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-slate-200 dark:border-slate-800 py-6">
        <div className="space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Supported Classes</p>
          <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            Class 10 &amp; 12
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Student Learning Modes</p>
          <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            2 Unified Modes
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Configurable Boards</p>
          <p className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
            CBSE · UP · Bihar · MP
          </p>
        </div>
        <div className="space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Database &amp; Security Rules</p>
          <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            Cloud Firestore + RBAC
          </p>
        </div>
      </section>

      {/* Two Learning Modes */}
      <section aria-labelledby="modes-heading" className="space-y-6">
        <div className="space-y-2 max-w-3xl">
          <h2 id="modes-heading" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            Two learning modes, one shared academic core
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
            Students can switch seamlessly between visual reading and voice-first navigation while keeping
            the exact same progress, bookmarks, and assessments.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <SurfacePanel highContrast={highContrast} as="article" className="flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-mono text-blue-700 dark:text-blue-400">
                  Mode 01 · Visual + Optional Audio
                </span>
                <BookOpen className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Normal Learning Mode
              </h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Structured visual dashboard for board, class, stream, subject, chapter, and topic
                study. Designed for reading study notes, PDFs, 5-year PYQs, repeated question analysis,
                and mock tests with optional audio playback.
              </p>
              <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                <li>Board, Class 10/12, and Stream-aware subject navigation</li>
                <li>Separated Exact Repeat, Similar Wording, and Repeated Concept PYQs</li>
                <li>Light, Dark, Text Scaling, and High-Contrast Border support</li>
              </ul>
            </div>
            <div>
              <Button variant="primary" onClick={() => onNavigate('normal')}>
                <span>Open Normal Dashboard</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </SurfacePanel>

          <SurfacePanel highContrast={highContrast} as="article" className="flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-mono text-teal-700 dark:text-teal-400">
                  Mode 02 · Voice-First &amp; Screen-Reader Ready
                </span>
                <Headphones className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Audio Learning Mode
              </h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Built so blind and visually impaired students can navigate chapters, study notes, OCR-extracted
                PDFs, and PYQs independently through voice commands, keyboard shortcuts, and screen readers.
              </p>
              <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                <li>Voice navigation ON/OFF switch that never disables OS TalkBack or screen readers</li>
                <li>Commands for class, subject, chapter reading, question cycling, and speed control</li>
                <li>ARIA live announcements and 44px+ accessible touch controls</li>
              </ul>
            </div>
            <div>
              <Button variant="audio" onClick={() => onNavigate('audio')}>
                <span>Open Audio Dashboard</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </SurfacePanel>
        </div>
      </section>

      {/* Curriculum Hierarchy & Admin Separation */}
      <section aria-labelledby="architecture-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <SurfacePanel highContrast={highContrast} className="lg:col-span-7 space-y-5">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h2 id="architecture-heading" className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Configurable Content Hierarchy
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Subjects are never hardcoded to a fixed list. Administrators configure boards, streams,
            subjects, chapters, and topics dynamically through the protected Admin Portal.
          </p>
          <ol className="space-y-2.5 text-sm text-slate-800 dark:text-slate-200">
            {HIERARCHY_LEVELS.map((step, index) => (
              <li
                key={step}
                className="flex items-start gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
              >
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 pt-0.5 tabular-nums">
                  0{index + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="lg:col-span-5 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-slate-700 dark:text-slate-300" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Separate Admin Portal
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Management of boards, Class 10 &amp; 12 streams, PDFs, 5-year PYQs, practice tests,
              stored assets, role assignments, and student accounts lives in a separate role-protected
              Admin Portal with 19 dedicated management modules.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Backend authorization is enforced on <code className="font-mono">/api/admin/*</code> routes,
              not merely by hiding buttons.
            </p>
          </div>
          <div>
            <Button variant="secondary" onClick={() => onNavigate('admin')}>
              <span>Inspect Admin Portal Structure</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </SurfacePanel>
      </section>

      {/* Honest Service Readiness Matrix */}
      <section aria-labelledby="readiness-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 id="readiness-heading" className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Backend &amp; Integration Status
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Live status reported from <code className="font-mono text-xs">/api/health</code>. Core
              database, auth, and file storage layers are connected via Firebase; optional cloud AI/OCR
              integrations remain cleanly staged for Milestone 05.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
            <Database className="w-4 h-4" aria-hidden="true" />
            <span>Android-Ready REST Contracts</span>
          </div>
        </div>

        <SurfacePanel highContrast={highContrast}>
          {healthLoading && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Checking backend health endpoint...
            </p>
          )}
          {healthError && (
            <p className="text-sm text-red-700 dark:text-red-400" role="alert">
              Backend status unavailable: {healthError}
            </p>
          )}
          {health && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4 font-medium">Service Layer</th>
                    <th className="py-3 pr-4 font-medium">Status</th>
                    <th className="py-3 pr-4 font-medium">Target</th>
                    <th className="py-3 font-medium">Architecture Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {health.services.map((svc) => (
                    <tr
                      key={svc.key}
                      className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {svc.name}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {svc.connected ? 'Connected' : 'Interface Defined (Not Connected)'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {svc.targetMilestone}
                      </td>
                      <td className="py-3 text-slate-600 dark:text-slate-300">
                        {svc.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfacePanel>
      </section>
    </div>
  );
}
