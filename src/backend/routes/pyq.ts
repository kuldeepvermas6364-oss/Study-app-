/**
 * Previous Year Question (PYQ), Question Paper & Repeated Question Routes
 * Returns strictly published AND verified records from Firestore.
 */

import { Router } from 'express';
import type {
  PyqQuestion,
  QuestionPaper,
  RepeatedQuestionCluster,
} from '../../shared/types/academic.ts';
import { parseClassLevelParam, sanitizeIdParam } from '../middleware/validate.ts';
import { firestoreQueryPublished, getFirebaseConfig } from '../services/firestoreRest.ts';

export const pyqRouter = Router();

pyqRouter.get('/records', async (req, res) => {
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
  if (!dbReady) {
    res.json({
      filter: { boardId, classLevel },
      databaseConnected: false,
      verifiedPaperCount: 0,
      lookbackYears: 5,
      questions: [],
      papers: [],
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

  try {
    const [allPyqs, allPapers, allClusters] = await Promise.all([
      firestoreQueryPublished<PyqQuestion>('pyqs', { requireVerified: true }),
      firestoreQueryPublished<QuestionPaper>('question_papers', { requireVerified: true }),
      firestoreQueryPublished<RepeatedQuestionCluster>('repeated_questions', {
        requireVerified: true,
      }),
    ]);

    const questions = allPyqs.filter(
      (q) => q.boardId === boardId && Number(q.classLevel) === classLevel
    );
    const papers = allPapers.filter(
      (p) => p.boardId === boardId && Number(p.classLevel) === classLevel
    );
    const subjectIds = new Set([
      ...questions.map((q) => q.subjectId),
      ...papers.map((p) => p.subjectId),
    ]);

    const relevantClusters = allClusters.filter((c) => subjectIds.has(c.subjectId));

    res.json({
      filter: { boardId, classLevel },
      databaseConnected: true,
      verifiedPaperCount: papers.length,
      lookbackYears: 5,
      questions,
      papers,
      repeatedClusters: {
        exactRepeat: relevantClusters.filter((c) => c.category === 'exact_repeat'),
        similarWording: relevantClusters.filter((c) => c.category === 'similar_wording'),
        repeatedConcept: relevantClusters.filter((c) => c.category === 'repeated_concept'),
      },
      rules: {
        separateExactAndSimilar: true,
        verifiedOnlyFrequencies: true,
        manualAdminReviewSupported: true,
      },
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load verified PYQ archive.',
    });
  }
});
