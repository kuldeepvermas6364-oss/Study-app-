/**
 * Curriculum Navigation Routes (Normal & Audio Modes Share Identical Endpoints)
 * Queries strictly published records from Firestore.
 */

import { Router } from 'express';
import {
  CONFIGURED_BOARDS_SHELL,
  getStreamsForClassAndBoard,
} from '../../shared/domain/curriculum.ts';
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
} from '../../shared/types/academic.ts';
import { parseClassLevelParam, sanitizeIdParam } from '../middleware/validate.ts';
import {
  firestoreGetDocument,
  firestoreQueryPublished,
  getFirebaseConfig,
} from '../services/firestoreRest.ts';

export const curriculumRouter = Router();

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
    const publishedBoards = await firestoreQueryPublished<EducationBoard>('boards');
    const activeBoards = publishedBoards.filter((b) => b.isActive !== false);
    if (activeBoards.length > 0) {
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
      const publishedStreams = await firestoreQueryPublished<AcademicStream>('streams');
      const matched = publishedStreams.filter(
        (s) => s.boardId === boardId && Number(s.classLevel) === classLevel
      );
      if (matched.length > 0) {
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

  try {
    const [allSubjects, allChapters, allTopics, allNotes, allAudio, allTests] = await Promise.all([
      firestoreQueryPublished<Subject>('subjects'),
      firestoreQueryPublished<Chapter>('chapters'),
      firestoreQueryPublished<Topic>('topics'),
      firestoreQueryPublished<StudyNote>('notes'),
      firestoreQueryPublished<AudioContentItem>('audio_content'),
      firestoreQueryPublished<PracticeTest>('tests'),
    ]);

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
    const audioLessons = allAudio.filter((a) => a.chapterId && chapterIds.has(a.chapterId));
    const mockTests = allTests.filter(
      (t) => t.boardId === boardId && Number(t.classLevel) === classLevel && (!streamId || t.streamId === streamId)
    );

    res.json({
      filter: { boardId, classLevel, streamId },
      databaseConnected: true,
      subjects,
      chapters,
      topics,
      notes,
      pdfs: notes.filter((n) => n.contentType === 'pdf_note' && n.documentAssetId),
      audioLessons,
      mockTests,
      message:
        subjects.length > 0
          ? `Loaded ${subjects.length} published subjects from Cloud Firestore.`
          : 'No published subjects for this stream yet. Add and publish curriculum in the Admin Portal.',
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load published curriculum.',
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
    const test = await firestoreGetDocument<PracticeTest>('tests', testId);
    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'Published test not found.' });
      return;
    }

    const publishedQuestions = await firestoreQueryPublished<TestQuestion>('test_questions');
    const questions = publishedQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((q) => ({
        id: q.id,
        testId: q.testId,
        orderIndex: q.orderIndex,
        questionText: q.questionText,
        options: q.options,
        marks: q.marks,
        status: q.status,
      }));

    res.json({ test, questions });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load test questions.',
    });
  }
});

curriculumRouter.get('/settings', async (_req, res) => {
  try {
    const doc = await firestoreGetDocument<AppSettingsRecord>('app_settings', 'global');
    res.json({
      settings: doc ?? {
        id: 'global',
        platformBanner: '',
        pyqLookbackYears: 5,
        maxUploadMegabytes: 3,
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
        maxUploadMegabytes: 3,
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
      firestoreQueryPublished<Subject>('subjects'),
      firestoreQueryPublished<Chapter>('chapters'),
      firestoreQueryPublished<StudyNote>('notes'),
      firestoreQueryPublished<PdfDocument>('pdf_documents'),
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

