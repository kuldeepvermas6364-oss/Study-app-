/**
 * Shared Accessibility, Settings & Audio Learning Types
 */

export type ThemeMode = 'light' | 'dark';

export type TextScaleOption = 'standard' | 'large' | 'xlarge';

export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 1.75 | 2;

export type ReducedMotionPreference = 'system' | 'reduce';

export type AudioInterruptionPolicy =
  | 'never_interrupt_lesson'
  | 'pause_for_voice_command';

export type StudentSectionId =
  | 'home'
  | 'classes'
  | 'subjects'
  | 'notes'
  | 'pyq'
  | 'practice'
  | 'profile'
  | 'settings';

export interface AccessibilityPreferences {
  theme: ThemeMode;
  textScale: TextScaleOption;
  highContrastBorders: boolean;
  reducedMotion: ReducedMotionPreference;
  /**
   * Built-in application voice navigation ON/OFF switch.
   * Turning this OFF must NEVER disable OS screen readers (TalkBack, VoiceOver, NVDA, JAWS).
   */
  voiceNavigationEnabled: boolean;
  /**
   * Text-to-Speech ON/OFF switch (optional in Normal Mode, user-controlled).
   */
  ttsEnabled: boolean;
  /**
   * Always remains true so semantic landmarks, keyboard focus, and ARIA live regions remain active.
   */
  osScreenReaderCompatibilityActive: true;
  readingSpeed: PlaybackSpeed;
  speechLanguage: 'en-IN' | 'hi-IN';
  preferredVoiceLabel: string;
  /**
   * Must remain false by default; never autoplay the next lesson unless explicitly enabled.
   */
  autoNextLesson: boolean;
  audioInterruptionPolicy: AudioInterruptionPolicy;
  suppressNonCriticalAnnouncementsDuringAudio: boolean;
}

export type VoiceIntentType =
  | 'OPEN_CLASS'
  | 'OPEN_SUBJECT'
  | 'OPEN_SECTION'
  | 'READ_CHAPTER'
  | 'NEXT_QUESTION'
  | 'REPEAT_QUESTION'
  | 'READ_ANSWER'
  | 'GO_BACK'
  | 'STOP_READING'
  | 'TOGGLE_VOICE_NAV'
  | 'UNKNOWN';

export interface ParsedVoiceCommand {
  rawTranscript: string;
  normalized: string;
  intent: VoiceIntentType;
  targetClassLevel?: 10 | 12;
  targetSubjectName?: string;
  targetSection?: StudentSectionId;
  targetChapterNumber?: number;
  spokenFeedback: string;
}
