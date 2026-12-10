import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeBoardLatestFiveYears,
  computeBoardPyqAnalytics,
  computeStudentPyqAnalytics,
  enrichRepeatedClusters,
  evaluatePyqPracticeSubmission,
  filterPyqQuestions,
  findDuplicatePyqMatches,
} from './pyqEngine.ts';
import type {
  Chapter,
  PyqAttemptRecord,
  PyqQuestion,
  QuestionPaper,
  RepeatedQuestionCluster,
  StudentBookmark,
  Subject,
} from '../types/academic.ts';

const basePyq = (overrides: Partial<PyqQuestion>): PyqQuestion => ({
  id: 'pyq-1',
  boardId: 'board-cbse',
  classLevel: 12,
  streamId: 'board-cbse-12-science',
  subjectId: 'sub-phy',
  chapterId: 'ch-1',
  topicId: 'top-1',
  examYear: 2024,
  paperSetCode: 'SET-1',
  questionText: 'State Gauss theorem in electrostatics.',
  questionFormat: 'short_answer',
  marks: 3,
  answerText: 'Total electric flux equals 1/eps0 times enclosed charge.',
  explanationText: 'Derived directly from Coulomb inverse square law.',
  difficulty: 'medium',
  sourceType: 'manual',
  verificationStatus: 'verified',
  status: 'published',
  audioContentId: null,
  isImportant: true,
  ...overrides,
});

const basePaper = (overrides: Partial<QuestionPaper>): QuestionPaper => ({
  id: 'paper-1',
  boardId: 'board-cbse',
  classLevel: 12,
  streamId: 'board-cbse-12-science',
  subjectId: 'sub-phy',
  examYear: 2024,
  title: 'CBSE Class 12 Physics Annual Paper 2024',
  language: 'English',
  pdfAssetId: 'ast-1',
  fileName: 'cbse-2024-phy.pdf',
  verificationStatus: 'verified',
  status: 'published',
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
  ...overrides,
});

describe('5-Year Board PYQ Engine', () => {
  it('computes latest 5 completed exam years per board and flags missing years honestly', () => {
    const papers = [
      basePaper({ id: 'p-2025', boardId: 'board-cbse', examYear: 2025 }),
      basePaper({ id: 'p-2023', boardId: 'board-cbse', examYear: 2023 }),
      basePaper({ id: 'p-up', boardId: 'board-up', examYear: 2024 }),
    ];
    const pyqs = [
      basePyq({ id: 'q-2022', boardId: 'board-cbse', examYear: 2022 }),
      basePyq({ id: 'q-2019', boardId: 'board-cbse', examYear: 2019 }),
    ];

    const cbseWindow = computeBoardLatestFiveYears({
      boardId: 'board-cbse',
      papers,
      pyqs,
      lookbackYears: 5,
    });

    assert.equal(cbseWindow.latestExamYear, 2025);
    assert.deepEqual(cbseWindow.windowYears, [2025, 2024, 2023, 2022, 2021]);
    assert.deepEqual(cbseWindow.availableYears, [2025, 2023, 2022]);
    assert.deepEqual(cbseWindow.missingYears, [2024, 2021]);
    assert.deepEqual(cbseWindow.olderArchiveYears, [2019]);

    const emptyBoard = computeBoardLatestFiveYears({
      boardId: 'board-bseb',
      papers,
      pyqs,
    });
    assert.equal(emptyBoard.latestExamYear, null);
    assert.deepEqual(emptyBoard.windowYears, []);
  });

  it('detects exact and near duplicates without silently matching unrelated questions', () => {
    const existing = [
      basePyq({
        id: 'q1',
        examYear: 2024,
        questionText: 'Derive the expression for capacitance of a parallel plate capacitor with dielectric.',
      }),
    ];

    const exact = findDuplicatePyqMatches({
      candidateText: 'Derive the expression for capacitance of a parallel plate capacitor with dielectric!',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-phy',
      examYear: 2024,
      existingPyqs: existing,
    });
    assert.equal(exact.length, 1);
    assert.equal(exact[0].matchType, 'exact_duplicate');

    const unrelated = findDuplicatePyqMatches({
      candidateText: 'Define Ohm law and state its limitations.',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-phy',
      examYear: 2024,
      existingPyqs: existing,
    });
    assert.equal(unrelated.length, 0);
  });

  it('keeps exact_repeat, similar_wording, and repeated_concept strictly separated and enriches verified marks/papers', () => {
    const q1 = basePyq({ id: 'q1', examYear: 2022, marks: 3, sourcePaperId: 'paper-2022' });
    const q2 = basePyq({ id: 'q2', examYear: 2024, marks: 5, sourcePaperId: 'paper-2024' });
    const q3 = basePyq({ id: 'q3', examYear: 2023, marks: 2 });

    const papers = [
      basePaper({ id: 'paper-2022', examYear: 2022, title: 'Physics 2022 Official Paper' }),
      basePaper({ id: 'paper-2024', examYear: 2024, title: 'Physics 2024 Official Paper' }),
    ];

    const clusters: RepeatedQuestionCluster[] = [
      {
        id: 'c1',
        subjectId: 'sub-phy',
        category: 'exact_repeat',
        canonicalConceptTitle: 'Gauss Theorem Statement',
        appearanceCount: 2,
        examYears: [2022, 2024],
        linkedPyqIds: ['q1', 'q2'],
        adminVerified: true,
        verificationStatus: 'verified',
        reviewerNotes: 'Identical wording.',
        status: 'published',
      },
      {
        id: 'c2',
        subjectId: 'sub-phy',
        category: 'similar_wording',
        canonicalConceptTitle: 'Gauss Law Rephrased Applications',
        appearanceCount: 1,
        examYears: [2023],
        linkedPyqIds: ['q3'],
        adminVerified: true,
        verificationStatus: 'verified',
        reviewerNotes: 'Rephrased wording.',
        status: 'published',
      },
    ];

    const enriched = enrichRepeatedClusters({
      clusters,
      pyqs: [q1, q2, q3],
      papers,
    });

    assert.equal(enriched.exactRepeat.length, 1);
    assert.equal(enriched.similarWording.length, 1);
    assert.equal(enriched.repeatedConcept.length, 0);
    assert.equal(enriched.exactRepeat[0].marksByYear[0].marks, 5);
    assert.equal(enriched.exactRepeat[0].marksByYear[0].paperTitle, 'Physics 2024 Official Paper');
  });

  it('auto-checks MCQs deterministically and handles descriptive answers without fake AI grading', () => {
    const mcq = basePyq({
      id: 'q-mcq',
      questionFormat: 'mcq',
      options: ['Volt', 'Weber', 'Tesla', 'Farad'],
      correctOptionIndex: 1,
      marks: 1,
    });

    const mcqRight = evaluatePyqPracticeSubmission({ question: mcq, selectedOptionIndex: 1 });
    assert.equal(mcqRight.isMcqAutoChecked, true);
    assert.equal(mcqRight.isCorrect, true);

    const descriptive = basePyq({ id: 'q-desc', questionFormat: 'long_answer', marks: 5 });
    const descEval = evaluatePyqPracticeSubmission({
      question: descriptive,
      descriptiveResponse: 'Flux through closed surface...',
    });
    assert.equal(descEval.isMcqAutoChecked, false);
    assert.equal(descEval.isCorrect, null);
  });

  it('filters questions accurately and calculates real board and student PYQ analytics', () => {
    const pyqs = [
      basePyq({ id: 'q1', examYear: 2024, marks: 1, questionFormat: 'mcq', options: ['A', 'B'], correctOptionIndex: 0 }),
      basePyq({ id: 'q2', examYear: 2023, marks: 5, questionFormat: 'long_answer', language: 'Hindi' }),
    ];
    const filtered = filterPyqQuestions(pyqs, { year: 2023, language: 'Hindi' });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'q2');

    const chapters: Chapter[] = [
      { id: 'ch-1', subjectId: 'sub-phy', chapterNumber: 1, title: 'Electrostatics', summary: '', status: 'published' },
    ];
    const subjects: Subject[] = [
      {
        id: 'sub-phy',
        boardId: 'board-cbse',
        classLevel: 12,
        streamId: 'board-cbse-12-science',
        code: 'PHY',
        name: 'Physics',
        medium: 'English',
        status: 'published',
        chapterCount: 1,
      },
    ];
    const boardAnalytics = computeBoardPyqAnalytics({
      pyqs,
      papers: [basePaper({})],
      clusters: [],
      chapters,
      subjects,
    });
    assert.equal(boardAnalytics.totalPyqs, 2);
    assert.equal(boardAnalytics.topRepeatedChapters[0].totalMarks, 6);

    const attempts: PyqAttemptRecord[] = [
      {
        id: 'pa-1',
        studentId: 'stu-1',
        pyqId: 'q1',
        boardId: 'board-cbse',
        classLevel: 12,
        subjectId: 'sub-phy',
        chapterId: 'ch-1',
        examYear: 2024,
        questionFormat: 'mcq',
        selectedOptionIndex: 0,
        descriptiveResponse: '',
        isCorrect: true,
        markedForRevision: true,
        completed: true,
        modeUsed: 'audio',
        submittedAt: '2026-01-01T00:00:00Z',
      },
    ];
    const bookmarks: StudentBookmark[] = [
      {
        id: 'b-1',
        studentId: 'stu-1',
        resourceType: 'pyq',
        resourceId: 'q1',
        title: 'Q1',
        subjectId: 'sub-phy',
        chapterId: 'ch-1',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];
    const studentAnalytics = computeStudentPyqAnalytics({ availablePyqs: pyqs, attempts, bookmarks });
    assert.equal(studentAnalytics.attemptedPyqsCount, 1);
    assert.equal(studentAnalytics.mcqAccuracyPercent, 100);
    assert.equal(studentAnalytics.revisionMarkedCount, 1);
    assert.equal(studentAnalytics.modeBreakdown.audio, 1);
  });
});
