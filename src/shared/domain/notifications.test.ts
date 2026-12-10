import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReminderDedupeKey,
  computeDaysRemaining,
  createDefaultNotificationPreferences,
  evaluateAudioSafeNotificationDelivery,
  formatVerificationBadgeLabel,
  isReminderDueAt,
  isValidDateIso,
  isValidTime24h,
  isWithinQuietHours,
  matchesStudentNotificationPreferences,
  matchesTargetScope,
  sanitizeNotificationDestinationUrl,
} from './notifications.ts';
import { createDefaultAccessibilityPreferences } from './accessibility.ts';

test('date and time validation rejects impossible calendar dates and bad 24h times', () => {
  assert.equal(isValidDateIso('2026-02-28'), true);
  assert.equal(isValidDateIso('2026-02-30'), false);
  assert.equal(isValidDateIso('2026-13-01'), false);
  assert.equal(isValidTime24h('00:00'), true);
  assert.equal(isValidTime24h('23:59'), true);
  assert.equal(isValidTime24h('24:00'), false);
  assert.equal(isValidTime24h('12:60'), false);
});

test('computeDaysRemaining calculates exact positive, zero, and negative countdowns in student timezone', () => {
  const nowUtc = new Date('2026-03-01T10:00:00Z'); // 15:30 IST on 2026-03-01
  assert.equal(computeDaysRemaining('2026-03-01', nowUtc, 'Asia/Kolkata'), 0);
  assert.equal(computeDaysRemaining('2026-03-10', nowUtc, 'Asia/Kolkata'), 9);
  assert.equal(computeDaysRemaining('2026-02-27', nowUtc, 'Asia/Kolkata'), -2);
  assert.equal(computeDaysRemaining('invalid-date', nowUtc, 'Asia/Kolkata'), null);
});

test('tentative dates are never marked official', () => {
  assert.deepEqual(formatVerificationBadgeLabel('verified'), {
    label: 'Verified Official Date',
    isOfficial: true,
  });
  assert.deepEqual(formatVerificationBadgeLabel('tentative'), {
    label: 'Tentative / Subject to Official Notice',
    isOfficial: false,
  });
  assert.deepEqual(formatVerificationBadgeLabel(undefined), {
    label: 'Tentative / Subject to Official Notice',
    isOfficial: false,
  });
});

test('quiet hours handle overnight wrap-around and exact boundary transitions cleanly', () => {
  const overnight = { enabled: true, startTime: '22:00', endTime: '07:00' };
  // 22:00 IST = 16:30 UTC
  assert.equal(
    isWithinQuietHours(overnight, new Date('2026-03-01T16:30:00Z'), 'Asia/Kolkata'),
    true
  );
  // 02:15 IST = 20:45 UTC previous day
  assert.equal(
    isWithinQuietHours(overnight, new Date('2026-03-01T20:45:00Z'), 'Asia/Kolkata'),
    true
  );
  // 07:00 IST = 01:30 UTC (end is exclusive, quiet hours ended)
  assert.equal(
    isWithinQuietHours(overnight, new Date('2026-03-02T01:30:00Z'), 'Asia/Kolkata'),
    false
  );
  // 14:00 IST = 08:30 UTC
  assert.equal(
    isWithinQuietHours(overnight, new Date('2026-03-01T08:30:00Z'), 'Asia/Kolkata'),
    false
  );
});

test('smart reminder deduplication and occurrence evaluation work for once, daily, and weekly schedules', () => {
  const keyA = buildReminderDedupeKey({
    title: '  Revise Physics   Optics ',
    category: 'revision',
    frequency: 'daily',
    scheduledDate: '2026-03-01',
    scheduledTime: '18:00',
  });
  const keyB = buildReminderDedupeKey({
    title: 'revise physics optics',
    category: 'revision',
    frequency: 'daily',
    scheduledDate: '2026-03-05',
    scheduledTime: '18:00',
  });
  assert.equal(keyA, keyB);

  const dueNow = new Date('2026-03-08T12:45:00Z'); // 18:15 IST on 2026-03-08 (7 days after 2026-03-01)
  assert.equal(
    isReminderDueAt(
      {
        enabled: true,
        frequency: 'weekly',
        scheduledDate: '2026-03-01',
        scheduledTime: '18:00',
        timezone: 'Asia/Kolkata',
        lastTriggeredDateKey: null,
      },
      dueNow
    ),
    true
  );
  // Duplicate trigger on same occurrence key is blocked
  assert.equal(
    isReminderDueAt(
      {
        enabled: true,
        frequency: 'weekly',
        scheduledDate: '2026-03-01',
        scheduledTime: '18:00',
        timezone: 'Asia/Kolkata',
        lastTriggeredDateKey: '2026-03-08@18:00',
      },
      dueNow
    ),
    false
  );
});

test('student scope targeting and notification preferences respect filters and keep essential security alerts active', () => {
  assert.equal(
    matchesTargetScope(
      { boardIds: ['cbse'], classLevels: [12], streamIds: ['science'] },
      { boardId: 'cbse', classLevel: 12, streamId: 'science' }
    ),
    true
  );
  assert.equal(
    matchesTargetScope(
      { boardIds: ['cbse'], classLevels: [10] },
      { boardId: 'cbse', classLevel: 12, streamId: 'science' }
    ),
    false
  );

  const mutedPrefs = {
    ...createDefaultNotificationPreferences(),
    examAlertsEnabled: false,
    studyRemindersEnabled: false,
    adminAnnouncementsEnabled: false,
    newStudyMaterialEnabled: false,
    testAnnouncementsEnabled: false,
  };
  assert.equal(
    matchesStudentNotificationPreferences(mutedPrefs, 'study_reminder', 'standard', false),
    false
  );
  assert.equal(
    matchesStudentNotificationPreferences(mutedPrefs, 'admin_announcement', 'essential_account', true),
    true
  );
});

test('active audio playback and quiet learning mode suppress chimes, popups, and TTS interruption', () => {
  const prefs = createDefaultNotificationPreferences('Asia/Kolkata');

  const duringAudio = evaluateAudioSafeNotificationDelivery({
    category: 'admin_announcement',
    priority: 'important',
    inAudioMode: true,
    isAudioPlaying: true,
    accessibilityPrefs: createDefaultAccessibilityPreferences(),
    notificationPrefs: prefs,
    now: new Date('2026-03-01T08:00:00Z'),
  });
  assert.equal(duringAudio.allowSoundOrChime, false);
  assert.equal(duringAudio.allowTtsAnnouncement, false);
  assert.equal(duringAudio.deferPopupDuringLesson, true);

  const quietLearning = evaluateAudioSafeNotificationDelivery({
    category: 'exam_announcement',
    priority: 'urgent',
    inAudioMode: true,
    isAudioPlaying: false,
    accessibilityPrefs: {
      ...createDefaultAccessibilityPreferences(),
      quietLearningMode: true,
    },
    notificationPrefs: prefs,
    now: new Date('2026-03-01T08:00:00Z'),
  });
  assert.equal(quietLearning.allowSoundOrChime, false);
  assert.equal(quietLearning.allowTtsAnnouncement, false);
  assert.equal(quietLearning.allowVisualNotification, true);
});

test('sanitizeNotificationDestinationUrl blocks javascript: and non-http schemes', () => {
  assert.equal(sanitizeNotificationDestinationUrl('/?notifSection=notifications'), '/?notifSection=notifications');
  assert.equal(sanitizeNotificationDestinationUrl('https://cbse.gov.in/notice'), 'https://cbse.gov.in/notice');
  assert.equal(sanitizeNotificationDestinationUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeNotificationDestinationUrl('//evil.example.com'), null);
});
