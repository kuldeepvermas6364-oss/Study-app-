import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  Camera,
  Check,
  Compass,
  FileText,
  Hand,
  Menu,
  Search,
  Sparkles,
  Square,
  TrendingUp,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AppViewRoute } from '../layout/TopBar.tsx';
import type { WorkspaceNavigationOptions } from '../views/LandingPage.tsx';
import {
  APP_GUIDE_GREETING_DELAY_MS,
  APP_GUIDE_STEPS,
  APP_GUIDE_WELCOME_PROMPT,
  computeCoachmarkLayout,
  getNextGuideStepIndex,
  getPrevGuideStepIndex,
  hasSeenAppGuide,
  markAppGuideSeen,
  shouldShowGuideGreeting,
  shouldShowGuideLauncher,
  type AppGuideAccent,
  type AppGuideIconKey,
  type AppGuideNavigationAction,
  type SpotlightRect,
} from '../../shared/domain/appGuide.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import type { AudioSourceType, StudentSectionId } from '../../shared/types/accessibility.ts';

interface AppGuideHelperProps {
  currentView: AppViewRoute;
  isExamRunning: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  ttsEnabled: boolean;
  audioState?: CoordinatedAudioState;
  /** Controlled open signal incremented by external links (e.g. footer "App Guide"). */
  openTrigger?: number;
  onNavigate: (view: AppViewRoute) => void;
  onOpenStudentWorkspace: (
    mode: 'normal' | 'audio',
    section: StudentSectionId,
    options?: WorkspaceNavigationOptions
  ) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onStartAudio: (
    id: string,
    title: string,
    text?: string,
    audioUrl?: string,
    sourceType?: AudioSourceType
  ) => void;
  onStopAudio: () => void;
}

const ACCENT_STYLES: Record<AppGuideAccent, { iconBox: string; ctaBtn: string; ring: string }> = {
  blue: {
    iconBox: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
    ctaBtn: 'bg-blue-600 hover:bg-blue-700 text-white',
    ring: '#38bdf8',
  },
  indigo: {
    iconBox: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
    ctaBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    ring: '#818cf8',
  },
  emerald: {
    iconBox: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
    ctaBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    ring: '#34d399',
  },
  amber: {
    iconBox: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    ctaBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
    ring: '#fbbf24',
  },
  teal: {
    iconBox: 'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
    ctaBtn: 'bg-teal-600 hover:bg-teal-700 text-white',
    ring: '#2dd4bf',
  },
  rose: {
    iconBox: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
    ctaBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
    ring: '#fb7185',
  },
  slate: {
    iconBox: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    ctaBtn: 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900',
    ring: '#94a3b8',
  },
};

function GuideIcon({ icon, className }: { icon: AppGuideIconKey; className: string }) {
  switch (icon) {
    case 'search':
      return <Search className={className} aria-hidden="true" />;
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'file':
      return <FileText className={className} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'camera':
      return <Camera className={className} aria-hidden="true" />;
    case 'award':
      return <Award className={className} aria-hidden="true" />;
    case 'chart':
      return <TrendingUp className={className} aria-hidden="true" />;
    case 'menu':
      return <Menu className={className} aria-hidden="true" />;
    case 'user':
      return <User className={className} aria-hidden="true" />;
    case 'bot':
      return <Bot className={className} aria-hidden="true" />;
  }
}

const SPOTLIGHT_PAD = 6;

export function AppGuideHelper({
  currentView,
  isExamRunning,
  highContrast,
  reducedMotion,
  ttsEnabled,
  audioState,
  openTrigger = 0,
  onNavigate,
  onOpenStudentWorkspace,
  onAnnounce,
  onStartAudio,
  onStopAudio,
}: AppGuideHelperProps) {
  const [alreadySeen, setAlreadySeen] = useState<boolean>(() => hasSeenAppGuide());
  const [dismissedThisSession, setDismissedThisSession] = useState(false);
  const [dwellReady, setDwellReady] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));
  const [cardHeight, setCardHeight] = useState(268);

  const lastTriggerRef = useRef(openTrigger);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const scrollCompletedRef = useRef<string | null>(null);

  const canShowOnScreen = shouldShowGuideLauncher(currentView, isExamRunning, false);
  const canShowLauncher = shouldShowGuideLauncher(currentView, isExamRunning, alreadySeen);
  const showGreeting =
    dwellReady &&
    shouldShowGuideGreeting({
      currentView,
      isExamRunning,
      alreadySeen,
      dismissedThisSession,
      guideOpen: isOpen,
    });

  const activeStep = APP_GUIDE_STEPS[stepIndex] ?? APP_GUIDE_STEPS[0];
  const accent = ACCENT_STYLES[activeStep.accent];
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === APP_GUIDE_STEPS.length - 1;
  const guideTrackId = `vidyasetu-guide-${activeStep.id}`;
  const isGuideSpeaking =
    audioState?.activeTrackId === guideTrackId && audioState?.status === 'playing';

  const stopGuideAudioIfActive = useCallback(() => {
    if (audioState?.activeTrackId?.startsWith('vidyasetu-guide-')) {
      onStopAudio();
    }
  }, [audioState?.activeTrackId, onStopAudio]);

  const measureTarget = useCallback((targetId: string, scrollIfNeeded: boolean) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    const el = document.querySelector<HTMLElement>(`[data-guide-target="${targetId}"]`);
    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    const isFixedBottom = rect.top > window.innerHeight - 130 && el.closest('nav, aside');

    if (scrollIfNeeded && !isFixedBottom && scrollCompletedRef.current !== targetId) {
      scrollCompletedRef.current = targetId;
      el.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }

    const updated = el.getBoundingClientRect();
    if (updated.width <= 0 || updated.height <= 0) {
      setTargetRect(null);
      return;
    }

    const top = Math.max(4, updated.top - SPOTLIGHT_PAD);
    const left = Math.max(4, updated.left - SPOTLIGHT_PAD);
    const right = Math.min(window.innerWidth - 4, updated.right + SPOTLIGHT_PAD);
    const bottom = Math.min(window.innerHeight - 4, updated.bottom + SPOTLIGHT_PAD);

    setTargetRect({
      top,
      left,
      width: Math.max(12, right - left),
      height: Math.max(12, bottom - top),
    });
  }, [reducedMotion]);

  const startTour = useCallback(
    (startIndex = 0) => {
      scrollCompletedRef.current = null;
      setStepIndex(startIndex);
      setIsOpen(true);
      setDismissedThisSession(true);
      const step = APP_GUIDE_STEPS[startIndex];
      if (step && step.route === 'landing' && currentView !== 'landing') {
        onNavigate('landing');
      }
      onAnnounce('Live screen tour shuru ho gaya hai.', 'navigation');
    },
    [currentView, onAnnounce, onNavigate]
  );

  const closeTour = useCallback(
    (markSeen: boolean) => {
      stopGuideAudioIfActive();
      setIsOpen(false);
      setTargetRect(null);
      scrollCompletedRef.current = null;
      setDismissedThisSession(true);
      if (markSeen) {
        markAppGuideSeen();
        setAlreadySeen(true);
      }
      onAnnounce('Live tour band hua.', 'navigation');
    },
    [onAnnounce, stopGuideAudioIfActive]
  );

  const dismissGreeting = useCallback(() => {
    setDismissedThisSession(true);
    markAppGuideSeen();
    setAlreadySeen(true);
    onAnnounce('App guide band ho gaya.', 'navigation');
  }, [onAnnounce]);

  const handleStepChange = useCallback(
    (nextIdx: number) => {
      if (nextIdx === stepIndex) return;
      stopGuideAudioIfActive();
      scrollCompletedRef.current = null;
      const nextStep = APP_GUIDE_STEPS[nextIdx];
      if (nextStep && nextStep.route === 'landing' && currentView !== 'landing') {
        onNavigate('landing');
      }
      setStepIndex(nextIdx);
      if (nextStep) {
        onAnnounce(`Kadam ${nextIdx + 1}: ${nextStep.title}`, 'navigation');
      }
    },
    [currentView, onAnnounce, onNavigate, stepIndex, stopGuideAudioIfActive]
  );

  const handleFeatureAction = useCallback(
    (action: AppGuideNavigationAction) => {
      stopGuideAudioIfActive();
      markAppGuideSeen();
      setAlreadySeen(true);
      setDismissedThisSession(true);
      setIsOpen(false);
      setTargetRect(null);
      if (action.kind === 'view') {
        onNavigate(action.view);
      } else {
        onOpenStudentWorkspace(action.mode, action.section, {
          practiceTab: action.practiceTab,
          profileTab: action.profileTab,
        });
      }
      onAnnounce(`${action.label} khol rahe hain.`, 'navigation');
    },
    [onAnnounce, onNavigate, onOpenStudentWorkspace, stopGuideAudioIfActive]
  );

  // Dwell gently before greeting first-time visitors on landing.
  useEffect(() => {
    if (alreadySeen || dismissedThisSession || currentView !== 'landing' || isExamRunning) {
      return;
    }
    const timer = window.setTimeout(() => setDwellReady(true), APP_GUIDE_GREETING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [alreadySeen, dismissedThisSession, currentView, isExamRunning]);

  // Allow footer or other links to start the live tour on demand.
  useEffect(() => {
    if (openTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = openTrigger;
      startTour(0);
    }
  }, [openTrigger, startTour]);

  // Auto-close tour if user enters an exam or admin view.
  useEffect(() => {
    if (!canShowOnScreen && isOpen) {
      stopGuideAudioIfActive();
      setIsOpen(false);
    }
  }, [canShowOnScreen, isOpen, stopGuideAudioIfActive]);

  // Navigate if needed and continuously keep the spotlight glued to the real DOM target.
  useEffect(() => {
    if (!isOpen) return;

    if (activeStep.route === 'landing' && currentView !== 'landing') {
      onNavigate('landing');
    }

    let rafId = 0;
    const sync = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => measureTarget(activeStep.targetId, false));
    };

    // First pass scrolls target into view; follow-up timers catch smooth scroll & route mount.
    measureTarget(activeStep.targetId, true);
    const t1 = window.setTimeout(() => measureTarget(activeStep.targetId, true), 180);
    const t2 = window.setTimeout(() => measureTarget(activeStep.targetId, false), 420);
    const t3 = window.setTimeout(() => measureTarget(activeStep.targetId, false), 720);

    window.addEventListener('scroll', sync, true);
    window.addEventListener('resize', sync);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('scroll', sync, true);
      window.removeEventListener('resize', sync);
    };
  }, [isOpen, activeStep, currentView, measureTarget, onNavigate]);

  // Track rendered coachmark card height for accurate auto-flip positioning.
  useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const h = Math.round(cardRef.current.getBoundingClientRect().height);
    if (h > 0 && Math.abs(h - cardHeight) > 4) {
      setCardHeight(h);
    }
  }, [isOpen, stepIndex, cardHeight, targetRect]);

  // Keyboard shortcuts during live tour.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeTour(true);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleStepChange(getNextGuideStepIndex(stepIndex));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleStepChange(getPrevGuideStepIndex(stepIndex));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stepIndex, closeTour, handleStepChange]);

  if (!canShowOnScreen || (!canShowLauncher && !isOpen)) return null;

  const borderClass = highContrast
    ? 'border-2 border-slate-900 dark:border-slate-100'
    : 'border border-slate-200 dark:border-slate-700';

  const transitionClass = reducedMotion ? '' : 'transition-all duration-200 ease-out';

  const layout = computeCoachmarkLayout(
    targetRect,
    viewport.width,
    viewport.height,
    cardHeight,
    targetRect && targetRect.top > viewport.height - 130 ? 12 : 76
  );

  return (
    <>
      {/* First-time bottom-left Guide launcher (removed permanently once seen/dismissed) */}
      {!isOpen && canShowLauncher && (
        <aside
          aria-label="VidyaSetu Live Screen Tour helper"
          className="fixed z-40 left-3.5 sm:left-5 bottom-[84px] flex flex-col items-start gap-2.5 pointer-events-none"
        >
          {showGreeting && (
            <div
              role="status"
              aria-live="polite"
              className={`pointer-events-auto w-[min(calc(100vw-88px),300px)] rounded-2xl bg-white dark:bg-slate-900 ${borderClass} shadow-xl p-3.5 ${transitionClass}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Hand className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 leading-snug">
                    {APP_GUIDE_WELCOME_PROMPT.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissGreeting}
                  aria-label="Greeting band karein"
                  className="min-w-8 min-h-8 -mt-1 -mr-1 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {APP_GUIDE_WELCOME_PROMPT.message}
              </p>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startTour(0)}
                  className="min-h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {APP_GUIDE_WELCOME_PROMPT.primaryCta}
                </button>
                <button
                  type="button"
                  onClick={dismissGreeting}
                  className="min-h-9 px-2.5 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {APP_GUIDE_WELCOME_PROMPT.dismissCta}
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => startTour(0)}
            aria-label="Live screen tour shuru karein — har button aur feature par chalkar samjhein"
            title="Live Tour (Screen Guide)"
            className={`pointer-events-auto h-12 w-12 sm:w-auto sm:px-3.5 rounded-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 ${borderClass} shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 ${transitionClass}`}
          >
            <span className="w-7 h-7 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="hidden sm:inline text-xs font-bold whitespace-nowrap shrink-0">
              Live Tour
            </span>
          </button>
        </aside>
      )}

      {/* LIVE ON-SCREEN SPOTLIGHT + ANCHORED COACHMARK WALKTHROUGH */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vidyasetu-tour-heading"
        >
          {/* Dimmed backdrop with rounded cutout punched right around the real screen element */}
          <svg
            aria-hidden="true"
            onClick={() => closeTour(true)}
            className="fixed inset-0 w-full h-full cursor-pointer"
          >
            <defs>
              <mask id="vidyasetu-spotlight-mask">
                <rect x="0" y="0" width="100%" height="100%" fill="white" />
                {targetRect && (
                  <rect
                    x={targetRect.left}
                    y={targetRect.top}
                    width={targetRect.width}
                    height={targetRect.height}
                    rx={18}
                    ry={18}
                    fill="black"
                  />
                )}
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width="100%"
              height="100%"
              fill="rgba(15, 23, 42, 0.62)"
              mask="url(#vidyasetu-spotlight-mask)"
            />
            {targetRect && (
              <rect
                x={targetRect.left}
                y={targetRect.top}
                width={targetRect.width}
                height={targetRect.height}
                rx={18}
                ry={18}
                fill="none"
                stroke={accent.ring}
                strokeWidth="3.5"
                className="pointer-events-none"
              />
            )}
          </svg>

          {/* Anchored coachmark explanation card pointing directly to the spotlighted element */}
          <div
            ref={cardRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              top: `${layout.top}px`,
              left: `${layout.left}px`,
              width: `${layout.width}px`,
            }}
            className={`fixed rounded-2xl bg-white dark:bg-slate-900 ${borderClass} shadow-2xl p-4 space-y-3 ${transitionClass}`}
          >
            {/* Pointer arrow pointing straight toward the real highlighted element */}
            {layout.placement === 'below' && (
              <span
                aria-hidden="true"
                style={{ left: `${layout.arrowLeft - 7}px` }}
                className="absolute -top-2 w-3.5 h-3.5 rotate-45 bg-white dark:bg-slate-900 border-t border-l border-slate-200 dark:border-slate-700"
              />
            )}
            {layout.placement === 'above' && (
              <span
                aria-hidden="true"
                style={{ left: `${layout.arrowLeft - 7}px` }}
                className="absolute -bottom-2 w-3.5 h-3.5 rotate-45 bg-white dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-700"
              />
            )}

            {/* Top row: counter + close */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${accent.iconBox}`}
                >
                  <GuideIcon icon={activeStep.icon} className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {stepIndex + 1} / {APP_GUIDE_STEPS.length} · {activeStep.eyebrow}
                  </p>
                  <h2
                    id="vidyasetu-tour-heading"
                    className="font-display text-base font-bold text-slate-900 dark:text-slate-50 leading-snug"
                  >
                    {activeStep.title}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => closeTour(true)}
                aria-label="Tour band karein"
                className="min-w-8 min-h-8 -mt-1 -mr-1 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* What it does */}
            <p className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
              {activeStep.whatItDoes}
            </p>

            {/* How to use it */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 px-3 py-2.5 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Kaise use karein
              </p>
              <ol className="space-y-1">
                {activeStep.howToUse.map((line, idx) => (
                  <li
                    key={line}
                    className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-100 leading-snug"
                  >
                    <span className="font-bold text-blue-700 dark:text-blue-400 tabular-nums shrink-0">
                      {idx + 1}.
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Optional voice & direct open action */}
            {(activeStep.action || ttsEnabled) && (
              <div className="flex flex-wrap items-center gap-2">
                {activeStep.action && (
                  <button
                    type="button"
                    onClick={() => handleFeatureAction(activeStep.action!)}
                    className={`min-h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${accent.ctaBtn}`}
                  >
                    <span>{activeStep.action.label}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}

                {ttsEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isGuideSpeaking) {
                        onStopAudio();
                      } else {
                        onStartAudio(
                          guideTrackId,
                          activeStep.title,
                          activeStep.spokenText,
                          undefined,
                          'explanation'
                        );
                      }
                    }}
                    className="min-h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {isGuideSpeaking ? (
                      <>
                        <Square className="w-3 h-3" aria-hidden="true" />
                        <span>Rokein</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Sunein</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Stepper navigation */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => closeTour(true)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                Skip
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isFirstStep}
                  onClick={() => handleStepChange(getPrevGuideStepIndex(stepIndex))}
                  className="min-h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pichla</span>
                </button>

                {isLastStep ? (
                  <button
                    type="button"
                    onClick={() => closeTour(true)}
                    className="min-h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Samajh Aa Gaya</span>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStepChange(getNextGuideStepIndex(stepIndex))}
                    className="min-h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Agla</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
