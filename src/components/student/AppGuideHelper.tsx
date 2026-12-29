import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  Compass,
  Hand,
  Headphones,
  Search,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppViewRoute } from '../layout/TopBar.tsx';
import type { WorkspaceNavigationOptions } from '../views/LandingPage.tsx';
import {
  APP_GUIDE_GREETING_DELAY_MS,
  APP_GUIDE_STEPS,
  APP_GUIDE_WELCOME_PROMPT,
  getNextGuideStepIndex,
  getPrevGuideStepIndex,
  hasSeenAppGuide,
  markAppGuideSeen,
  shouldShowGuideGreeting,
  shouldShowGuideLauncher,
  type AppGuideAccent,
  type AppGuideIconKey,
  type AppGuideNavigationAction,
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

const ACCENT_STYLES: Record<AppGuideAccent, { iconBox: string; activeTab: string; ctaBtn: string }> = {
  blue: {
    iconBox: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
    activeTab: 'bg-blue-600 text-white border-blue-600',
    ctaBtn: 'bg-blue-600 hover:bg-blue-700 text-white',
  },
  indigo: {
    iconBox: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
    activeTab: 'bg-indigo-600 text-white border-indigo-600',
    ctaBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white',
  },
  emerald: {
    iconBox: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
    activeTab: 'bg-emerald-600 text-white border-emerald-600',
    ctaBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  },
  amber: {
    iconBox: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    activeTab: 'bg-amber-600 text-white border-amber-600',
    ctaBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
  },
  teal: {
    iconBox: 'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
    activeTab: 'bg-teal-600 text-white border-teal-600',
    ctaBtn: 'bg-teal-600 hover:bg-teal-700 text-white',
  },
  rose: {
    iconBox: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
    activeTab: 'bg-rose-600 text-white border-rose-600',
    ctaBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
  },
  slate: {
    iconBox: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    activeTab: 'bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100',
    ctaBtn: 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900',
  },
};

function GuideIcon({ icon, className }: { icon: AppGuideIconKey; className: string }) {
  switch (icon) {
    case 'hand':
      return <Hand className={className} aria-hidden="true" />;
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'search':
      return <Search className={className} aria-hidden="true" />;
    case 'headphones':
      return <Headphones className={className} aria-hidden="true" />;
    case 'award':
      return <Award className={className} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'calendar':
      return <Calendar className={className} aria-hidden="true" />;
  }
}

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

  const lastTriggerRef = useRef(openTrigger);
  const tabRowRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLButtonElement | null>(null);

  const canShowLauncher = shouldShowGuideLauncher(currentView, isExamRunning);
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

  const openGuide = useCallback(
    (startIndex = 0) => {
      setStepIndex(startIndex);
      setIsOpen(true);
      setDismissedThisSession(true);
      onAnnounce('VidyaSetu App Guide khul gaya hai.', 'navigation');
    },
    [onAnnounce]
  );

  const closeGuide = useCallback(
    (markSeen: boolean) => {
      stopGuideAudioIfActive();
      setIsOpen(false);
      setDismissedThisSession(true);
      if (markSeen) {
        markAppGuideSeen();
        setAlreadySeen(true);
      }
      onAnnounce('VidyaSetu App Guide band hua.', 'navigation');
    },
    [onAnnounce, stopGuideAudioIfActive]
  );

  const dismissGreeting = useCallback(() => {
    setDismissedThisSession(true);
    markAppGuideSeen();
    setAlreadySeen(true);
    onAnnounce('Welcome guide band kar diya gaya. Neeche Guide button se kabhi bhi kholein.', 'navigation');
  }, [onAnnounce]);

  const handleStepChange = useCallback(
    (nextIdx: number) => {
      if (nextIdx === stepIndex) return;
      stopGuideAudioIfActive();
      setStepIndex(nextIdx);
    },
    [stepIndex, stopGuideAudioIfActive]
  );

  const handleFeatureAction = useCallback(
    (action: AppGuideNavigationAction) => {
      stopGuideAudioIfActive();
      markAppGuideSeen();
      setAlreadySeen(true);
      setDismissedThisSession(true);
      setIsOpen(false);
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

  // Dwell gently before greeting new visitors so arrival feels calm and unhurried.
  useEffect(() => {
    if (alreadySeen || dismissedThisSession || currentView !== 'landing' || isExamRunning) {
      return;
    }
    const timer = window.setTimeout(() => setDwellReady(true), APP_GUIDE_GREETING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [alreadySeen, dismissedThisSession, currentView, isExamRunning]);

  // Allow footer or other links to open the guide on demand.
  useEffect(() => {
    if (openTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = openTrigger;
      openGuide(0);
    }
  }, [openTrigger, openGuide]);

  // Close guide automatically if user enters an active exam or admin route.
  useEffect(() => {
    if (!canShowLauncher && isOpen) {
      stopGuideAudioIfActive();
      setIsOpen(false);
    }
  }, [canShowLauncher, isOpen, stopGuideAudioIfActive]);

  // Keyboard navigation inside the open guide dialog.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeGuide(true);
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
  }, [isOpen, stepIndex, closeGuide, handleStepChange]);

  // Keep the selected feature tab gently scrolled into view on narrow screens.
  useEffect(() => {
    if (!isOpen || !activeTabRef.current || !tabRowRef.current) return;
    activeTabRef.current.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [stepIndex, isOpen, reducedMotion]);

  if (!canShowLauncher) return null;

  const borderClass = highContrast
    ? 'border-2 border-slate-900 dark:border-slate-100'
    : 'border border-slate-200 dark:border-slate-700';

  const transitionClass = reducedMotion ? '' : 'transition-all duration-200 ease-out';

  return (
    <>
      {/* Persistent bottom-left Guide launcher (opposite FloatingAiAssistant on right) */}
      <aside
        aria-label="VidyaSetu App Guide helper"
        className="fixed z-40 left-3.5 sm:left-5 bottom-[84px] flex flex-col items-start gap-2.5 pointer-events-none"
      >
        {/* First-time visitor warm greeting bubble (non-blocking, 1-tap dismiss) */}
        {showGreeting && (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto w-[min(calc(100vw-88px),320px)] rounded-2xl bg-white dark:bg-slate-900 ${borderClass} shadow-xl p-3.5 ${transitionClass}`}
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
                onClick={() => openGuide(0)}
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

        {/* Compact launcher button */}
        <button
          type="button"
          onClick={() => openGuide(0)}
          aria-label="VidyaSetu App Guide kholein — app ke features aur khoobiyan jaanein"
          title="App Guide (Features jaanein)"
          className={`pointer-events-auto h-12 w-12 sm:w-auto sm:px-3.5 rounded-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 ${borderClass} shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 ${transitionClass}`}
        >
          <span className="w-7 h-7 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline text-xs font-bold whitespace-nowrap shrink-0">
            App Guide
          </span>
        </button>
      </aside>

      {/* Interactive Shopkeeper-Style Guide Sheet / Modal */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vidyasetu-guide-heading"
          onClick={() => closeGuide(true)}
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 ${borderClass} shadow-2xl overflow-hidden`}
          >
            {/* Header */}
            <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                    VidyaSetu Sahayak
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Kadam {stepIndex + 1} / {APP_GUIDE_STEPS.length} · {activeStep.eyebrow}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => closeGuide(true)}
                aria-label="App Guide band karein"
                className="min-h-10 min-w-10 rounded-xl inline-flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Quick Feature Selector Tabs */}
            <div
              ref={tabRowRef}
              role="tablist"
              aria-label="App features"
              className="px-4 sm:px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0"
            >
              {APP_GUIDE_STEPS.map((step, idx) => {
                const selected = idx === stepIndex;
                return (
                  <button
                    key={step.id}
                    ref={selected ? activeTabRef : undefined}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleStepChange(idx)}
                    className={`min-h-9 px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selected
                        ? ACCENT_STYLES[step.accent].activeTab
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {step.tabLabel}
                  </button>
                );
              })}
            </div>

            {/* Step Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-5 space-y-4">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${accent.iconBox}`}
                >
                  <GuideIcon icon={activeStep.icon} className="w-6 h-6" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h2
                    id="vidyasetu-guide-heading"
                    className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 leading-snug"
                  >
                    {activeStep.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Kiske liye best: {activeStep.bestFor}
                  </p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {activeStep.pitch}
              </p>

              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Is feature ki khaas baatein
                </p>
                <ul className="space-y-2">
                  {activeStep.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-100 leading-snug"
                    >
                      <span className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Opt-in voice explanation + Direct Try button */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {activeStep.action && (
                  <button
                    type="button"
                    onClick={() => handleFeatureAction(activeStep.action!)}
                    className={`min-h-11 px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${accent.ctaBtn}`}
                  >
                    <span>{activeStep.action.label}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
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
                    className="min-h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {isGuideSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Rok dein</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                        <span>Sun kar samjhein</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Stepper Footer */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                disabled={isFirstStep}
                onClick={() => handleStepChange(getPrevGuideStepIndex(stepIndex))}
                className="min-h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pichla</span>
              </button>

              <div className="flex items-center gap-1.5" aria-hidden="true">
                {APP_GUIDE_STEPS.map((step, idx) => (
                  <span
                    key={step.id}
                    className={`h-1.5 rounded-full ${transitionClass} ${
                      idx === stepIndex
                        ? 'w-5 bg-blue-600 dark:bg-blue-400'
                        : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>

              {isLastStep ? (
                <button
                  type="button"
                  onClick={() => closeGuide(true)}
                  className="min-h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Samajh Aa Gaya</span>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleStepChange(getNextGuideStepIndex(stepIndex))}
                  className="min-h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Agla</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
