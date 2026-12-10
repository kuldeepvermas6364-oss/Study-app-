import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canPublishVerificationGatedItem,
  checkSafeDeletion,
  computeClusterFromLinkedPyqs,
  validateBoardInput,
  validateChapterInput,
  validatePyqInput,
  validateSubjectInput,
} from './adminValidation.ts';
import type { PyqQuestion } from '../types/academic.ts';

test('board validation rejects duplicate codes and non-10/12 classes', () => {
  const dup = validateBoardInput(
    { code: 'cbse', name: 'Duplicate CBSE', region: 'National', availableClasses: [10, 12] },
    [{ id: 'board-cbse', code: 'CBSE', name: 'Central Board' }]
  );
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => e.includes('already exists')));

  const invalidClass = validateBoardInput(
    { code: 'NEWB', name: 'New Board', region: 'State', availableClasses: [9, 11] },
    []
  );
  assert.equal(invalidClass.ok, false);

  const valid = validateBoardInput(
    {
      code: 'icse',
      name: 'Council for the Indian School Certificate Examinations',
      region: 'National',
      availableClasses: [10, 12],
      status: 'published',
    },
    []
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value?.code, 'ICSE');
  assert.deepEqual(valid.value?.availableClasses, [10, 12]);
});

test('subject and chapter validation reject duplicates and enforce hierarchy', () => {
  const dupSubject = validateSubjectInput(
    {
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      code: 'PHY-12',
      name: 'Physics',
    },
    [{ id: 'sub-1', boardId: 'board-cbse', classLevel: 12, streamId: 'board-cbse-12-science', code: 'PHY-12' }]
  );
  assert.equal(dupSubject.ok, false);

  const dupChapter = validateChapterInput(
    {
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-1',
      chapterNumber: 1,
      title: 'Electric Charges',
    },
    [{ id: 'ch-1', subjectId: 'sub-1', chapterNumber: 1 }]
  );
  assert.equal(dupChapter.ok, false);
});

test('never allows publishing unverified OCR or pending PYQs', () => {
  const blocked = canPublishVerificationGatedItem({
    targetStatus: 'published',
    verificationStatus: 'pending_review',
    sourceType: 'ocr_extracted',
  });
  assert.equal(blocked.allowed, false);

  const pyqBlocked = validatePyqInput({
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-1',
    chapterId: 'ch-1',
    examYear: 2024,
    questionText: 'State Gauss theorem in electrostatics.',
    questionFormat: 'short_answer',
    marks: 3,
    sourceType: 'ocr_extracted',
    verificationStatus: 'pending_review',
    status: 'published',
  });
  assert.equal(pyqBlocked.ok, false);

  const pyqAllowed = validatePyqInput({
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-1',
    chapterId: 'ch-1',
    examYear: 2024,
    questionText: 'State Gauss theorem in electrostatics.',
    questionFormat: 'short_answer',
    marks: 3,
    sourceType: 'ocr_extracted',
    verificationStatus: 'verified',
    status: 'published',
  });
  assert.equal(pyqAllowed.ok, true);
});

test('repeated cluster counts derive strictly from verified PYQs and safe deletion blocks dependencies', () => {
  const pyqs: PyqQuestion[] = [
    {
      id: 'p1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-1',
      chapterId: 'ch-1',
      topicId: null,
      examYear: 2021,
      paperSetCode: 'SET-A',
      questionText: 'Q1',
      questionFormat: 'short_answer',
      marks: 2,
      answerText: 'A1',
      explanationText: 'E1',
      difficulty: 'easy',
      verificationStatus: 'verified',
      audioContentId: null,
      isImportant: true,
    },
    {
      id: 'p2',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-1',
      chapterId: 'ch-1',
      topicId: null,
      examYear: 2024,
      paperSetCode: 'SET-B',
      questionText: 'Q2',
      questionFormat: 'short_answer',
      marks: 2,
      answerText: 'A2',
      explanationText: 'E2',
      difficulty: 'medium',
      verificationStatus: 'pending_review',
      audioContentId: null,
      isImportant: false,
    },
  ];

  const cluster = computeClusterFromLinkedPyqs({
    subjectId: 'sub-1',
    chapterId: 'ch-1',
    category: 'exact_repeat',
    canonicalConceptTitle: 'Gauss Theorem',
    linkedPyqs: pyqs,
    verificationStatus: 'verified',
    reviewerNotes: 'Verified against board papers',
    status: 'published',
  });
  assert.equal(cluster.ok, true);
  assert.equal(cluster.value?.appearanceCount, 1);
  assert.deepEqual(cluster.value?.examYears, [2021]);

  const delCheck = checkSafeDeletion({
    resourceLabel: 'board CBSE',
    dependentCounts: [
      { label: 'streams', count: 3 },
      { label: 'subjects', count: 0 },
    ],
  });
  assert.equal(delCheck.safe, false);
  assert.ok(delCheck.reason?.includes('3 streams'));
});
