import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assembleVerifiedCurriculumGrounding,
  buildSelectedQuestionPayload,
  buildTeacherSystemInstruction,
  detectStudentLanguageIntent,
  getFollowUpInstruction,
  normalizeAiLanguage,
  sanitizePromptInput,
} from './aiTeacher.ts';
import type {
  Chapter,
  EducationBoard,
  PdfDocument,
  PyqQuestion,
  StudyNote,
  Subject,
  Topic,
} from '../types/academic.ts';

const BOARDS: EducationBoard[] = [
  {
    id: 'board-cbse',
    code: 'CBSE',
    name: 'CBSE',
    region: 'National',
    availableClasses: [10, 12],
    status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const SUBJECTS: Subject[] = [
  {
    id: 'sub-phy-12',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'stream-sci',
    name: 'Physics',
    code: 'PHY12',
    medium: 'English',
    description: 'Class 12 Physics',
    chapterCount: 14,
    status: 'published',
  },
];

const CHAPTERS: Chapter[] = [
  {
    id: 'ch-1',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'stream-sci',
    subjectId: 'sub-phy-12',
    chapterNumber: 1,
    title: 'Electric Charges and Fields',
    summary: 'Electric charges, Coulomb law, and Gauss theorem.',
    description: 'Coulomb law and Gauss law.',
    learningObjectives: ['Understand point charges', 'Apply Gauss Law'],
    status: 'published',
  },
];

const TOPICS: Topic[] = [
  {
    id: 'top-1',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-1',
    title: 'Gauss Law',
    orderIndex: 1,
    description: 'Electric flux through a closed Gaussian surface.',
    status: 'published',
  },
];

const NOTES: StudyNote[] = [
  {
    id: 'note-1',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'stream-sci',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-1',
    topicId: 'top-1',
    title: 'Gauss Law Summary',
    contentType: 'text_lesson',
    language: 'English',
    contentMarkdown: 'Total electric flux through a closed surface equals q enclosed divided by epsilon zero.',
    audioContentId: null,
    status: 'published',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const PDFS: PdfDocument[] = [
  {
    id: 'pdf-1',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'stream-sci',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-1',
    title: 'Chapter 1 Formula Sheet PDF',
    pdfAssetId: 'asset-1',
    fileName: 'ch1-formulas.pdf',
    pageCount: 2,
    language: 'English',
    ocrStatus: 'completed',
    extractedText: 'Phi = E · dA = q / epsilon_0',
    ocrPages: [{ pageNumber: 1, text: 'Phi = E · dA = q / epsilon_0', language: 'English', readable: true }],
    allowDownload: true,
    status: 'published',
    verificationStatus: 'verified',
  },
];

const PYQS: PyqQuestion[] = [
  {
    id: 'pyq-2024',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'stream-sci',
    subjectId: 'sub-phy-12',
    chapterId: 'ch-1',
    topicId: 'top-1',
    examYear: 2024,
    paperSetCode: '55/1/1',
    questionFormat: 'short_answer',
    marks: 3,
    difficulty: 'medium',
    questionText: 'State Gauss theorem in electrostatics.',
    answerText: 'Flux equals q_enclosed / epsilon_0.',
    explanationText: 'Derive using spherical Gaussian surface.',
    verificationStatus: 'verified',
    status: 'published',
    audioContentId: null,
    isImportant: true,
  },
];

test('assembleVerifiedCurriculumGrounding prioritizes chapter notes, OCR PDFs, and verified PYQs', () => {
  const result = assembleVerifiedCurriculumGrounding({
    context: {
      boardId: 'board-cbse',
      boardName: 'CBSE',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'sub-phy-12',
      subjectName: 'Physics',
      chapterId: 'ch-1',
      topicId: 'top-1',
      language: 'en',
      explanationLevel: 'standard',
    },
    boards: BOARDS,
    subjects: SUBJECTS,
    chapters: CHAPTERS,
    topics: TOPICS,
    notes: NOTES,
    pdfDocuments: PDFS,
    pyqs: PYQS,
    selectedQuestion: buildSelectedQuestionPayload('pyq', PYQS[0]),
  });

  assert.equal(result.hasChapterMaterial, true);
  assert.ok(result.sources.some((s) => s.type === 'note' && s.id === 'note-1'));
  assert.ok(result.sources.some((s) => s.type === 'pdf' && s.id === 'pdf-1'));
  assert.ok(result.sources.some((s) => s.type === 'pyq' && s.id === 'pyq-2024'));
  assert.match(result.groundingTextBlock, /Gauss Law Summary/);
  assert.match(result.groundingTextBlock, /State Gauss theorem/);
});

test('assembleVerifiedCurriculumGrounding sets hasChapterMaterial false when no records match', () => {
  const empty = assembleVerifiedCurriculumGrounding({
    context: {
      boardId: 'board-up',
      classLevel: 10,
      subjectId: 'unknown-sub',
      chapterId: 'unknown-ch',
      language: 'hi',
      explanationLevel: 'very_simple',
    },
    boards: BOARDS,
    subjects: SUBJECTS,
    chapters: CHAPTERS,
    topics: TOPICS,
    notes: NOTES,
    pdfDocuments: PDFS,
    pyqs: PYQS,
  });

  assert.equal(empty.hasChapterMaterial, false);
  assert.equal(empty.sources.length, 0);
});

test('buildTeacherSystemInstruction enforces Hindi/English, depth levels, and AI guardrails', () => {
  const hiPracticePrompt = buildTeacherSystemInstruction({
    context: {
      boardId: 'board-cbse',
      boardName: 'CBSE',
      classLevel: 10,
      language: 'hi',
      explanationLevel: 'very_simple',
    },
    toolMode: 'practice_generator',
    practiceType: 'mcq',
    difficulty: 'easy',
  });

  assert.match(hiPracticePrompt, /Hindi \(Devanagari script/);
  assert.match(hiPracticePrompt, /VERY SIMPLE/);
  assert.match(hiPracticePrompt, /never claim they are real past board PYQs/);
  assert.match(hiPracticePrompt, /Never invent textbook page numbers/);

  const doubtPrompt = buildTeacherSystemInstruction({
    context: {
      boardId: 'board-cbse',
      classLevel: 12,
      language: 'en',
      explanationLevel: 'detailed',
    },
    toolMode: 'doubt_solver',
  });

  assert.match(doubtPrompt, /imageReadable=false/);
  assert.match(doubtPrompt, /DETAILED/);
});

test('language normalization, sanitization, and follow-up helpers work reliably', () => {
  assert.equal(normalizeAiLanguage('hi-IN'), 'hi');
  assert.equal(normalizeAiLanguage('hi'), 'hi');
  assert.equal(normalizeAiLanguage('hinglish'), 'hinglish');
  assert.equal(normalizeAiLanguage('hi-en'), 'hinglish');
  assert.equal(normalizeAiLanguage('en-IN'), 'en');
  assert.equal(sanitizePromptInput('  hello world  ', 120).length, 11);
  assert.match(getFollowUpInstruction('explain_simpler', 'hi'), /सरल/);
  assert.match(getFollowUpInstruction('explain_simpler', 'hinglish'), /Hinglish/);
  assert.match(getFollowUpInstruction('step_by_step', 'en'), /step by step/i);
});

test('detectStudentLanguageIntent auto-matches Hinglish and Devanagari prompts', () => {
  assert.equal(detectStudentLanguageIntent('bhai ye question samjha do', 'en'), 'hinglish');
  assert.equal(detectStudentLanguageIntent('ये प्रश्न कैसे हल करें?', 'en'), 'hinglish');
  assert.equal(detectStudentLanguageIntent('Explain Gauss law briefly.', 'en'), 'en');
  assert.equal(detectStudentLanguageIntent('Explain Gauss law briefly.', 'hi'), 'hi');
  assert.equal(detectStudentLanguageIntent('Explain Gauss law briefly.', 'hinglish'), 'hinglish');

  const hinglishPrompt = buildTeacherSystemInstruction({
    context: {
      boardId: 'board-cbse',
      classLevel: 12,
      language: 'hinglish',
      explanationLevel: 'standard',
    },
    toolMode: 'doubt_solver',
  });
  assert.match(hinglishPrompt, /Hinglish/);
  assert.match(hinglishPrompt, /spokenSummary/);
});

