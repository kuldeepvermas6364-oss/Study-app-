/**
 * Pure Voice Command Parser for Audio Learning Mode
 * Supports class, section, subject, chapter, PYQ, and playback navigation.
 */

import type { ParsedVoiceCommand, StudentSectionId } from '../types/accessibility.ts';

export const SUPPORTED_VOICE_COMMAND_EXAMPLES: readonly string[] = [
  'Open Class 10',
  'Open Class 12',
  'Open Notes',
  'Open PYQ',
  'Open Settings',
  'Open Physics',
  'Read Chapter 1',
  'Next question',
  'Repeat this question',
  'Read the answer',
  'Go back',
  'Stop reading',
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
  profile: 'profile',
  settings: 'settings',
};

export function parseVoiceCommand(rawInput: string): ParsedVoiceCommand {
  const normalized = rawInput.trim().replace(/[.?!]+$/g, '').replace(/\s+/g, ' ').toLowerCase();

  if (!normalized) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'UNKNOWN',
      spokenFeedback:
        'No voice command was detected. Enter or speak a command such as "Open Class 12" or "Open Notes".',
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

  // Open predictable navigation sections (Home, Classes, Subjects, Notes, PYQ, Practice, Profile, Settings)
  const sectionMatch = normalized.match(/^(?:open|go to|show|navigate to)\s+([a-z]+)$/);
  if (sectionMatch && SECTION_KEYWORDS[sectionMatch[1]]) {
    const targetSection = SECTION_KEYWORDS[sectionMatch[1]];
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'OPEN_SECTION',
      targetSection,
      spokenFeedback: `Opened ${targetSection} section.`,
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

  // Next question
  if (/^(?:next|skip)\s+question\b/.test(normalized) || normalized === 'next') {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'NEXT_QUESTION',
      spokenFeedback: 'Next question requested. Moving to next available item.',
    };
  }

  // Repeat this question
  if (/^repeat(?:\s+this)?\s+question\b/.test(normalized) || normalized === 'repeat') {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'REPEAT_QUESTION',
      spokenFeedback: 'Repeating the active item from the beginning.',
    };
  }

  // Read the answer
  if (/^read(?:\s+the)?\s+answer\b/.test(normalized) || normalized === 'answer') {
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

  // Stop reading
  if (/^(?:stop\s+reading|stop|pause\s+reading|mute)\b/.test(normalized)) {
    return {
      rawTranscript: rawInput,
      normalized,
      intent: 'STOP_READING',
      spokenFeedback: 'Audio playback stopped. Screen reader compatibility remains active.',
    };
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
    spokenFeedback: `Command "${rawInput.trim()}" was not recognized. Try "Open Class 12", "Open Notes", "Read Chapter 1", or "Stop reading".`,
  };
}
