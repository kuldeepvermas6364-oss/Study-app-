/**
 * Pure Accessibility State Logic
 * Enforces the critical rule: turning off in-app voice navigation must NEVER
 * disable OS screen readers (TalkBack, VoiceOver, NVDA, JAWS).
 */

import type {
  AccessibilityPreferences,
  AudioInterruptionPolicy,
  PlaybackSpeed,
  ReducedMotionPreference,
  TextScaleOption,
  ThemeMode,
} from '../types/accessibility.ts';

export const ALLOWED_PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [
  0.75, 1, 1.25, 1.5, 1.75, 2,
] as const;

export function createDefaultAccessibilityPreferences(): AccessibilityPreferences {
  return {
    theme: 'light',
    textScale: 'standard',
    highContrastBorders: false,
    reducedMotion: 'system',
    voiceNavigationEnabled: true,
    ttsEnabled: true,
    osScreenReaderCompatibilityActive: true,
    readingSpeed: 1,
    speechLanguage: 'en-IN',
    preferredVoiceLabel: 'System Default (Academic)',
    autoNextLesson: false,
    audioInterruptionPolicy: 'never_interrupt_lesson',
    suppressNonCriticalAnnouncementsDuringAudio: true,
  };
}

export function setVoiceNavigationEnabled(
  prefs: AccessibilityPreferences,
  enabled: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    voiceNavigationEnabled: enabled,
    // Invariant: OS screen reader compatibility cannot be turned off by app voice nav settings.
    osScreenReaderCompatibilityActive: true,
  };
}

export function setTtsEnabled(
  prefs: AccessibilityPreferences,
  enabled: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    ttsEnabled: enabled,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setThemeMode(
  prefs: AccessibilityPreferences,
  theme: ThemeMode
): AccessibilityPreferences {
  return {
    ...prefs,
    theme,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setTextScale(
  prefs: AccessibilityPreferences,
  textScale: TextScaleOption
): AccessibilityPreferences {
  return {
    ...prefs,
    textScale,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setReducedMotion(
  prefs: AccessibilityPreferences,
  reducedMotion: ReducedMotionPreference
): AccessibilityPreferences {
  return {
    ...prefs,
    reducedMotion,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setAutoNextLesson(
  prefs: AccessibilityPreferences,
  autoNextLesson: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    autoNextLesson,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setAudioInterruptionPolicy(
  prefs: AccessibilityPreferences,
  audioInterruptionPolicy: AudioInterruptionPolicy
): AccessibilityPreferences {
  return {
    ...prefs,
    audioInterruptionPolicy,
    osScreenReaderCompatibilityActive: true,
  };
}

export function clampPlaybackSpeed(speed: number): PlaybackSpeed {
  const nearest = ALLOWED_PLAYBACK_SPEEDS.reduce((prev, curr) =>
    Math.abs(curr - speed) < Math.abs(prev - speed) ? curr : prev
  );
  return nearest;
}
