/**
 * Authenticated Unified Student Account & Progress Routes
 * Shared identically across Normal Learning Mode and Audio Learning Mode.
 */

import { Router } from 'express';
import { createSafeId, isValidEntityId } from '../../shared/domain/adminValidation.ts';
import { isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import { gradeTestAttempt } from '../../shared/domain/rbac.ts';
import type {
  PracticeTest,
  StudentAccountRecord,
  StudentBookmark,
  StudentProgressRecord,
  StudyPlanItem,
  TestAttempt,
  TestQuestion,
} from '../../shared/types/academic.ts';
import { requireStudentAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
  firestoreListCollection,
  firestoreQueryPublished,
} from '../services/firestoreRest.ts';

export const studentRouter = Router();

studentRouter.use(requireStudentAuth);

studentRouter.get('/profile', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    let profile = await firestoreGetDocument<StudentAccountRecord>(
      'students',
      id.uid,
      id.bearerToken
    );

    if (!profile) {
      await firestoreCommitDocument({
        collectionName: 'students',
        docId: id.uid,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          uid: id.uid,
          fullName: id.fullName,
          email: id.email,
          preferredMode: 'normal',
          boardId: 'board-cbse',
          classLevel: 12,
          streamId: 'board-cbse-12-science',
          accountStatus: 'active',
        },
      });
      profile = await firestoreGetDocument<StudentAccountRecord>(
        'students',
        id.uid,
        id.bearerToken
      );
    }

    if (profile?.accountStatus === 'suspended') {
      res.status(403).json({
        error: 'Account suspended',
        message: 'This student account has been suspended by an administrator.',
      });
      return;
    }

    res.json({ profile });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load student profile.',
    });
  }
});

studentRouter.put('/profile', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const current = await firestoreGetDocument<StudentAccountRecord>(
      'students',
      id.uid,
      id.bearerToken
    );
    if (!current) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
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

    await firestoreCommitDocument({
      collectionName: 'students',
      docId: id.uid,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        uid: current.uid,
        fullName:
          typeof req.body?.fullName === 'string' && req.body.fullName.trim()
            ? req.body.fullName.trim().slice(0, 160)
            : current.fullName,
        email: current.email,
        preferredMode,
        boardId:
          typeof req.body?.boardId === 'string' && isValidEntityId(req.body.boardId)
            ? req.body.boardId
            : current.boardId,
        classLevel,
        streamId:
          typeof req.body?.streamId === 'string'
            ? req.body.streamId.slice(0, 128)
            : current.streamId,
        accountStatus: current.accountStatus,
        createdAt: current.createdAt,
      },
    });

    const updated = await firestoreGetDocument<StudentAccountRecord>(
      'students',
      id.uid,
      id.bearerToken
    );
    res.json({ profile: updated });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to update student profile.',
    });
  }
});

studentRouter.get('/progress', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await firestoreListCollection<StudentProgressRecord>(
      'student_progress',
      id.bearerToken
    );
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
    const existing = await firestoreGetDocument<StudentProgressRecord>(
      'student_progress',
      progressId,
      id.bearerToken
    );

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
    res.status(existing ? 200 : 201).json({ ok: true, id: progressId });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to save progress.',
    });
  }
});

// Bookmarks (Shared across Normal & Audio Modes)
studentRouter.get('/bookmarks', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await firestoreListCollection<StudentBookmark>('bookmarks', id.bearerToken);
    res.json({ bookmarks: all.filter((b) => b.studentId === id.uid) });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load bookmarks.' });
  }
});

studentRouter.post('/bookmarks', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const resourceType = req.body?.resourceType;
  const resourceId = typeof req.body?.resourceId === 'string' ? req.body.resourceId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
  const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';

  if (
    !['note', 'pyq', 'paper', 'audio'].includes(resourceType) ||
    !isValidEntityId(resourceId) ||
    !title
  ) {
    res.status(400).json({ error: 'Valid resourceType, resourceId, and title are required.' });
    return;
  }

  try {
    const bookmarkId = createSafeId('bmk', `${id.uid.slice(0, 12)}-${resourceType}-${resourceId.slice(0, 24)}`);
    const existing = await firestoreGetDocument<StudentBookmark>('bookmarks', bookmarkId, id.bearerToken);
    if (!existing) {
      await firestoreCommitDocument({
        collectionName: 'bookmarks',
        docId: bookmarkId,
        isCreate: true,
        includeCreatedAtServerTime: true,
        bearerToken: id.bearerToken,
        data: {
          id: bookmarkId,
          studentId: id.uid,
          resourceType,
          resourceId,
          title: title.slice(0, 240),
          subjectId: subjectId.slice(0, 128),
          chapterId: chapterId.slice(0, 128),
        },
      });
    }
    const saved = await firestoreGetDocument<StudentBookmark>('bookmarks', bookmarkId, id.bearerToken);
    res.status(201).json({ bookmark: saved });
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
    await firestoreDeleteDocument('bookmarks', bookmarkId, id.bearerToken);
    res.json({ deleted: true, id: bookmarkId });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete bookmark.' });
  }
});

// Study Plans
studentRouter.get('/study-plans', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await firestoreListCollection<StudyPlanItem>('study_plans', id.bearerToken);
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
    await firestoreCommitDocument({
      collectionName: 'study_plans',
      docId: planId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        id: planId,
        studentId: id.uid,
        title: title.slice(0, 240),
        subjectId: subjectId.slice(0, 128),
        targetDate: targetDate.slice(0, 32),
        preferredMode,
        completed: false,
      },
    });
    res.status(201).json({ plan: await firestoreGetDocument<StudyPlanItem>('study_plans', planId, id.bearerToken) });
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
    const current = await firestoreGetDocument<StudyPlanItem>('study_plans', planId, id.bearerToken);
    if (!current || current.studentId !== id.uid) {
      res.status(404).json({ error: 'Study plan item not found.' });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'study_plans',
      docId: planId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: id.bearerToken,
      data: {
        ...current,
        completed: typeof req.body?.completed === 'boolean' ? req.body.completed : !current.completed,
      },
    });
    res.json({ plan: await firestoreGetDocument<StudyPlanItem>('study_plans', planId, id.bearerToken) });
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
    res.json({ deleted: true, id: planId });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete study plan.' });
  }
});

// Server-Graded Practice Test Attempts
studentRouter.get('/attempts', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  try {
    const all = await firestoreListCollection<TestAttempt>('test_attempts', id.bearerToken);
    res.json({
      attempts: all
        .filter((a) => a.studentId === id.uid)
        .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || '')),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load test attempts.' });
  }
});

studentRouter.post('/tests/:testId/attempt', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const testId = req.params.testId;
  if (!isValidEntityId(testId)) {
    res.status(400).json({ error: 'Invalid test ID.' });
    return;
  }

  const submittedAnswers = Array.isArray(req.body?.answers)
    ? req.body.answers.map((v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : -1))
    : [];
  const modeUsed = req.body?.modeUsed === 'audio' ? 'audio' : 'normal';

  try {
    const test = await firestoreGetDocument<PracticeTest>('tests', testId, id.bearerToken);
    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'Published test not found.' });
      return;
    }

    const publishedQuestions = await firestoreQueryPublished<TestQuestion>('test_questions', {
      bearerToken: id.bearerToken,
    });
    const testQuestions = publishedQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    if (testQuestions.length === 0) {
      res.status(400).json({ error: 'This test does not contain any published questions yet.' });
      return;
    }

    const graded = gradeTestAttempt(testQuestions, submittedAnswers);
    const attemptId = createSafeId('att', `${id.uid.slice(0, 12)}-${testId.slice(0, 16)}`);

    await firestoreCommitDocument({
      collectionName: 'test_attempts',
      docId: attemptId,
      isCreate: true,
      bearerToken: id.bearerToken,
      data: {
        id: attemptId,
        testId,
        testTitle: test.title,
        studentId: id.uid,
        score: graded.score,
        totalMarks: graded.totalMarks,
        percentage: graded.percentage,
        answers: submittedAnswers.slice(0, 200),
        modeUsed,
        submittedAt: new Date().toISOString(),
      },
    });

    res.status(201).json({
      attempt: await firestoreGetDocument<TestAttempt>('test_attempts', attemptId, id.bearerToken),
      graded,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to grade test attempt.' });
  }
});
