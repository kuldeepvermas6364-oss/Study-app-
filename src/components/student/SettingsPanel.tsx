import { useEffect, useState } from 'react';
import { coordinatedSpeechBridge } from '../../services/audioPlaybackController.ts';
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
import type {
  AccessibilityPreferences,
  AudioInterruptionPolicy,
  PlaybackSpeed,
  ReadingPreference,
  ReducedMotionPreference,
  TextScaleOption,
  ThemeMode,
} from '../../shared/types/accessibility.ts';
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
  const [availableVoices, setAvailableVoices] = useState<Array<{ name: string; lang: string }>>([]);
  const [voiceStatusNote, setVoiceStatusNote] = useState<string>('');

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
                  {availableVoices.map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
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
      </SurfacePanel>
    </div>
  );
}
