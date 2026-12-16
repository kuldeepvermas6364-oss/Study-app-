import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  deleteStudentPushSubscriptionApi,
  fetchStudentNotificationPreferences,
  saveStudentPushSubscriptionApi,
  updateStudentNotificationPreferencesApi,
} from '../../services/apiClient.ts';
import {
  coordinatedSpeechBridge,
  type VoiceOptionSummary,
} from '../../services/audioPlaybackController.ts';
import {
  getBrowserNotificationPermission,
  loadStoredNotificationPrefs,
  requestBrowserNotificationPermissionExplicitly,
  saveStoredNotificationPrefs,
  subscribeBrowserToPush,
  type BrowserNotificationPermissionState,
} from '../../services/browserNotificationBridge.ts';
import {
  ALLOWED_PLAYBACK_SPEEDS,
  clampPlaybackSpeed,
  setAudioFeedbackEnabled,
  setAudioInterruptionPolicy,
  setAutoNextLesson,
  setQuietLearningMode,
  setReadingPreference,
  setReducedMotion,
  setTextScale,
  setThemeMode,
  setTtsEnabled,
  setVoiceNavigationEnabled,
} from '../../shared/domain/accessibility.ts';
import { createDefaultNotificationPreferences } from '../../shared/domain/notifications.ts';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import type {
  AccessibilityPreferences,
  AudioInterruptionPolicy,
  PlaybackSpeed,
  ReadingPreference,
  ReducedMotionPreference,
  TextScaleOption,
  ThemeMode,
} from '../../shared/types/accessibility.ts';
import type {
  NotificationDeliveryFrequency,
  NotificationPushStatus,
  StudentNotificationPreferences,
} from '../../shared/types/notifications.ts';
import { SurfacePanel } from '../design-system/Card.tsx';

interface SettingsPanelProps {
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  onUpdatePrefs: (next: AccessibilityPreferences) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

export function SettingsPanel({
  prefs,
  highContrast,
  onUpdatePrefs,
  onAnnounce,
}: SettingsPanelProps) {
  const { user, getFreshToken } = useAuth();
  const [availableVoices, setAvailableVoices] = useState<VoiceOptionSummary[]>([]);
  const [voiceStatusNote, setVoiceStatusNote] = useState<string>('');

  // Prompt 13: Notification & Quiet Hours State
  const [notifPrefs, setNotifPrefs] = useState<StudentNotificationPreferences>(() => {
    const stored = loadStoredNotificationPrefs();
    return stored ?? createDefaultNotificationPreferences();
  });
  const [notifStatusMsg, setNotifStatusMsg] = useState<string | null>(null);
  const [browserPerm, setBrowserPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [pushConfig, setPushConfig] = useState<NotificationPushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const loadNotificationSettings = useCallback(async () => {
    try {
      const pubRes = await fetch('/api/notifications/push-config');
      if (pubRes.ok) {
        const parsedPub = await readSafeJsonResponse<{
          webPushConfigured: boolean;
          vapidPublicKey: string | null;
        }>(pubRes, 'Push config');
        if (parsedPub.ok && parsedPub.data) {
          const pubData = parsedPub.data;
          setPushConfig((prev) => ({
            webPushConfigured: pubData.webPushConfigured,
            vapidPublicKey: pubData.vapidPublicKey,
            subscribedCount: prev?.subscribedCount ?? 0,
            subscriptions: prev?.subscriptions ?? [],
          }));
        }
      }
    } catch {
      // Non-blocking
    }

    if (!user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      const [prefRes, subRes] = await Promise.all([
        fetchStudentNotificationPreferences(token),
        fetch('/api/notifications/push-subscription', {
          headers: { Authorization: `Bearer ${token}` },
        }).then(async (r) => {
          if (!r.ok) return null;
          const parsedSub = await readSafeJsonResponse<{ pushStatus?: NotificationPushStatus }>(
            r,
            'Push subscription'
          );
          return parsedSub.ok ? parsedSub.data : null;
        }),
      ]);
      setNotifPrefs(prefRes.preferences);
      saveStoredNotificationPrefs(prefRes.preferences);
      if (subRes?.pushStatus) {
        setPushConfig(subRes.pushStatus);
      }
    } catch {
      // Fallback to localStorage copy
    }
  }, [user, getFreshToken]);

  useEffect(() => {
    void loadNotificationSettings();
  }, [loadNotificationSettings]);

  const applyNotifPrefPatch = async (
    patch: Partial<StudentNotificationPreferences>,
    announceText: string
  ) => {
    const optimistic: StudentNotificationPreferences = {
      ...notifPrefs,
      ...patch,
      quietHours: patch.quietHours ? patch.quietHours : notifPrefs.quietHours,
      essentialSecurityAlwaysEnabled: true,
      updatedAt: new Date().toISOString(),
    };
    setNotifPrefs(optimistic);
    saveStoredNotificationPrefs(optimistic);
    setNotifStatusMsg(announceText);
    onAnnounce(announceText, 'navigation');

    if (user) {
      const token = await getFreshToken().catch(() => null);
      if (token) {
        try {
          const saved = await updateStudentNotificationPreferencesApi(token, patch);
          setNotifPrefs(saved.preferences);
          saveStoredNotificationPrefs(saved.preferences);
        } catch {
          // Local copy preserved
        }
      }
    }
  };

  const handleEnableBrowserAlertsClick = async () => {
    const result = await requestBrowserNotificationPermissionExplicitly();
    setBrowserPerm(result);
    if (result === 'granted') {
      setNotifStatusMsg('Browser notifications enabled.');
      onAnnounce('Browser notifications enabled.', 'navigation');

      if (user && pushConfig?.webPushConfigured && pushConfig.vapidPublicKey) {
        setPushBusy(true);
        try {
          const subRes = await subscribeBrowserToPush(pushConfig.vapidPublicKey);
          if (subRes.ok && subRes.subscription) {
            const token = await getFreshToken().catch(() => null);
            if (token) {
              const saved = await saveStudentPushSubscriptionApi(token, subRes.subscription);
              setPushConfig(saved.pushStatus);
              setNotifStatusMsg('Browser alerts & PWA push notifications active for this device.');
            }
          } else if (subRes.error) {
            setNotifStatusMsg(subRes.error);
          }
        } finally {
          setPushBusy(false);
        }
      }
    } else if (result === 'denied') {
      setNotifStatusMsg(
        'Browser notifications are blocked in browser site settings. VidyaSetu will not prompt again automatically.'
      );
    }
  };

  const handleDisablePushDevice = async () => {
    if (!user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    setPushBusy(true);
    try {
      const res = await deleteStudentPushSubscriptionApi(token);
      setPushConfig(res.pushStatus);
      setNotifStatusMsg('Device removed from PWA push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    const load = () => {
      const list = coordinatedSpeechBridge.listVoices(prefs.speechLanguage);
      setAvailableVoices(list.slice(0, 16));
      const resolution = coordinatedSpeechBridge.resolveVoice(
        prefs.speechLanguage,
        prefs.preferredVoiceLabel
      );
      setVoiceStatusNote(resolution.notice);
    };
    load();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = load;
      return () => {
        window.speechSynthesis.onvoiceschanged = null;
      };
    }
  }, [prefs.speechLanguage, prefs.preferredVoiceLabel]);

  const toggleVoiceNav = () => {
    const next = !prefs.voiceNavigationEnabled;
    onUpdatePrefs(setVoiceNavigationEnabled(prefs, next));
    onAnnounce(
      next
        ? 'Audio navigation enabled. OS screen reader support remains active.'
        : 'Audio navigation disabled. Android TalkBack and screen readers remain fully active.',
      'navigation'
    );
  };

  const toggleTts = () => {
    const next = !prefs.ttsEnabled;
    if (!next) {
      coordinatedSpeechBridge.stopAll();
    }
    onUpdatePrefs(setTtsEnabled(prefs, next));
    onAnnounce(`Text-to-Speech turned ${next ? 'on' : 'off'}.`, 'navigation');
  };

  const toggleAutoNext = () => {
    const next = !prefs.autoNextLesson;
    onUpdatePrefs(setAutoNextLesson(prefs, next));
    onAnnounce(`Auto-next lesson turned ${next ? 'on' : 'off'}.`, 'navigation');
  };

  const toggleQuietLearning = () => {
    const next = !prefs.quietLearningMode;
    onUpdatePrefs(setQuietLearningMode(prefs, next));
    onAnnounce(`Quiet Learning mode turned ${next ? 'on' : 'off'}.`, 'navigation');
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="settings-heading" className="space-y-6">
        <div className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-4">
          <h2 id="settings-heading" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
            Accessibility, Audio &amp; Display Settings
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Every preference is strictly user-controlled and never disables Android TalkBack, VoiceOver, or NVDA.
          </p>
        </div>

        {/* Group 1: Audio & Voice Navigation */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Audio Navigation, Speech &amp; Quiet Learning Rules
          </h3>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {/* 1. Audio Navigation ON/OFF */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  1. Voice Navigation &amp; Commands
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Turning OFF never disables Android TalkBack or screen readers.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleVoiceNav}
                aria-pressed={prefs.voiceNavigationEnabled}
                aria-label="Toggle Voice Navigation"
                className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  prefs.voiceNavigationEnabled
                    ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.voiceNavigationEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* 2. Text-to-Speech ON/OFF */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  2. Text-to-Speech Playback
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Optional narration for notes, PDFs, formulas, study tasks, and PYQs.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleTts}
                aria-pressed={prefs.ttsEnabled}
                aria-label="Toggle Text-to-Speech"
                className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  prefs.ttsEnabled
                    ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.ttsEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* 3. Voice Selection */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start py-4">
              <label
                htmlFor="settings-voice-select"
                className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                3. Voice Selection
              </label>
              <div className="md:col-span-7 space-y-1.5">
                <select
                  id="settings-voice-select"
                  value={prefs.preferredVoiceLabel}
                  onChange={(e) => {
                    onUpdatePrefs({ ...prefs, preferredVoiceLabel: e.target.value });
                    onAnnounce(`Selected voice ${e.target.value}.`, 'navigation');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="System Default (Academic)">System Default (Auto-Match Language)</option>
                  {availableVoices.map((v, idx) => (
                    <option
                      key={v.voiceURI ? `settings-voice-${v.voiceURI}` : `settings-voice-${v.name}-${v.lang}-${idx}`}
                      value={v.name}
                    >
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
                {voiceStatusNote && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400" role="status">
                    {voiceStatusNote}
                  </p>
                )}
              </div>
            </div>

            {/* 4. Language Selection */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-4">
              <label
                htmlFor="settings-language-select"
                className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                4. Speech &amp; Voice Recognition Language
              </label>
              <div className="md:col-span-7">
                <select
                  id="settings-language-select"
                  value={prefs.speechLanguage}
                  onChange={(e) => {
                    const lang = e.target.value as 'en-IN' | 'hi-IN';
                    onUpdatePrefs({ ...prefs, speechLanguage: lang });
                    onAnnounce(`Language set to ${lang === 'hi-IN' ? 'Hindi' : 'English'}.`, 'navigation');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="en-IN">English (India) — en-IN</option>
                  <option value="hi-IN">Hindi (India / Devanagari) — hi-IN</option>
                </select>
              </div>
            </div>

            {/* 5. Speech Speed */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-4">
              <div className="md:col-span-5 flex items-center gap-3">
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  5. Speech Speed
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {prefs.readingSpeed}x
                </span>
              </div>
              <div
                role="group"
                aria-label="Speech speed selection"
                className="md:col-span-7 grid grid-cols-3 sm:grid-cols-6 gap-1.5"
              >
                {ALLOWED_PLAYBACK_SPEEDS.map((spd: PlaybackSpeed) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      const clamped = clampPlaybackSpeed(spd);
                      onUpdatePrefs({ ...prefs, readingSpeed: clamped });
                      onAnnounce(`Speech speed set to ${clamped}x.`, 'navigation');
                    }}
                    aria-pressed={prefs.readingSpeed === spd}
                    className={`min-h-11 px-2 py-2 rounded-lg text-xs font-mono tabular-nums whitespace-nowrap cursor-pointer ${
                      prefs.readingSpeed === spd
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* 6. Auto-Next Lesson ON/OFF */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  6. Auto-Next Lesson
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Off by default. Audio stops cleanly after each lesson unless explicitly enabled.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleAutoNext}
                aria-pressed={prefs.autoNextLesson}
                aria-label="Toggle Auto-Next Lesson"
                className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  prefs.autoNextLesson
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.autoNextLesson ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* 7. Quiet Learning ON/OFF */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  7. Quiet Learning Mode
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Zero background music, zero promotional sounds, and suppresses non-critical announcements during lessons while keeping TalkBack active.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleQuietLearning}
                aria-pressed={prefs.quietLearningMode}
                aria-label="Toggle Quiet Learning Mode"
                className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  prefs.quietLearningMode
                    ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.quietLearningMode ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* 8. Reading Structure Preference & Audio Feedback */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start py-4">
              <label
                htmlFor="settings-reading-pref"
                className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                8. Reading Structure &amp; Command Feedback
              </label>
              <div className="md:col-span-7 space-y-3">
                <select
                  id="settings-reading-pref"
                  value={prefs.readingPreference}
                  onChange={(e) => {
                    const nextPref = e.target.value as ReadingPreference;
                    onUpdatePrefs(setReadingPreference(prefs, nextPref));
                    onAnnounce('Reading structure preference updated.', 'navigation');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="structured_sections">
                    Structured Headings &amp; Paragraphs (Announce sections)
                  </option>
                  <option value="continuous_document">
                    Continuous Document Narration
                  </option>
                </select>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-slate-300">
                    Audio Feedback Confirmations for Voice Commands
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !prefs.audioFeedbackEnabled;
                      onUpdatePrefs(setAudioFeedbackEnabled(prefs, next));
                      onAnnounce(`Audio feedback ${next ? 'enabled' : 'disabled'}.`, 'navigation');
                    }}
                    aria-pressed={prefs.audioFeedbackEnabled}
                    aria-label="Toggle Audio Feedback Confirmations"
                    className={`min-h-10 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      prefs.audioFeedbackEnabled
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {prefs.audioFeedbackEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Group 2: Visual Comfort, Motion & Interruption Preferences */}
        <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Visual Comfort, Motion &amp; Screen-Reader Protection
          </h3>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {/* Reduced Motion */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-4">
              <label
                htmlFor="settings-reduced-motion"
                className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                9. Reduced Motion
              </label>
              <div className="md:col-span-7">
                <select
                  id="settings-reduced-motion"
                  value={prefs.reducedMotion}
                  onChange={(e) => {
                    const val = e.target.value as ReducedMotionPreference;
                    onUpdatePrefs(setReducedMotion(prefs, val));
                    onAnnounce(`Reduced motion preference set to ${val}.`, 'navigation');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="system">Follow System Setting</option>
                  <option value="reduce">Always Reduce Motion</option>
                </select>
              </div>
            </div>

            {/* Text Size */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-4">
              <span className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100">
                10. Text Size
              </span>
              <div role="group" aria-label="Settings text size" className="md:col-span-7 flex flex-wrap gap-2">
                {(
                  [
                    { key: 'standard', label: '100% Standard' },
                    { key: 'large', label: '112% Large' },
                    { key: 'xlarge', label: '125% Extra' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onUpdatePrefs(setTextScale(prefs, item.key as TextScaleOption));
                      onAnnounce(`Text size set to ${item.label}.`, 'navigation');
                    }}
                    aria-pressed={prefs.textScale === item.key}
                    className={`min-h-11 px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                      prefs.textScale === item.key
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* High Contrast */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  11. High Contrast Borders
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Strengthens panel and control boundaries for low-vision clarity.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !prefs.highContrastBorders;
                  onUpdatePrefs({ ...prefs, highContrastBorders: next });
                  onAnnounce(`High contrast borders turned ${next ? 'on' : 'off'}.`, 'navigation');
                }}
                aria-pressed={prefs.highContrastBorders}
                aria-label="Toggle High Contrast Borders"
                className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  prefs.highContrastBorders
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {prefs.highContrastBorders ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Color Theme */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center py-4">
              <span className="md:col-span-5 text-sm font-medium text-slate-900 dark:text-slate-100">
                12. Color Theme
              </span>
              <div role="group" aria-label="Settings theme selection" className="md:col-span-7 flex flex-wrap gap-2">
                {(['light', 'dark'] as const).map((mode: ThemeMode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      onUpdatePrefs(setThemeMode(prefs, mode));
                      onAnnounce(`Theme switched to ${mode} mode.`, 'navigation');
                    }}
                    aria-pressed={prefs.theme === mode}
                    className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold capitalize whitespace-nowrap cursor-pointer ${
                      prefs.theme === mode
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {mode} Mode
                  </button>
                ))}
              </div>
            </div>

            {/* Audio Interruption Policy */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start py-4">
              <div className="md:col-span-5 space-y-1">
                <label
                  htmlFor="settings-interruption-policy"
                  className="block text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  13. Audio Interruption Preferences
                </label>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Controls how voice commands behave while educational audio is playing.
                </p>
              </div>
              <div className="md:col-span-7">
                <select
                  id="settings-interruption-policy"
                  value={prefs.audioInterruptionPolicy}
                  onChange={(e) => {
                    const policy = e.target.value as AudioInterruptionPolicy;
                    onUpdatePrefs(setAudioInterruptionPolicy(prefs, policy));
                    onAnnounce('Audio interruption preference updated.', 'navigation');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="never_interrupt_lesson">
                    Never interrupt active lesson audio (pause manually before commands)
                  </option>
                  <option value="pause_for_voice_command">
                    Pause lesson cleanly when user triggers Voice Command input
                  </option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Group 3: Notification Preferences, Quiet Hours & Browser Alerts (Prompt 13) */}
        <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Notification Preferences, Quiet Hours &amp; Device Alerts
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                No promotional or marketing alerts. Active Audio lessons are never interrupted by chimes or popups.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void applyNotifPrefPatch(
                    {
                      examAlertsEnabled: true,
                      studyRemindersEnabled: true,
                      adminAnnouncementsEnabled: true,
                      newStudyMaterialEnabled: true,
                      testAnnouncementsEnabled: true,
                    },
                    'All optional study notifications enabled.'
                  )
                }
                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Enable All Optional
              </button>
              <button
                type="button"
                onClick={() =>
                  void applyNotifPrefPatch(
                    {
                      examAlertsEnabled: false,
                      studyRemindersEnabled: false,
                      adminAnnouncementsEnabled: false,
                      newStudyMaterialEnabled: false,
                      testAnnouncementsEnabled: false,
                    },
                    'All optional study notifications muted.'
                  )
                }
                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Disable All Optional
              </button>
            </div>
          </div>

          {notifStatusMsg && (
            <p
              role="status"
              className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200"
            >
              {notifStatusMsg}
            </p>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {(
              [
                {
                  key: 'examAlertsEnabled',
                  label: '14. Exam Alerts & Important Board Dates',
                  desc: 'Timetables, admit card releases, date changes, and deadline alerts.',
                },
                {
                  key: 'studyRemindersEnabled',
                  label: '15. Smart Study & Planner Reminders',
                  desc: 'Daily, weekly, and one-time revision goals synced with Study Planner.',
                },
                {
                  key: 'adminAnnouncementsEnabled',
                  label: '16. Admin & School Announcements',
                  desc: 'General academic updates from curriculum administrators.',
                },
                {
                  key: 'newStudyMaterialEnabled',
                  label: '17. New Notes, PDFs, Question Papers & PYQs',
                  desc: 'Notifies when new verified study materials are published for your board & class.',
                },
                {
                  key: 'testAnnouncementsEnabled',
                  label: '18. Practice & Mock Test Announcements',
                  desc: 'Notifies when new scheduled mock tests open for your subjects.',
                },
                {
                  key: 'soundEnabled',
                  label: '19. Notification Sound (Normal Mode Only)',
                  desc: 'Audible chimes are always suppressed during active Audio Mode playback and Quiet Hours.',
                },
                {
                  key: 'vibrationEnabled',
                  label: '20. Device Vibration Alerts (Supported Mobile Devices)',
                  desc: 'Respects Quiet Hours and distraction-free Audio learning.',
                },
              ] as const
            ).map((row) => {
              const active = Boolean(notifPrefs[row.key]);
              return (
                <div key={row.key} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                  <div className="space-y-0.5 max-w-xl">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{row.label}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{row.desc}</p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={`Toggle ${row.label}`}
                    onClick={() =>
                      void applyNotifPrefPatch(
                        { [row.key]: !active },
                        `${row.label.replace(/^\d+\.\s*/, '')} turned ${!active ? 'on' : 'off'}.`
                      )
                    }
                    className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {active ? 'ON' : 'OFF'}
                  </button>
                </div>
              );
            })}

            {/* Quiet Hours */}
            <div className="py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5 max-w-xl">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    21. Quiet Hours / Study Focus Mode Schedule
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Automatically suppresses non-essential chimes and popups during your chosen hours (supports overnight schedules like 22:00 to 07:00).
                  </p>
                </div>
                <button
                  type="button"
                  aria-pressed={notifPrefs.quietHours.enabled}
                  aria-label="Toggle Quiet Hours"
                  onClick={() =>
                    void applyNotifPrefPatch(
                      {
                        quietHours: {
                          ...notifPrefs.quietHours,
                          enabled: !notifPrefs.quietHours.enabled,
                        },
                      },
                      `Quiet Hours ${!notifPrefs.quietHours.enabled ? 'enabled' : 'disabled'}.`
                    )
                  }
                  className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    notifPrefs.quietHours.enabled
                      ? 'bg-indigo-700 text-white dark:bg-indigo-400 dark:text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {notifPrefs.quietHours.enabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 space-y-1 block">
                  <span>Quiet Start Time</span>
                  <input
                    type="time"
                    value={notifPrefs.quietHours.startTime}
                    onChange={(e) =>
                      void applyNotifPrefPatch(
                        {
                          quietHours: {
                            ...notifPrefs.quietHours,
                            startTime: e.target.value,
                          },
                        },
                        `Quiet Hours start time set to ${e.target.value}.`
                      )
                    }
                    className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </label>

                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 space-y-1 block">
                  <span>Quiet End Time</span>
                  <input
                    type="time"
                    value={notifPrefs.quietHours.endTime}
                    onChange={(e) =>
                      void applyNotifPrefPatch(
                        {
                          quietHours: {
                            ...notifPrefs.quietHours,
                            endTime: e.target.value,
                          },
                        },
                        `Quiet Hours end time set to ${e.target.value}.`
                      )
                    }
                    className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </label>
              </div>
            </div>

            {/* Delivery Frequency & Timezone */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-4">
              <div className="space-y-1">
                <label
                  htmlFor="notif-frequency-select"
                  className="block text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  22. Notification Delivery Frequency
                </label>
                <select
                  id="notif-frequency-select"
                  value={notifPrefs.frequency}
                  onChange={(e) =>
                    void applyNotifPrefPatch(
                      { frequency: e.target.value as NotificationDeliveryFrequency },
                      'Notification delivery frequency updated.'
                    )
                  }
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="instant">Instant (Deliver when published or due)</option>
                  <option value="daily_digest">Daily Summary Digest</option>
                  <option value="important_only">Important &amp; Urgent Exam Alerts Only</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="notif-timezone-select"
                  className="block text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  23. Timezone for Deadlines &amp; Reminders
                </label>
                <select
                  id="notif-timezone-select"
                  value={notifPrefs.timezone}
                  onChange={(e) =>
                    void applyNotifPrefPatch(
                      { timezone: e.target.value },
                      `Notification timezone set to ${e.target.value}.`
                    )
                  }
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option>
                  <option value="UTC">UTC</option>
                  <option value="Asia/Dubai">Gulf Standard Time (Asia/Dubai)</option>
                  <option value="Asia/Singapore">Singapore Time (Asia/Singapore)</option>
                </select>
              </div>
            </div>

            {/* Essential Security Notice Clarity */}
            <div className="py-3.5 text-xs text-slate-600 dark:text-slate-400">
              <strong className="text-slate-800 dark:text-slate-200">
                Essential Account Security Alerts:
              </strong>{' '}
              Password resets, sign-in verification, and role-change alerts remain enabled for account safety even when optional notifications are muted.
            </div>

            {/* Explicit Browser Notification & PWA Push Subscription Control */}
            <div className="py-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 max-w-xl">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    24. Browser &amp; PWA Device Notification Permission
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Permission is only requested when you click this button. Status:{' '}
                    <strong className="capitalize">{browserPerm}</strong>.
                    {pushConfig && !pushConfig.webPushConfigured && (
                      <span>
                        {' '}
                        Background server Web Push awaits server VAPID keys (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`); foreground &amp; service-worker alerts still work when granted.
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {browserPerm === 'denied' ? (
                    <span className="px-3 py-2 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs font-semibold">
                      Blocked in Browser Settings
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleEnableBrowserAlertsClick()}
                      className="min-h-11 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      {browserPerm === 'granted'
                        ? pushBusy
                          ? 'Syncing...'
                          : 'Browser Alerts Permitted'
                        : 'Enable Browser Alerts'}
                    </button>
                  )}

                  {pushConfig && pushConfig.subscribedCount > 0 && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleDisablePushDevice()}
                      className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Remove Push Device ({pushConfig.subscribedCount})
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </SurfacePanel>
    </div>
  );
}
