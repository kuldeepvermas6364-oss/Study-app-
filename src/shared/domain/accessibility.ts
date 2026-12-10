/**
 * Pure Accessibility State Logic
 * Enforces the critical rule: turning off in-app voice navigation must NEVER
 * disable OS screen readers (TalkBack, VoiceOver, NVDA, JAWS).
 */

import type {
  AccessibilityPreferences,
  AudioInterruptionPolicy,
  FontPreference,
  PlaybackSpeed,
  ReadingPreference,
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
    quietLearningMode: true,
    audioFeedbackEnabled: true,
    readingPreference: 'structured_sections',
    aiVoiceRepliesEnabled: true,
    autoSpeakAiReplies: true,
    speechRecognitionEnabled: true,
    audioVolume: 90,
    fontPreference: 'inter_noto_balanced',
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

export function setQuietLearningMode(
  prefs: AccessibilityPreferences,
  quietLearningMode: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    quietLearningMode,
    suppressNonCriticalAnnouncementsDuringAudio: quietLearningMode,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setAudioFeedbackEnabled(
  prefs: AccessibilityPreferences,
  audioFeedbackEnabled: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    audioFeedbackEnabled,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setReadingPreference(
  prefs: AccessibilityPreferences,
  readingPreference: ReadingPreference
): AccessibilityPreferences {
  return {
    ...prefs,
    readingPreference,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setAiVoiceRepliesEnabled(
  prefs: AccessibilityPreferences,
  aiVoiceRepliesEnabled: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    aiVoiceRepliesEnabled,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setAutoSpeakAiReplies(
  prefs: AccessibilityPreferences,
  autoSpeakAiReplies: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    autoSpeakAiReplies,
    osScreenReaderCompatibilityActive: true,
  };
}

export function setSpeechRecognitionEnabled(
  prefs: AccessibilityPreferences,
  speechRecognitionEnabled: boolean
): AccessibilityPreferences {
  return {
    ...prefs,
    speechRecognitionEnabled,
    osScreenReaderCompatibilityActive: true,
  };
}

export function clampAudioVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 90;
  return Math.max(0, Math.min(100, Math.round(volume)));
}

export function setAudioVolume(
  prefs: AccessibilityPreferences,
  volume: number
): AccessibilityPreferences {
  return {
    ...prefs,
    audioVolume: clampAudioVolume(volume),
    osScreenReaderCompatibilityActive: true,
  };
}

export function setFontPreference(
  prefs: AccessibilityPreferences,
  fontPreference: FontPreference
): AccessibilityPreferences {
  return {
    ...prefs,
    fontPreference,
    osScreenReaderCompatibilityActive: true,
  };
}

export function clampPlaybackSpeed(speed: number): PlaybackSpeed {
  const nearest = ALLOWED_PLAYBACK_SPEEDS.reduce((prev, curr) =>
    Math.abs(curr - speed) < Math.abs(prev - speed) ? curr : prev
  );
  return nearest;
}
