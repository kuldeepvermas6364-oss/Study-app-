/**
 * Authenticated Unified Student Account & Progress Routes
 * Shared identically across Normal Learning Mode and Audio Learning Mode.
 */

import { Router } from 'express';
import { createSafeId, isValidEntityId } from '../../shared/domain/adminValidation.ts';
import { isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import {
  ALLOWED_BOOKMARK_TYPES,
  FIRESTORE_NATIVE_BOOKMARK_TYPES,
  computeStudentDashboardMetrics,
  evaluateStudentAchievements,
  filterAndDeduplicateBookmarks,
  filterLearningHistory,
  makeBookmarkDedupeKey,
  sanitizeStreamForClass,
} from '../../shared/domain/studentAnalytics.ts';
import { evaluatePyqPracticeSubmission } from '../../shared/domain/pyqEngine.ts';
import {
  applyPlanToStudentQuestions,
  buildAttemptQuestionPlan,
  checkTestAvailability,
  computeRemainingSeconds,
  enrichTestRecord,
  gradeFullTestAttempt,
  parseTestDescriptionAndMeta,
} from '../../shared/domain/testSystem.ts';
import type {
  ActiveTestSession,
  Chapter,
  PracticeTest,
  PyqAttemptRecord,
  PyqQuestion,
  RichTestAttemptRecord,
  StudentAccountRecord,
  StudentBookmark,
  StudentProgressRecord,
  StudentQuestionResponse,
  StudyPlanItem,
  Subject,
  TestAttempt,
  TestQuestion,
} from '../../shared/types/academic.ts';
import type {
  BookmarkResourceType,
  LearningActivityType,
  RichStudentBookmark,
} from '../../shared/types/student.ts';
import { requireStudentAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
} from '../services/firestoreRest.ts';
import {
  clearAllStudentCachesForUid,
  getPublishedCollectionCached,
  getPublishedDocCached,
  getStudentProfileDocCached,
  invalidateStudentBookmarksCache,
  invalidateStudentPyqAttemptsCache,
  invalidateStudentStudyPlansCache,
  invalidateStudentTestAttemptsCache,
  listStudentBookmarksCached,
  listStudentProgressCached,
  listStudentPyqAttemptsCached,
  listStudentStudyPlansCached,
  listStudentTestAttemptsCached,
  setStudentProfileDocCached,
  upsertStudentProgressCached,
} from '../services/publishedContentCache.ts';
import { recordSkippedWrite } from '../services/quotaTracker.ts';
import {
  deleteExtendedBookmark,
  deleteStudentProfileDataAsync,
  listExtendedBookmarks,
  listStudentHistoryEventsAsync,
  mergeStudentProfileWithExtension,
  recordStudentHistoryEventAsync,
  syncStudentProfileExtensionFromFirestore,
  updateStudentExtensionAsync,
  upsertExtendedBookmark,
} from '../services/studentProfileStore.ts';
import {
  getActiveSessionForStudentTestAsync,
  getSessionByIdAsync,
  getSubmittedAttemptForSessionAsync,
  listIncompleteSessionsForStudentAsync,
  listRichAttemptsForStudentAsync,
  markSessionSubmittedAndSaveRichAttemptAsync,
  saveTestSessionAsync,
  updateSessionProgressAsync,
} from '../services/testSessionStore.ts';
import {
  claimClickToEarnAdAsync,
  claimStudentDailyCheckinAsync,
  deleteStudentRewardsAsync,
  getStudentRewardsSummaryAsync,
  issueClickToEarnAdSessionAsync,
  verifyAndCreditRewardedAdAsync,
} from '../services/rewardCoinsStore.ts';

const ALLOWED_ACTIVITY_TYPES: readonly LearningActivityType[] = [
  'note_opened',
  'pdf_viewed',
  'chapter_studied',
  'chapter_completed',
  'pyq_attempted',
  'test_completed',
  'audio_played',
  'audio_completed',
  'voice_reading',
];

export const studentRouter = Router();

studentRouter.use(requireStudentAuth);

studentRouter.get('/profile', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    let profile = await getStudentProfileDocCached(id.uid, id.bearerToken);

    if (!profile) {
      const nowIso = new Date().toISOString();
      const created: StudentAccountRecord = {
        uid: id.uid,
        fullName: id.fullName,
        email: id.email,
        preferredMode: 'normal',
        boardId: 'board-cbse',
        classLevel: 12,
        streamId: 'board-cbse-12-science',
        accountStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await firestoreCommitDocument({
        collectionName: 'students',
        docId: id.uid,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          uid: created.uid,
          fullName: created.fullName,
          email: created.email,
          preferredMode: created.preferredMode,
          boardId: created.boardId,
          classLevel: created.classLevel,
          streamId: created.streamId,
          accountStatus: created.accountStatus,
        },
      });
      profile = created;
      setStudentProfileDocCached(id.uid, created);
    }

    if (profile?.accountStatus === 'suspended') {
      res.status(403).json({
        error: 'Account suspended',
        message: 'This student account has been suspended by an administrator.',
      });
      return;
    }

    await syncStudentProfileExtensionFromFirestore(id.uid, id.bearerToken);

    res.json({
      profile: profile ? mergeStudentProfileWithExtension(profile, id.photoUrl) : null,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load student profile.',
    });
  }
});

studentRouter.put('/profile', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    let current = await getStudentProfileDocCached(id.uid, id.bearerToken);
    if (!current) {
      const initClassLevel = isAllowedClassLevel(Number(req.body?.classLevel))
        ? (Number(req.body.classLevel) as 10 | 12)
        : 12;
      const initMode = req.body?.preferredMode === 'audio' ? 'audio' : 'normal';
      const initBoardId =
        typeof req.body?.boardId === 'string' && isValidEntityId(req.body.boardId)
          ? req.body.boardId
          : 'board-cbse';
      const initRawStream =
        typeof req.body?.streamId === 'string'
          ? req.body.streamId.slice(0, 128)
          : initClassLevel === 12
            ? 'board-cbse-12-science'
            : '';
      const initStreamId = sanitizeStreamForClass(initClassLevel, initRawStream);
      const initName =
        typeof req.body?.fullName === 'string' && req.body.fullName.trim()
          ? req.body.fullName.trim().slice(0, 160)
          : id.fullName;
      const nowIso = new Date().toISOString();
      const created: StudentAccountRecord = {
        uid: id.uid,
        fullName: initName,
        email: id.email,
        preferredMode: initMode,
        boardId: initBoardId,
        classLevel: initClassLevel,
        streamId: initStreamId,
        accountStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await firestoreCommitDocument({
        collectionName: 'students',
        docId: id.uid,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          uid: created.uid,
          fullName: created.fullName,
          email: created.email,
          preferredMode: created.preferredMode,
          boardId: created.boardId,
          classLevel: created.classLevel,
          streamId: created.streamId,
          accountStatus: created.accountStatus,
        },
      });
      current = created;
      setStudentProfileDocCached(id.uid, created);
    }
    if (current.accountStatus === 'suspended') {
      res.status(403).json({ error: 'Suspended accounts cannot update profile.' });
      return;
    }

    const classLevel = Number(req.body?.classLevel ?? current.classLevel);
    if (!isAllowedClassLevel(classLevel)) {
      res.status(400).json({ error: 'Only Class 10 and Class 12 are supported.' });
      return;
    }

    const preferredMode =
      req.body?.preferredMode === 'audio' || req.body?.preferredMode === 'normal'
        ? req.body.preferredMode
        : current.preferredMode;

    const rawStreamId =
      typeof req.body?.streamId === 'string' ? req.body.streamId.slice(0, 128) : current.streamId;
    const sanitizedStreamId = sanitizeStreamForClass(classLevel, rawStreamId);
    const nextFullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim()
        ? req.body.fullName.trim().slice(0, 160)
        : current.fullName;
    const nextBoardId =
      typeof req.body?.boardId === 'string' && isValidEntityId(req.body.boardId)
        ? req.body.boardId
        : current.boardId;

    const baseChanged =
      nextFullName !== current.fullName ||
      preferredMode !== current.preferredMode ||
      nextBoardId !== current.boardId ||
      Number(classLevel) !== Number(current.classLevel) ||
      sanitizedStreamId !== (current.streamId || '');

    let updatedProfile: StudentAccountRecord = current;
    if (baseChanged) {
      await firestoreCommitDocument({
        collectionName: 'students',
        docId: id.uid,
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          uid: current.uid,
          fullName: nextFullName,
          email: current.email,
          preferredMode,
          boardId: nextBoardId,
          classLevel,
          streamId: sanitizedStreamId,
          accountStatus: current.accountStatus,
          createdAt: current.createdAt,
        },
      });
      updatedProfile = {
        ...current,
        fullName: nextFullName,
        preferredMode,
        boardId: nextBoardId,
        classLevel,
        streamId: sanitizedStreamId,
        updatedAt: new Date().toISOString(),
      };
      setStudentProfileDocCached(id.uid, updatedProfile);
    } else {
      recordSkippedWrite('students', 1);
    }

    await updateStudentExtensionAsync(
      id.uid,
      {
        photoUrl:
          req.body?.photoUrl === undefined
            ? undefined
            : typeof req.body.photoUrl === 'string' || req.body.photoUrl === null
              ? req.body.photoUrl
              : undefined,
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        dateOfBirth: typeof req.body?.dateOfBirth === 'string' ? req.body.dateOfBirth : undefined,
        academicSession:
          typeof req.body?.academicSession === 'string' ? req.body.academicSession : undefined,
        mediumOfEducation:
          req.body?.mediumOfEducation === 'hindi' || req.body?.mediumOfEducation === 'english'
            ? req.body.mediumOfEducation
            : undefined,
        targetExam: typeof req.body?.targetExam === 'string' ? req.body.targetExam : undefined,
        phoneNumber: typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber : undefined,
        selectedSubjectIds: Array.isArray(req.body?.selectedSubjectIds)
          ? (req.body.selectedSubjectIds as string[])
          : undefined,
        preferredLanguage:
          req.body?.preferredLanguage === 'hi' || req.body?.preferredLanguage === 'en'
            ? req.body.preferredLanguage
            : undefined,
        privacySettings:
          req.body?.privacySettings && typeof req.body.privacySettings === 'object'
            ? req.body.privacySettings
            : undefined,
        notificationPreferences:
          req.body?.notificationPreferences && typeof req.body.notificationPreferences === 'object'
            ? req.body.notificationPreferences
            : undefined,
      },
      id.bearerToken
    );

    res.json({
      profile: mergeStudentProfileWithExtension(updatedProfile, id.photoUrl),
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to update student profile.',
    });
  }
});

// Deactivate Student Account
studentRouter.post('/deactivate', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const current = await getStudentProfileDocCached(id.uid, id.bearerToken);
    if (!current) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'students',
      docId: id.uid,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        uid: current.uid,
        fullName: current.fullName,
        email: current.email,
        preferredMode: current.preferredMode,
        boardId: current.boardId,
        classLevel: current.classLevel,
        streamId: current.streamId,
        accountStatus: 'inactive',
        createdAt: current.createdAt,
      },
    });
    setStudentProfileDocCached(id.uid, null);
    res.json({ success: true, message: 'Account deactivated successfully.' });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to deactivate account.' });
  }
});

// Delete Student Account Data
studentRouter.delete('/account', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const current = await getStudentProfileDocCached(id.uid, id.bearerToken);
    if (!current) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    await Promise.all([
      firestoreDeleteDocument('students', id.uid, id.bearerToken),
      deleteStudentProfileDataAsync(id.uid, id.bearerToken),
      deleteStudentRewardsAsync(id.uid, id.bearerToken),
    ]);
    clearAllStudentCachesForUid(id.uid);
    res.json({ success: true, message: 'Student account record deleted.' });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete account.' });
  }
});

// Unified Student Dashboard (Real Analytics, Subject Progress, Achievements, History, Bookmarks)
studentRouter.get('/dashboard', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    let baseProfile = await getStudentProfileDocCached(id.uid, id.bearerToken);

    if (!baseProfile) {
      const nowIso = new Date().toISOString();
      const created: StudentAccountRecord = {
        uid: id.uid,
        fullName: id.fullName,
        email: id.email,
        preferredMode: 'normal',
        boardId: 'board-cbse',
        classLevel: 12,
        streamId: 'board-cbse-12-science',
        accountStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await firestoreCommitDocument({
        collectionName: 'students',
        docId: id.uid,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          uid: created.uid,
          fullName: created.fullName,
          email: created.email,
          preferredMode: created.preferredMode,
          boardId: created.boardId,
          classLevel: created.classLevel,
          streamId: created.streamId,
          accountStatus: created.accountStatus,
        },
      });
      baseProfile = created;
      setStudentProfileDocCached(id.uid, created);
    }

    if (baseProfile?.accountStatus === 'suspended') {
      res.status(403).json({
        error: 'Account suspended',
        message: 'This student account has been suspended by an administrator.',
      });
      return;
    }

    const [
      progressAll,
      bookmarksAll,
      attemptsAll,
      publishedSubjects,
      publishedChapters,
      ,
      history,
      richAttempts,
    ] = await Promise.all([
      listStudentProgressCached(id.uid, id.bearerToken).catch(() => [] as StudentProgressRecord[]),
      listStudentBookmarksCached(id.uid, id.bearerToken).catch(() => [] as StudentBookmark[]),
      listStudentTestAttemptsCached(id.uid, id.bearerToken).catch(() => [] as TestAttempt[]),
      getPublishedCollectionCached<Subject>('subjects', { bearerToken: id.bearerToken }).catch(
        () => [] as Subject[]
      ),
      getPublishedCollectionCached<Chapter>('chapters', { bearerToken: id.bearerToken }).catch(
        () => [] as Chapter[]
      ),
      syncStudentProfileExtensionFromFirestore(id.uid, id.bearerToken),
      listStudentHistoryEventsAsync(id.uid, id.bearerToken),
      listRichAttemptsForStudentAsync(id.uid, id.bearerToken),
    ]);

    const profile = baseProfile
      ? mergeStudentProfileWithExtension(baseProfile, id.photoUrl)
      : mergeStudentProfileWithExtension(
          {
            uid: id.uid,
            fullName: id.fullName,
            email: id.email,
            preferredMode: 'normal',
            boardId: 'board-cbse',
            classLevel: 12,
            streamId: 'board-cbse-12-science',
            accountStatus: 'active',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          id.photoUrl
        );

    const richAttemptsMap = new Map(richAttempts.map((r) => [r.attemptId, r]));
    const progress = progressAll.filter((p) => p.studentId === id.uid);
    const attempts = attemptsAll
      .filter((a) => a.studentId === id.uid)
      .map((a) => {
        const rich = richAttemptsMap.get(a.id);
        return rich ? { ...a, richAttempt: rich } : a;
      });

    const scopedSubjects = publishedSubjects.filter(
      (s) =>
        (!profile.boardId || s.boardId === profile.boardId) &&
        Number(s.classLevel) === Number(profile.classLevel)
    );
    const scopedSubjectIds = new Set(scopedSubjects.map((s) => s.id));
    const scopedChapters = publishedChapters.filter((c) => scopedSubjectIds.has(c.subjectId));

    const metrics = computeStudentDashboardMetrics({
      progressRecords: progress,
      historyEvents: history,
      attempts,
      publishedSubjects: scopedSubjects,
      publishedChapters: scopedChapters,
      utcOffsetMinutes: 330,
    });

    const achievements = evaluateStudentAchievements({
      metrics,
      historyEvents: history,
      attempts,
      utcOffsetMinutes: 330,
    });

    const unifiedBookmarks = filterAndDeduplicateBookmarks([
      ...bookmarksAll
        .filter((b) => b.studentId === id.uid)
        .map((b) => ({ ...b, resourceType: b.resourceType as BookmarkResourceType })),
      ...listExtendedBookmarks(id.uid),
    ]);

    res.json({
      profile,
      metrics,
      achievements,
      history,
      bookmarks: unifiedBookmarks,
      attempts,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to compute student dashboard.',
    });
  }
});

// Unified Learning History (Normal + Audio Modes)
studentRouter.get('/history', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await listStudentHistoryEventsAsync(id.uid, id.bearerToken);
    const modeParam =
      req.query?.mode === 'normal' || req.query?.mode === 'audio' ? req.query.mode : 'all';
    const filtered = filterLearningHistory(all, {
      mode: modeParam,
      subjectId: typeof req.query?.subjectId === 'string' ? req.query.subjectId : undefined,
      chapterId: typeof req.query?.chapterId === 'string' ? req.query.chapterId : undefined,
      dateFrom: typeof req.query?.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query?.dateTo === 'string' ? req.query.dateTo : undefined,
    });
    res.json({ history: filtered });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load learning history.',
    });
  }
});

studentRouter.post('/history', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const activityType = req.body?.activityType as LearningActivityType;
  const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';

  if (!ALLOWED_ACTIVITY_TYPES.includes(activityType) || !resourceId || !title) {
    res.status(400).json({
      error: 'Valid activityType, resourceId, and title are required.',
    });
    return;
  }

  try {
    const event = await recordStudentHistoryEventAsync(
      id.uid,
      {
        mode: req.body?.mode === 'audio' ? 'audio' : 'normal',
        activityType,
        resourceId,
        title,
        subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId : undefined,
        subjectName: typeof req.body?.subjectName === 'string' ? req.body.subjectName : undefined,
        chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId : undefined,
        chapterTitle: typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle : undefined,
        durationSeconds:
          typeof req.body?.durationSeconds === 'number' ? req.body.durationSeconds : null,
        durationDeltaSeconds:
          typeof req.body?.durationDeltaSeconds === 'number'
            ? req.body.durationDeltaSeconds
            : null,
        progressPercent:
          typeof req.body?.progressPercent === 'number' ? req.body.progressPercent : null,
        audioPositionSeconds:
          typeof req.body?.audioPositionSeconds === 'number'
            ? req.body.audioPositionSeconds
            : undefined,
        pageNumber: typeof req.body?.pageNumber === 'number' ? req.body.pageNumber : undefined,
        completed: Boolean(req.body?.completed),
      },
      id.bearerToken
    );

    res.status(201).json({ event });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to save learning history.',
    });
  }
});

// Daily Redeem Coins & Rewarded Video Verification (IST Timezone)
studentRouter.get('/rewards', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const rewards = await getStudentRewardsSummaryAsync(id.uid, id.bearerToken);
    res.json({ rewards });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load rewards summary.',
    });
  }
});

studentRouter.post('/rewards/daily-checkin', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const result = await claimStudentDailyCheckinAsync(id.uid, id.bearerToken);
    res.status(result.ok ? 201 : 200).json({
      ok: result.ok,
      duplicate: result.duplicate,
      message: result.message,
      transaction: result.transaction,
      rewards: result.summary,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to claim daily check-in reward.',
    });
  }
});

studentRouter.post('/rewards/ad-verify', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const result = await verifyAndCreditRewardedAdAsync(
      id.uid,
      {
        rewardToken: typeof req.body?.rewardToken === 'string' ? req.body.rewardToken : '',
        signature: typeof req.body?.signature === 'string' ? req.body.signature : '',
        provider: typeof req.body?.provider === 'string' ? req.body.provider : '',
      },
      id.bearerToken
    );
    res.status(result.statusCode).json({
      ok: result.ok,
      message: result.message,
      transaction: result.transaction,
      rewards: result.summary,
      ...(result.ok ? {} : { error: result.message }),
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to verify rewarded ad.',
    });
  }
});

studentRouter.post('/rewards/click-ad/start', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const result = await issueClickToEarnAdSessionAsync(id.uid, id.bearerToken);
    res.status(result.statusCode).json({
      ok: result.ok,
      message: result.message,
      adSessionToken: result.adSessionToken,
      minViewSeconds: result.minViewSeconds,
      coinsPerAd: result.coinsPerAd,
      rewards: result.summary,
      ...(result.ok ? {} : { error: result.message }),
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to start Click-to-Earn ad session.',
    });
  }
});

studentRouter.post('/rewards/click-ad/claim', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const adSessionToken =
      typeof req.body?.adSessionToken === 'string' ? req.body.adSessionToken : '';
    const result = await claimClickToEarnAdAsync(
      id.uid,
      { adSessionToken },
      id.bearerToken
    );
    res.status(result.statusCode).json({
      ok: result.ok,
      message: result.message,
      transaction: result.transaction,
      rewards: result.summary,
      ...(result.ok ? {} : { error: result.message }),
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to credit Click-to-Earn ad coins.',
    });
  }
});

// Safe Private Student Data Export (Never exposes other students' records)
studentRouter.get('/export', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const [baseProfile, progressAll, bookmarksAll, plansAll, attemptsAll, , learningHistory, richAttempts] =
      await Promise.all([
        getStudentProfileDocCached(id.uid, id.bearerToken).catch(() => null),
        listStudentProgressCached(id.uid, id.bearerToken).catch(() => []),
        listStudentBookmarksCached(id.uid, id.bearerToken).catch(() => []),
        listStudentStudyPlansCached(id.uid, id.bearerToken).catch(() => []),
        listStudentTestAttemptsCached(id.uid, id.bearerToken).catch(() => []),
        syncStudentProfileExtensionFromFirestore(id.uid, id.bearerToken),
        listStudentHistoryEventsAsync(id.uid, id.bearerToken),
        listRichAttemptsForStudentAsync(id.uid, id.bearerToken),
      ]);

    const profile = baseProfile
      ? mergeStudentProfileWithExtension(baseProfile, id.photoUrl)
      : null;

    const bookmarks = filterAndDeduplicateBookmarks([
      ...bookmarksAll
        .filter((b) => b.studentId === id.uid)
        .map((b) => ({ ...b, resourceType: b.resourceType as BookmarkResourceType })),
      ...listExtendedBookmarks(id.uid),
    ]);

    const richMap = new Map(richAttempts.map((r) => [r.attemptId, r]));

    res.json({
      exportedAt: new Date().toISOString(),
      studentUid: id.uid,
      profile,
      progress: progressAll.filter((p) => p.studentId === id.uid),
      bookmarks,
      studyPlans: plansAll.filter((p) => p.studentId === id.uid),
      learningHistory,
      testAttempts: attemptsAll
        .filter((a) => a.studentId === id.uid)
        .map((a) => {
          const rich = richMap.get(a.id);
          return rich ? { ...a, richAttempt: rich } : a;
        }),
      accountDeletionNote:
        'Permanent deletion of your underlying Firebase Authentication identity cannot be performed automatically from the backend without direct Firebase Console or client re-authentication.',
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to export student data.',
    });
  }
});

studentRouter.get('/progress', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await listStudentProgressCached(id.uid, id.bearerToken);
    res.json({ progress: all.filter((p) => p.studentId === id.uid) });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load progress.',
    });
  }
});

studentRouter.post('/progress', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.slice(0, 128) : '';
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.slice(0, 128) : '';
    const lastModeUsed = req.body?.lastModeUsed === 'audio' ? 'audio' : 'normal';
    const audioPositionSeconds = Math.max(0, Math.min(36000, Math.round(Number(req.body?.audioPositionSeconds) || 0)));
    const completedNotesCount = Math.max(0, Math.min(10000, Math.round(Number(req.body?.completedNotesCount) || 0)));
    const completedPyqCount = Math.max(0, Math.min(50000, Math.round(Number(req.body?.completedPyqCount) || 0)));

    const progressId = createSafeId('prog', `${id.uid.slice(0, 16)}-${chapterId}`);
    const existingList = await listStudentProgressCached(id.uid, id.bearerToken).catch(() => []);
    const existing = existingList.find((p) => p.id === progressId) ?? null;

    if (
      existing &&
      existing.subjectId === subjectId &&
      existing.chapterId === chapterId &&
      existing.lastModeUsed === lastModeUsed &&
      Number(existing.audioPositionSeconds ?? 0) === audioPositionSeconds &&
      Number(existing.completedNotesCount ?? 0) === completedNotesCount &&
      Number(existing.completedPyqCount ?? 0) === completedPyqCount
    ) {
      recordSkippedWrite('student_progress', 1);
      res.status(200).json({ ok: true, id: progressId, skipped: true });
      return;
    }

    const nextRecord: StudentProgressRecord = {
      id: progressId,
      studentId: id.uid,
      subjectId,
      chapterId,
      topicId: existing?.topicId ?? null,
      lastModeUsed,
      audioPositionSeconds,
      completedNotesCount,
      completedPyqCount,
      updatedAt: new Date().toISOString(),
    };

    await firestoreCommitDocument({
      collectionName: 'student_progress',
      docId: progressId,
      isCreate: !existing,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        id: progressId,
        studentId: id.uid,
        subjectId,
        chapterId,
        lastModeUsed,
        audioPositionSeconds,
        completedNotesCount,
        completedPyqCount,
      },
    });
    upsertStudentProgressCached(id.uid, nextRecord);
    res.status(existing ? 200 : 201).json({ ok: true, id: progressId });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to save progress.',
    });
  }
});

// Bookmarks (Shared across Normal & Audio Modes with duplicate prevention & rich reference support)
studentRouter.get('/bookmarks', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const firestoreAll = await listStudentBookmarksCached(id.uid, id.bearerToken).catch(
      () => [] as StudentBookmark[]
    );

    const combined: RichStudentBookmark[] = [
      ...firestoreAll
        .filter((b) => b.studentId === id.uid)
        .map((b) => ({ ...b, resourceType: b.resourceType as BookmarkResourceType })),
      ...listExtendedBookmarks(id.uid),
    ];

    const typeParam =
      typeof req.query?.resourceType === 'string' &&
      ALLOWED_BOOKMARK_TYPES.includes(req.query.resourceType as BookmarkResourceType)
        ? (req.query.resourceType as BookmarkResourceType)
        : 'all';

    const filtered = filterAndDeduplicateBookmarks(combined, {
      search: typeof req.query?.search === 'string' ? req.query.search : undefined,
      resourceType: typeParam,
      subjectId: typeof req.query?.subjectId === 'string' ? req.query.subjectId : undefined,
    });

    res.json({ bookmarks: filtered });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load bookmarks.' });
  }
});

studentRouter.post('/bookmarks', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const resourceType = req.body?.resourceType as BookmarkResourceType;
  const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
  const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
  const pageNumber =
    typeof req.body?.pageNumber === 'number' && Number.isFinite(req.body.pageNumber)
      ? Math.max(1, Math.round(req.body.pageNumber))
      : undefined;

  if (
    !ALLOWED_BOOKMARK_TYPES.includes(resourceType) ||
    !isValidEntityId(resourceId) ||
    !title
  ) {
    res.status(400).json({ error: 'Valid resourceType, resourceId, and title are required.' });
    return;
  }

  try {
    const dedupeKey = makeBookmarkDedupeKey({ resourceType, resourceId, pageNumber });
    const existingExtended = listExtendedBookmarks(id.uid).find(
      (b) =>
        makeBookmarkDedupeKey({
          resourceType: b.resourceType,
          resourceId: b.resourceId,
          pageNumber: b.pageNumber,
        }) === dedupeKey
    );

    if (existingExtended) {
      res.status(200).json({ bookmark: existingExtended, duplicatePrevented: true });
      return;
    }

    const useNativeFirestore = FIRESTORE_NATIVE_BOOKMARK_TYPES.has(resourceType);

    if (useNativeFirestore) {
      const bookmarkId = createSafeId(
        'bmk',
        `${id.uid.slice(0, 12)}-${resourceType}-${resourceId.slice(0, 20)}${
          pageNumber ? `-p${pageNumber}` : ''
        }`
      );
      const cachedList = await listStudentBookmarksCached(id.uid, id.bearerToken).catch(() => []);
      const existingFs = cachedList.find((b) => b.id === bookmarkId) ?? null;
      if (existingFs && existingFs.studentId === id.uid) {
        res.status(200).json({ bookmark: existingFs, duplicatePrevented: true });
        return;
      }

      const firestoreBookmarkData: Record<string, unknown> = {
        id: bookmarkId,
        studentId: id.uid,
        resourceType,
        resourceId,
        title: title.slice(0, 240),
        subjectId: subjectId.slice(0, 128),
        chapterId: chapterId.slice(0, 128),
      };
      if (typeof req.body?.topicId === 'string' && req.body.topicId.trim()) {
        firestoreBookmarkData.topicId = req.body.topicId.trim().slice(0, 128);
      }
      if (pageNumber !== undefined) {
        firestoreBookmarkData.pageNumber = pageNumber;
      }
      if (typeof req.body?.snippet === 'string' && req.body.snippet.trim()) {
        firestoreBookmarkData.snippet = req.body.snippet.trim().slice(0, 600);
      }
      if (typeof req.body?.subjectName === 'string' && req.body.subjectName.trim()) {
        firestoreBookmarkData.subjectName = req.body.subjectName.trim().slice(0, 128);
      }
      if (typeof req.body?.chapterTitle === 'string' && req.body.chapterTitle.trim()) {
        firestoreBookmarkData.chapterTitle = req.body.chapterTitle.trim().slice(0, 180);
      }
      if (typeof req.body?.referenceUrl === 'string' && req.body.referenceUrl.trim()) {
        firestoreBookmarkData.referenceUrl = req.body.referenceUrl.trim().slice(0, 600);
      }

      await firestoreCommitDocument({
        collectionName: 'bookmarks',
        docId: bookmarkId,
        isCreate: true,
        includeCreatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: firestoreBookmarkData,
      });
      invalidateStudentBookmarksCache(id.uid);
      const saved: StudentBookmark = {
        ...(firestoreBookmarkData as unknown as StudentBookmark),
        createdAt: new Date().toISOString(),
      };
      res.status(201).json({ bookmark: saved, duplicatePrevented: false });
      return;
    }

    const saved = upsertExtendedBookmark(id.uid, {
      resourceType,
      resourceId,
      title,
      subjectId,
      chapterId,
      topicId: typeof req.body?.topicId === 'string' ? req.body.topicId : undefined,
      pageNumber,
      snippet: typeof req.body?.snippet === 'string' ? req.body.snippet : undefined,
      subjectName: typeof req.body?.subjectName === 'string' ? req.body.subjectName : undefined,
      chapterTitle: typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle : undefined,
      referenceUrl: typeof req.body?.referenceUrl === 'string' ? req.body.referenceUrl : undefined,
    });

    res.status(saved.duplicatePrevented ? 200 : 201).json(saved);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save bookmark.' });
  }
});

studentRouter.delete('/bookmarks/:id', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const bookmarkId = req.params.id;
  if (!isValidEntityId(bookmarkId)) {
    res.status(400).json({ error: 'Invalid bookmark ID.' });
    return;
  }
  try {
    const removedExtended = deleteExtendedBookmark(id.uid, bookmarkId);
    const cachedBookmarks = await listStudentBookmarksCached(id.uid, id.bearerToken).catch(() => []);
    const existingFs =
      cachedBookmarks.find((b) => b.id === bookmarkId) ??
      (await firestoreGetDocument<StudentBookmark>('bookmarks', bookmarkId, id.bearerToken).catch(
        () => null
      ));

    if (existingFs) {
      if (existingFs.studentId !== id.uid) {
        res.status(403).json({ error: 'You cannot delete another student bookmark.' });
        return;
      }
      await firestoreDeleteDocument('bookmarks', bookmarkId, id.bearerToken);
      invalidateStudentBookmarksCache(id.uid);
      res.json({ deleted: true, id: bookmarkId });
      return;
    }

    if (removedExtended) {
      res.json({ deleted: true, id: bookmarkId });
      return;
    }

    res.status(404).json({ error: 'Bookmark not found.' });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete bookmark.' });
  }
});

// Study Plans
studentRouter.get('/study-plans', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await listStudentStudyPlansCached(id.uid, id.bearerToken);
    res.json({ plans: all.filter((p) => p.studentId === id.uid) });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load study plans.' });
  }
});

studentRouter.post('/study-plans', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
  const targetDate = typeof req.body?.targetDate === 'string' ? req.body.targetDate.trim() : '';
  const preferredMode = req.body?.preferredMode === 'audio' ? 'audio' : 'normal';

  if (title.length < 2) {
    res.status(400).json({ error: 'Study plan goal title must be at least 2 characters.' });
    return;
  }

  try {
    const planId = createSafeId('plan', id.uid.slice(0, 12));
    const nowIso = new Date().toISOString();
    const planData = {
      id: planId,
      studentId: id.uid,
      title: title.slice(0, 240),
      subjectId: subjectId.slice(0, 128),
      targetDate: targetDate.slice(0, 32),
      preferredMode,
      completed: false,
    } as const;
    await firestoreCommitDocument({
      collectionName: 'study_plans',
      docId: planId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: { ...planData },
    });
    invalidateStudentStudyPlansCache(id.uid);
    res.status(201).json({
      plan: {
        ...planData,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create study plan.' });
  }
});

studentRouter.patch('/study-plans/:id', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const planId = req.params.id;
  if (!isValidEntityId(planId)) {
    res.status(400).json({ error: 'Invalid study plan ID.' });
    return;
  }
  try {
    const cachedPlans = await listStudentStudyPlansCached(id.uid, id.bearerToken).catch(() => []);
    const current =
      cachedPlans.find((p) => p.id === planId) ??
      (await firestoreGetDocument<StudyPlanItem>('study_plans', planId, id.bearerToken));
    if (!current || current.studentId !== id.uid) {
      res.status(404).json({ error: 'Study plan item not found.' });
      return;
    }
    const nextCompleted =
      typeof req.body?.completed === 'boolean' ? req.body.completed : !current.completed;
    await firestoreCommitDocument({
      collectionName: 'study_plans',
      docId: planId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        ...current,
        completed: nextCompleted,
      },
    });
    invalidateStudentStudyPlansCache(id.uid);
    res.json({
      plan: {
        ...current,
        completed: nextCompleted,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update study plan.' });
  }
});

studentRouter.delete('/study-plans/:id', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const planId = req.params.id;
  if (!isValidEntityId(planId)) {
    res.status(400).json({ error: 'Invalid study plan ID.' });
    return;
  }
  try {
    await firestoreDeleteDocument('study_plans', planId, id.bearerToken);
    invalidateStudentStudyPlansCache(id.uid);
    res.json({ deleted: true, id: planId });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete study plan.' });
  }
});

// Server-Graded Online Tests, Timed Mock Sessions & Attempts
studentRouter.get('/attempts', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const [all, richAttempts] = await Promise.all([
      listStudentTestAttemptsCached(id.uid, id.bearerToken),
      listRichAttemptsForStudentAsync(id.uid, id.bearerToken),
    ]);
    const richMap = new Map(richAttempts.map((r) => [r.attemptId, r]));
    const mine = all
      .filter((a) => a.studentId === id.uid)
      .map((a) => {
        const rich = richMap.get(a.id);
        return rich ? { ...a, richAttempt: rich } : a;
      })
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
    res.json({ attempts: mine });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load test attempts.' });
  }
});

studentRouter.get('/test-sessions', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const incomplete = await listIncompleteSessionsForStudentAsync(id.uid, id.bearerToken);
    const enriched = incomplete.map((s) => {
      const timer = computeRemainingSeconds(s.startedAt, s.durationMinutes);
      return {
        ...s,
        remainingSeconds: timer.remainingSeconds,
        isExpired: timer.isExpired,
      };
    });
    res.json({ sessions: enriched });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load saved test sessions.' });
  }
});

studentRouter.post('/tests/:testId/start', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const testId = req.params.testId;
  if (!isValidEntityId(testId)) {
    res.status(400).json({ error: 'Invalid test ID.' });
    return;
  }

  const modeUsed = req.body?.modeUsed === 'audio' ? 'audio' : 'normal';
  const languageSelected =
    typeof req.body?.languageSelected === 'string' && req.body.languageSelected.trim()
      ? req.body.languageSelected.trim().slice(0, 32)
      : 'English';

  try {
    const test = await getPublishedDocCached<PracticeTest>('tests', testId, {
      bearerToken: id.bearerToken,
    });
    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'Published test not found.' });
      return;
    }

    const { testMeta } = parseTestDescriptionAndMeta(test.description, test.chapterId);
    const avail = checkTestAvailability(test, testMeta);
    if (!avail.available) {
      res.status(403).json({ error: avail.reason || 'This test is not currently available.' });
      return;
    }

    const publishedQuestions = await getPublishedCollectionCached<TestQuestion>('test_questions', {
      bearerToken: id.bearerToken,
    });
    const rawQuestions = publishedQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    if (rawQuestions.length === 0) {
      res.status(400).json({ error: 'This test does not contain any published questions yet.' });
      return;
    }

    if (testMeta.allowMultipleAttempts === false) {
      const priorAttempts = await listStudentTestAttemptsCached(id.uid, id.bearerToken);
      if (priorAttempts.some((a) => a.studentId === id.uid && a.testId === testId)) {
        res.status(409).json({
          error: 'Multiple attempts are disabled for this test, and you have already submitted an attempt.',
        });
        return;
      }
    }

    let session = await getActiveSessionForStudentTestAsync(id.uid, testId, id.bearerToken);
    if (session) {
      const timer = computeRemainingSeconds(session.startedAt, session.durationMinutes);
      const hasResponses = Object.keys(session.responsesByQuestionId).length > 0;
      if (timer.isExpired && !hasResponses) {
        session = null;
      }
    }

    if (!session) {
      const nowIso = new Date().toISOString();
      const sessionId = createSafeId('tses', `${id.uid.slice(0, 8)}-${testId.slice(0, 10)}`);
      const plan = buildAttemptQuestionPlan(rawQuestions, testMeta, sessionId);
      const expiresAt = new Date(
        Date.now() + Math.max(1, test.durationMinutes) * 60 * 1000
      ).toISOString();

      const freshSession: ActiveTestSession = {
        sessionId,
        testId,
        testTitle: test.title,
        studentId: id.uid,
        modeUsed,
        languageSelected,
        startedAt: nowIso,
        durationMinutes: Math.max(1, Number(test.durationMinutes) || 20),
        expiresAt,
        questionIdsOrder: plan.questionIdsOrder,
        optionOrdersByQuestionId: plan.optionOrdersByQuestionId,
        responsesByQuestionId: {},
        currentQuestionIndex: 0,
        status: 'in_progress',
        updatedAt: nowIso,
      };
      session = await saveTestSessionAsync(freshSession, id.bearerToken);
    }

    const questions = applyPlanToStudentQuestions(rawQuestions, {
      questionIdsOrder: session.questionIdsOrder,
      optionOrdersByQuestionId: session.optionOrdersByQuestionId,
    });
    const timer = computeRemainingSeconds(session.startedAt, session.durationMinutes);

    res.status(200).json({
      session,
      test: enrichTestRecord(test, questions.length),
      questions,
      remainingSeconds: timer.remainingSeconds,
      isExpired: timer.isExpired,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to start test session.',
    });
  }
});

studentRouter.put('/tests/:testId/progress', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const testId = req.params.testId;
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';

  if (!isValidEntityId(testId) || !sessionId) {
    res.status(400).json({ error: 'Valid testId and sessionId are required.' });
    return;
  }

  const responses: StudentQuestionResponse[] = Array.isArray(req.body?.responses)
    ? req.body.responses
    : [];
  const currentQuestionIndex =
    typeof req.body?.currentQuestionIndex === 'number'
      ? req.body.currentQuestionIndex
      : undefined;
  const languageSelected =
    typeof req.body?.languageSelected === 'string' ? req.body.languageSelected : undefined;

  const updated = await updateSessionProgressAsync(
    {
      sessionId,
      studentId: id.uid,
      responses,
      currentQuestionIndex,
      languageSelected,
    },
    id.bearerToken
  );

  if (!updated || updated.testId !== testId) {
    res.status(404).json({ error: 'Active test session not found or already submitted.' });
    return;
  }

  const timer = computeRemainingSeconds(updated.startedAt, updated.durationMinutes);
  res.json({
    session: updated,
    remainingSeconds: timer.remainingSeconds,
    isExpired: timer.isExpired,
  });
});

studentRouter.post('/tests/:testId/attempt', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const testId = req.params.testId;
  if (!isValidEntityId(testId)) {
    res.status(400).json({ error: 'Invalid test ID.' });
    return;
  }

  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const modeUsed = req.body?.modeUsed === 'audio' ? 'audio' : 'normal';
  const languageSelected =
    typeof req.body?.languageSelected === 'string' && req.body.languageSelected.trim()
      ? req.body.languageSelected.trim().slice(0, 32)
      : 'English';

  try {
    // Duplicate submission protection
    if (sessionId) {
      const existingRich = await getSubmittedAttemptForSessionAsync(sessionId, id.bearerToken);
      if (existingRich && existingRich.studentId === id.uid && existingRich.testId === testId) {
        const cachedAttempts = await listStudentTestAttemptsCached(id.uid, id.bearerToken).catch(
          () => [] as TestAttempt[]
        );
        const existingAttempt =
          cachedAttempts.find((a) => a.id === existingRich.attemptId) ??
          (await firestoreGetDocument<TestAttempt>(
            'test_attempts',
            existingRich.attemptId,
            id.bearerToken
          ));
        res.status(200).json({
          duplicatePrevented: true,
          attempt: existingAttempt
            ? { ...existingAttempt, richAttempt: existingRich }
            : {
                id: existingRich.attemptId,
                testId,
                testTitle: existingRich.testTitle,
                studentId: id.uid,
                score: existingRich.score,
                totalMarks: existingRich.totalMarks,
                percentage: existingRich.percentage,
                answers: [],
                modeUsed: existingRich.modeUsed,
                submittedAt: existingRich.submittedAt,
                richAttempt: existingRich,
              },
          grading: {
            score: existingRich.score,
            totalMarks: existingRich.totalMarks,
            percentage: existingRich.percentage,
            results: existingRich.results.map((r) => ({
              questionId: r.questionId,
              selectedOptionIndex: r.selectedOptionIndex ?? -1,
              correctOptionIndex: r.correctOptionIndex ?? 0,
              isCorrect: r.isCorrect,
              marksAwarded: r.marksAwarded,
              maxMarks: r.maxMarks,
              explanation: r.explanation ?? '',
            })),
          },
          richAttempt: existingRich,
        });
        return;
      }
    }

    const test = await getPublishedDocCached<PracticeTest>('tests', testId, {
      bearerToken: id.bearerToken,
    });
    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'Published test not found.' });
      return;
    }

    const { testMeta } = parseTestDescriptionAndMeta(test.description, test.chapterId);
    const publishedQuestions = await getPublishedCollectionCached<TestQuestion>('test_questions', {
      bearerToken: id.bearerToken,
    });
    const rawQuestionsAll = publishedQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    if (rawQuestionsAll.length === 0) {
      res.status(400).json({ error: 'This test does not contain any published questions yet.' });
      return;
    }

    const session = sessionId ? await getSessionByIdAsync(sessionId, id.bearerToken) : null;
    const validSession =
      session && session.studentId === id.uid && session.testId === testId ? session : null;

    // Order questions according to active session plan if present
    let orderedRawQuestions = rawQuestionsAll;
    if (validSession && validSession.questionIdsOrder.length > 0) {
      const byId = new Map(rawQuestionsAll.map((q) => [q.id, q]));
      const mapped = validSession.questionIdsOrder
        .map((qId) => byId.get(qId))
        .filter((q): q is TestQuestion => Boolean(q));
      if (mapped.length > 0) {
        orderedRawQuestions = mapped;
      }
    }

    // Build unified responses from either rich `responses` or legacy `answers`
    let responses: StudentQuestionResponse[] = [];
    if (Array.isArray(req.body?.responses)) {
      responses = req.body.responses as StudentQuestionResponse[];
    } else {
      const legacyAnswers = Array.isArray(req.body?.answers)
        ? req.body.answers.map((v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : -1))
        : [];
      responses = orderedRawQuestions.map((q, idx) => ({
        questionId: q.id,
        selectedOptionIndex: legacyAnswers[idx] ?? -1,
      }));
    }

    const graded = gradeFullTestAttempt({
      rawQuestions: orderedRawQuestions,
      testMeta,
      responses,
      optionOrdersByQuestionId: validSession?.optionOrdersByQuestionId,
    });

    const attemptId = createSafeId('att', `${id.uid.slice(0, 12)}-${testId.slice(0, 16)}`);
    const submittedAtIso = new Date().toISOString();
    const maxSeconds = Math.max(60, Math.round((Number(test.durationMinutes) || 20) * 60));
    const computedElapsed = validSession
      ? Math.min(
          maxSeconds,
          computeRemainingSeconds(validSession.startedAt, test.durationMinutes).elapsedSeconds
        )
      : Math.max(0, Math.min(maxSeconds, Math.round(Number(req.body?.timeTakenSeconds) || 0)));

    const attemptPayload: TestAttempt = {
      id: attemptId,
      testId,
      testTitle: test.title,
      studentId: id.uid,
      score: graded.scoreIntForFirestore,
      totalMarks: graded.totalMarks,
      percentage: graded.percentage,
      answers: graded.canonicalIntegerAnswers,
      modeUsed,
      submittedAt: submittedAtIso,
    };

    await firestoreCommitDocument({
      collectionName: 'test_attempts',
      docId: attemptId,
      isCreate: true,
      includeSubmittedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        id: attemptPayload.id,
        testId: attemptPayload.testId,
        testTitle: attemptPayload.testTitle,
        studentId: attemptPayload.studentId,
        score: attemptPayload.score,
        totalMarks: attemptPayload.totalMarks,
        percentage: attemptPayload.percentage,
        answers: attemptPayload.answers,
        modeUsed: attemptPayload.modeUsed,
      },
    });
    invalidateStudentTestAttemptsCache(id.uid);

    const richAttempt: RichTestAttemptRecord = {
      attemptId,
      testId,
      testTitle: test.title,
      studentId: id.uid,
      studentName: id.fullName,
      studentEmail: id.email,
      subjectId: test.subjectId,
      chapterId: test.chapterId,
      testType: testMeta.testType,
      modeUsed,
      languageSelected,
      startedAt: validSession?.startedAt,
      submittedAt: submittedAtIso,
      timeTakenSeconds: computedElapsed,
      score: graded.scoreIntForFirestore,
      obtainedMarksExact: graded.obtainedMarksExact,
      totalMarks: graded.totalMarks,
      percentage: graded.percentage,
      accuracyPercentage: graded.accuracyPercentage,
      correctCount: graded.correctCount,
      incorrectCount: graded.incorrectCount,
      unansweredCount: graded.unansweredCount,
      pendingEvaluationCount: graded.pendingEvaluationCount,
      negativeMarksDeducted: graded.negativeMarksDeducted,
      evaluationStatus: graded.evaluationStatus,
      responses,
      results: graded.results,
    };

    await markSessionSubmittedAndSaveRichAttemptAsync(
      {
        sessionId: validSession?.sessionId,
        richAttempt,
      },
      id.bearerToken
    );

    await recordStudentHistoryEventAsync(
      id.uid,
      {
        mode: modeUsed,
        activityType: 'test_completed',
        resourceId: testId,
        title: `Completed Test: ${test.title} (${graded.percentage}%)`,
        subjectId: test.subjectId,
        chapterId: test.chapterId,
        durationSeconds: computedElapsed,
        progressPercent: graded.percentage,
        completed: true,
        timestamp: richAttempt.submittedAt,
      },
      id.bearerToken
    );

    const legacyCompatibleGrading = {
      score: graded.scoreIntForFirestore,
      totalMarks: graded.totalMarks,
      percentage: graded.percentage,
      results: graded.results.map((r) => ({
        questionId: r.questionId,
        selectedOptionIndex: r.selectedOptionIndex ?? -1,
        correctOptionIndex: r.correctOptionIndex ?? 0,
        isCorrect: r.isCorrect,
        marksAwarded: r.marksAwarded,
        maxMarks: r.maxMarks,
        explanation: r.explanation ?? '',
      })),
    };

    res.status(201).json({
      attempt: {
        ...attemptPayload,
        richAttempt,
      },
      grading: legacyCompatibleGrading,
      graded: legacyCompatibleGrading,
      richAttempt,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to grade test attempt.' });
  }
});

studentRouter.get('/pyq-attempts', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await listStudentPyqAttemptsCached(id.uid, id.bearerToken);
    const mine = all
      .filter((a) => a.studentId === id.uid)
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
    res.json({ attempts: mine });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load PYQ practice attempts.',
    });
  }
});

studentRouter.post('/pyq-attempts', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const pyqId = typeof req.body?.pyqId === 'string' ? req.body.pyqId.trim() : '';
  if (!isValidEntityId(pyqId)) {
    res.status(400).json({ error: 'Valid pyqId is required.' });
    return;
  }

  try {
    const question = await getPublishedDocCached<PyqQuestion>('pyqs', pyqId, {
      bearerToken: id.bearerToken,
    });
    if (!question) {
      res.status(404).json({ error: 'PYQ question not found.' });
      return;
    }

    const selectedOptionIndex =
      typeof req.body?.selectedOptionIndex === 'number' &&
      Number.isInteger(req.body.selectedOptionIndex)
        ? Math.max(-1, Math.min(10, req.body.selectedOptionIndex))
        : -1;
    const descriptiveResponse =
      typeof req.body?.descriptiveResponse === 'string'
        ? req.body.descriptiveResponse.slice(0, 8000)
        : '';
    const markedForRevision = Boolean(req.body?.markedForRevision);
    const completed = Boolean(req.body?.completed);
    const modeUsed = req.body?.modeUsed === 'audio' ? 'audio' : 'normal';

    const evaluation = evaluatePyqPracticeSubmission({
      question,
      selectedOptionIndex,
      descriptiveResponse,
    });

    const attemptId = createSafeId('pyqatt', `${id.uid.slice(0, 8)}-${pyqId.slice(0, 12)}`);
    const submittedAtIso = new Date().toISOString();
    await firestoreCommitDocument({
      collectionName: 'pyq_attempts',
      docId: attemptId,
      isCreate: true,
      includeSubmittedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        id: attemptId,
        studentId: id.uid,
        pyqId: question.id,
        boardId: question.boardId,
        classLevel: Number(question.classLevel),
        subjectId: question.subjectId,
        chapterId: question.chapterId || '',
        examYear: Number(question.examYear),
        questionFormat: question.questionFormat,
        selectedOptionIndex,
        descriptiveResponse,
        isCorrect: evaluation.isCorrect,
        markedForRevision,
        completed,
        modeUsed,
      },
    });
    invalidateStudentPyqAttemptsCache(id.uid);

    await recordStudentHistoryEventAsync(
      id.uid,
      {
        mode: modeUsed,
        activityType: 'pyq_attempted',
        resourceId: question.id,
        title: `PYQ (${question.examYear}): ${question.questionText.slice(0, 80)}`,
        subjectId: question.subjectId,
        chapterId: question.chapterId || '',
        completed,
        progressPercent: completed ? 100 : null,
      },
      id.bearerToken
    );

    res.status(201).json({
      attempt: {
        id: attemptId,
        studentId: id.uid,
        pyqId: question.id,
        boardId: question.boardId,
        classLevel: question.classLevel,
        subjectId: question.subjectId,
        chapterId: question.chapterId || '',
        examYear: question.examYear,
        questionFormat: question.questionFormat,
        selectedOptionIndex,
        descriptiveResponse,
        isCorrect: evaluation.isCorrect,
        markedForRevision,
        completed,
        modeUsed,
        submittedAt: submittedAtIso,
      },
      evaluation,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to save PYQ practice attempt.',
    });
  }
});
