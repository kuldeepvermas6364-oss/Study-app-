import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminAuthGate } from './components/admin/AdminAuthGate.tsx';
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
import {
  cacheOfflineStudyText,
  coordinatedSpeechBridge,
} from './services/audioPlaybackController.ts';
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
import type { SpeechSegment } from './shared/domain/speechPreparation.ts';
import type {
  AccessibilityPreferences,
  AudioSourceType,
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
    sourceType: 'audio_lesson',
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
    sourceType: 'audio_lesson',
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
  if (path === '/admin-login') return 'admin-login';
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
      quietLearningMode:
        typeof parsed.quietLearningMode === 'boolean'
          ? parsed.quietLearningMode
          : defaults.quietLearningMode,
      audioFeedbackEnabled:
        typeof parsed.audioFeedbackEnabled === 'boolean'
          ? parsed.audioFeedbackEnabled
          : defaults.audioFeedbackEnabled,
      readingPreference:
        parsed.readingPreference === 'continuous_document' ||
        parsed.readingPreference === 'structured_sections'
          ? parsed.readingPreference
          : defaults.readingPreference,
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
  const { studentProfile, adminProfile } = useAuth();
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

  const [audioState, setAudioState] = useState<CoordinatedAudioState>(() => {
    const initialPrefs = loadStoredUiPrefs();
    return createInitialAudioState({
      queue: BUILT_IN_ORIENTATION_TRACKS,
      playbackRate: initialPrefs.readingSpeed,
      autoNextLesson: initialPrefs.autoNextLesson,
      interruptionPolicy: initialPrefs.audioInterruptionPolicy,
      suppressNonCriticalAnnouncements:
        initialPrefs.quietLearningMode || initialPrefs.suppressNonCriticalAnnouncementsDuringAudio,
    });
  });

  useEffect(() => {
    setAudioState((prev) => ({
      ...prev,
      playbackRate: prefs.readingSpeed,
      autoNextLesson: prefs.autoNextLesson,
      interruptionPolicy: prefs.audioInterruptionPolicy,
      suppressNonCriticalAnnouncements:
        prefs.quietLearningMode || prefs.suppressNonCriticalAnnouncementsDuringAudio,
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
    prefs.quietLearningMode,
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
        return { ...prev, positionSeconds: prev.positionSeconds + 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [audioState.status]);

  const speakTrackContent = useCallback(
    (
      spokenText: string,
      audioUrl?: string,
      segments?: SpeechSegment[],
      startSegmentIndex = 0
    ) => {
      const voiceName =
        prefs.preferredVoiceLabel !== 'System Default (Academic)'
          ? prefs.preferredVoiceLabel
          : undefined;

      const onSegmentChange = (segment: SpeechSegment, index: number, total: number) => {
        setAudioState((curr) => ({
          ...curr,
          currentSegmentIndex: index,
          totalSegments: total,
          currentSegmentLabel: segment.label || `Segment ${index + 1}`,
        }));
      };

      const onVoiceResolved = (resolution: { fallbackUsed: boolean; notice: string }) => {
        setAudioState((curr) => ({
          ...curr,
          activeVoiceNotice: resolution.notice,
        }));
      };

      const onError = (err: string) => {
        setAudioState((curr) => ({
          ...curr,
          status: 'stopped',
          lastError: err,
        }));
      };

      const onEnd = () => {
        setAudioState((curr) => {
          const next = handleTrackEnded(curr);
          if (next.status === 'playing' && next.activeTrackId !== curr.activeTrackId) {
            const nextTrack = next.queue[next.activeIndex];
            if (nextTrack && (prefs.ttsEnabled || nextTrack.audioUrl)) {
              queueMicrotask(() => {
                speakTrackContent(nextTrack.textContent, nextTrack.audioUrl);
              });
            }
          }
          return next;
        });
      };

      if (segments && segments.length > 0 && !audioUrl) {
        coordinatedSpeechBridge.speakSegments({
          segments,
          startIndex: startSegmentIndex,
          requestedLang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          voiceName,
          readingPreference: prefs.readingPreference,
          onSegmentChange,
          onVoiceResolved,
          onEnd,
          onError,
        });
        return;
      }

      if (spokenText || audioUrl) {
        coordinatedSpeechBridge.speak({
          text: spokenText,
          lang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          audioUrl,
          voiceName,
          readingPreference: prefs.readingPreference,
          onSegmentChange,
          onVoiceResolved,
          onEnd,
          onError,
        });
      }
    },
    [
      prefs.preferredVoiceLabel,
      prefs.speechLanguage,
      prefs.readingSpeed,
      prefs.readingPreference,
      prefs.ttsEnabled,
    ]
  );

  const handleReplaceQueue = useCallback((tracks: AudioTrackDescriptor[]) => {
    if (tracks.length === 0) return;
    setAudioState((prev) => {
      if (prev.status === 'playing') return prev;
      return {
        ...prev,
        queue: tracks,
        activeIndex: 0,
        activeTrackId: tracks[0].id,
        activeSourceType: tracks[0].sourceType ?? prev.activeSourceType,
        positionSeconds: 0,
      };
    });
  }, []);

  const handleStartTrack = useCallback(
    (
      trackId: string,
      title?: string,
      customText?: string,
      customAudioUrl?: string,
      sourceType?: AudioSourceType,
      segments?: SpeechSegment[],
      startSegmentIndex = 0
    ) => {
      if (!prefs.ttsEnabled && !customAudioUrl) {
        announce('Text-to-Speech is turned off in Settings.', 'playback');
        return;
      }

      if (customText && customText.trim()) {
        cacheOfflineStudyText({
          id: trackId,
          title: title ?? 'Study Audio Item',
          textContent: customText,
          languageHint: prefs.speechLanguage,
        });
      }

      setAudioState((prev) => {
        let targetQueue = prev.queue;
        if (!targetQueue.some((t) => t.id === trackId)) {
          const fallbackTrack: AudioTrackDescriptor = {
            id: trackId,
            title: title ?? 'Study Audio Item',
            sourceType: sourceType ?? 'audio_lesson',
            subjectLabel: 'Curriculum',
            chapterLabel: 'Active Section',
            topicLabel: 'Audio Playback',
            textContent: customText ?? title ?? '',
            audioUrl: customAudioUrl,
            estimatedDurationSeconds: Math.max(
              30,
              Math.ceil(((customText ?? title ?? '').split(/\s+/).length || 30) / 2.2)
            ),
          };
          targetQueue = [fallbackTrack, ...targetQueue];
        } else if (customText || sourceType) {
          targetQueue = targetQueue.map((item) =>
            item.id === trackId
              ? {
                  ...item,
                  title: title ?? item.title,
                  textContent: customText ?? item.textContent,
                  audioUrl: customAudioUrl ?? item.audioUrl,
                  sourceType: sourceType ?? item.sourceType,
                }
              : item
          );
        }

        const next = startAudioTrack({ ...prev, queue: targetQueue }, trackId);
        const track = next.queue[next.activeIndex];
        const spokenText = customText ?? track?.textContent ?? '';
        const audioUrl = customAudioUrl ?? track?.audioUrl;

        speakTrackContent(spokenText, audioUrl, segments, startSegmentIndex);

        return {
          ...next,
          activeSourceType: sourceType ?? track?.sourceType ?? next.activeSourceType,
          totalSegments: segments?.length ?? next.totalSegments,
          currentSegmentIndex: startSegmentIndex,
        };
      });

      if (prefs.audioFeedbackEnabled) {
        announce(`Started ${title ?? 'audio playback'}.`, 'playback');
      }
    },
    [
      prefs.ttsEnabled,
      prefs.speechLanguage,
      prefs.audioFeedbackEnabled,
      speakTrackContent,
      announce,
    ]
  );

  const handlePauseAudio = useCallback(() => {
    coordinatedSpeechBridge.pause();
    setAudioState((prev) => pauseAudio(prev));
    if (prefs.audioFeedbackEnabled) {
      announce('Audio playback paused.', 'playback');
    }
  }, [announce, prefs.audioFeedbackEnabled]);

  const handleResumeAudio = useCallback(() => {
    coordinatedSpeechBridge.resume();
    setAudioState((prev) => resumeAudio(prev));
    if (prefs.audioFeedbackEnabled) {
      announce('Resumed audio playback.', 'playback');
    }
  }, [announce, prefs.audioFeedbackEnabled]);

  const handleStopAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => stopAudio(prev));
    if (prefs.audioFeedbackEnabled) {
      announce('Audio playback stopped.', 'playback');
    }
  }, [announce, prefs.audioFeedbackEnabled]);

  const handleRepeatAudio = useCallback(() => {
    setAudioState((prev) => {
      const next = repeatCurrentAudio(prev);
      const track = next.queue[next.activeIndex];
      if (track && (prefs.ttsEnabled || track.audioUrl)) {
        speakTrackContent(track.textContent, track.audioUrl);
      }
      return next;
    });
    if (prefs.audioFeedbackEnabled) {
      announce('Repeating current lesson item.', 'playback');
    }
  }, [prefs.ttsEnabled, prefs.audioFeedbackEnabled, speakTrackContent, announce]);

  const handleNextAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => {
      const next = stepNextAudio(prev);
      const track = next.queue[next.activeIndex];
      if (next.status === 'playing' && track && (prefs.ttsEnabled || track.audioUrl)) {
        speakTrackContent(track.textContent, track.audioUrl);
      }
      return next;
    });
    if (prefs.audioFeedbackEnabled) {
      announce('Moved to next audio item.', 'playback');
    }
  }, [prefs.ttsEnabled, prefs.audioFeedbackEnabled, speakTrackContent, announce]);

  const handlePreviousAudio = useCallback(() => {
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => {
      const next = stepPreviousAudio(prev);
      const track = next.queue[next.activeIndex];
      if (next.status === 'playing' && track && (prefs.ttsEnabled || track.audioUrl)) {
        speakTrackContent(track.textContent, track.audioUrl);
      }
      return next;
    });
    if (prefs.audioFeedbackEnabled) {
      announce('Moved to previous audio item.', 'playback');
    }
  }, [prefs.ttsEnabled, prefs.audioFeedbackEnabled, speakTrackContent, announce]);

  const handlePreviousParagraph = useCallback(() => {
    const moved = coordinatedSpeechBridge.previousParagraph();
    if (!moved) {
      announce('At the beginning of the current reading.', 'playback');
    } else {
      setAudioState((prev) => ({ ...prev, status: 'playing' }));
    }
  }, [announce]);

  const handleNextParagraph = useCallback(() => {
    const moved = coordinatedSpeechBridge.nextParagraph();
    if (!moved) {
      announce('Reached the final paragraph of the current reading.', 'playback');
    } else {
      setAudioState((prev) => ({ ...prev, status: 'playing' }));
    }
  }, [announce]);

  const handleRepeatParagraph = useCallback(() => {
    const repeated = coordinatedSpeechBridge.repeatParagraph();
    if (!repeated) {
      handleRepeatAudio();
    } else {
      setAudioState((prev) => ({ ...prev, status: 'playing' }));
    }
  }, [handleRepeatAudio]);

  const handleStartVoiceCommandListening = useCallback(() => {
    coordinatedSpeechBridge.pause();
    setAudioState((prev) => transitionToVoiceCommandListening(prev, prefs.voiceNavigationEnabled));
  }, [prefs.voiceNavigationEnabled]);

  const handleStopVoiceCommandListening = useCallback(() => {
    setAudioState((prev) => stopVoiceCommandListening(prev, prefs.voiceNavigationEnabled));
  }, [prefs.voiceNavigationEnabled]);

  const handleNavigate = useCallback((view: AppViewRoute) => {
    setCurrentView(view);
    const nextPath = view === 'landing' ? '/' : `/${view}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    const labelMap: Record<AppViewRoute, string> = {
      landing: 'Overview landing page',
      normal: 'Normal Learning Mode dashboard',
      audio: 'Audio Learning Mode dashboard',
      'admin-login': 'Admin Login page',
      admin: 'Admin Panel workspace',
    };
    announce(`Navigated to ${labelMap[view]}.`, 'navigation');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [announce]);

  useEffect(() => {
    if (currentView === 'admin-login' && adminProfile) {
      handleNavigate('admin');
    }
  }, [currentView, adminProfile, handleNavigate]);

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

      <TopBar
        currentView={currentView}
        isVerifiedAdmin={Boolean(adminProfile)}
        onNavigate={handleNavigate}
      />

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
            onRepeatParagraph={handleRepeatParagraph}
            onPreviousParagraph={handlePreviousParagraph}
            onNextParagraph={handleNextParagraph}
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
            onPreviousParagraph={handlePreviousParagraph}
            onNextParagraph={handleNextParagraph}
            onRepeatParagraph={handleRepeatParagraph}
            onStartVoiceListening={handleStartVoiceCommandListening}
            onStopVoiceListening={handleStopVoiceCommandListening}
            onAnnounce={announce}
            onNavigate={handleNavigate}
          />
        )}
        {currentView === 'admin-login' && (
          <AdminAuthGate
            highContrast={prefs.highContrastBorders}
            onReturnStudent={() => handleNavigate('normal')}
            onAuthorizedAdmin={() => handleNavigate('admin')}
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
              onClick={() => handleNavigate(adminProfile ? 'admin' : 'admin-login')}
              className="font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {adminProfile ? 'Admin Panel' : 'Admin Login'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
