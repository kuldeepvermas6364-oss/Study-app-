/**
 * Pure Publishing Readiness & Collection Workflow Rules
 * Shared across Backend API, Admin CMS forms, and unit tests.
 */

import type { PublishStatus, VerificationStatus } from '../types/academic.ts';
import { canPublishVerificationGatedItem } from './adminValidation.ts';

export const PUBLISHABLE_COLLECTIONS: ReadonlySet<string> = new Set([
  'boards',
  'streams',
  'subjects',
  'chapters',
  'topics',
  'notes',
  'pdf_documents',
  'pyqs',
  'question_papers',
  'repeated_questions',
  'audio_content',
  'tests',
  'test_questions',
]);

export const VERIFICATION_GATED_COLLECTIONS: ReadonlySet<string> = new Set([
  'pdf_documents',
  'pyqs',
  'question_papers',
  'repeated_questions',
]);

export const REVIEWER_VERIFIABLE_COLLECTIONS: ReadonlySet<string> = new Set([
  'notes',
  'pdf_documents',
  'pyqs',
  'question_papers',
  'repeated_questions',
]);

export interface SaveReadinessResult {
  canSubmit: boolean;
  blockingReason: string | null;
  actionLabel: string;
}

export function getNoteSaveReadiness(params: {
  hasChapter: boolean;
  uploading: boolean;
  busy: boolean;
  isEditing: boolean;
  status: PublishStatus;
  hasDocumentOrText?: boolean;
}): SaveReadinessResult {
  const actionLabel = params.busy
    ? 'Saving...'
    : params.isEditing
    ? params.status === 'published'
      ? 'Update & Publish Note'
      : 'Update Study Note'
    : params.status === 'published'
    ? 'Save & Publish Study Note'
    : `Save Study Note (${params.status})`;

  if (params.uploading) {
    return {
      canSubmit: false,
      blockingReason: 'Wait for the attached file upload to finish before saving.',
      actionLabel,
    };
  }
  if (!params.hasChapter) {
    return {
      canSubmit: false,
      blockingReason:
        'No Chapter is selected or created yet. Create a Chapter above first (your uploaded PDF stays attached) so you can save & publish this note.',
      actionLabel,
    };
  }
  if (params.hasDocumentOrText === false) {
    return {
      canSubmit: false,
      blockingReason: 'Write note text or attach a PDF/DOCX file before saving.',
      actionLabel,
    };
  }
  if (params.busy) {
    return {
      canSubmit: false,
      blockingReason: null,
      actionLabel,
    };
  }
  return {
    canSubmit: true,
    blockingReason: null,
    actionLabel,
  };
}

export function getPdfDocumentSaveReadiness(params: {
  hasSubject: boolean;
  hasChapter: boolean;
  hasPdfAsset: boolean;
  uploading: boolean;
  ocrRunning: boolean;
  busy: boolean;
  isEditing: boolean;
  status: PublishStatus;
  verificationStatus: VerificationStatus;
}): SaveReadinessResult & { needsVerificationFirst: boolean } {
  const pubCheck = canPublishVerificationGatedItem({
    targetStatus: params.status,
    verificationStatus: params.verificationStatus,
  });
  const needsVerificationFirst = !pubCheck.allowed;

  const actionLabel = params.busy
    ? 'Saving...'
    : params.isEditing
    ? params.status === 'published' && !needsVerificationFirst
      ? 'Update & Publish PDF'
      : 'Update PDF Document'
    : params.status === 'published' && !needsVerificationFirst
    ? 'Save & Publish PDF to Library'
    : `Save PDF to Study Library (${params.status})`;

  if (params.uploading) {
    return {
      canSubmit: false,
      needsVerificationFirst,
      blockingReason: 'Wait for PDF upload to finish before saving.',
      actionLabel,
    };
  }
  if (params.ocrRunning) {
    return {
      canSubmit: false,
      needsVerificationFirst,
      blockingReason: 'Wait for Gemini OCR extraction to finish before saving.',
      actionLabel,
    };
  }
  if (!params.hasSubject || !params.hasChapter) {
    return {
      canSubmit: false,
      needsVerificationFirst,
      blockingReason:
        'Select or create a Subject and Chapter first before saving this PDF to the library.',
      actionLabel,
    };
  }
  if (!params.hasPdfAsset) {
    return {
      canSubmit: false,
      needsVerificationFirst,
      blockingReason: 'Upload a Study PDF file first before saving.',
      actionLabel,
    };
  }
  if (needsVerificationFirst) {
    return {
      canSubmit: false,
      needsVerificationFirst: true,
      blockingReason:
        pubCheck.reason ??
        'Set Verification Gate to "verified" before publishing directly, or keep Publish Status as "draft".',
      actionLabel,
    };
  }
  if (params.busy) {
    return {
      canSubmit: false,
      needsVerificationFirst: false,
      blockingReason: null,
      actionLabel,
    };
  }
  return {
    canSubmit: true,
    needsVerificationFirst: false,
    blockingReason: null,
    actionLabel,
  };
}

export function getAudioLessonSaveReadiness(params: {
  hasChapter: boolean;
  uploading: boolean;
  busy: boolean;
  isEditing: boolean;
  status: PublishStatus;
}): SaveReadinessResult {
  const actionLabel = params.busy
    ? 'Saving...'
    : params.isEditing
    ? params.status === 'published'
      ? 'Update & Publish Audio'
      : 'Update Audio Lesson'
    : params.status === 'published'
    ? 'Save & Publish Audio Lesson'
    : `Save Audio Lesson (${params.status})`;

  if (params.uploading) {
    return {
      canSubmit: false,
      blockingReason: 'Wait for audio file upload to finish before saving.',
      actionLabel,
    };
  }
  if (!params.hasChapter) {
    return {
      canSubmit: false,
      blockingReason:
        'Create or select a Chapter first before saving & publishing this audio lesson.',
      actionLabel,
    };
  }
  if (params.busy) {
    return {
      canSubmit: false,
      blockingReason: null,
      actionLabel,
    };
  }
  return {
    canSubmit: true,
    blockingReason: null,
    actionLabel,
  };
}
