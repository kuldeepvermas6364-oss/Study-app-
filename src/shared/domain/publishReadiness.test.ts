import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PUBLISHABLE_COLLECTIONS,
  REVIEWER_VERIFIABLE_COLLECTIONS,
  VERIFICATION_GATED_COLLECTIONS,
  getAudioLessonSaveReadiness,
  getNoteSaveReadiness,
  getPdfDocumentSaveReadiness,
} from './publishReadiness.ts';

test('PUBLISHABLE_COLLECTIONS includes pdf_documents alongside notes and media collections', () => {
  assert.equal(PUBLISHABLE_COLLECTIONS.has('notes'), true);
  assert.equal(PUBLISHABLE_COLLECTIONS.has('pdf_documents'), true);
  assert.equal(PUBLISHABLE_COLLECTIONS.has('audio_content'), true);
  assert.equal(VERIFICATION_GATED_COLLECTIONS.has('pdf_documents'), true);
  assert.equal(REVIEWER_VERIFIABLE_COLLECTIONS.has('pdf_documents'), true);
});

test('getNoteSaveReadiness explains missing chapter clearly and formats publish CTA', () => {
  const missingChapter = getNoteSaveReadiness({
    hasChapter: false,
    uploading: false,
    busy: false,
    isEditing: false,
    status: 'published',
  });
  assert.equal(missingChapter.canSubmit, false);
  assert.match(missingChapter.blockingReason ?? '', /Chapter/i);
  assert.equal(missingChapter.actionLabel, 'Save & Publish Study Note');

  const readyDraft = getNoteSaveReadiness({
    hasChapter: true,
    uploading: false,
    busy: false,
    isEditing: false,
    status: 'draft',
    hasDocumentOrText: true,
  });
  assert.equal(readyDraft.canSubmit, true);
  assert.equal(readyDraft.blockingReason, null);
  assert.equal(readyDraft.actionLabel, 'Save Study Note (draft)');
});

test('getPdfDocumentSaveReadiness blocks direct publish until verification gate is verified', () => {
  const unverifiedPublish = getPdfDocumentSaveReadiness({
    hasSubject: true,
    hasChapter: true,
    hasPdfAsset: true,
    uploading: false,
    ocrRunning: false,
    busy: false,
    isEditing: false,
    status: 'published',
    verificationStatus: 'pending_review',
  });
  assert.equal(unverifiedPublish.canSubmit, false);
  assert.equal(unverifiedPublish.needsVerificationFirst, true);
  assert.match(unverifiedPublish.blockingReason ?? '', /Verified/i);

  const verifiedPublish = getPdfDocumentSaveReadiness({
    hasSubject: true,
    hasChapter: true,
    hasPdfAsset: true,
    uploading: false,
    ocrRunning: false,
    busy: false,
    isEditing: false,
    status: 'published',
    verificationStatus: 'verified',
  });
  assert.equal(verifiedPublish.canSubmit, true);
  assert.equal(verifiedPublish.needsVerificationFirst, false);
  assert.equal(verifiedPublish.actionLabel, 'Save & Publish PDF to Library');
});

test('getAudioLessonSaveReadiness catches missing chapter and active upload', () => {
  const uploading = getAudioLessonSaveReadiness({
    hasChapter: true,
    uploading: true,
    busy: false,
    isEditing: false,
    status: 'published',
  });
  assert.equal(uploading.canSubmit, false);
  assert.match(uploading.blockingReason ?? '', /upload/i);

  const ready = getAudioLessonSaveReadiness({
    hasChapter: true,
    uploading: false,
    busy: false,
    isEditing: false,
    status: 'published',
  });
  assert.equal(ready.canSubmit, true);
  assert.equal(ready.actionLabel, 'Save & Publish Audio Lesson');
});
