/**
 * Curriculum Navigation Routes (Normal & Audio Modes Share Identical Endpoints)
 * Queries strictly published records from Firestore.
 */

import { Router } from 'express';
import {
  CONFIGURED_BOARDS_SHELL,
  getStreamsForClassAndBoard,
} from '../../shared/domain/curriculum.ts';
import {
  enrichTestRecord,
  sanitizeQuestionForStudent,
} from '../../shared/domain/testSystem.ts';
import type {
  AcademicStream,
  AppSettingsRecord,
  AudioContentItem,
  Chapter,
  EducationBoard,
  PdfDocument,
  PracticeTest,
  StudyNote,
  Subject,
  TestQuestion,
  Topic,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import { parseClassLevelParam, sanitizeIdParam } from '../middleware/validate.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';
import {
  getGlobalSettingsCached,
  getPublishedCollectionCached,
  getPublishedDocCached,
} from '../services/publishedContentCache.ts';

import {
  formatBilingualQuotaMessage,
  isQuotaErrorLike,
} from '../../shared/domain/quota.ts';
import {
  getCachedContentVersions,
} from '../services/contentVersionStore.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from '../services/quotaTracker.ts';

export const curriculumRouter = Router();

interface CacheEntry<T> {
  payload: T;
  timestamp: number;
}

const CURRICULUM_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes (auto-cleared on curriculum write)
const curriculumContentCache = new Map<string, CacheEntry<Record<string, unknown>>>();
const boardsStreamsCache = new Map<string, CacheEntry<Record<string, unknown>>>();

registerServerCacheClearer(() => {
  curriculumContentCache.clear();
  boardsStreamsCache.clear();
}, ['curriculum']);

function isQuotaError(err: unknown): boolean {
  return isQuotaErrorLike(err);
}

curriculumRouter.get('/boards', async (_req, res) => {
  const dbReady = Boolean(getFirebaseConfig());
  if (!dbReady) {
    res.json({
      boards: CONFIGURED_BOARDS_SHELL,
      configurableByAdmin: true,
      databaseConnected: false,
    });
    return;
  }

  try {
    const publishedBoards = await getPublishedCollectionCached<EducationBoard>('boards');
    const activeBoards = publishedBoards.filter((b) => b.isActive !== false);
    if (activeBoards.length > 0) {
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
      res.json({
        boards: activeBoards,
        configurableByAdmin: true,
        databaseConnected: true,
        fromDatabase: true,
      });
      return;
    }

    res.json({
      boards: CONFIGURED_BOARDS_SHELL,
      configurableByAdmin: true,
      databaseConnected: true,
      fromDatabase: false,
    });
  } catch {
    res.json({
      boards: CONFIGURED_BOARDS_SHELL,
      configurableByAdmin: true,
      databaseConnected: true,
      fromDatabase: false,
    });
  }
});

curriculumRouter.get('/streams', async (req, res) => {
  const boardId = sanitizeIdParam(req.query.boardId) ?? 'board-cbse';
  const classLevel = parseClassLevelParam(req.query.classLevel ?? 10);

  if (!classLevel) {
    res.status(400).json({
      error: 'Invalid classLevel',
      message: 'Only Class 10 and Class 12 are supported.',
    });
    return;
  }

  const dbReady = Boolean(getFirebaseConfig());
  if (dbReady) {
    try {
      const publishedStreams = await getPublishedCollectionCached<AcademicStream>('streams');
      const matched = publishedStreams.filter(
        (s) => s.boardId === boardId && Number(s.classLevel) === classLevel
      );
      if (matched.length > 0) {
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
        res.json({
          boardId,
          classLevel,
          streams: matched,
          databaseConnected: true,
          fromDatabase: true,
        });
        return;
      }
    } catch {
      // Fallback to shell streams for uninitialized boards
    }
  }

  const streams = getStreamsForClassAndBoard(boardId, classLevel);
  res.json({
    boardId,
    classLevel,
    streams,
    databaseConnected: dbReady,
    fromDatabase: false,
  });
});

curriculumRouter.get('/content', async (req, res) => {
  const boardId = sanitizeIdParam(req.query.boardId) ?? 'board-cbse';
  const classLevel = parseClassLevelParam(req.query.classLevel ?? 10);
  const streamId = sanitizeIdParam(req.query.streamId);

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
      filter: { boardId, classLevel, streamId },
      databaseConnected: false,
      subjects: [],
      chapters: [],
      topics: [],
      notes: [],
      pdfs: [],
      audioLessons: [],
      mockTests: [],
      message: 'Database not configured yet.',
    });
    return;
  }

  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const cacheKey = `${boardId}:${classLevel}:${streamId ?? 'all'}`;
  const cachedEntry = curriculumContentCache.get(cacheKey);
  if (!forceRefresh && cachedEntry && Date.now() - cachedEntry.timestamp < CURRICULUM_CACHE_TTL_MS) {
    recordCacheHit('curriculum', 9);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      ...cachedEntry.payload,
      servedFromCache: true,
      contentVersion: getCachedContentVersions().curriculumVersion,
    });
    return;
  }

  try {
    const responsePayload = await runSingleFlight(`curriculum:${cacheKey}`, async () => {
      const [
        allSubjects,
        allChapters,
        allTopics,
        allNotes,
        allPdfs,
        allAudio,
        allTests,
        allTestQuestions,
        allAssets,
      ] = await Promise.all([
        getPublishedCollectionCached<Subject>('subjects', { forceRefresh }),
        getPublishedCollectionCached<Chapter>('chapters', { forceRefresh }),
        getPublishedCollectionCached<Topic>('topics', { forceRefresh }),
        getPublishedCollectionCached<StudyNote>('notes', { forceRefresh }),
        getPublishedCollectionCached<PdfDocument>('pdf_documents', { forceRefresh }).catch(
          () => [] as PdfDocument[]
        ),
        getPublishedCollectionCached<AudioContentItem>('audio_content', { forceRefresh }),
        getPublishedCollectionCached<PracticeTest>('tests', { forceRefresh }),
        getPublishedCollectionCached<TestQuestion>('test_questions', { forceRefresh }).catch(
          () => [] as TestQuestion[]
        ),
        getPublishedCollectionCached<UploadedAssetRecord>('uploaded_assets', { forceRefresh }).catch(
          () => [] as UploadedAssetRecord[]
        ),
      ]);
      return {
        allSubjects,
        allChapters,
        allTopics,
        allNotes,
        allPdfs,
        allAudio,
        allTests,
        allTestQuestions,
        allAssets,
      };
    });
    const {
      allSubjects,
      allChapters,
      allTopics,
      allNotes,
      allPdfs,
      allAudio,
      allTests,
      allTestQuestions,
      allAssets,
    } = responsePayload;

    const subjects = allSubjects.filter(
      (s) =>
        s.boardId === boardId &&
        Number(s.classLevel) === classLevel &&
        (!streamId || s.streamId === streamId)
    );
    const subjectIds = new Set(subjects.map((s) => s.id));

    const chapters = allChapters
      .filter((c) => subjectIds.has(c.subjectId))
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
    const chapterIds = new Set(chapters.map((c) => c.id));

    const topics = allTopics
      .filter((t) => chapterIds.has(t.chapterId))
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const notes = allNotes.filter((n) => chapterIds.has(n.chapterId));
    const pdfDocuments = allPdfs.filter(
      (doc) =>
        doc.boardId === boardId &&
        Number(doc.classLevel) === classLevel &&
        (!streamId || !doc.streamId || doc.streamId === streamId || doc.streamId === 'all')
    );
    const audioLessons = allAudio.filter((a) => a.chapterId && chapterIds.has(a.chapterId));
    const qCounts = new Map<string, number>();
    for (const tq of allTestQuestions) {
      qCounts.set(tq.testId, (qCounts.get(tq.testId) ?? 0) + 1);
    }
    const nowMs = Date.now();
    const mockTests = allTests
      .filter(
        (t) =>
          t.boardId === boardId &&
          Number(t.classLevel) === classLevel &&
          (!streamId || t.streamId === streamId)
      )
      .map((t) => enrichTestRecord(t, qCounts.get(t.id) ?? 0, nowMs));

    const mediaAssets = allAssets
      .filter((asset) => {
        if (asset.kind === 'icon') return false;
        if (asset.boardId && asset.boardId !== boardId) return false;
        if (asset.classLevel && Number(asset.classLevel) !== classLevel) return false;
        if (streamId && asset.streamId && asset.streamId !== streamId) return false;
        return true;
      })
      .map((asset) => ({
        id: asset.id,
        kind: asset.kind,
        title: asset.title || asset.fileName,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        byteSize: asset.byteSize,
        storageProvider: asset.storageProvider,
        accessLevel: asset.accessLevel ?? 'public',
        boardId: asset.boardId,
        classLevel: asset.classLevel,
        streamId: asset.streamId,
        subjectId: asset.subjectId,
        chapterId: asset.chapterId,
        topicId: asset.topicId,
        studyCategory: asset.studyCategory,
        status: asset.status,
        deliveryUrl: `/api/files/${encodeURIComponent(asset.id)}`,
        createdAt: asset.createdAt,
      }));

    const resultPayload: Record<string, unknown> = {
      filter: { boardId, classLevel, streamId },
      databaseConnected: true,
      contentVersion: getCachedContentVersions().curriculumVersion,
      subjects,
      chapters,
      topics,
      notes,
      pdfs: notes.filter((n) => n.contentType === 'pdf_note' && n.documentAssetId),
      pdfDocuments,
      audioLessons,
      mediaAssets,
      mockTests,
      message:
        subjects.length > 0
          ? `Loaded ${subjects.length} published subjects from Cloud Firestore.`
          : 'No published subjects for this stream yet. Add and publish curriculum in the Admin Portal.',
    };
    curriculumContentCache.set(cacheKey, { payload: resultPayload, timestamp: Date.now() });
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json(resultPayload);
  } catch (err: unknown) {
    if (isQuotaError(err)) {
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
    console.error('[curriculum-content-error]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({
      error: 'Unable to load published curriculum. Please try again shortly.',
    });
  }
});

curriculumRouter.get('/tests', async (req, res) => {
  const boardId = sanitizeIdParam(req.query.boardId);
  const classLevel = req.query.classLevel ? parseClassLevelParam(req.query.classLevel) : undefined;
  const streamId = sanitizeIdParam(req.query.streamId);
  const subjectId = sanitizeIdParam(req.query.subjectId);
  const chapterId = sanitizeIdParam(req.query.chapterId);

  const dbReady = Boolean(getFirebaseConfig());
  if (!dbReady) {
    res.json({ tests: [], databaseConnected: false });
    return;
  }

  try {
    const [allTests, allTestQuestions] = await Promise.all([
      getPublishedCollectionCached<PracticeTest>('tests'),
      getPublishedCollectionCached<TestQuestion>('test_questions').catch(() => [] as TestQuestion[]),
    ]);

    const qCounts = new Map<string, number>();
    for (const tq of allTestQuestions) {
      qCounts.set(tq.testId, (qCounts.get(tq.testId) ?? 0) + 1);
    }

    const nowMs = Date.now();
    const filtered = allTests
      .filter((t) => {
        if (boardId && t.boardId !== boardId) return false;
        if (classLevel && Number(t.classLevel) !== classLevel) return false;
        if (streamId && t.streamId !== streamId) return false;
        if (subjectId && t.subjectId !== subjectId) return false;
        if (chapterId && t.chapterId !== chapterId) return false;
        return true;
      })
      .map((t) => enrichTestRecord(t, qCounts.get(t.id) ?? 0, nowMs));

    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({ tests: filtered, databaseConnected: true });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load published tests.',
    });
  }
});

curriculumRouter.get('/tests/:testId/questions', async (req, res) => {
  const testId = sanitizeIdParam(req.params.testId);
  if (!testId) {
    res.status(400).json({ error: 'Invalid test ID.' });
    return;
  }

  try {
    const test = await getPublishedDocCached<PracticeTest>('tests', testId);
    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'Published test not found.' });
      return;
    }

    const publishedQuestions = await getPublishedCollectionCached<TestQuestion>('test_questions');
    const questions = publishedQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((q) => sanitizeQuestionForStudent(q));

    res.json({
      test: enrichTestRecord(test, questions.length),
      questions,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load test questions.',
    });
  }
});

curriculumRouter.get('/settings', async (_req, res) => {
  try {
    const doc = await getGlobalSettingsCached();
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800');
    res.json({
      settings: doc ?? {
        id: 'global',
        platformBanner: '',
        pyqLookbackYears: 5,
        maxUploadMegabytes: 25,
        allowStudentSelfRegistration: true,
        updatedByUid: '',
        updatedAt: '',
      },
    });
  } catch {
    res.json({
      settings: {
        id: 'global',
        platformBanner: '',
        pyqLookbackYears: 5,
        maxUploadMegabytes: 25,
        allowStudentSelfRegistration: true,
        updatedByUid: '',
        updatedAt: '',
      },
    });
  }
});

curriculumRouter.get('/search', async (req, res) => {
  const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().toLowerCase();
  const boardId = sanitizeIdParam(req.query.boardId);
  const classLevel = req.query.classLevel ? parseClassLevelParam(req.query.classLevel) : undefined;

  if (!q || q.length < 2) {
    res.json({ results: [] });
    return;
  }

  const dbReady = Boolean(getFirebaseConfig());
  if (!dbReady) {
    res.json({ results: [] });
    return;
  }

  try {
    const [subjects, chapters, notes, pdfs] = await Promise.all([
      getPublishedCollectionCached<Subject>('subjects'),
      getPublishedCollectionCached<Chapter>('chapters'),
      getPublishedCollectionCached<StudyNote>('notes'),
      getPublishedCollectionCached<PdfDocument>('pdf_documents'),
    ]);

    const results: Array<{
      id: string;
      type: string;
      title: string;
      subtitle: string;
      snippet: string;
      linkUrl: string;
    }> = [];

    for (const sub of subjects) {
      if (boardId && sub.boardId !== boardId) continue;
      if (classLevel && Number(sub.classLevel) !== classLevel) continue;
      if (
        sub.name.toLowerCase().includes(q) ||
        sub.code.toLowerCase().includes(q) ||
        sub.description?.toLowerCase().includes(q)
      ) {
        results.push({
          id: sub.id,
          type: 'subject',
          title: `${sub.code} — ${sub.name}`,
          subtitle: `Class ${sub.classLevel} Subject`,
          snippet: sub.description || 'Subject curriculum',
          linkUrl: `/normal?subject=${sub.id}`,
        });
      }
    }

    for (const ch of chapters) {
      if (ch.title.toLowerCase().includes(q) || ch.description?.toLowerCase().includes(q)) {
        results.push({
          id: ch.id,
          type: 'chapter',
          title: `Ch ${ch.chapterNumber}: ${ch.title}`,
          subtitle: 'Chapter Curriculum',
          snippet: ch.description || '',
          linkUrl: `/normal?chapter=${ch.id}`,
        });
      }
    }

    for (const note of notes) {
      if (note.title.toLowerCase().includes(q) || note.contentMarkdown?.toLowerCase().includes(q)) {
        results.push({
          id: note.id,
          type: 'note',
          title: note.title,
          subtitle: `Study Note (${note.language})`,
          snippet: (note.contentMarkdown || '').slice(0, 160),
          linkUrl: `/normal?note=${note.id}`,
        });
      }
    }

    for (const pdf of pdfs) {
      if (
        pdf.status === 'published' &&
        (pdf.title.toLowerCase().includes(q) || pdf.extractedText?.toLowerCase().includes(q))
      ) {
        results.push({
          id: pdf.id,
          type: 'pdf',
          title: pdf.title,
          subtitle: `PDF Study Document (${pdf.language})`,
          snippet: (pdf.extractedText || '').slice(0, 160),
          linkUrl: `/normal?pdf=${pdf.id}`,
        });
      }
    }

    res.json({ results: results.slice(0, 30) });
  } catch {
    res.json({ results: [] });
  }
});

