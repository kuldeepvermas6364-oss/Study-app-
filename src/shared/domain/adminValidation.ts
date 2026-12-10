/**
 * Pure Admin CMS Validation, Safe Deletion & Publishing Workflow Rules
 * Shared across Backend API, Frontend Forms, and Unit Tests.
 */

import type {
  ClassLevel,
  DifficultyLevel,
  NoteContentType,
  PublishStatus,
  PyqQuestion,
  PyqRepetitionCategory,
  PyqSourceType,
  QuestionFormat,
  VerificationStatus,
} from '../types/academic.ts';
import { isAllowedClassLevel } from './curriculum.ts';

export const ALLOWED_PUBLISH_STATUSES: readonly PublishStatus[] = [
  'draft',
  'review',
  'verified',
  'published',
  'archived',
] as const;

export const ALLOWED_VERIFICATION_STATUSES: readonly VerificationStatus[] = [
  'pending_review',
  'verified',
  'rejected',
] as const;

export const ALLOWED_QUESTION_FORMATS: readonly QuestionFormat[] = [
  'mcq',
  'very_short_answer',
  'short_answer',
  'long_answer',
  'diagram_based',
  'case_study',
  'numerical',
  'descriptive',
  'other',
] as const;

export interface ValidationResult<T> {
  ok: boolean;
  errors: string[];
  value?: T;
}

export function createSafeId(prefix: string, seed?: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'rec';
  const cleanSeed = (seed ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = Math.random().toString(36).slice(2, 8);
  const combined = cleanSeed ? `${cleanPrefix}-${cleanSeed}-${rand}` : `${cleanPrefix}-${Date.now().toString(36)}-${rand}`;
  return combined.slice(0, 120);
}

export function slugifyText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export function isValidEntityId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function isPublishStatus(val: unknown): val is PublishStatus {
  return typeof val === 'string' && (ALLOWED_PUBLISH_STATUSES as readonly string[]).includes(val);
}

export function isVerificationStatus(val: unknown): val is VerificationStatus {
  return (
    typeof val === 'string' &&
    (ALLOWED_VERIFICATION_STATUSES as readonly string[]).includes(val)
  );
}

/**
 * Enforces Section 10 & 14 rule:
 * Verification-gated items (PYQs, Question Papers, Repeated Question Clusters)
 * MUST NEVER be published unless verificationStatus === 'verified'.
 */
export function canPublishVerificationGatedItem(params: {
  targetStatus: PublishStatus;
  verificationStatus: VerificationStatus;
  sourceType?: PyqSourceType;
}): { allowed: boolean; reason?: string } {
  if (params.targetStatus !== 'published') {
    return { allowed: true };
  }
  if (params.verificationStatus !== 'verified') {
    return {
      allowed: false,
      reason:
        params.sourceType === 'ocr_extracted' || params.sourceType === 'document_import'
          ? 'Unverified OCR or imported items can never be published automatically. Mark as Verified first.'
          : 'Item must be marked as Verified before publishing to students.',
    };
  }
  return { allowed: true };
}

export function validateBoardInput(
  raw: Record<string, unknown>,
  existingBoards: Array<{ id: string; code: string; name: string }>,
  editingId?: string
): ValidationResult<{
  code: string;
  name: string;
  region: string;
  description: string;
  availableClasses: ClassLevel[];
  isActive: boolean;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const region = typeof raw.region === 'string' ? raw.region.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const isActive = typeof raw.isActive === 'boolean' ? raw.isActive : true;
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (code.length < 2 || code.length > 32) {
    errors.push('Board code must be 2 to 32 characters.');
  }
  if (name.length < 2 || name.length > 180) {
    errors.push('Board name must be 2 to 180 characters.');
  }
  if (region.length < 2 || region.length > 120) {
    errors.push('Region must be 2 to 120 characters.');
  }

  const rawClasses = Array.isArray(raw.availableClasses) ? raw.availableClasses : [10, 12];
  const validClasses = Array.from(
    new Set(rawClasses.map(Number).filter((c): c is ClassLevel => isAllowedClassLevel(c)))
  ).sort((a, b) => a - b);

  if (validClasses.length === 0) {
    errors.push('Only Class 10 and Class 12 are supported; select at least one.');
  }
  if (rawClasses.some((c) => !isAllowedClassLevel(Number(c)))) {
    errors.push('Unsupported class level detected. Only Class 10 and Class 12 are permitted.');
  }

  const duplicateCode = existingBoards.some(
    (b) => b.id !== editingId && b.code.trim().toUpperCase() === code
  );
  if (duplicateCode) {
    errors.push(`A board with code "${code}" already exists.`);
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      code,
      name,
      region,
      description: description.slice(0, 1000),
      availableClasses: validClasses,
      isActive,
      status,
    },
  };
}

export function validateStreamInput(
  raw: Record<string, unknown>,
  existingStreams: Array<{ id: string; boardId: string; classLevel: number; slug: string }>,
  editingId?: string
): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  name: string;
  slug: string;
  description: string;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const slug = slugifyText(typeof raw.slug === 'string' && raw.slug.trim() ? raw.slug : name);
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (!isValidEntityId(boardId)) errors.push('Valid boardId is required.');
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (name.length < 2 || name.length > 140) errors.push('Stream name must be 2 to 140 characters.');
  if (slug.length < 2) errors.push('Valid stream slug is required.');

  const duplicate = existingStreams.some(
    (s) => s.id !== editingId && s.boardId === boardId && s.classLevel === classNum && s.slug === slug
  );
  if (duplicate) {
    errors.push(`Stream "${name}" already exists for this board and Class ${classNum}.`);
  }

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      name,
      slug,
      description: description.slice(0, 800),
      status,
    },
  };
}

export function validateSubjectInput(
  raw: Record<string, unknown>,
  existingSubjects: Array<{ id: string; boardId: string; classLevel: number; streamId: string; code: string }>,
  editingId?: string
): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  code: string;
  name: string;
  medium: string;
  description: string;
  iconAssetId: string;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const medium = typeof raw.medium === 'string' ? raw.medium.trim() : 'English';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const iconAssetId = typeof raw.iconAssetId === 'string' ? raw.iconAssetId.trim() : '';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (!isValidEntityId(boardId)) errors.push('Valid board is required.');
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (!isValidEntityId(streamId)) errors.push('Valid stream is required.');
  if (code.length < 2 || code.length > 32) errors.push('Subject code must be 2 to 32 characters.');
  if (name.length < 2 || name.length > 160) errors.push('Subject name must be 2 to 160 characters.');

  const duplicate = existingSubjects.some(
    (s) =>
      s.id !== editingId &&
      s.boardId === boardId &&
      s.classLevel === classNum &&
      s.streamId === streamId &&
      s.code.toUpperCase() === code
  );
  if (duplicate) {
    errors.push(`Subject code "${code}" already exists in this stream.`);
  }

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      code,
      name,
      medium: medium.slice(0, 40) || 'English',
      description: description.slice(0, 1000),
      iconAssetId: iconAssetId.slice(0, 128),
      status,
    },
  };
}

export function validateChapterInput(
  raw: Record<string, unknown>,
  existingChapters: Array<{ id: string; subjectId: string; chapterNumber: number }>,
  editingId?: string
): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterNumber: number;
  title: string;
  description: string;
  learningObjectives: string[];
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const chapterNumber = Number(raw.chapterNumber);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  const objectivesRaw = Array.isArray(raw.learningObjectives)
    ? raw.learningObjectives
    : typeof raw.learningObjectives === 'string'
    ? raw.learningObjectives.split('\n')
    : [];
  const learningObjectives = objectivesRaw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, 20);

  if (!isValidEntityId(boardId) || !isValidEntityId(streamId) || !isValidEntityId(subjectId)) {
    errors.push('Board, stream, and subject references are required.');
  }
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 500) {
    errors.push('Chapter number must be an integer between 1 and 500.');
  }
  if (title.length < 2 || title.length > 240) {
    errors.push('Chapter title must be 2 to 240 characters.');
  }

  const dup = existingChapters.some(
    (c) => c.id !== editingId && c.subjectId === subjectId && c.chapterNumber === chapterNumber
  );
  if (dup) {
    errors.push(`Chapter ${chapterNumber} already exists in this subject.`);
  }

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      subjectId,
      chapterNumber,
      title,
      description: description.slice(0, 1200),
      learningObjectives,
      status,
    },
  };
}

export function validateTopicInput(
  raw: Record<string, unknown>,
  existingTopics: Array<{ id: string; chapterId: string; orderIndex: number }>,
  editingId?: string
): ValidationResult<{
  subjectId: string;
  chapterId: string;
  orderIndex: number;
  title: string;
  description: string;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const chapterId = typeof raw.chapterId === 'string' ? raw.chapterId.trim() : '';
  const orderIndex = Number(raw.orderIndex);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (!isValidEntityId(subjectId) || !isValidEntityId(chapterId)) {
    errors.push('Valid subject and chapter references are required.');
  }
  if (!Number.isInteger(orderIndex) || orderIndex < 1 || orderIndex > 500) {
    errors.push('Topic order must be an integer between 1 and 500.');
  }
  if (title.length < 2 || title.length > 240) {
    errors.push('Topic title must be 2 to 240 characters.');
  }

  const dup = existingTopics.some(
    (t) => t.id !== editingId && t.chapterId === chapterId && t.orderIndex === orderIndex
  );
  if (dup) {
    errors.push(`Topic order ${orderIndex} is already taken in this chapter.`);
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      subjectId,
      chapterId,
      orderIndex,
      title,
      description: description.slice(0, 1200),
      status,
    },
  };
}

export function validateNoteInput(raw: Record<string, unknown>): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  title: string;
  language: string;
  contentType: NoteContentType;
  contentMarkdown: string;
  documentAssetId: string;
  audioContentId: string;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const chapterId = typeof raw.chapterId === 'string' ? raw.chapterId.trim() : '';
  const topicId = typeof raw.topicId === 'string' ? raw.topicId.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const language = typeof raw.language === 'string' ? raw.language.trim() : 'English';
  const contentType: NoteContentType =
    raw.contentType === 'pdf_note' ||
    raw.contentType === 'docx_note' ||
    raw.contentType === 'mixed'
      ? raw.contentType
      : 'text_lesson';
  const contentMarkdown = typeof raw.contentMarkdown === 'string' ? raw.contentMarkdown : '';
  const documentAssetId = typeof raw.documentAssetId === 'string' ? raw.documentAssetId.trim() : '';
  const audioContentId = typeof raw.audioContentId === 'string' ? raw.audioContentId.trim() : '';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (
    !isValidEntityId(boardId) ||
    !isValidEntityId(streamId) ||
    !isValidEntityId(subjectId) ||
    !isValidEntityId(chapterId)
  ) {
    errors.push('Board, stream, subject, and chapter are required.');
  }
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (title.length < 2 || title.length > 240) errors.push('Note title must be 2 to 240 characters.');
  if (!contentMarkdown.trim() && !documentAssetId) {
    errors.push('Provide note lesson text or attach a validated PDF/DOCX file.');
  }

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      subjectId,
      chapterId,
      topicId: topicId.slice(0, 128),
      title,
      language: language.slice(0, 32) || 'English',
      contentType,
      contentMarkdown: contentMarkdown.slice(0, 60000),
      documentAssetId: documentAssetId.slice(0, 128),
      audioContentId: audioContentId.slice(0, 128),
      status,
    },
  };
}

export function validatePyqInput(raw: Record<string, unknown>): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  examYear: number;
  examName: string;
  paperSetCode: string;
  language: string;
  questionText: string;
  questionImageAssetId: string;
  questionFormat: QuestionFormat;
  options: string[];
  correctOptionIndex: number;
  marks: number;
  answerText: string;
  explanationText: string;
  difficulty: DifficultyLevel;
  sourcePaperId: string;
  sourceType: PyqSourceType;
  verificationStatus: VerificationStatus;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const chapterId = typeof raw.chapterId === 'string' ? raw.chapterId.trim() : '';
  const topicId = typeof raw.topicId === 'string' ? raw.topicId.trim() : '';
  const examYear = Number(raw.examYear);
  const examName = typeof raw.examName === 'string' ? raw.examName.trim() : '';
  const paperSetCode = typeof raw.paperSetCode === 'string' ? raw.paperSetCode.trim() : '';
  const language = typeof raw.language === 'string' ? raw.language.trim() : 'English';
  const questionText = typeof raw.questionText === 'string' ? raw.questionText.trim() : '';
  const questionImageAssetId =
    typeof raw.questionImageAssetId === 'string' ? raw.questionImageAssetId.trim() : '';
  const questionFormat: QuestionFormat = (ALLOWED_QUESTION_FORMATS as readonly string[]).includes(
    String(raw.questionFormat)
  )
    ? (raw.questionFormat as QuestionFormat)
    : 'short_answer';
  const options = Array.isArray(raw.options)
    ? raw.options
        .map((o) => (typeof o === 'string' ? o.trim().slice(0, 1000) : ''))
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const rawIdx =
    raw.correctOptionIndex !== undefined && raw.correctOptionIndex !== null
      ? Number(raw.correctOptionIndex)
      : -1;
  const correctOptionIndex =
    questionFormat === 'mcq' && Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length
      ? rawIdx
      : -1;
  const marks = Number(raw.marks);
  const answerText = typeof raw.answerText === 'string' ? raw.answerText.trim() : '';
  const explanationText = typeof raw.explanationText === 'string' ? raw.explanationText.trim() : '';
  const difficulty: DifficultyLevel =
    raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium';
  const sourcePaperId = typeof raw.sourcePaperId === 'string' ? raw.sourcePaperId.trim() : '';
  const sourceType: PyqSourceType =
    raw.sourceType === 'document_import' || raw.sourceType === 'ocr_extracted'
      ? raw.sourceType
      : 'manual';
  const verificationStatus: VerificationStatus = isVerificationStatus(raw.verificationStatus)
    ? raw.verificationStatus
    : 'pending_review';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (
    !isValidEntityId(boardId) ||
    !isValidEntityId(streamId) ||
    !isValidEntityId(subjectId) ||
    !isValidEntityId(chapterId)
  ) {
    errors.push('Board, stream, subject, and chapter are required.');
  }
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (!Number.isInteger(examYear) || examYear < 1990 || examYear > 2100) {
    errors.push('Exam year must be between 1990 and 2100.');
  }
  if (questionText.length < 5 || questionText.length > 8000) {
    errors.push('Question text must be 5 to 8000 characters.');
  }
  if (!Number.isInteger(marks) || marks < 1 || marks > 100) {
    errors.push('Marks must be an integer between 1 and 100.');
  }
  if (questionFormat === 'mcq' && options.length > 0 && options.length < 2) {
    errors.push('MCQ questions with options must include at least 2 options.');
  }

  const pubCheck = canPublishVerificationGatedItem({
    targetStatus: status,
    verificationStatus,
    sourceType,
  });
  if (!pubCheck.allowed && pubCheck.reason) {
    errors.push(pubCheck.reason);
  }

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      subjectId,
      chapterId,
      topicId: topicId.slice(0, 128),
      examYear,
      examName: examName.slice(0, 120),
      paperSetCode: paperSetCode.slice(0, 64),
      language: (language.slice(0, 32) || 'English'),
      questionText,
      questionImageAssetId: questionImageAssetId.slice(0, 128),
      questionFormat,
      options,
      correctOptionIndex,
      marks,
      answerText: answerText.slice(0, 12000),
      explanationText: explanationText.slice(0, 12000),
      difficulty,
      sourcePaperId: sourcePaperId.slice(0, 128),
      sourceType,
      verificationStatus,
      status,
    },
  };
}

export function validateQuestionPaperInput(raw: Record<string, unknown>): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  examYear: number;
  examName: string;
  title: string;
  language: string;
  totalMarks: number;
  pdfAssetId: string;
  fileName: string;
  verificationStatus: VerificationStatus;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const examYear = Number(raw.examYear);
  const examName = typeof raw.examName === 'string' ? raw.examName.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const language = typeof raw.language === 'string' ? raw.language.trim() : 'English';
  const totalMarks = Math.max(0, Math.min(500, Math.round(Number(raw.totalMarks) || 0)));
  const pdfAssetId = typeof raw.pdfAssetId === 'string' ? raw.pdfAssetId.trim() : '';
  const fileName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const verificationStatus: VerificationStatus = isVerificationStatus(raw.verificationStatus)
    ? raw.verificationStatus
    : 'pending_review';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (!isValidEntityId(boardId) || !isValidEntityId(streamId) || !isValidEntityId(subjectId)) {
    errors.push('Board, stream, and subject are required.');
  }
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (!Number.isInteger(examYear) || examYear < 1990 || examYear > 2100) {
    errors.push('Exam year must be between 1990 and 2100.');
  }
  if (title.length < 2 || title.length > 240) errors.push('Paper title must be 2 to 240 characters.');
  if (!isValidEntityId(pdfAssetId)) errors.push('A validated PDF upload is required.');

  const pubCheck = canPublishVerificationGatedItem({
    targetStatus: status,
    verificationStatus,
  });
  if (!pubCheck.allowed && pubCheck.reason) errors.push(pubCheck.reason);

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      subjectId,
      examYear,
      examName: examName.slice(0, 120),
      title,
      language: language.slice(0, 32) || 'English',
      totalMarks,
      pdfAssetId,
      fileName: fileName.slice(0, 240) || 'question-paper.pdf',
      verificationStatus,
      status,
    },
  };
}

export function computeClusterFromLinkedPyqs(params: {
  subjectId: string;
  chapterId: string;
  category: PyqRepetitionCategory;
  canonicalConceptTitle: string;
  linkedPyqs: PyqQuestion[];
  verificationStatus: VerificationStatus;
  reviewerNotes: string;
  status: PublishStatus;
}): ValidationResult<{
  subjectId: string;
  chapterId: string;
  category: PyqRepetitionCategory;
  canonicalConceptTitle: string;
  appearanceCount: number;
  examYears: number[];
  linkedPyqIds: string[];
  verificationStatus: VerificationStatus;
  reviewerNotes: string;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const verifiedLinked = params.linkedPyqs.filter(
    (q) => q.subjectId === params.subjectId && q.verificationStatus === 'verified'
  );
  if (verifiedLinked.length === 0) {
    errors.push(
      'Select at least one verified PYQ in this subject. Repeat counts are strictly derived from real verified PYQs.'
    );
  }
  if (params.canonicalConceptTitle.trim().length < 3) {
    errors.push('Canonical concept title must be at least 3 characters.');
  }
  const pubCheck = canPublishVerificationGatedItem({
    targetStatus: params.status,
    verificationStatus: params.verificationStatus,
  });
  if (!pubCheck.allowed && pubCheck.reason) errors.push(pubCheck.reason);

  if (errors.length > 0) return { ok: false, errors };
  const examYears = Array.from(new Set(verifiedLinked.map((q) => q.examYear))).sort((a, b) => a - b);
  return {
    ok: true,
    errors: [],
    value: {
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      category: params.category,
      canonicalConceptTitle: params.canonicalConceptTitle.trim().slice(0, 300),
      appearanceCount: verifiedLinked.length,
      examYears,
      linkedPyqIds: verifiedLinked.map((q) => q.id),
      verificationStatus: params.verificationStatus,
      reviewerNotes: params.reviewerNotes.trim().slice(0, 1000),
      status: params.status,
    },
  };
}

export function checkSafeDeletion(params: {
  resourceLabel: string;
  dependentCounts: Array<{ label: string; count: number }>;
}): { safe: boolean; reason?: string } {
  const blocking = params.dependentCounts.filter((d) => d.count > 0);
  if (blocking.length === 0) return { safe: true };
  const details = blocking.map((d) => `${d.count} ${d.label}`).join(', ');
  return {
    safe: false,
    reason: `Cannot delete ${params.resourceLabel} because it still has ${details}. Remove or archive dependent items first.`,
  };
}

export function validatePdfDocumentInput(raw: Record<string, unknown>): ValidationResult<{
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  title: string;
  language: string;
  pdfAssetId: string;
  fileName: string;
  allowDownload: boolean;
  ocrStatus: 'none' | 'pending' | 'completed' | 'partial' | 'failed' | 'skipped';
  verificationStatus: VerificationStatus;
  status: PublishStatus;
}> {
  const errors: string[] = [];
  const boardId = typeof raw.boardId === 'string' ? raw.boardId.trim() : '';
  const classNum = Number(raw.classLevel);
  const streamId = typeof raw.streamId === 'string' ? raw.streamId.trim() : '';
  const subjectId = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  const chapterId = typeof raw.chapterId === 'string' ? raw.chapterId.trim() : '';
  const topicId = typeof raw.topicId === 'string' ? raw.topicId.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const language = typeof raw.language === 'string' ? raw.language.trim() : 'English';
  const pdfAssetId = typeof raw.pdfAssetId === 'string' ? raw.pdfAssetId.trim() : '';
  const fileName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const allowDownload = typeof raw.allowDownload === 'boolean' ? raw.allowDownload : true;
  const ocrStatus = ['none', 'pending', 'completed', 'partial', 'failed', 'skipped'].includes(
    String(raw.ocrStatus)
  )
    ? (raw.ocrStatus as any)
    : 'none';
  const verificationStatus: VerificationStatus = isVerificationStatus(raw.verificationStatus)
    ? raw.verificationStatus
    : 'pending_review';
  const status: PublishStatus = isPublishStatus(raw.status) ? raw.status : 'draft';

  if (
    !isValidEntityId(boardId) ||
    !isValidEntityId(streamId) ||
    !isValidEntityId(subjectId) ||
    !isValidEntityId(chapterId)
  ) {
    errors.push('Board, stream, subject, and chapter are required.');
  }
  if (!isAllowedClassLevel(classNum)) errors.push('Only Class 10 and Class 12 are supported.');
  if (title.length < 2 || title.length > 240) errors.push('PDF document title must be 2 to 240 characters.');
  if (!isValidEntityId(pdfAssetId)) errors.push('A validated PDF file upload is required.');

  const pubCheck = canPublishVerificationGatedItem({
    targetStatus: status,
    verificationStatus,
  });
  if (!pubCheck.allowed && pubCheck.reason) errors.push(pubCheck.reason);

  if (errors.length > 0 || !isAllowedClassLevel(classNum)) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      boardId,
      classLevel: classNum,
      streamId,
      subjectId,
      chapterId,
      topicId: topicId.slice(0, 128),
      title,
      language: language.slice(0, 32) || 'English',
      pdfAssetId,
      fileName: fileName.slice(0, 240) || 'document.pdf',
      allowDownload,
      ocrStatus,
      verificationStatus,
      status,
    },
  };
}

