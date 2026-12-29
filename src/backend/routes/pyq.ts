/**
 * Previous Year Question (PYQ), Question Paper & Repeated Question Routes
 * Returns strictly published AND verified records from Firestore.
 */

import { Router } from 'express';
import {
  computeBoardLatestFiveYears,
  enrichRepeatedClusters,
  filterPyqQuestions,
} from '../../shared/domain/pyqEngine.ts';
import type {
  AppSettingsRecord,
  Chapter,
  DifficultyLevel,
  PyqQuestion,
  QuestionPaper,
  RepeatedQuestionCluster,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import { parseClassLevelParam, sanitizeIdParam } from '../middleware/validate.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';
import {
  getGlobalSettingsCached,
  getPublishedCollectionCached,
} from '../services/publishedContentCache.ts';

import {
  clampListPageLimit,
  formatBilingualQuotaMessage,
  isQuotaErrorLike,
} from '../../shared/domain/quota.ts';
import { getCachedContentVersions } from '../services/contentVersionStore.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from '../services/quotaTracker.ts';

export const pyqRouter = Router();

const PYQ_CACHE_TTL_MS = 30 * 60 * 1000;
const pyqRecordsCache = new Map<string, { payload: Record<string, unknown>; timestamp: number }>();

registerServerCacheClearer(() => {
  pyqRecordsCache.clear();
}, ['pyq']);

pyqRouter.get('/records', async (req, res) => {
  const boardId = sanitizeIdParam(req.query.boardId) ?? 'board-cbse';
  const classLevel = parseClassLevelParam(req.query.classLevel ?? 10);
  const streamId = sanitizeIdParam(req.query.streamId);
  const subjectId = sanitizeIdParam(req.query.subjectId);
  const chapterId = sanitizeIdParam(req.query.chapterId);
  const topicId = sanitizeIdParam(req.query.topicId);
  const year = req.query.year ? Number(req.query.year) : null;
  const marks = req.query.marks ? Number(req.query.marks) : null;
  const questionFormat =
    typeof req.query.questionFormat === 'string' ? req.query.questionFormat.trim() : '';
  const difficulty =
    req.query.difficulty === 'easy' || req.query.difficulty === 'medium' || req.query.difficulty === 'hard'
      ? (req.query.difficulty as DifficultyLevel)
      : '';
  const language = typeof req.query.language === 'string' ? req.query.language.trim() : '';
  const searchText = typeof req.query.searchText === 'string' ? req.query.searchText : '';

  if (!classLevel) {
    res.status(400).json({
      error: 'Invalid classLevel',
      message: 'Only Class 10 and Class 12 are supported.',
    });
    return;
  }

  const dbReady = Boolean(getFirebaseConfig());
  if (!dbReady) {
    res.json({
      filter: { boardId, classLevel },
      databaseConnected: false,
      verifiedPaperCount: 0,
      lookbackYears: 5,
      fiveYearWindow: computeBoardLatestFiveYears({ boardId, papers: [], pyqs: [], lookbackYears: 5 }),
      questions: [],
      papers: [],
      subjects: [],
      chapters: [],
      topics: [],
      repeatedClusters: {
        exactRepeat: [],
        similarWording: [],
        repeatedConcept: [],
      },
      rules: {
        separateExactAndSimilar: true,
        verifiedOnlyFrequencies: true,
        manualAdminReviewSupported: true,
      },
    });
    return;
  }

  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const pageLimit = req.query.limit ? clampListPageLimit(req.query.limit, 25) : null;
  const cacheKey = `${boardId}:${classLevel}:${streamId ?? 'all'}:${subjectId ?? 'all'}:${year ?? 'all'}:${chapterId ?? 'all'}:${topicId ?? 'all'}:${questionFormat}:${marks ?? 'all'}:${difficulty}:${language}:${searchText.trim().toLowerCase()}:${pageLimit ?? 'all'}`;
  const cachedEntry = pyqRecordsCache.get(cacheKey);
  if (!forceRefresh && cachedEntry && Date.now() - cachedEntry.timestamp < PYQ_CACHE_TTL_MS) {
    recordCacheHit('pyq', 7);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      ...cachedEntry.payload,
      servedFromCache: true,
      pyqVersion: getCachedContentVersions().pyqVersion,
    });
    return;
  }

  try {
    const raw = await runSingleFlight(`pyq:${cacheKey}`, async () => {
      const [allPyqs, allPapers, allClusters, allSubjects, allChapters, allTopics, settingsDoc] =
        await Promise.all([
          getPublishedCollectionCached<PyqQuestion>('pyqs', { requireVerified: true, forceRefresh }),
          getPublishedCollectionCached<QuestionPaper>('question_papers', {
            requireVerified: true,
            forceRefresh,
          }),
          getPublishedCollectionCached<RepeatedQuestionCluster>('repeated_questions', {
            requireVerified: true,
            forceRefresh,
          }),
          getPublishedCollectionCached<Subject>('subjects', { forceRefresh }),
          getPublishedCollectionCached<Chapter>('chapters', { forceRefresh }),
          getPublishedCollectionCached<Topic>('topics', { forceRefresh }),
          getGlobalSettingsCached({ forceRefresh }).catch(() => null),
        ]);
      return { allPyqs, allPapers, allClusters, allSubjects, allChapters, allTopics, settingsDoc };
    });
    const { allPyqs, allPapers, allClusters, allSubjects, allChapters, allTopics, settingsDoc } = raw;

    const lookbackYears = Math.max(1, Math.min(10, Number(settingsDoc?.pyqLookbackYears) || 5));

    const boardClassQuestions = allPyqs.filter(
      (q) =>
        q.boardId === boardId &&
        Number(q.classLevel) === classLevel &&
        (!streamId || !q.streamId || q.streamId === streamId || q.streamId === 'all')
    );
    const boardClassPapers = allPapers.filter(
      (p) =>
        p.boardId === boardId &&
        Number(p.classLevel) === classLevel &&
        (!streamId || !p.streamId || p.streamId === streamId || p.streamId === 'all')
    );

    const fiveYearWindow = computeBoardLatestFiveYears({
      boardId,
      papers: boardClassPapers,
      pyqs: boardClassQuestions,
      lookbackYears,
    });

    const filteredQuestions = filterPyqQuestions(boardClassQuestions, {
      subjectId: subjectId ?? undefined,
      year: year && Number.isInteger(year) ? year : null,
      chapterId: chapterId ?? undefined,
      topicId: topicId ?? undefined,
      questionFormat: questionFormat || undefined,
      marks: marks && Number.isInteger(marks) ? marks : null,
      difficulty,
      language: language || undefined,
      searchText,
    }).sort((a, b) => b.examYear - a.examYear);

    const filteredPapers = boardClassPapers
      .filter((p) => {
        if (subjectId && p.subjectId !== subjectId) return false;
        if (year && Number.isInteger(year) && p.examYear !== year) return false;
        if (language && p.language.toLowerCase() !== language.toLowerCase()) return false;
        return true;
      })
      .sort((a, b) => b.examYear - a.examYear);

    const subjects = allSubjects.filter(
      (s) =>
        s.boardId === boardId &&
        Number(s.classLevel) === classLevel &&
        (!streamId || s.streamId === streamId)
    );
    const relevantSubjectIds = new Set([
      ...subjects.map((s) => s.id),
      ...boardClassQuestions.map((q) => q.subjectId),
      ...boardClassPapers.map((p) => p.subjectId),
    ]);

    const chapters = allChapters
      .filter((c) => relevantSubjectIds.has(c.subjectId))
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
    const chapterIds = new Set(chapters.map((c) => c.id));
    const topics = allTopics
      .filter((t) => chapterIds.has(t.chapterId))
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const scopedClusters = allClusters.filter(
      (c) =>
        relevantSubjectIds.has(c.subjectId) &&
        (!subjectId || c.subjectId === subjectId) &&
        (!chapterId || c.chapterId === chapterId)
    );

    const repeatedClusters = enrichRepeatedClusters({
      clusters: scopedClusters,
      pyqs: boardClassQuestions,
      papers: boardClassPapers,
    });

    const pagedQuestions = pageLimit ? filteredQuestions.slice(0, pageLimit) : filteredQuestions;
    const pagedPapers = pageLimit ? filteredPapers.slice(0, pageLimit) : filteredPapers;

    const payload: Record<string, unknown> = {
      filter: { boardId, classLevel },
      databaseConnected: true,
      pyqVersion: getCachedContentVersions().pyqVersion,
      verifiedPaperCount: boardClassPapers.length,
      lookbackYears,
      fiveYearWindow,
      questions: pagedQuestions,
      totalQuestions: filteredQuestions.length,
      hasMoreQuestions: pageLimit !== null && filteredQuestions.length > pageLimit,
      papers: pagedPapers,
      totalPapers: filteredPapers.length,
      subjects,
      chapters,
      topics,
      repeatedClusters,
      rules: {
        separateExactAndSimilar: true,
        verifiedOnlyFrequencies: true,
        manualAdminReviewSupported: true,
      },
    };
    pyqRecordsCache.set(cacheKey, { payload, timestamp: Date.now() });
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json(payload);
  } catch (err: unknown) {
    if (isQuotaErrorLike(err)) {
      if (cachedEntry) {
        res.json({
          ...cachedEntry.payload,
          servedFromCache: true,
          quotaLimited: true,
          message: formatBilingualQuotaMessage(true),
        });
        return;
      }
      res.status(429).json({
        error: formatBilingualQuotaMessage(false),
        code: 'RESOURCE_EXHAUSTED',
      });
      return;
    }
    console.error('[pyq-records-error]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({
      error: 'Unable to load verified PYQ archive. Please try again shortly.',
    });
  }
});
