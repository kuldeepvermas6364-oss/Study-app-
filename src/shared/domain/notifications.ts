/**
 * Pure Domain Rules for Prompt 13:
 * Notifications, Exam Alerts, Important Dates, Quiet Hours, Audio-Safe Delivery & Smart Reminders
 */

import type { AccessibilityPreferences } from '../types/accessibility.ts';
import type {
  ExamVerificationStatus,
  NotificationCategory,
  NotificationPriority,
  QuietHoursConfig,
  ReminderCategory,
  ReminderFrequency,
  StudentNotificationPreferences,
  TargetAudienceScope,
} from '../types/notifications.ts';

export const ALL_NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'exam_announcement',
  'exam_date_change',
  'board_update',
  'new_study_material',
  'new_question_paper',
  'new_pyq_collection',
  'test_announcement',
  'study_reminder',
  'planner_reminder',
  'admin_announcement',
] as const;

export const NOTIFICATION_CATEGORY_LABELS: Record<
  NotificationCategory,
  { en: string; hi: string }
> = {
  exam_announcement: { en: 'Exam Announcements', hi: 'परीक्षा घोषणाएं' },
  exam_date_change: { en: 'Exam Date Changes', hi: 'परीक्षा तिथि परिवर्तन' },
  board_update: { en: 'Board Updates', hi: 'बोर्ड अपडेट्स' },
  new_study_material: { en: 'New Study Material', hi: 'नया अध्ययन सामग्री' },
  new_question_paper: { en: 'Question Papers', hi: 'प्रश्न पत्र' },
  new_pyq_collection: { en: 'PYQ Collections', hi: 'PYQ संग्रह' },
  test_announcement: { en: 'Tests & Mock Exams', hi: 'टेस्ट व मॉक परीक्षा' },
  study_reminder: { en: 'Study Reminders', hi: 'अध्ययन रिमाइंडर' },
  planner_reminder: { en: 'Planner Reminders', hi: 'प्लानर रिमाइंडर' },
  admin_announcement: { en: 'Admin Announcements', hi: 'प्रशासन सूचनाएं' },
};

export const REMINDER_CATEGORY_LABELS: Record<ReminderCategory, { en: string; hi: string }> = {
  daily_study: { en: 'Daily Study Time', hi: 'दैनिक अध्ययन समय' },
  chapter_completion: { en: 'Chapter Completion Goal', hi: 'अध्याय पूर्णता लक्ष्य' },
  pyq_practice: { en: 'PYQ Practice', hi: 'PYQ अभ्यास' },
  revision: { en: 'Revision', hi: 'पुनरावृत्ति (रिवीजन)' },
  mock_test: { en: 'Mock Test', hi: 'मॉक टेस्ट' },
  important_topic: { en: 'Important Topic Review', hi: 'महत्वपूर्ण विषय समीक्षा' },
  pending_task: { en: 'Pending Task', hi: 'लंबित कार्य' },
  exam_milestone: { en: 'Exam Preparation Milestone', hi: 'परीक्षा तैयारी मील का पत्थर' },
};

export function createDefaultNotificationPreferences(
  timezone = 'Asia/Kolkata'
): StudentNotificationPreferences {
  return {
    examAlertsEnabled: true,
    studyRemindersEnabled: true,
    adminAnnouncementsEnabled: true,
    newStudyMaterialEnabled: true,
    testAnnouncementsEnabled: true,
    soundEnabled: true,
    vibrationEnabled: true,
    quietHours: {
      enabled: false,
      startTime: '22:00',
      endTime: '07:00',
    },
    frequency: 'instant',
    timezone: sanitizeTimezone(timezone),
    essentialSecurityAlwaysEnabled: true,
    updatedAt: new Date(0).toISOString(),
  };
}

export function sanitizeTimezone(tz?: string): string {
  const candidate = (tz || '').trim() || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Asia/Kolkata';
  }
}

export function isValidDateIso(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTime24h(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/**
 * Extracts local calendar date (YYYY-MM-DD) and minutes since midnight (0..1439)
 * in a specific IANA timezone.
 */
export function getLocalDateTimeParts(
  now: Date,
  timezone = 'Asia/Kolkata'
): { dateIso: string; minutesSinceMidnight: number; hhmm: string; dayOfWeek: number } {
  const safeTz = sanitizeTimezone(timezone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));
  const weekdayStr = get('weekday').toLowerCase();
  const weekdayMap: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };

  return {
    dateIso: `${year}-${month}-${day}`,
    minutesSinceMidnight: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    dayOfWeek: weekdayMap[weekdayStr.slice(0, 3)] ?? now.getUTCDay(),
  };
}

function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Checks whether `now` falls within Quiet Hours in the student's timezone.
 * Supports same-day windows (e.g. 14:00 -> 16:00) AND overnight wrap-around (e.g. 22:00 -> 07:00).
 * Start time is inclusive; end time is exclusive (at 07:00 quiet hours end).
 */
export function isWithinQuietHours(
  quietHours: QuietHoursConfig,
  now: Date = new Date(),
  timezone = 'Asia/Kolkata'
): boolean {
  if (!quietHours.enabled) return false;
  if (!isValidTime24h(quietHours.startTime) || !isValidTime24h(quietHours.endTime)) {
    return false;
  }
  const start = parseTimeMinutes(quietHours.startTime);
  const end = parseTimeMinutes(quietHours.endTime);
  if (start === end) return false;

  const { minutesSinceMidnight } = getLocalDateTimeParts(now, timezone);
  if (start < end) {
    return minutesSinceMidnight >= start && minutesSinceMidnight < end;
  }
  // Overnight wrap-around (e.g. 22:00 to 07:00)
  return minutesSinceMidnight >= start || minutesSinceMidnight < end;
}

/**
 * Computes calendar days remaining until target YYYY-MM-DD in student's timezone.
 * Positive = upcoming days left, 0 = today, Negative = days elapsed.
 */
export function computeDaysRemaining(
  targetDateIso?: string,
  now: Date = new Date(),
  timezone = 'Asia/Kolkata'
): number | null {
  if (!targetDateIso || !isValidDateIso(targetDateIso)) return null;
  const { dateIso: todayIso } = getLocalDateTimeParts(now, timezone);
  const [ty, tm, td] = targetDateIso.split('-').map(Number);
  const [cy, cm, cd] = todayIso.split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const currentUtc = Date.UTC(cy, cm - 1, cd);
  return Math.round((targetUtc - currentUtc) / 86_400_000);
}

export function formatVerificationBadgeLabel(status?: ExamVerificationStatus): {
  label: string;
  isOfficial: boolean;
} {
  if (status === 'verified') {
    return { label: 'Verified Official Date', isOfficial: true };
  }
  return { label: 'Tentative / Subject to Official Notice', isOfficial: false };
}

export function formatAccessibleDateTime(
  isoString: string,
  timezone = 'Asia/Kolkata',
  locale: 'en-IN' | 'hi-IN' = 'en-IN'
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const safeTz = sanitizeTimezone(timezone);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: safeTz,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function buildReminderDedupeKey(input: {
  title: string;
  category: ReminderCategory;
  frequency: ReminderFrequency;
  scheduledDate: string;
  scheduledTime: string;
  studyPlanId?: string;
}): string {
  const normalizedTitle = input.title
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const dateSegment = input.frequency === 'daily' ? 'daily' : input.scheduledDate;
  return [
    normalizedTitle,
    input.category,
    input.frequency,
    dateSegment,
    input.scheduledTime,
    input.studyPlanId || '',
  ].join('|');
}

export function isReminderDueAt(
  reminder: {
    enabled: boolean;
    frequency: ReminderFrequency;
    scheduledDate: string;
    scheduledTime: string;
    lastTriggeredDateKey?: string | null;
    timezone?: string;
  },
  now: Date = new Date()
): boolean {
  if (!reminder.enabled) return false;
  if (!isValidDateIso(reminder.scheduledDate) || !isValidTime24h(reminder.scheduledTime)) {
    return false;
  }

  const local = getLocalDateTimeParts(now, reminder.timezone || 'Asia/Kolkata');
  const currentOccurrenceKey = `${local.dateIso}@${reminder.scheduledTime}`;
  if (reminder.lastTriggeredDateKey === currentOccurrenceKey) {
    return false;
  }

  const scheduledMins = parseTimeMinutes(reminder.scheduledTime);
  // Trigger when current local minute is at or past scheduled time (within same day)
  if (local.minutesSinceMidnight < scheduledMins) {
    return false;
  }

  if (reminder.frequency === 'once') {
    return local.dateIso === reminder.scheduledDate;
  }
  if (reminder.frequency === 'daily') {
    return local.dateIso >= reminder.scheduledDate;
  }
  if (reminder.frequency === 'weekly') {
    if (local.dateIso < reminder.scheduledDate) return false;
    const [sy, sm, sd] = reminder.scheduledDate.split('-').map(Number);
    const [cy, cm, cd] = local.dateIso.split('-').map(Number);
    const diffDays = Math.round(
      (Date.UTC(cy, cm - 1, cd) - Date.UTC(sy, sm - 1, sd)) / 86_400_000
    );
    return diffDays >= 0 && diffDays % 7 === 0;
  }
  return false;
}

export interface StudentScopeProfile {
  boardId?: string;
  classLevel?: number;
  streamId?: string;
  enrolledSubjectIds?: string[];
}

export function matchesTargetScope(
  scope: TargetAudienceScope | undefined,
  student: StudentScopeProfile
): boolean {
  if (!scope || scope.allStudents) return true;

  if (scope.boardIds && scope.boardIds.length > 0 && student.boardId) {
    if (!scope.boardIds.includes(student.boardId)) return false;
  }
  if (scope.classLevels && scope.classLevels.length > 0 && student.classLevel) {
    if (!scope.classLevels.includes(student.classLevel as 10 | 12)) return false;
  }
  if (
    scope.streamIds &&
    scope.streamIds.length > 0 &&
    student.classLevel === 12 &&
    student.streamId
  ) {
    if (!scope.streamIds.includes(student.streamId)) return false;
  }
  if (
    scope.subjectIds &&
    scope.subjectIds.length > 0 &&
    student.enrolledSubjectIds &&
    student.enrolledSubjectIds.length > 0
  ) {
    const hasOverlap = scope.subjectIds.some((id) =>
      student.enrolledSubjectIds!.includes(id)
    );
    if (!hasOverlap) return false;
  }

  return true;
}

export function matchesStudentNotificationPreferences(
  prefs: StudentNotificationPreferences,
  category: NotificationCategory,
  priority: NotificationPriority,
  isEssentialSecurity = false
): boolean {
  if (isEssentialSecurity || priority === 'essential_account') {
    return true;
  }
  if (prefs.frequency === 'important_only') {
    const isHighImportance =
      priority === 'urgent' ||
      priority === 'important' ||
      category === 'exam_announcement' ||
      category === 'exam_date_change' ||
      category === 'board_update';
    if (!isHighImportance) return false;
  }

  switch (category) {
    case 'exam_announcement':
    case 'exam_date_change':
    case 'board_update':
      return prefs.examAlertsEnabled;
    case 'study_reminder':
    case 'planner_reminder':
      return prefs.studyRemindersEnabled;
    case 'admin_announcement':
      return prefs.adminAnnouncementsEnabled;
    case 'new_study_material':
    case 'new_question_paper':
    case 'new_pyq_collection':
      return prefs.newStudyMaterialEnabled;
    case 'test_announcement':
      return prefs.testAnnouncementsEnabled;
    default:
      return true;
  }
}

export interface AudioDeliveryDecision {
  allowVisualNotification: boolean;
  allowSoundOrChime: boolean;
  allowTtsAnnouncement: boolean;
  deferPopupDuringLesson: boolean;
  reason: string;
}

/**
 * Distraction-Free Audio Learning Protection:
 * - Active lesson playback MUST NEVER be interrupted by alert chimes, TTS announcements, or intrusive popups.
 * - Quiet Learning Mode and Quiet Hours MUST suppress audible chimes and unsolicited speech.
 * - Essential account security notifications remain viewable in the quiet notification drawer without stealing audio focus.
 * - Never suppresses OS screen readers (TalkBack/VoiceOver/NVDA).
 */
export function evaluateAudioSafeNotificationDelivery(params: {
  category: NotificationCategory;
  priority: NotificationPriority;
  isEssentialSecurity?: boolean;
  inAudioMode: boolean;
  isAudioPlaying: boolean;
  accessibilityPrefs: Pick<
    AccessibilityPreferences,
    'quietLearningMode' | 'suppressNonCriticalAnnouncementsDuringAudio' | 'audioInterruptionPolicy'
  >;
  notificationPrefs: StudentNotificationPreferences;
  now?: Date;
}): AudioDeliveryDecision {
  const inQuietHours = isWithinQuietHours(
    params.notificationPrefs.quietHours,
    params.now || new Date(),
    params.notificationPrefs.timezone
  );

  const prefAllows = matchesStudentNotificationPreferences(
    params.notificationPrefs,
    params.category,
    params.priority,
    params.isEssentialSecurity
  );

  if (!prefAllows) {
    return {
      allowVisualNotification: false,
      allowSoundOrChime: false,
      allowTtsAnnouncement: false,
      deferPopupDuringLesson: false,
      reason: 'Muted by student notification preference.',
    };
  }

  if (params.isAudioPlaying) {
    return {
      allowVisualNotification: Boolean(params.isEssentialSecurity),
      allowSoundOrChime: false,
      allowTtsAnnouncement: false,
      deferPopupDuringLesson: true,
      reason: 'Active audio lesson is playing; alert stored silently without interruption.',
    };
  }

  if (params.accessibilityPrefs.quietLearningMode || inQuietHours) {
    return {
      allowVisualNotification: !inQuietHours || Boolean(params.isEssentialSecurity),
      allowSoundOrChime: false,
      allowTtsAnnouncement: false,
      deferPopupDuringLesson: inQuietHours,
      reason: inQuietHours
        ? 'Student Quiet Hours active; sound and popups suppressed.'
        : 'Quiet Learning Mode active; audible chimes and speech suppressed.',
    };
  }

  if (
    params.inAudioMode &&
    params.accessibilityPrefs.suppressNonCriticalAnnouncementsDuringAudio &&
    params.priority === 'standard'
  ) {
    return {
      allowVisualNotification: true,
      allowSoundOrChime: false,
      allowTtsAnnouncement: false,
      deferPopupDuringLesson: false,
      reason: 'Non-critical alert shown quietly in Audio Mode.',
    };
  }

  return {
    allowVisualNotification: true,
    allowSoundOrChime: params.notificationPrefs.soundEnabled && !params.inAudioMode,
    allowTtsAnnouncement: false, // Never auto-start TTS without explicit user trigger
    deferPopupDuringLesson: false,
    reason: 'Standard safe delivery allowed.',
  };
}

export function sanitizeNotificationDestinationUrl(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
