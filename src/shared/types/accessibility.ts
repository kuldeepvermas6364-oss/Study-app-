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

export type ReadingPreference = 'structured_sections' | 'continuous_document';

export type FontPreference = 'inter_noto_balanced' | 'high_readability_relaxed';

export type AudioSourceType =
  | 'audio_lesson'
  | 'note'
  | 'pdf'
  | 'ocr'
  | 'pyq'
  | 'question'
  | 'explanation'
  | 'test_instruction'
  | 'study_planner'
  | 'progress_summary'
  | 'voice_feedback';

export type AudioDashboardTab =
  | 'continue'
  | 'subjects'
  | 'chapters'
  | 'notes'
  | 'pdfs'
  | 'audio_lessons'
  | 'videos'
  | 'pyq'
  | 'practice'
  | 'tests'
  | 'scanner'
  | 'planner'
  | 'bookmarks'
  | 'history'
  | 'ai_teacher'
  | 'notifications'
  | 'settings';

export type StudentSectionId =
  | 'home'
  | 'classes'
  | 'subjects'
  | 'study_material'
  | 'videos'
  | 'notes'
  | 'pyq'
  | 'practice'
  | 'scanner'
  | 'ai_teacher'
  | 'planner'
  | 'notifications'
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
  /**
   * Distraction-free Quiet Learning Mode (no background music, no chatter, respects TalkBack).
   */
  quietLearningMode: boolean;
  /**
   * Controls brief spoken feedback confirmations for voice commands when idle.
   */
  audioFeedbackEnabled: boolean;
  /**
   * Controls structured heading/section pausing vs continuous paragraph flow.
   */
  readingPreference: ReadingPreference;
  /**
   * Unified control for AI Voice Replies across Floating AI Assistant & AI Study Assistant.
   */
  aiVoiceRepliesEnabled: boolean;
  /**
   * Automatically speak new AI answers when TTS and AI Voice Replies are enabled.
   */
  autoSpeakAiReplies: boolean;
  /**
   * Explicit opt-in microphone speech recognition permission setting.
   */
  speechRecognitionEnabled: boolean;
  /**
   * Output audio/TTS volume percentage (0 to 100).
   */
  audioVolume: number;
  /**
   * Preferred typography layout spacing across student study views.
   */
  fontPreference: FontPreference;
}

export type VoiceIntentType =
  | 'OPEN_CLASS'
  | 'OPEN_SUBJECT'
  | 'OPEN_SECTION'
  | 'OPEN_AUDIO_TAB'
  | 'READ_CHAPTER'
  | 'NEXT_CHAPTER'
  | 'PREVIOUS_CHAPTER'
  | 'START_READING'
  | 'PAUSE_READING'
  | 'RESUME_READING'
  | 'NEXT_QUESTION'
  | 'PREVIOUS_ITEM'
  | 'NEXT_PAGE'
  | 'PREVIOUS_PAGE'
  | 'REPEAT_QUESTION'
  | 'READ_ANSWER'
  | 'CHANGE_SPEED'
  | 'SELECT_ANSWER'
  | 'CONFIRM_ACTION'
  | 'CANCEL_ACTION'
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
  targetAudioTab?: AudioDashboardTab;
  targetChapterNumber?: number;
  targetSpeed?: PlaybackSpeed;
  speedDelta?: 'faster' | 'slower';
  targetOptionIndex?: number;
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
  pendingActionKey?: 'submit_test' | 'delete_saved_item';
  spokenFeedback: string;
}
