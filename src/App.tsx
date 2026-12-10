import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveAnnouncer } from './components/design-system/LiveAnnouncer.tsx';
import { ThemeAndTextControls } from './components/design-system/ThemeAndTextControls.tsx';
import { SkipLink } from './components/layout/SkipLink.tsx';
import { TopBar, type AppViewRoute } from './components/layout/TopBar.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/pwa/PWAInstallAndOffline.tsx';
import { AdminPanel } from './components/views/AdminPanel.tsx';
import { AudioLearningDashboard } from './components/views/AudioLearningDashboard.tsx';
import { LandingPage } from './components/views/LandingPage.tsx';
import { NormalLearningDashboard } from './components/views/NormalLearningDashboard.tsx';
import { useAuth } from './context/AuthContext.tsx';
import { coordinatedSpeechBridge } from './services/audioPlaybackController.ts';
import {
  createDefaultAccessibilityPreferences,
  setTextScale,
  setThemeMode,
} from './shared/domain/accessibility.ts';
import {
  createInitialAudioState,
  handleTrackEnded,
  pauseAudio,
  repeatCurrentAudio,
  resumeAudio,
  shouldAllowLiveAnnouncement,
  startAudioTrack,
  stepNextAudio,
  stepPreviousAudio,
  stopAudio,
  stopVoiceCommandListening,
  transitionToVoiceCommandListening,
  type AudioTrackDescriptor,
  type CoordinatedAudioState,
} from './shared/domain/audioManager.ts';
import type {
  AccessibilityPreferences,
  StudentSectionId,
  TextScaleOption,
  ThemeMode,
} from './shared/types/accessibility.ts';
import type { ClassLevel } from './shared/types/academic.ts';

const UI_PREFS_STORAGE_KEY = 'vidyasetu_ui_accessibility_prefs_v2';

const BUILT_IN_ORIENTATION_TRACKS: AudioTrackDescriptor[] = [
  {
    id: 'reading-guide-page-1',
    title: 'Accessibility Reading Guide — Page 1',
    subjectLabel: 'Platform Orientation',
    chapterLabel: 'Chapter 1: Reading & Formulas',
    topicLabel: 'Structured Headings & Linear Math',
    textContent:
      'Structured Headings, Readable Prose, and Formula Blocks. Study documents open silently so screen readers are never interrupted. Audio playback begins only when requested.',
    estimatedDurationSeconds: 45,
  },
  {
    id: 'reading-guide-page-2',
    title: 'Accessibility Reading Guide — Page 2',
    subjectLabel: 'Platform Orientation',
    chapterLabel: 'Chapter 1: Reading & Formulas',
    topicLabel: 'Pagination, Bookmarks & Distraction-Free Audio',
    textContent:
      'Page Navigation, Bookmarks, and Resume Position. Starting a new audio track stops any prior track first. Audio stops cleanly at the end unless Auto-Next Lesson is enabled.',
    estimatedDurationSeconds: 40,
  },
];

function getInitialViewFromLocation(): AppViewRoute {
  const path = window.location.pathname.toLowerCase();
  if (path === '/normal') return 'normal';
  if (path === '/audio') return 'audio';
  if (path === '/admin') return 'admin';
  return 'landing';
}

function loadStoredUiPrefs(): AccessibilityPreferences {
  const defaults = createDefaultAccessibilityPreferences();
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AccessibilityPreferences>;
    return {
      ...defaults,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      textScale:
        parsed.textScale === 'large' || parsed.textScale === 'xlarge'
          ? parsed.textScale
          : 'standard',
      highContrastBorders: Boolean(parsed.highContrastBorders),
      reducedMotion: parsed.reducedMotion === 'reduce' ? 'reduce' : 'system',
      voiceNavigationEnabled:
        typeof parsed.voiceNavigationEnabled === 'boolean'
          ? parsed.voiceNavigationEnabled
          : defaults.voiceNavigationEnabled,
      ttsEnabled:
        typeof parsed.ttsEnabled === 'boolean' ? parsed.ttsEnabled : defaults.ttsEnabled,
      readingSpeed:
        typeof parsed.readingSpeed === 'number' ? parsed.readingSpeed : defaults.readingSpeed,
      speechLanguage: parsed.speechLanguage === 'hi-IN' ? 'hi-IN' : 'en-IN',
      preferredVoiceLabel:
        typeof parsed.preferredVoiceLabel === 'string'
          ? parsed.preferredVoiceLabel
          : defaults.preferredVoiceLabel,
      autoNextLesson: Boolean(parsed.autoNextLesson),
      audioInterruptionPolicy:
        parsed.audioInterruptionPolicy === 'pause_for_voice_command'
          ? 'pause_for_voice_command'
          : 'never_interrupt_lesson',
      suppressNonCriticalAnnouncementsDuringAudio:
        typeof parsed.suppressNonCriticalAnnouncementsDuringAudio === 'boolean'
          ? parsed.suppressNonCriticalAnnouncementsDuringAudio
          : true,
      osScreenReaderCompatibilityActive: true,
    };
  } catch {
    return defaults;
  }
}

export default function App() {
  const { studentProfile } = useAuth();
  const [currentView, setCurrentView] = useState<AppViewRoute>(getInitialViewFromLocation);
  const [prefs, setPrefs] = useState<AccessibilityPreferences>(loadStoredUiPrefs);
  const [announcement, setAnnouncement] = useState<string>('');
  const lastAnnouncementRef = useRef<string>('');

  const [selectedClass, setSelectedClass] = useState<ClassLevel>(12);
  const [selectedBoardId, setSelectedBoardId] = useState<string>('board-cbse');
  const [selectedStreamId, setSelectedStreamId] = useState<string>('board-cbse-12-science');
  const [activeStudentSection, setActiveStudentSection] = useState<StudentSectionId>('home');

  useEffect(() => {
    if (studentProfile) {
      setSelectedClass(studentProfile.classLevel);
      if (studentProfile.boardId) setSelectedBoardId(studentProfile.boardId);
      if (studentProfile.streamId) setSelectedStreamId(studentProfile.streamId);
    }
  }, [studentProfile]);

  const [audioState, setAudioState] = useState<CoordinatedAudioState>(() =>
    createInitialAudioState({
      queue: BUILT_IN_ORIENTATION_TRACKS,
      playbackRate: loadStoredUiPrefs().readingSpeed,
      autoNextLesson: loadStoredUiPrefs().autoNextLesson,
      interruptionPolicy: loadStoredUiPrefs().audioInterruptionPolicy,
      suppressNonCriticalAnnouncements:
        loadStoredUiPrefs().suppressNonCriticalAnnouncementsDuringAudio,
    })
  );

  useEffect(() => {
    setAudioState((prev) => ({
      ...prev,
      playbackRate: prefs.readingSpeed,
      autoNextLesson: prefs.autoNextLesson,
      interruptionPolicy: prefs.audioInterruptionPolicy,
      suppressNonCriticalAnnouncements: prefs.suppressNonCriticalAnnouncementsDuringAudio,
      voiceListeningState: prefs.voiceNavigationEnabled
        ? prev.voiceListeningState === 'off'
          ? 'standby'
          : prev.voiceListeningState
        : 'off',
    }));
  }, [
    prefs.readingSpeed,
    prefs.autoNextLesson,
    prefs.audioInterruptionPolicy,
    prefs.suppressNonCriticalAnnouncementsDuringAudio,
    prefs.voiceNavigationEnabled,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-text-scale', prefs.textScale);
    root.setAttribute('data-reduced-motion', prefs.reducedMotion);

    try {
      window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  useEffect(() => {
    const onPopState = () => setCurrentView(getInitialViewFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const announce = useCallback(
    (message: string, priority: 'critical' | 'playback' | 'navigation' = 'navigation') => {
      if (!message.trim()) return;
      if (!shouldAllowLiveAnnouncement(audioState, priority)) return;
      if (lastAnnouncementRef.current === message) return;
      lastAnnouncementRef.current = message;
      setAnnouncement(message);
    },
    [audioState]
  );

  useEffect(() => {
    if (audioState.status !== 'playing') return;
    const timer = window.setInterval(() => {
      setAudioState((prev) => {
        if (prev.status !== 'playing') return prev;
        const active = prev.queue[prev.activeIndex];
        if (!active) return prev;
        const nextPos = prev.positionSeconds + 1;
        if (nextPos >= active.estimatedDurationSeconds) {
          coordinatedSpeechBridge.stopAll();
          return handleTrackEnded(prev);
        }
        return { ...prev, positionSeconds: nextPos };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [audioState.status]);

  const handleReplaceQueue = useCallback((tracks: AudioTrackDescriptor[]) => {
    if (tracks.length === 0) return;
    setAudioState((prev) => {
      if (prev.status === 'playing') return prev;
      return {
        ...prev,
        queue: tracks,
        activeIndex: 0,
        activeTrackId: tracks[0].id,
        positionSeconds: 0,
      };
    });
  }, []);

  const handleStartTrack = useCallback(
    (trackId: string, title?: string, customText?: string, customAudioUrl?: string) => {
      if (!prefs.ttsEnabled && !customAudioUrl) {
        announce('Text-to-Speech is turned off in Settings.', 'playback');
        return;
      }
      setAudioState((prev) => {
        let targetQueue = prev.queue;
        if (!targetQueue.some((t) => t.id === trackId)) {
          const fallbackTrack: AudioTrackDescriptor = {
            id: trackId,
            title: title ?? 'Study Audio Item',
            subjectLabel: 'Curriculum',
            chapterLabel: 'Active Section',
            topicLabel: 'Audio Playback',
            textContent: customText ?? title ?? '',
            audioUrl: customAudioUrl,
            estimatedDurationSeconds: 60,
          };
          targetQueue = [fallbackTrack, ...targetQueue];
        }
        const next = startAudioTrack({ ...prev, queue: targetQueue }, trackId);
        const track = next.queue[next.activeIndex];
        const spokenText = customText ?? track?.textContent ?? '';
        const audioUrl = customAudioUrl ?? track?.audioUrl;
        if (spokenText || audioUrl) {
          coordinatedSpeechBridge.speak({
            text: spokenText,
            lang: prefs.speechLanguage,
            rate: prefs.readingSpeed,
            audioUrl,
            voiceName:
              prefs.preferredVoiceLabel !== 'System Default (Academic)'
                ? prefs.preferredVoiceLabel
                : undefined,
            onEnd: () => {
              setAudioState((curr) => handleTrackEnded(curr));
            },
          });
        }
        return next;
      });
      announce('Started audio playback.', 'playback');
    },
    [prefs.ttsEnabled, prefs.speechLanguage, prefs.readingSpeed, prefs.preferredVoiceLabel, announce]
  );

  const handlePauseAudio = useCallback(() => {
    coordinatedSpeechBridge.pause();
    setAudioState((prev) => pauseAudio(prev));
    announce('Audio playback paused.', 'playback');
  }, [announce]);

  const handleResumeAudio = useCallback(() => {
    coordinatedSpeechBridge.resume();
    setAudioState((prev) => resumeAudio(prev));
    announce('Resumed audio playback.', 'playback');
  }, [announce]);

  const handleStopAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => stopAudio(prev));
    announce('Audio playback stopped.', 'playback');
  }, [announce]);

  const handleRepeatAudio = useCallback(() => {
    setAudioState((prev) => {
      const next = repeatCurrentAudio(prev);
      const track = next.queue[next.activeIndex];
      if (track && (prefs.ttsEnabled || track.audioUrl)) {
        coordinatedSpeechBridge.speak({
          text: track.textContent,
          lang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          audioUrl: track.audioUrl,
          onEnd: () => setAudioState((curr) => handleTrackEnded(curr)),
        });
      }
      return next;
    });
    announce('Repeating current lesson item.', 'playback');
  }, [prefs.ttsEnabled, prefs.speechLanguage, prefs.readingSpeed, announce]);

  const handleNextAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => {
      const next = stepNextAudio(prev);
      const track = next.queue[next.activeIndex];
      if (next.status === 'playing' && track && (prefs.ttsEnabled || track.audioUrl)) {
        coordinatedSpeechBridge.speak({
          text: track.textContent,
          lang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          audioUrl: track.audioUrl,
          onEnd: () => setAudioState((curr) => handleTrackEnded(curr)),
        });
      }
      return next;
    });
    announce('Moved to next audio item.', 'playback');
  }, [prefs.ttsEnabled, prefs.speechLanguage, prefs.readingSpeed, announce]);

  const handlePreviousAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => {
      const next = stepPreviousAudio(prev);
      const track = next.queue[next.activeIndex];
      if (next.status === 'playing' && track && (prefs.ttsEnabled || track.audioUrl)) {
        coordinatedSpeechBridge.speak({
          text: track.textContent,
          lang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          audioUrl: track.audioUrl,
          onEnd: () => setAudioState((curr) => handleTrackEnded(curr)),
        });
      }
      return next;
    });
    announce('Moved to previous audio item.', 'playback');
  }, [prefs.ttsEnabled, prefs.speechLanguage, prefs.readingSpeed, announce]);

  const handleStartVoiceCommandListening = useCallback(() => {
    coordinatedSpeechBridge.pause();
    setAudioState((prev) => transitionToVoiceCommandListening(prev, prefs.voiceNavigationEnabled));
  }, [prefs.voiceNavigationEnabled]);

  const handleStopVoiceCommandListening = useCallback(() => {
    setAudioState((prev) => stopVoiceCommandListening(prev, prefs.voiceNavigationEnabled));
  }, [prefs.voiceNavigationEnabled]);

  const handleNavigate = (view: AppViewRoute) => {
    setCurrentView(view);
    const nextPath = view === 'landing' ? '/' : `/${view}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    const labelMap: Record<AppViewRoute, string> = {
      landing: 'Overview landing page',
      normal: 'Normal Learning Mode dashboard',
      audio: 'Audio Learning Mode dashboard',
      admin: 'Admin Portal workspace',
    };
    announce(`Navigated to ${labelMap[view]}.`, 'navigation');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleThemeChange = (nextTheme: ThemeMode) => {
    setPrefs((prev) => setThemeMode(prev, nextTheme));
    announce(`Display theme switched to ${nextTheme} mode.`, 'navigation');
  };

  const handleTextScaleChange = (nextScale: TextScaleOption) => {
    setPrefs((prev) => setTextScale(prev, nextScale));
    announce(`Text size set to ${nextScale}.`, 'navigation');
  };

  const handleToggleHighContrast = () => {
    setPrefs((prev) => {
      const next = !prev.highContrastBorders;
      announce(`High-contrast borders turned ${next ? 'on' : 'off'}.`, 'navigation');
      return { ...prev, highContrastBorders: next };
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <SkipLink />
      <LiveAnnouncer politeMessage={announcement} />

      <TopBar currentView={currentView} onNavigate={handleNavigate} />

      <ThemeAndTextControls
        theme={prefs.theme}
        textScale={prefs.textScale}
        highContrastBorders={prefs.highContrastBorders}
        onThemeChange={handleThemeChange}
        onTextScaleChange={handleTextScaleChange}
        onToggleHighContrast={handleToggleHighContrast}
      />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {currentView === 'landing' && (
          <LandingPage
            highContrast={prefs.highContrastBorders}
            onNavigate={handleNavigate}
          />
        )}
        {currentView === 'normal' && (
          <NormalLearningDashboard
            prefs={prefs}
            highContrast={prefs.highContrastBorders}
            selectedClass={selectedClass}
            selectedBoardId={selectedBoardId}
            selectedStreamId={selectedStreamId}
            activeSection={activeStudentSection}
            audioState={audioState}
            onSelectClass={setSelectedClass}
            onSelectBoard={setSelectedBoardId}
            onSelectStream={setSelectedStreamId}
            onSelectSection={setActiveStudentSection}
            onUpdatePrefs={setPrefs}
            onStartAudio={handleStartTrack}
            onPauseAudio={handlePauseAudio}
            onStopAudio={handleStopAudio}
            onAnnounce={announce}
            onNavigate={handleNavigate}
          />
        )}
        {currentView === 'audio' && (
          <AudioLearningDashboard
            prefs={prefs}
            highContrast={prefs.highContrastBorders}
            selectedClass={selectedClass}
            selectedBoardId={selectedBoardId}
            selectedStreamId={selectedStreamId}
            activeSection={activeStudentSection}
            audioState={audioState}
            onSelectClass={setSelectedClass}
            onSelectBoard={setSelectedBoardId}
            onSelectStream={setSelectedStreamId}
            onSelectSection={setActiveStudentSection}
            onUpdatePrefs={setPrefs}
            onReplaceQueue={handleReplaceQueue}
            onStartAudio={handleStartTrack}
            onPauseAudio={handlePauseAudio}
            onResumeAudio={handleResumeAudio}
            onStopAudio={handleStopAudio}
            onRepeatAudio={handleRepeatAudio}
            onNextAudio={handleNextAudio}
            onPreviousAudio={handlePreviousAudio}
            onStartVoiceListening={handleStartVoiceCommandListening}
            onStopVoiceListening={handleStopVoiceCommandListening}
            onAnnounce={announce}
            onNavigate={handleNavigate}
          />
        )}
        {currentView === 'admin' && (
          <AdminPanel
            highContrast={prefs.highContrastBorders}
            onAnnounce={(msg) => announce(msg, 'navigation')}
            onReturnStudent={() => handleNavigate('normal')}
          />
        )}
      </main>

      <OfflineIndicator />

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-6 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <p>
            VidyaSetu · Accessible Smart Education Platform for Class 10 &amp; Class 12
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => handleNavigate('normal')}
              className="hover:underline cursor-pointer"
            >
              Normal Mode
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('audio')}
              className="hover:underline cursor-pointer"
            >
              Audio Mode
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('admin')}
              className="hover:underline cursor-pointer"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
