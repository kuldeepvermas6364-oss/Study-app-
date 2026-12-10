/**
 * Context-Aware Voice Command Parser for Audio Learning Mode
 * Supports Audio Dashboard views, class/subject/chapter/PDF/PYQ/practice navigation,
 * playback controls, reading speed, answer selection, and confirmation prompts.
 */

import type {
  AudioDashboardTab,
  ParsedVoiceCommand,
  PlaybackSpeed,
  StudentSectionId,
} from '../types/accessibility.ts';
import { clampPlaybackSpeed } from './accessibility.ts';

export type VoiceCommandContext =
  | 'home'
  | 'subjects'
  | 'chapters'
  | 'notes'
  | 'pdf'
  | 'audio_lessons'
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

export const SUPPORTED_VOICE_COMMAND_EXAMPLES: readonly string[] = [
  'Open Home',
  'Open Subjects',
  'Open Chapters',
  'Open Notes',
  'Open PDF',
  'Open Audio Lessons',
  'Open PYQs',
  'Open Practice Questions',
  'Open Tests',
  'Open Scanner',
  'Open Study Planner',
  'Open Bookmarks',
  'Open Learning History',
  'Open AI Teacher',
  'Open Notifications',
  'Open Audio Settings',
  'Open Class 10',
  'Open Class 12',
  'Read Chapter 1',
  'Go to Next Chapter',
  'Read This Page',
  'Pause Reading',
  'Resume Reading',
  'Next Paragraph',
  'Next Page',
  'Next Question',
  'Repeat',
  'Increase Speed',
  'Go Back',
  'Stop Reading',
] as const;

const SECTION_KEYWORDS: Record<string, StudentSectionId> = {
  home: 'home',
  dashboard: 'home',
  classes: 'classes',
  class: 'classes',
  subjects: 'subjects',
  subject: 'subjects',
  notes: 'notes',
  reading: 'notes',
  pyq: 'pyq',
  pyqs: 'pyq',
  practice: 'practice',
  tests: 'practice',
  test: 'practice',
  scanner: 'scanner',
  scan: 'scanner',
  camera: 'scanner',
  profile: 'profile',
  notifications: 'notifications',
  alerts: 'notifications',
  reminders: 'notifications',
  settings: 'settings',
};

const AUDIO_TAB_ALIASES: Array<{ patterns: RegExp[]; tab: AudioDashboardTab; section?: StudentSectionId; label: string }> = [
  {
    patterns: [/continue\s+learning/, /^home$/, /audio\s+home/, /dashboard/],
    tab: 'continue',
    section: 'home',
    label: 'Continue Learning Home',
  },
  {
    patterns: [/^subjects?$/, /browse\s+subjects?/],
    tab: 'subjects',
    section: 'subjects',
    label: 'Browse Subjects',
  },
  {
    patterns: [/^chapters?$/, /browse\s+chapters?/],
    tab: 'chapters',
    label: 'Browse Chapters',
  },
  {
    patterns: [/^notes?$/, /listen\s+to\s+notes?/, /reading/],
    tab: 'notes',
    section: 'notes',
    label: 'Listen to Notes',
  },
  {
    patterns: [/^pdfs?$/, /listen\s+to\s+pdfs?/, /documents?/, /ocr/],
    tab: 'pdfs',
    label: 'Listen to PDFs',
  },
  {
    patterns: [/audio\s+lessons?/, /lessons?/],
    tab: 'audio_lessons',
    label: 'Audio Lessons',
  },
  {
    patterns: [/^pyqs?$/, /previous\s+year\s+questions?/],
    tab: 'pyq',
    section: 'pyq',
    label: 'Previous Year Questions',
  },
  {
    patterns: [/practice\s+questions?/, /^practice$/],
    tab: 'practice',
    label: 'Practice Questions',
  },
  {
    patterns: [/^tests?$/, /mock\s+exams?/],
    tab: 'tests',
    section: 'practice',
    label: 'Tests',
  },
  {
    patterns: [/smart\s+scanner/, /camera\s+scanner/, /^scanner$/, /^scan$/, /scan\s+page/],
    tab: 'scanner',
    section: 'scanner',
    label: 'Smart Scanner',
  },
  {
    patterns: [/study\s+planner/, /planner/, /study\s+plan/],
    tab: 'planner',
    label: 'Study Planner',
  },
  {
    patterns: [/^bookmarks?$/, /saved\s+items?/],
    tab: 'bookmarks',
    label: 'Bookmarks',
  },
  {
    patterns: [/learning\s+history/, /^history$/, /progress/],
    tab: 'history',
    label: 'Learning History',
  },
  {
    patterns: [/ai\s+teacher/, /ai\s+study\s+assistant/, /ai\s+assistant/, /study\s+assistant/, /^ai$/],
    tab: 'ai_teacher',
    section: 'ai_teacher',
    label: 'AI Study Assistant',
  },
  {
    patterns: [/^notifications?$/, /exam\s+alerts?/, /^alerts?$/, /important\s+dates?/, /^reminders?$/],
    tab: 'notifications',
    section: 'notifications',
    label: 'Notifications & Exam Alerts',
  },
  {
    patterns: [/audio\s+settings/, /^settings$/],
    tab: 'settings',
    section: 'settings',
    label: 'Audio Settings',
  },
];

function matchAudioTabPhrase(phrase: string): { tab: AudioDashboardTab; section?: StudentSectionId; label: string } | null {
  for (const entry of AUDIO_TAB_ALIASES) {
    if (entry.patterns.some((re) => re.test(phrase))) {
      return { tab: entry.tab, section: entry.section, label: entry.label };
    }
  }
  return null;
}

export function parseVoiceCommand(
  rawInput: string,
  context: VoiceCommandContext = 'home'
): ParsedVoiceCommand {
  const normalized = rawInput
    .normalize('NFC')
    .trim()
    .replace(/[.?!।]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();

  if (!normalized) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'UNKNOWN',
      spokenFeedback:
        'No voice command was detected. Say or enter a command such as "Open Subjects", "Read This Page", or "Stop Reading".',
    };
  }

  // Confirm or Cancel pending critical action
  if (/^(?:confirm|yes|yes confirm|proceed|confirm action)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CONFIRM_ACTION',
      spokenFeedback: 'Confirmed requested action.',
    };
  }
  if (/^(?:cancel|no|abort|nevermind|do not)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CANCEL_ACTION',
      spokenFeedback: 'Canceled pending action.',
    };
  }

  // Confirmation-gated important actions (submit test / delete bookmark)
  if (/^(?:submit\s+(?:the\s+)?test|finish\s+test)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CONFIRM_ACTION',
      requiresConfirmation: true,
      pendingActionKey: 'submit_test',
      confirmationPrompt: 'Are you sure you want to submit this test? Say "Confirm" or press Confirm Submit.',
      spokenFeedback: 'Confirmation required before submitting test. Say Confirm or press Cancel.',
    };
  }
  if (/^(?:delete|remove)\s+(?:this\s+)?(?:bookmark|saved\s+(?:item|content|note|plan))/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CONFIRM_ACTION',
      requiresConfirmation: true,
      pendingActionKey: 'delete_saved_item',
      confirmationPrompt: 'Are you sure you want to delete this saved item? Say "Confirm" to remove it.',
      spokenFeedback: 'Confirmation required before deleting saved content.',
    };
  }

  // Open Class 10 / Open Class 12
  const classMatch = normalized.match(/^(?:open|select|switch to|go to)\s+class\s+(10|12)\b/);
  if (classMatch) {
    const level = Number(classMatch[1]) as 10 | 12;
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'OPEN_CLASS',
      targetClassLevel: level,
      spokenFeedback: `Switched active class to Class ${level}.`,
    };
  }

  // Reject invalid class numbers explicitly
  const invalidClassMatch = normalized.match(/^(?:open|select|switch to|go to)\s+class\s+(\d+)\b/);
  if (invalidClassMatch) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'UNKNOWN',
      spokenFeedback: `Class ${invalidClassMatch[1]} is not supported. Only Class 10 and Class 12 are available.`,
    };
  }

  // Next / Previous Chapter explicitly
  if (/^(?:go to\s+)?next\s+chapter\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'NEXT_CHAPTER',
      spokenFeedback: 'Moving to the next chapter.',
    };
  }
  if (/^(?:go to\s+)?(?:previous|prev)\s+chapter\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'PREVIOUS_CHAPTER',
      spokenFeedback: 'Returning to the previous chapter.',
    };
  }

  // Explicit Page navigation
  if (/^(?:go to\s+)?next\s+page\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'NEXT_PAGE',
      spokenFeedback: 'Moved to the next page.',
    };
  }
  if (/^(?:go to\s+)?(?:previous|prev)\s+page\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'PREVIOUS_PAGE',
      spokenFeedback: 'Moved to the previous page.',
    };
  }

  // Playback Controls: Pause / Resume / Stop / Start / Read This Page
  if (/^(?:pause\s+reading|pause(?:\s+audio)?)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'PAUSE_READING',
      spokenFeedback: 'Audio reading paused.',
    };
  }
  if (/^(?:resume\s+reading|resume(?:\s+audio)?|continue\s+reading)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'RESUME_READING',
      spokenFeedback: 'Resumed audio reading.',
    };
  }
  if (/^(?:stop\s+reading|stop(?:\s+audio)?|mute)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'STOP_READING',
      spokenFeedback: 'Audio playback stopped. Screen reader compatibility remains active.',
    };
  }
  if (/^(?:read\s+this\s+page|read\s+page|start\s+reading|play(?:\s+audio)?|read\s+aloud|listen)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'START_READING',
      spokenFeedback: 'Starting reading for the current page.',
    };
  }

  // Reading Speed controls
  const exactSpeedMatch = normalized.match(/(?:set\s+)?(?:reading\s+)?speed\s+(?:to\s+)?(\d(?:\.\d+)?)\s*x?/);
  if (exactSpeedMatch) {
    const val = clampPlaybackSpeed(Number(exactSpeedMatch[1])) as PlaybackSpeed;
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CHANGE_SPEED',
      targetSpeed: val,
      spokenFeedback: `Reading speed set to ${val}x.`,
    };
  }
  if (/^(?:increase\s+speed|faster|speed\s+up|read\s+faster)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CHANGE_SPEED',
      speedDelta: 'faster',
      spokenFeedback: 'Increasing reading speed.',
    };
  }
  if (/^(?:decrease\s+speed|slower|slow\s+down|read\s+slower)$/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'CHANGE_SPEED',
      speedDelta: 'slower',
      spokenFeedback: 'Decreasing reading speed.',
    };
  }

  // Answer Selection commands (Option A/B/C/D or Option 1/2/3/4)
  const optionMatch = normalized.match(/^(?:select\s+|choose\s+)?(?:option\s+)?([a-d]|1|2|3|4)$/);
  if (optionMatch) {
    const tok = optionMatch[1];
    const map: Record<string, number> = { a: 0, '1': 0, b: 1, '2': 1, c: 2, '3': 2, d: 3, '4': 3 };
    const idx = map[tok] ?? 0;
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'SELECT_ANSWER',
      targetOptionIndex: idx,
      spokenFeedback: `Selected option ${String.fromCharCode(65 + idx)}.`,
    };
  }

  // Read Chapter N
  const chapterMatch = normalized.match(/^(?:read|open|play)\s+chapter\s+(\d+)\b/);
  if (chapterMatch) {
    const chapterNumber = Number(chapterMatch[1]);
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'READ_CHAPTER',
      targetChapterNumber: chapterNumber,
      spokenFeedback: `Chapter ${chapterNumber} selected. No published curriculum audio lesson is stored yet.`,
    };
  }

  // Context-Aware "Next" / "Previous" / Paragraphs / Questions
  if (normalized === 'next' || /^(?:next|skip)\s+(?:question|paragraph|item)\b/.test(normalized)) {
    if (normalized === 'next' && context === 'pdf') {
      return {
        rawTranscript: rawInput,
        normalized,
        intent: 'NEXT_PAGE',
        spokenFeedback: 'Moving to the next PDF page.',
      };
    }
    if (normalized === 'next' && context === 'chapters') {
      return {
        rawTranscript: rawInput,
        normalized,
        intent: 'NEXT_CHAPTER',
        spokenFeedback: 'Moving to the next chapter.',
      };
    }
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'NEXT_QUESTION',
      spokenFeedback:
        context === 'notes'
          ? 'Moving to the next paragraph.'
          : 'Next item requested. Moving to next available item.',
    };
  }

  if (
    normalized === 'previous' ||
    normalized === 'prev' ||
    /^(?:previous|prev)\s+(?:question|paragraph|item)\b/.test(normalized)
  ) {
    if ((normalized === 'previous' || normalized === 'prev') && context === 'pdf') {
      return {
        rawTranscript: rawInput,
        normalized,
        intent: 'PREVIOUS_PAGE',
        spokenFeedback: 'Returning to the previous PDF page.',
      };
    }
    if ((normalized === 'previous' || normalized === 'prev') && context === 'chapters') {
      return {
        rawTranscript: rawInput,
        normalized,
        intent: 'PREVIOUS_CHAPTER',
        spokenFeedback: 'Returning to the previous chapter.',
      };
    }
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'PREVIOUS_ITEM',
      spokenFeedback:
        context === 'notes'
          ? 'Returning to the previous paragraph.'
          : 'Moving to the previous item.',
    };
  }

  // Repeat
  if (
    /^repeat(?:\s+this)?(?:\s+(?:question|paragraph|page|lesson))?\b/.test(normalized) ||
    normalized === 'repeat'
  ) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'REPEAT_QUESTION',
      spokenFeedback: 'Repeating the active item from the beginning.',
    };
  }

  // Read the answer / explanation
  if (/^read(?:\s+the)?\s+(?:answer|explanation)\b/.test(normalized) || normalized === 'answer') {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'READ_ANSWER',
      spokenFeedback: 'Answer reading requested. No verified PYQ is active yet.',
    };
  }

  // Go back
  if (/^(?:go\s+back|back|previous\s+screen)\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'GO_BACK',
      spokenFeedback: 'Returned to the previous section.',
    };
  }

  // Open <Section / Audio Dashboard View>
  const navMatch = normalized.match(/^(?:open|go to|show|navigate to|listen to)\s+(.+)$/);
  if (navMatch) {
    const targetPhrase = navMatch[1].trim();

    // Exact match against standard 8 StudentSectionNav items first (keeps tests predictable)
    if (SECTION_KEYWORDS[targetPhrase] && !['pdfs', 'pdf', 'bookmarks', 'history', 'chapters', 'planner'].includes(targetPhrase)) {
      const targetSection = SECTION_KEYWORDS[targetPhrase];
      const audioMatch = matchAudioTabPhrase(targetPhrase);
      return {
        rawTranscript: rawInput,
        normalized,
        intent: 'OPEN_SECTION',
        targetSection,
        targetAudioTab: audioMatch?.tab,
        spokenFeedback: `Opened ${targetSection} section.`,
      };
    }

    const audioMatch = matchAudioTabPhrase(targetPhrase);
    if (audioMatch) {
      return {
        rawTranscript: rawInput,
        normalized,
        intent: audioMatch.section ? 'OPEN_SECTION' : 'OPEN_AUDIO_TAB',
        targetSection: audioMatch.section,
        targetAudioTab: audioMatch.tab,
        spokenFeedback: `Opened ${audioMatch.label}.`,
      };
    }
  }

  // Open <Subject Name>
  const openSubjectMatch = normalized.match(/^(?:open|select|study)\s+([a-z][a-z\s]{1,40})$/);
  if (openSubjectMatch) {
    const subjectName = openSubjectMatch[1]
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'OPEN_SUBJECT',
      targetSubjectName: subjectName,
      spokenFeedback: `Subject focus set to ${subjectName}.`,
    };
  }

  return {
    rawTranscript: rawInput,
    normalized,
    intent: 'UNKNOWN',
    spokenFeedback: `Command "${rawInput.trim()}" was not recognized. Please repeat or try "Open Subjects", "Open Notes", "Read This Page", or "Stop Reading".`,
  };
}
