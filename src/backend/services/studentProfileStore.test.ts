import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetStudentProfileStoreForTests,
  deleteExtendedBookmark,
  getAllExtendedHistoryEventsForAdminAggregates,
  getStudentExtension,
  listExtendedBookmarks,
  listStudentHistoryEvents,
  mergeStudentProfileWithExtension,
  recordStudentHistoryEvent,
  updateStudentExtension,
  upsertExtendedBookmark,
} from './studentProfileStore.ts';

test('studentProfileStore enforces strict per-UID isolation and privacy controls', () => {
  __resetStudentProfileStoreForTests();

  const uidA = 'student-uid-alpha';
  const uidB = 'student-uid-beta';

  updateStudentExtension(uidA, {
    selectedSubjectIds: ['sub-phy-12', 'sub-math-12'],
    preferredLanguage: 'hi',
    privacySettings: {
      profileVisibility: 'private',
      learningActivityVisibility: 'private',
      achievementVisibility: 'private',
    },
  });

  const extA = getStudentExtension(uidA);
  const extB = getStudentExtension(uidB);

  assert.deepEqual(extA.selectedSubjectIds, ['sub-phy-12', 'sub-math-12']);
  assert.equal(extA.preferredLanguage, 'hi');
  assert.equal(extB.selectedSubjectIds.length, 0);
  assert.equal(extB.preferredLanguage, 'en');

  // Record unified Normal & Audio activity
  recordStudentHistoryEvent(uidA, {
    mode: 'normal',
    activityType: 'pdf_viewed',
    resourceId: 'asset-pdf-1',
    title: 'Electrostatics Notes PDF',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-1',
    pageNumber: 3,
    timestamp: '2026-07-10T10:00:00.000Z',
  });

  recordStudentHistoryEvent(uidB, {
    mode: 'audio',
    activityType: 'audio_played',
    resourceId: 'aud-1',
    title: 'Optics Audio Lesson',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-9',
    durationSeconds: 180,
    timestamp: '2026-07-10T11:00:00.000Z',
  });

  assert.equal(listStudentHistoryEvents(uidA).length, 1);
  assert.equal(listStudentHistoryEvents(uidA)[0].resourceId, 'asset-pdf-1');
  assert.equal(listStudentHistoryEvents(uidB).length, 1);
  assert.equal(listStudentHistoryEvents(uidB)[0].resourceId, 'aud-1');

  // Admin aggregate query excludes uidA because learningActivityVisibility === 'private',
  // while keeping uidB (default 'admins_only').
  const visibleEventsForAdmin = getAllExtendedHistoryEventsForAdminAggregates();
  assert.equal(visibleEventsForAdmin.length, 1);
  assert.equal(visibleEventsForAdmin[0].studentId, uidB);
});

test('studentProfileStore prevents duplicate bookmarks and blocks cross-UID deletion', () => {
  __resetStudentProfileStoreForTests();

  const uidA = 'student-uid-one';
  const uidB = 'student-uid-two';

  const first = upsertExtendedBookmark(uidA, {
    resourceType: 'pdf_page',
    resourceId: 'asset-chem-pdf',
    title: 'Chemistry PDF Page 4',
    pageNumber: 4,
    subjectId: 'sub-chem',
  });
  assert.equal(first.duplicatePrevented, false);

  const duplicate = upsertExtendedBookmark(uidA, {
    resourceType: 'pdf_page',
    resourceId: 'asset-chem-pdf',
    title: 'Chemistry PDF Page 4 Duplicate',
    pageNumber: 4,
    subjectId: 'sub-chem',
  });
  assert.equal(duplicate.duplicatePrevented, true);
  assert.equal(duplicate.bookmark.id, first.bookmark.id);

  // Different page number in same PDF is treated as distinct bookmark
  const pageNine = upsertExtendedBookmark(uidA, {
    resourceType: 'pdf_page',
    resourceId: 'asset-chem-pdf',
    title: 'Chemistry PDF Page 9',
    pageNumber: 9,
    subjectId: 'sub-chem',
  });
  assert.equal(pageNine.duplicatePrevented, false);
  assert.equal(listExtendedBookmarks(uidA).length, 2);

  // Student B cannot delete Student A's bookmark
  assert.equal(deleteExtendedBookmark(uidB, first.bookmark.id), false);
  assert.equal(listExtendedBookmarks(uidA).length, 2);

  // Student A can delete own bookmark
  assert.equal(deleteExtendedBookmark(uidA, first.bookmark.id), true);
  assert.equal(listExtendedBookmarks(uidA).length, 1);
});

test('studentProfileStore preserves custom photoUrl across profile edits and honors explicit photo removal', () => {
  __resetStudentProfileStoreForTests();

  const uid = 'stu-photo-1';
  const baseAccount = {
    uid,
    fullName: 'Riya Verma',
    email: 'riya@example.com',
    preferredMode: 'normal' as const,
    boardId: 'board-cbse',
    classLevel: 12 as const,
    streamId: 'board-cbse-12-science',
    accountStatus: 'active' as const,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  };

  // Upload custom data URL photo
  const customAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  updateStudentExtension(uid, { photoUrl: customAvatar });
  assert.equal(
    mergeStudentProfileWithExtension(baseAccount, 'https://google.com/default-avatar.jpg').photoUrl,
    customAvatar
  );

  // Updating other profile fields with photoUrl omitted preserves custom photo
  updateStudentExtension(uid, { username: 'riya_v', targetExam: 'NEET 2027' });
  assert.equal(
    mergeStudentProfileWithExtension(baseAccount, 'https://google.com/default-avatar.jpg').photoUrl,
    customAvatar
  );

  // Explicit removal (photoUrl: null) suppresses Google fallback
  updateStudentExtension(uid, { photoUrl: null });
  assert.equal(
    mergeStudentProfileWithExtension(baseAccount, 'https://google.com/default-avatar.jpg').photoUrl,
    null
  );
});

test('studentProfileStore accumulates durationDeltaSeconds within a 10-minute session even after other events', () => {
  __resetStudentProfileStoreForTests();

  const uid = 'stu-timer-1';
  recordStudentHistoryEvent(uid, {
    mode: 'normal',
    activityType: 'pdf_viewed',
    resourceId: 'pdf-physics-ch1',
    title: 'Physics Ch 1',
    durationDeltaSeconds: 15,
    pageNumber: 1,
    timestamp: '2026-07-10T10:00:00.000Z',
  });

  // Interleaved note view does not split the recent PDF session
  recordStudentHistoryEvent(uid, {
    mode: 'normal',
    activityType: 'note_opened',
    resourceId: 'note-1',
    title: 'Quick Formula Note',
    timestamp: '2026-07-10T10:01:00.000Z',
  });

  recordStudentHistoryEvent(uid, {
    mode: 'normal',
    activityType: 'pdf_viewed',
    resourceId: 'pdf-physics-ch1',
    title: 'Physics Ch 1',
    durationDeltaSeconds: 20,
    pageNumber: 2,
    timestamp: '2026-07-10T10:02:00.000Z',
  });

  const events = listStudentHistoryEvents(uid);
  assert.equal(events.length, 2);
  const pdfEvent = events.find((e) => e.resourceId === 'pdf-physics-ch1');
  assert.equal(pdfEvent?.durationSeconds, 35);
  assert.equal(pdfEvent?.pageNumber, 2);
});
