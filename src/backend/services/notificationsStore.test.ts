import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetNotificationsStoreForTests,
  clearStudentNotificationInbox,
  createAnnouncementAsAdmin,
  createStudentReminder,
  deleteStudentNotification,
  emitCurriculumPublicationNotification,
  getStudentNotificationBundle,
  getStudentPushStatus,
  listAllAnnouncementsForAdmin,
  markStudentNotificationRead,
  saveStudentPushSubscription,
  updateAnnouncementAsAdmin,
  updateStudentNotificationPreferences,
  updateStudentReminder,
  validateAnnouncementInput,
} from './notificationsStore.ts';

test('notificationsStore publishes exam alerts, tracks date change history, and computes student countdowns', () => {
  __resetNotificationsStoreForTests();

  const validation = validateAnnouncementInput({
    title: 'CBSE Class 12 Physics Board Exam',
    message: 'Theory examination begins at 10:30 AM.',
    category: 'exam_announcement',
    priority: 'urgent',
    status: 'published',
    isExamAlert: true,
    examType: 'board_exam',
    examDate: '2026-03-15',
    verificationStatus: 'tentative',
    officialSourceName: 'CBSE Academic Circular',
    targetScope: { boardIds: ['cbse'], classLevels: [12] },
  });
  assert.equal(validation.ok, true);
  assert.ok(validation.value);

  const created = createAnnouncementAsAdmin({
    input: validation.value,
    adminUid: 'admin-1',
    adminEmail: 'admin@vidyasetu.edu',
    now: new Date('2026-03-01T06:00:00Z'),
  });

  // Update date and verify change log history
  const updateVal = validateAnnouncementInput({
    ...validation.value,
    category: 'exam_date_change',
    examDate: '2026-03-20',
    verificationStatus: 'verified',
    dateChangeReason: 'Official CBSE revised timetable circular',
  });
  assert.equal(updateVal.ok, true);

  const updated = updateAnnouncementAsAdmin({
    id: created.id,
    input: updateVal.value!,
    adminUid: 'admin-1',
    adminEmail: 'admin@vidyasetu.edu',
    now: new Date('2026-03-02T06:00:00Z'),
  });
  assert.ok(updated);
  assert.equal(updated.dateChangeHistory.length, 1);
  assert.equal(updated.dateChangeHistory[0].previousDate, '2026-03-15');
  assert.equal(updated.dateChangeHistory[0].newDate, '2026-03-20');
  assert.equal(updated.verificationStatus, 'verified');

  // Targeted Class 12 CBSE student receives notification and 18-day countdown
  const c12Bundle = getStudentNotificationBundle({
    uid: 'student-12',
    studentScope: { boardId: 'cbse', classLevel: 12 },
    now: new Date('2026-03-02T08:00:00Z'),
  });
  assert.equal(c12Bundle.examAlerts.length, 1);
  assert.equal(c12Bundle.examAlerts[0].daysRemaining, 18);
  assert.equal(c12Bundle.unreadCount, 1);

  // Class 10 student is excluded by targetScope
  const c10Bundle = getStudentNotificationBundle({
    uid: 'student-10',
    studentScope: { boardId: 'cbse', classLevel: 10 },
    now: new Date('2026-03-02T08:00:00Z'),
  });
  assert.equal(c10Bundle.examAlerts.length, 0);
  assert.equal(c10Bundle.notifications.length, 0);

  // Reading marks real deliveryStats on admin record
  markStudentNotificationRead('student-12', `ann_${created.id}`, new Date('2026-03-02T09:00:00Z'));
  const adminRecords = listAllAnnouncementsForAdmin(new Date('2026-03-02T09:00:00Z'));
  assert.deepEqual(adminRecords[0].deliveryStats.readByUids, ['student-12']);
});

test('smart study reminders prevent duplicates, link to planner, and materialize once per occurrence', () => {
  __resetNotificationsStoreForTests();

  const created = createStudentReminder({
    uid: 'student-1',
    raw: {
      title: 'Solve 2024 Physics PYQs',
      category: 'pyq_practice',
      frequency: 'daily',
      scheduledDate: '2026-03-01',
      scheduledTime: '18:00',
      timezone: 'Asia/Kolkata',
      studyPlanId: 'plan_abc',
    },
    now: new Date('2026-03-01T06:00:00Z'),
  });
  assert.equal(created.ok, true);

  // Duplicate active reminder blocked with 409
  const duplicate = createStudentReminder({
    uid: 'student-1',
    raw: {
      title: '  solve 2024 physics pyqs ',
      category: 'pyq_practice',
      frequency: 'daily',
      scheduledDate: '2026-03-02',
      scheduledTime: '18:00',
      timezone: 'Asia/Kolkata',
      studyPlanId: 'plan_abc',
    },
    now: new Date('2026-03-01T06:00:00Z'),
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.statusCode, 409);

  // Before 18:00 IST (12:00 IST = 06:30 UTC): reminder not materialized yet
  const beforeDue = getStudentNotificationBundle({
    uid: 'student-1',
    studentScope: {},
    now: new Date('2026-03-01T06:30:00Z'),
  });
  assert.equal(beforeDue.notifications.length, 0);

  // At 18:10 IST (12:40 UTC): reminder fires once
  const afterDue = getStudentNotificationBundle({
    uid: 'student-1',
    studentScope: {},
    now: new Date('2026-03-01T12:40:00Z'),
  });
  assert.equal(afterDue.notifications.length, 1);
  assert.equal(afterDue.notifications[0].category, 'planner_reminder');

  // Repeated fetch 5 minutes later does not emit duplicate notification
  const repeatFetch = getStudentNotificationBundle({
    uid: 'student-1',
    studentScope: {},
    now: new Date('2026-03-01T12:45:00Z'),
  });
  assert.equal(repeatFetch.notifications.length, 1);

  // Marking reminder completed increments completedCount & history
  const completedRes = updateStudentReminder({
    uid: 'student-1',
    reminderId: created.reminder!.id,
    raw: { markCompleted: true },
    now: new Date('2026-03-01T13:00:00Z'),
  });
  assert.equal(completedRes.ok, true);
  assert.equal(completedRes.reminder?.completedCount, 1);
});

test('notification preferences mute optional categories while preserving essential security notifications and inbox deletion', () => {
  __resetNotificationsStoreForTests();

  emitCurriculumPublicationNotification({
    resourceType: 'notes',
    resourceId: 'note-1',
    title: 'Electrostatics Chapter 1 Notes',
    publishedByUid: 'admin-1',
    now: new Date('2026-03-01T08:00:00Z'),
  });

  const essentialVal = validateAnnouncementInput({
    title: 'Security Notice: Account Verification Updated',
    message: 'Your role verification status was updated by security admin.',
    category: 'admin_announcement',
    priority: 'essential_account',
    status: 'published',
  });
  createAnnouncementAsAdmin({
    input: essentialVal.value!,
    adminUid: 'admin-1',
    adminEmail: 'sec@vidyasetu.edu',
    now: new Date('2026-03-01T08:05:00Z'),
  });

  // Disable optional study material notifications
  updateStudentNotificationPreferences('student-2', {
    newStudyMaterialEnabled: false,
    adminAnnouncementsEnabled: false,
  });

  const filtered = getStudentNotificationBundle({
    uid: 'student-2',
    studentScope: {},
    now: new Date('2026-03-01T08:10:00Z'),
  });
  // Essential security notification still appears; study material notification is filtered out
  assert.equal(filtered.notifications.length, 1);
  assert.equal(filtered.notifications[0].isEssentialSecurity, true);

  // Re-enable optional notifications, delete one, clear rest
  updateStudentNotificationPreferences('student-2', {
    newStudyMaterialEnabled: true,
    adminAnnouncementsEnabled: true,
  });
  const allVisible = getStudentNotificationBundle({
    uid: 'student-2',
    studentScope: {},
    now: new Date('2026-03-01T08:11:00Z'),
  });
  assert.equal(allVisible.notifications.length, 2);

  const nonEssentialId = allVisible.notifications.find((n) => !n.isEssentialSecurity)!.id;
  deleteStudentNotification('student-2', nonEssentialId);
  const afterDelete = getStudentNotificationBundle({
    uid: 'student-2',
    studentScope: {},
    now: new Date('2026-03-01T08:12:00Z'),
  });
  assert.equal(afterDelete.notifications.length, 1);

  clearStudentNotificationInbox('student-2', new Date('2026-03-01T08:15:00Z'));
  const afterClear = getStudentNotificationBundle({
    uid: 'student-2',
    studentScope: {},
    now: new Date('2026-03-01T08:16:00Z'),
  });
  // Essential security notice remains accessible even after optional inbox clear
  assert.equal(afterClear.notifications.length, 1);
});

test('push subscription validates https endpoint and reports honest VAPID config state without leaking keys', () => {
  __resetNotificationsStoreForTests();

  const bad = saveStudentPushSubscription('student-3', {
    endpoint: 'http://insecure.example/push',
    keys: { p256dh: 'abc', auth: 'def' },
  });
  assert.equal(bad.ok, false);

  const good = saveStudentPushSubscription('student-3', {
    endpoint: 'https://fcm.googleapis.com/fcm/send/example-token',
    keys: { p256dh: 'secret-p256dh', auth: 'secret-auth' },
    userAgent: 'Chromium',
  });
  assert.equal(good.ok, true);
  const status = getStudentPushStatus('student-3');
  assert.equal(status.subscribedCount, 1);
  assert.equal(status.subscriptions[0].endpointHost, 'fcm.googleapis.com');
  assert.equal(status.webPushConfigured, false);
});
