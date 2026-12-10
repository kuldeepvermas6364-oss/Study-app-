import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_CLASS_LEVELS,
  buildVerifiedRepetitionCluster,
  CONFIGURED_BOARDS_SHELL,
  getStreamsForClassAndBoard,
  isAllowedClassLevel,
} from './curriculum.ts';
import type { PyqQuestion } from '../types/academic.ts';

test('strictly restricts platform to Class 10 and Class 12', () => {
  assert.deepEqual(ALLOWED_CLASS_LEVELS, [10, 12]);
  assert.equal(isAllowedClassLevel(10), true);
  assert.equal(isAllowedClassLevel(12), true);
  assert.equal(isAllowedClassLevel(9), false);
  assert.equal(isAllowedClassLevel(11), false);
});

test('includes UP Board, CBSE, Bihar Board, and MP Board in configurable boards shell', () => {
  const codes = CONFIGURED_BOARDS_SHELL.map((b) => b.code);
  assert.ok(codes.includes('CBSE'));
  assert.ok(codes.includes('UPMSP'));
  assert.ok(codes.includes('BSEB'));
  assert.ok(codes.includes('MPBSE'));
});

test('Class 12 includes Science, Arts/Humanities, Commerce, Music, and board-specific streams', () => {
  const streams = getStreamsForClassAndBoard('board-up', 12);
  const names = streams.map((s) => s.name);
  assert.ok(names.includes('Science'));
  assert.ok(names.includes('Arts / Humanities'));
  assert.ok(names.includes('Commerce'));
  assert.ok(names.includes('Music'));
  assert.ok(names.includes('Board-Specific Categories'));
});

test('PYQ repetition cluster only counts verified questions and keeps category distinct', () => {
  const sampleQuestions: PyqQuestion[] = [
    {
      id: 'q1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      topicId: null,
      examYear: 2022,
      paperSetCode: 'SET-1',
      questionText: 'State Gauss law in electrostatics.',
      questionFormat: 'short_answer',
      marks: 2,
      answerText: 'Total electric flux...',
      explanationText: 'Derived from inverse square law.',
      difficulty: 'easy',
      verificationStatus: 'verified',
      audioContentId: null,
      isImportant: true,
    },
    {
      id: 'q2',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      topicId: null,
      examYear: 2024,
      paperSetCode: 'SET-2',
      questionText: 'State Gauss law in electrostatics.',
      questionFormat: 'short_answer',
      marks: 2,
      answerText: 'Total electric flux...',
      explanationText: 'Derived from inverse square law.',
      difficulty: 'easy',
      verificationStatus: 'pending_review',
      audioContentId: null,
      isImportant: true,
    },
  ];

  const cluster = buildVerifiedRepetitionCluster({
    id: 'cluster-1',
    subjectId: 'sub-phy',
    category: 'exact_repeat',
    canonicalConceptTitle: 'Gauss Law Statement',
    questions: sampleQuestions,
    adminVerified: false,
  });

  assert.equal(cluster.category, 'exact_repeat');
  assert.equal(cluster.appearanceCount, 1);
  assert.deepEqual(cluster.examYears, [2022]);
  assert.deepEqual(cluster.linkedPyqIds, ['q1']);
});
