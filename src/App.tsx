import { Compass, FileText, Home, Layers, Menu, Plus, Search, Sparkles, User, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { AppGuideHelper } from './components/student/AppGuideHelper.tsx';
import { FloatingAiAssistant } from './components/student/FloatingAiAssistant.tsx';
import { AdminAuthGate } from './components/admin/AdminAuthGate.tsx';
import { LiveAnnouncer } from './components/design-system/LiveAnnouncer.tsx';
import { SkipLink } from './components/layout/SkipLink.tsx';
import { QuotaFallbackBanner } from './components/layout/QuotaFallbackBanner.tsx';
import { TopBar, type AppViewRoute } from './components/layout/TopBar.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/pwa/PWAInstallAndOffline.tsx';
import type { TestsDashboardTab } from './components/student/PracticeTestsSection.tsx';
import type { ProfileWorkspaceTab } from './components/student/StudentProfilePanel.tsx';
import { AdminPanel } from './components/views/AdminPanel.tsx';
import { AdManagerProvider } from './components/ads/AdManager.tsx';
import { AudioLearningDashboard } from './components/views/AudioLearningDashboard.tsx';
import { LandingPage, type WorkspaceNavigationOptions } from './components/views/LandingPage.tsx';
import { NormalLearningDashboard } from './components/views/NormalLearningDashboard.tsx';
import { SeoLandingPage } from './components/views/SeoLandingPage.tsx';
import { SmartSearchPyqHub } from './components/views/SmartSearchPyqHub.tsx';
import { StaticTrustPages } from './components/views/StaticTrustPages.tsx';
import { useAuth } from './context/AuthContext.tsx';
import { findSeoLandingPageByPath } from './shared/domain/seoLandingPages.ts';
import {
  cacheOfflineStudyText,
  coordinatedSpeechBridge,
  getAudioResumePosition,
  saveAudioResumePosition,
  subscribeVoicesChanged,
} from './services/audioPlaybackController.ts';
import { applyRouteSeoMeta } from './services/seoHeadManager.ts';
import { stopExplicitVoiceRecognition } from './services/voiceRecognitionBridge.ts';
import { getRoutePath, isPlainLeftClick } from './shared/domain/seo.ts';
import {
  clampAudioVolume,
  createDefaultAccessibilityPreferences,
  setAudioVolume,
  setTextScale,
  setThemeMode,
} from './shared/domain/accessibility.ts';
import {
  createInitialAudioState,
  handleTrackEnded,
  pauseAudio,
  repeatCurrentAudio,
  resumeAudio,
  seekAudioTrack,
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
  const raw = window.location.pathname.toLowerCase();
  const path = raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw;
  if (path === '/normal') return 'normal';
  if (path === '/about') return 'about';
  if (path === '/contact') return 'contact';
  if (path === '/privacy-policy') return 'privacy-policy';
  if (path === '/disclaimer') return 'disclaimer';
  if (findSeoLandingPageByPath(path)) return 'seo-landing';
  if (path === '/search' || path.startsWith('/up-board/')) return 'search';
  if (path === '/pyq') return 'pyq';
  if (path === '/audio') return 'audio';
  if (path === '/admin-portal') return 'admin-login';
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
      aiVoiceRepliesEnabled:
        typeof parsed.aiVoiceRepliesEnabled === 'boolean'
          ? parsed.aiVoiceRepliesEnabled
          : defaults.aiVoiceRepliesEnabled,
      autoSpeakAiReplies:
        typeof parsed.autoSpeakAiReplies === 'boolean'
          ? parsed.autoSpeakAiReplies
          : defaults.autoSpeakAiReplies,
      speechRecognitionEnabled:
        typeof parsed.speechRecognitionEnabled === 'boolean'
          ? parsed.speechRecognitionEnabled
          : defaults.speechRecognitionEnabled,
      audioVolume:
        typeof parsed.audioVolume === 'number'
          ? clampAudioVolume(parsed.audioVolume)
          : defaults.audioVolume,
      fontPreference:
        parsed.fontPreference === 'high_readability_relaxed'
          ? 'high_readability_relaxed'
          : 'inter_noto_balanced',
      osScreenReaderCompatibilityActive: true,
    };
  } catch {
    return defaults;
  }
}

export default function App() {
  const { user, studentProfile, adminProfile } = useAuth();
  const [currentView, setCurrentView] = useState<AppViewRoute>(getInitialViewFromLocation);
  const [activePathname, setActivePathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [prefs, setPrefs] = useState<AccessibilityPreferences>(loadStoredUiPrefs);
  const [announcement, setAnnouncement] = useState<string>('');
  const lastAnnouncementRef = useRef<string>('');

  const [selectedClass, setSelectedClass] = useState<ClassLevel>(12);
  const [selectedBoardId, setSelectedBoardId] = useState<string>('board-cbse');
  const [selectedStreamId, setSelectedStreamId] = useState<string>('board-cbse-12-science');
  const [activeStudentSection, setActiveStudentSection] = useState<StudentSectionId>(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      const target = qs.get('notifSection');
      if (target === 'notifications') return 'notifications';
    }
    return 'subjects';
  });
  const [initialProfileTab, setInitialProfileTab] = useState<ProfileWorkspaceTab | undefined>(undefined);
  const [initialPracticeTab, setInitialPracticeTab] = useState<TestsDashboardTab | undefined>(undefined);
  const [mobileCreateSheetOpen, setMobileCreateSheetOpen] = useState(false);
  const [bottomStudyMenuOpen, setBottomStudyMenuOpen] = useState(false);
  const [isExamRunning, setIsExamRunning] = useState(false);
  const [appGuideTrigger, setAppGuideTrigger] = useState(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('notifSection') === 'notifications') {
      setActiveStudentSection('notifications');
      setCurrentView('normal');
    }
  }, []);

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
      volume: initialPrefs.audioVolume,
    });
  });

  useEffect(() => {
    coordinatedSpeechBridge.setVolume(prefs.audioVolume);
    setAudioState((prev) => ({
      ...prev,
      playbackRate: prefs.readingSpeed,
      volume: prefs.audioVolume,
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
    prefs.audioVolume,
    prefs.autoNextLesson,
    prefs.audioInterruptionPolicy,
    prefs.quietLearningMode,
    prefs.suppressNonCriticalAnnouncementsDuringAudio,
    prefs.voiceNavigationEnabled,
  ]);

  // Warm up browser TTS voices (Chrome & Android WebView populate getVoices() asynchronously)
  useEffect(() => {
    coordinatedSpeechBridge.getAllVoices();
    const unsub = subscribeVoicesChanged(() => {
      coordinatedSpeechBridge.getAllVoices();
    });
    const cleanupOnLeave = () => {
      stopExplicitVoiceRecognition();
      coordinatedSpeechBridge.stopAll();
    };
    window.addEventListener('pagehide', cleanupOnLeave);
    return () => {
      unsub();
      window.removeEventListener('pagehide', cleanupOnLeave);
      cleanupOnLeave();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-text-scale', prefs.textScale);
    root.setAttribute('data-reduced-motion', prefs.reducedMotion);
    root.setAttribute('data-font-preference', prefs.fontPreference);

    try {
      window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  useEffect(() => {
    const onPopState = () => {
      setActivePathname(window.location.pathname);
      setCurrentView(getInitialViewFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (currentView !== 'seo-landing') {
      applyRouteSeoMeta(currentView);
    }
  }, [currentView]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; section?: string } | null;
      if (data?.type !== 'VIDYASETU_NOTIFICATION_CLICK') return;
      // Audio protection: never pull a student away from an active playing lesson
      if (audioState.status === 'playing') return;
      if (data.section === 'notifications') {
        setActiveStudentSection('notifications');
        setCurrentView((prev) => (prev === 'audio' ? 'audio' : 'normal'));
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [audioState.status]);

  const announce = useCallback(
    (message: string, priority: 'critical' | 'playback' | 'navigation' = 'navigation') => {
      if (typeof message !== 'string' || !message.trim()) return;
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
      startSegmentIndex = 0,
      trackIdForResume?: string
    ) => {
      const voiceName =
        prefs.preferredVoiceLabel !== 'System Default (Academic)'
          ? prefs.preferredVoiceLabel
          : undefined;

      const onSegmentChange = (segment: SpeechSegment, index: number, total: number) => {
        if (trackIdForResume) {
          saveAudioResumePosition(trackIdForResume, 0, index);
        }
        setAudioState((curr) => ({
          ...curr,
          currentSegmentIndex: index,
          totalSegments: total,
          currentSegmentLabel: segment.label || `Segment ${index + 1}`,
        }));
      };

      const onTimeUpdate = (posSec: number, durSec: number) => {
        if (trackIdForResume && posSec > 0) {
          saveAudioResumePosition(trackIdForResume, posSec);
        }
        setAudioState((curr) => ({
          ...curr,
          positionSeconds: posSec,
          durationSeconds: durSec > 0 ? durSec : curr.durationSeconds,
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
                speakTrackContent(nextTrack.textContent, nextTrack.audioUrl, undefined, 0, nextTrack.id);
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
          volume: prefs.audioVolume,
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
        const savedResume = trackIdForResume ? getAudioResumePosition(trackIdForResume) : null;
        coordinatedSpeechBridge.speak({
          text: spokenText,
          lang: prefs.speechLanguage,
          rate: prefs.readingSpeed,
          volume: prefs.audioVolume,
          audioUrl,
          startPositionSeconds: audioUrl && savedResume ? savedResume.positionSeconds : 0,
          voiceName,
          readingPreference: prefs.readingPreference,
          onSegmentChange,
          onTimeUpdate,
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
      prefs.audioVolume,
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

        speakTrackContent(spokenText, audioUrl, segments, startSegmentIndex, trackId);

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
    setAudioState((prev) => {
      if (prev.activeTrackId && prev.positionSeconds > 0) {
        saveAudioResumePosition(prev.activeTrackId, prev.positionSeconds, prev.currentSegmentIndex);
      }
      return pauseAudio(prev);
    });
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

  const handleSeekAudio = useCallback((seconds: number) => {
    const sought = coordinatedSpeechBridge.seekTo(seconds);
    if (sought) {
      setAudioState((prev) => seekAudioTrack(prev, seconds));
    }
  }, []);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const clamped = clampAudioVolume(nextVolume);
    coordinatedSpeechBridge.setVolume(clamped);
    setPrefs((prev) => setAudioVolume(prev, clamped));
  }, []);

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
    setMobileCreateSheetOpen(false);
    setBottomStudyMenuOpen(false);
    setIsExamRunning(false);
    stopExplicitVoiceRecognition();
    coordinatedSpeechBridge.stopAll();
    setAudioState((prev) => stopAudio(prev));
    setCurrentView(view);
    const nextPath = view === 'seo-landing' ? activePathname : getRoutePath(view);
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
      setActivePathname(nextPath);
    }
    const labelMap: Record<AppViewRoute, string> = {
      landing: 'Overview landing page',
      normal: 'Study Hub dashboard',
      search: 'Board Exam Smart Search',
      pyq: 'Board Exam PYQ Bank',
      'seo-landing': 'Board Papers and Model Papers page',
      about: 'About VidyaSetu',
      contact: 'Contact Us',
      'privacy-policy': 'Privacy Policy',
      disclaimer: 'Educational Disclaimer',
      audio: 'Audio Learning Mode dashboard',
      'admin-login': 'Admin Portal sign-in',
      admin: 'Admin Panel workspace',
    };
    announce(`Navigated to ${labelMap[view]}.`, 'navigation');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [announce, activePathname]);

  const handleNavigatePath = useCallback(
    (targetPath: string) => {
      setMobileCreateSheetOpen(false);
      setBottomStudyMenuOpen(false);
      setIsExamRunning(false);
      stopExplicitVoiceRecognition();
      coordinatedSpeechBridge.stopAll();
      setAudioState((prev) => stopAudio(prev));

      const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
      const pathOnly = normalized.split('?')[0].split('#')[0];
      const lowerPath = pathOnly.length > 1 && pathOnly.endsWith('/') ? pathOnly.slice(0, -1).toLowerCase() : pathOnly.toLowerCase();
      if (window.location.pathname + window.location.search !== normalized) {
        window.history.pushState(null, '', normalized);
      }
      setActivePathname(pathOnly);
      if (lowerPath === '/about') {
        setCurrentView('about');
      } else if (lowerPath === '/contact') {
        setCurrentView('contact');
      } else if (lowerPath === '/privacy-policy') {
        setCurrentView('privacy-policy');
      } else if (lowerPath === '/disclaimer') {
        setCurrentView('disclaimer');
      } else if (lowerPath === '/admin-portal') {
        setCurrentView('admin-login');
      } else if (lowerPath === '/admin') {
        setCurrentView('admin');
      } else if (findSeoLandingPageByPath(pathOnly)) {
        setCurrentView('seo-landing');
      } else if (lowerPath === '/search' || lowerPath.startsWith('/up-board/')) {
        setCurrentView('search');
      } else if (lowerPath === '/pyq') {
        setCurrentView('pyq');
      } else if (lowerPath === '/normal') {
        setCurrentView('normal');
      } else {
        setCurrentView('landing');
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  const handleAnchorNavigate = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, view: AppViewRoute) => {
      if (!isPlainLeftClick(event)) return;
      event.preventDefault();
      handleNavigate(view);
    },
    [handleNavigate]
  );

  const handleOpenStudentWorkspace = useCallback(
    (
      mode: 'normal' | 'audio',
      section: StudentSectionId,
      options?: WorkspaceNavigationOptions
    ) => {
      setInitialProfileTab(options?.profileTab);
      setInitialPracticeTab(options?.practiceTab);
      setActiveStudentSection(section);
      handleNavigate(mode);
    },
    [handleNavigate]
  );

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

  const adSurface = {
    currentView: (
      currentView === 'search' ||
      currentView === 'pyq' ||
      currentView === 'seo-landing' ||
      currentView === 'about' ||
      currentView === 'contact' ||
      currentView === 'privacy-policy' ||
      currentView === 'disclaimer'
        ? 'normal'
        : currentView
    ) as 'landing' | 'normal' | 'audio' | 'admin-login' | 'admin',
    activeSection: activeStudentSection,
    isExamRunning,
    isAuthScreen:
      (currentView === 'normal' || currentView === 'audio') &&
      activeStudentSection === 'profile' &&
      !user,
  };

  return (
    <AdManagerProvider surface={adSurface}>
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <SkipLink />
      <LiveAnnouncer politeMessage={announcement} />

      {mapsQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-50 dark:bg-amber-950/90 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs md:text-sm text-amber-900 dark:text-amber-100 flex items-center justify-between gap-3 shadow-sm"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 dark:text-amber-50 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            aria-label="Dismiss Google Maps quota warning"
            className="shrink-0 px-2 py-0.5 rounded border border-amber-400 dark:border-amber-700 font-semibold hover:bg-amber-200 dark:hover:bg-amber-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <TopBar
        currentView={currentView}
        isVerifiedAdmin={Boolean(adminProfile)}
        onNavigate={handleNavigate}
        theme={prefs.theme}
        textScale={prefs.textScale}
        highContrastBorders={prefs.highContrastBorders}
        onThemeChange={handleThemeChange}
        onTextScaleChange={handleTextScaleChange}
        onToggleHighContrast={handleToggleHighContrast}
      />

      <QuotaFallbackBanner />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {currentView === 'landing' && (
          <LandingPage
            highContrast={prefs.highContrastBorders}
            selectedClass={selectedClass}
            selectedBoardId={selectedBoardId}
            selectedStreamId={selectedStreamId}
            onSelectClass={setSelectedClass}
            onSelectBoard={setSelectedBoardId}
            onSelectStream={setSelectedStreamId}
            onNavigate={handleNavigate}
            onNavigatePath={handleNavigatePath}
            onOpenStudentWorkspace={handleOpenStudentWorkspace}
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
            initialProfileTab={initialProfileTab}
            initialPracticeTab={initialPracticeTab}
            audioState={audioState}
            onSelectClass={setSelectedClass}
            onSelectBoard={setSelectedBoardId}
            onSelectStream={setSelectedStreamId}
            onSelectSection={(sec) => {
              setInitialProfileTab(undefined);
              setInitialPracticeTab(undefined);
              stopExplicitVoiceRecognition();
              setActiveStudentSection(sec);
            }}
            onUpdatePrefs={setPrefs}
            onStartAudio={handleStartTrack}
            onPauseAudio={handlePauseAudio}
            onResumeAudio={handleResumeAudio}
            onStopAudio={handleStopAudio}
            onSeekAudio={handleSeekAudio}
            onVolumeChange={handleVolumeChange}
            onRepeatParagraph={handleRepeatParagraph}
            onPreviousParagraph={handlePreviousParagraph}
            onNextParagraph={handleNextParagraph}
            onAnnounce={announce}
            onNavigate={handleNavigate}
            onExamRunningChange={setIsExamRunning}
          />
        )}
        {currentView === 'seo-landing' && (() => {
          const matchedPage = findSeoLandingPageByPath(activePathname);
          if (!matchedPage) return null;
          return (
            <SeoLandingPage
              page={matchedPage}
              onNavigatePath={handleNavigatePath}
              onOpenStudyHub={(opts) => {
                if (opts?.classLevel === 10 || opts?.classLevel === 12) {
                  setSelectedClass(opts.classLevel);
                }
                handleOpenStudentWorkspace('normal', opts?.section ?? 'subjects');
              }}
            />
          );
        })()}
        {(currentView === 'search' || currentView === 'pyq') && (
          <SmartSearchPyqHub
            key={`${currentView}:${activePathname}:${typeof window !== 'undefined' ? window.location.search : ''}`}
            mode={currentView === 'pyq' ? 'pyq' : 'search'}
            initialClassLevel={
              window.location.pathname.toLowerCase().includes('/class-10')
                ? 10
                : window.location.pathname.toLowerCase().includes('/class-12')
                ? 12
                : selectedClass
            }
            onOpenStudyHub={(opts) => {
              if (opts?.classLevel === 10 || opts?.classLevel === 12) {
                setSelectedClass(opts.classLevel);
              }
              handleOpenStudentWorkspace('normal', opts?.section ?? 'subjects');
            }}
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
            onSelectSection={(sec) => {
              stopExplicitVoiceRecognition();
              setActiveStudentSection(sec);
            }}
            onUpdatePrefs={setPrefs}
            onReplaceQueue={handleReplaceQueue}
            onStartAudio={handleStartTrack}
            onPauseAudio={handlePauseAudio}
            onResumeAudio={handleResumeAudio}
            onStopAudio={handleStopAudio}
            onSeekAudio={handleSeekAudio}
            onVolumeChange={handleVolumeChange}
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
            onExamRunningChange={setIsExamRunning}
          />
        )}
        {(currentView === 'about' ||
          currentView === 'contact' ||
          currentView === 'privacy-policy' ||
          currentView === 'disclaimer') && (
          <StaticTrustPages page={currentView} onNavigatePath={handleNavigatePath} />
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
            theme={prefs.theme}
            textScale={prefs.textScale}
            onSetTheme={handleThemeChange}
            onSetTextScale={handleTextScaleChange}
            onToggleHighContrast={(next) => {
              setPrefs((prev) => {
                const resolved = typeof next === 'boolean' ? next : !prev.highContrastBorders;
                announce(`High-contrast borders turned ${resolved ? 'on' : 'off'}.`, 'navigation');
                return { ...prev, highContrastBorders: resolved };
              });
            }}
            onAnnounce={(msg) => announce(msg, 'navigation')}
            onReturnStudent={() => handleNavigate('normal')}
            onOpenStudentWorkspace={({ view, section, filterClassLevel }) => {
              if (filterClassLevel === 10 || filterClassLevel === 12) {
                setSelectedClass(filterClassLevel);
              }
              if (section) {
                setActiveStudentSection(section as StudentSectionId);
              }
              handleNavigate(view);
            }}
          />
        )}
      </main>

      <OfflineIndicator />

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-6 mt-8 pb-28 sm:pb-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <p>
            VidyaSetu · Free Smart Education Portal for Class 10 &amp; Class 12 Board Exams
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <PWAInstallButton compact />
            <a
              href={getRoutePath('landing')}
              onClick={(e) => handleAnchorNavigate(e, 'landing')}
              className="hover:underline cursor-pointer"
            >
              Overview
            </a>
            <a
              href={getRoutePath('normal')}
              onClick={(e) => handleAnchorNavigate(e, 'normal')}
              className="hover:underline cursor-pointer"
            >
              Study Hub
            </a>
            <a
              href={getRoutePath('pyq')}
              onClick={(e) => handleAnchorNavigate(e, 'pyq')}
              className="hover:underline cursor-pointer"
            >
              PYQ Bank
            </a>
            <a
              href="/pyq/school/upmsp"
              onClick={(e) => {
                if (!isPlainLeftClick(e)) return;
                e.preventDefault();
                handleNavigatePath('/pyq/school/upmsp');
              }}
              className="hover:underline cursor-pointer"
            >
              UPMSP PYQ
            </a>
            <a
              href={getRoutePath('search')}
              onClick={(e) => handleAnchorNavigate(e, 'search')}
              className="hover:underline cursor-pointer"
            >
              Smart Search
            </a>
            <a
              href={getRoutePath('about')}
              onClick={(e) => handleAnchorNavigate(e, 'about')}
              className="hover:underline cursor-pointer font-medium text-slate-700 dark:text-slate-300"
            >
              About Us
            </a>
            <a
              href={getRoutePath('contact')}
              onClick={(e) => handleAnchorNavigate(e, 'contact')}
              className="hover:underline cursor-pointer font-medium text-slate-700 dark:text-slate-300"
            >
              Contact Us
            </a>
            <a
              href={getRoutePath('privacy-policy')}
              onClick={(e) => handleAnchorNavigate(e, 'privacy-policy')}
              className="hover:underline cursor-pointer font-medium text-slate-700 dark:text-slate-300"
            >
              Privacy Policy
            </a>
            <a
              href={getRoutePath('disclaimer')}
              onClick={(e) => handleAnchorNavigate(e, 'disclaimer')}
              className="hover:underline cursor-pointer font-medium text-slate-700 dark:text-slate-300"
            >
              Disclaimer
            </a>
            {currentView !== 'admin' && currentView !== 'admin-login' && !isExamRunning && (
              <button
                type="button"
                onClick={() => setAppGuideTrigger((prev) => prev + 1)}
                className="hover:underline cursor-pointer font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0"
              >
                Live Tour
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Unified Bottom App Navigation Bar */}
      {(currentView === 'landing' ||
        currentView === 'normal' ||
        currentView === 'search' ||
        currentView === 'pyq' ||
        currentView === 'seo-landing' ||
        currentView === 'about' ||
        currentView === 'contact' ||
        currentView === 'privacy-policy' ||
        currentView === 'disclaimer' ||
        currentView === 'audio') && (
        <>
          <nav
            aria-label="Main bottom navigation"
            className="fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-6 items-center px-1 shadow-2xl"
          >
            <a
              href={getRoutePath('landing')}
              onClick={(e) => handleAnchorNavigate(e, 'landing')}
              aria-current={currentView === 'landing' ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                currentView === 'landing'
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Home className="w-5 h-5" aria-hidden="true" />
              <span>होम</span>
            </a>

            <button
              type="button"
              onClick={() => handleOpenStudentWorkspace('normal', 'subjects')}
              aria-current={currentView === 'normal' && activeStudentSection === 'subjects' ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                currentView === 'normal' && activeStudentSection === 'subjects'
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Compass className="w-5 h-5" aria-hidden="true" />
              <span>एक्सप्लोर</span>
            </button>

            <div className="flex flex-col items-center justify-center relative">
              <button
                type="button"
                onClick={() => {
                  setBottomStudyMenuOpen(false);
                  setMobileCreateSheetOpen(true);
                }}
                aria-label="Quick study tools menu"
                className="w-11 h-11 -mt-4 rounded-full bg-gradient-to-br from-violet-600 to-purple-700 text-white shadow-lg flex items-center justify-center border-2 border-white dark:border-slate-950 cursor-pointer"
              >
                <Plus className="w-6 h-6" aria-hidden="true" />
              </button>
              <span className="text-[11px] leading-none font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                बनाएँ
              </span>
            </div>

            <a
              href={getRoutePath('pyq')}
              onClick={(e) => handleAnchorNavigate(e, 'pyq')}
              aria-current={currentView === 'pyq' || (currentView === 'normal' && activeStudentSection === 'pyq') ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                currentView === 'pyq' || (currentView === 'normal' && activeStudentSection === 'pyq')
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-5 h-5" aria-hidden="true" />
              <span>PYQ</span>
            </a>

            <button
              type="button"
              data-guide-target="nav-study"
              onClick={() => {
                setMobileCreateSheetOpen(false);
                setBottomStudyMenuOpen((prev) => !prev);
              }}
              aria-expanded={bottomStudyMenuOpen}
              aria-controls="bottom-study-hamburger-drawer"
              aria-label="Study Material, Audio Learning, and Study Planner menu"
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                bottomStudyMenuOpen ||
                currentView === 'audio' ||
                (currentView === 'normal' &&
                  (activeStudentSection === 'study_material' || activeStudentSection === 'planner'))
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {bottomStudyMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
              <span>Study</span>
            </button>

            <button
              type="button"
              data-guide-target="nav-profile"
              onClick={() =>
                handleOpenStudentWorkspace('normal', 'profile', { profileTab: 'dashboard' })
              }
              aria-current={currentView === 'normal' && activeStudentSection === 'profile' ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                currentView === 'normal' && activeStudentSection === 'profile'
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <User className="w-5 h-5" aria-hidden="true" />
              <span>प्रोफाइल</span>
            </button>
          </nav>

          {/* Study Hamburger Drawer (Study Material, Audio Learning, Study Planner in 1 menu tab) */}
          {bottomStudyMenuOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Study Material, Audio Learning and Study Planner menu"
              id="bottom-study-hamburger-drawer"
              onClick={() => setBottomStudyMenuOpen(false)}
              className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end justify-center sm:justify-end sm:p-4 pb-16 sm:pb-20"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:w-88 rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 shadow-2xl"
              >
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                    <Menu className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    <span>Study Hub Menu</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setBottomStudyMenuOpen(false)}
                    aria-label="Close Study Hub menu"
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setBottomStudyMenuOpen(false);
                    handleOpenStudentWorkspace('normal', 'study_material');
                  }}
                  aria-current={
                    currentView === 'normal' && activeStudentSection === 'study_material'
                      ? 'page'
                      : undefined
                  }
                  className={`w-full min-h-12 px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 cursor-pointer ${
                    currentView === 'normal' && activeStudentSection === 'study_material'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-bold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <Layers className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold leading-tight">Study Material</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Notes, PDFs, Audio &amp; Video library
                    </p>
                  </div>
                </button>

                <a
                  href={getRoutePath('search')}
                  onClick={(e) => {
                    if (!isPlainLeftClick(e)) return;
                    setBottomStudyMenuOpen(false);
                    handleAnchorNavigate(e, 'search');
                  }}
                  aria-current={currentView === 'search' || currentView === 'pyq' ? 'page' : undefined}
                  className={`w-full min-h-12 px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 cursor-pointer ${
                    currentView === 'search' || currentView === 'pyq'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-bold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <Search className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold leading-tight">PYQ &amp; Smart Search</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Hindi, English &amp; Hinglish UP Board search
                    </p>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setBottomStudyMenuOpen(false);
                    handleOpenStudentWorkspace('normal', 'planner');
                  }}
                  aria-current={
                    currentView === 'normal' && activeStudentSection === 'planner'
                      ? 'page'
                      : undefined
                  }
                  className={`w-full min-h-12 px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 cursor-pointer ${
                    currentView === 'normal' && activeStudentSection === 'planner'
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 font-bold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <FileText className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold leading-tight">Study Planner</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Daily study targets &amp; revision schedule
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {mobileCreateSheetOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Quick Study Actions"
              onClick={() => setMobileCreateSheetOpen(false)}
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                    त्वरित टूल्स (Quick Actions)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setMobileCreateSheetOpen(false)}
                    aria-label="Close quick actions"
                    className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileCreateSheetOpen(false);
                      handleOpenStudentWorkspace('normal', 'scanner');
                    }}
                    className="min-h-12 p-3 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-950 dark:text-amber-100 font-bold text-xs text-left cursor-pointer"
                  >
                    Scan &amp; Learn (OCR)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileCreateSheetOpen(false);
                      handleOpenStudentWorkspace('normal', 'ai_teacher');
                    }}
                    className="min-h-12 p-3 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-100 font-bold text-xs text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>AI Study Assistant</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileCreateSheetOpen(false);
                      handleOpenStudentWorkspace('normal', 'practice', { practiceTab: 'available' });
                    }}
                    className="min-h-12 p-3 rounded-2xl bg-teal-100 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 font-bold text-xs text-left cursor-pointer"
                  >
                    Mock Tests
                  </button>
                  <a
                    href={getRoutePath('search')}
                    onClick={(e) => {
                      if (!isPlainLeftClick(e)) return;
                      setMobileCreateSheetOpen(false);
                      handleAnchorNavigate(e, 'search');
                    }}
                    className="min-h-12 p-3 rounded-2xl bg-blue-100 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100 font-bold text-xs text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>UP Board Smart Search</span>
                  </a>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* FLOATING CARTOON AI ASSISTANT (STUDENT VIEWS ONLY — avoids overlap with Admin JARVIS HUD) */}
      {currentView !== 'admin' &&
        currentView !== 'admin-login' &&
        !(
          currentView === 'normal' &&
          (activeStudentSection === 'ai_teacher' || activeStudentSection === 'scanner')
        ) && (
        <FloatingAiAssistant
          highContrast={prefs.highContrastBorders}
          prefs={prefs}
          audioState={audioState}
          boardId={selectedBoardId}
          classLevel={selectedClass}
          streamId={selectedStreamId}
          language={prefs.speechLanguage === 'hi-IN' ? 'hi' : 'en'}
          onAnnounce={announce}
          onStartAudio={(id, title, text, _audioUrl, sourceType) =>
            handleStartTrack(id, title, text, undefined, sourceType ?? 'explanation')
          }
          onPauseAudio={handlePauseAudio}
          onResumeAudio={handleResumeAudio}
          onStopAudio={handleStopAudio}
        />
      )}

      {/* SHOPKEEPER-STYLE ONBOARDING GUIDE (ZERO QUOTA / LOCAL STORAGE ONLY) */}
      <AppGuideHelper
        currentView={currentView}
        isExamRunning={isExamRunning}
        highContrast={prefs.highContrastBorders}
        reducedMotion={prefs.reducedMotion === 'reduce'}
        ttsEnabled={prefs.ttsEnabled}
        audioState={audioState}
        openTrigger={appGuideTrigger}
        onNavigate={handleNavigate}
        onOpenStudentWorkspace={handleOpenStudentWorkspace}
        onAnnounce={announce}
        onStartAudio={(id, title, text, _audioUrl, sourceType) =>
          handleStartTrack(id, title, text, undefined, sourceType ?? 'explanation')
        }
        onStopAudio={handleStopAudio}
      />
    </div>
    </AdManagerProvider>
  );
}
