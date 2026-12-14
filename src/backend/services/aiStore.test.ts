import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearStudentConversations,
  countStudentRequestsToday,
  createOrAppendConversation,
  deleteStudentConversation,
  deleteStudentScan,
  getAggregatedAiUsageStats,
  getAiFeatureConfig,
  getStudentConversation,
  getStudentSavedScan,
  listAiReportsForAdmin,
  listGeneratedAiContentForAdmin,
  listStudentConversations,
  listStudentSavedScans,
  listSubmittedScansForAdmin,
  recordAiUsageEvent,
  renameStudentConversation,
  reviewStudentScanAsAdmin,
  saveGeneratedAiContentForReview,
  saveOrUpdateStudentScan,
  submitAiResponseReport,
  updateAiFeatureConfig,
  updateAiReportReview,
  updateGeneratedAiContentReview,
} from './aiStore.ts';
import type { AiAcademicContext } from '../../shared/types/ai.ts';

const CONTEXT_12: AiAcademicContext = {
  boardId: 'board-cbse',
  boardName: 'CBSE',
  classLevel: 12,
  subjectId: 'sub-phy-12',
  subjectName: 'Physics',
  chapterId: 'ch-1',
  chapterTitle: 'Electric Charges',
  language: 'en',
  explanationLevel: 'standard',
};

test('AI conversation store strictly isolates chats by verified student UID', () => {
  const uidA = `test-stu-a-${Date.now()}`;
  const uidB = `test-stu-b-${Date.now()}`;

  const convA = createOrAppendConversation({
    studentId: uidA,
    title: 'Gauss Law Question',
    context: CONTEXT_12,
    messagesToAdd: [
      {
        id: 'm1',
        role: 'student',
        toolMode: 'chat',
        text: 'What is Gauss law?',
        createdAt: new Date().toISOString(),
      },
    ],
  });

  // Student B cannot read, rename, or delete Student A's conversation
  assert.equal(getStudentConversation(uidB, convA.id), null);
  assert.equal(renameStudentConversation(uidB, convA.id, 'Hacked Title'), null);
  assert.equal(deleteStudentConversation(uidB, convA.id), false);
  assert.equal(listStudentConversations(uidB).length, 0);

  // Student A can read, rename, & delete
  const fetched = getStudentConversation(uidA, convA.id);
  assert.ok(fetched);
  assert.equal(fetched.messages.length, 1);

  const renamed = renameStudentConversation(uidA, convA.id, 'Gauss Law Deep Dive');
  assert.ok(renamed);
  assert.equal(renamed.title, 'Gauss Law Deep Dive');
  assert.equal(getStudentConversation(uidA, convA.id)?.title, 'Gauss Law Deep Dive');

  assert.equal(deleteStudentConversation(uidA, convA.id), true);
  assert.equal(listStudentConversations(uidA).length, 0);

  clearStudentConversations(uidA);
  clearStudentConversations(uidB);
});

test('AI governance workflow tracks config, daily quotas, generated content review, and reports', () => {
  const prevConfig = getAiFeatureConfig();
  const updated = updateAiFeatureConfig(
    {
      dailyStudentLimit: 42,
      allowImageDoubts: false,
      selectedModel: 'llama-3.1-8b-instant',
    },
    'admin-test'
  );
  assert.equal(updated.dailyStudentLimit, 42);
  assert.equal(updated.allowImageDoubts, false);
  assert.equal(updated.selectedModel, 'llama-3.1-8b-instant');

  const deprecatedIgnored = updateAiFeatureConfig(
    { selectedModel: 'meta-llama/llama-4-scout-17b-16e-instruct' },
    'admin-test'
  );
  assert.equal(deprecatedIgnored.selectedModel, undefined);

  updateAiFeatureConfig({ selectedModel: 'llama-3.3-70b-versatile' }, 'admin-test');
  const clearedToEnvDefault = updateAiFeatureConfig({ selectedModel: '' }, 'admin-test');
  assert.equal(clearedToEnvDefault.selectedModel, undefined);

  const testStudent = `test-quota-${Date.now()}`;
  const before = countStudentRequestsToday(testStudent);
  recordAiUsageEvent({
    studentId: testStudent,
    toolMode: 'concept_explainer',
    language: 'hi',
    isOutOfSyllabus: false,
  });
  assert.equal(countStudentRequestsToday(testStudent), before + 1);

  const gen = saveGeneratedAiContentForReview({
    studentId: testStudent,
    toolMode: 'notes_generator',
    boardId: 'board-cbse',
    classLevel: 12,
    subjectName: 'Physics',
    chapterTitle: 'Ch 1',
    language: 'en',
    title: 'AI Revision Notes',
    contentMarkdown: 'Sample AI notes content',
  });
  assert.equal(gen.reviewStatus, 'ai_generated');

  const verified = updateGeneratedAiContentReview({
    id: gen.id,
    reviewStatus: 'published',
    reviewerNotes: 'Verified against NCERT.',
    reviewedByUid: 'admin-test',
  });
  assert.equal(verified?.reviewStatus, 'published');
  assert.ok(listGeneratedAiContentForAdmin().some((g) => g.id === gen.id));

  const report = submitAiResponseReport({
    studentId: testStudent,
    conversationId: 'aiconv-test-1',
    messageId: 'msg-test-1',
    reason: 'Unit typo in formula',
    questionExcerpt: 'Explain Gauss law',
    responseExcerpt: 'Flux = q/e0',
  });
  assert.equal(report.status, 'open');

  const resolved = updateAiReportReview({
    id: report.id,
    status: 'resolved',
    adminNote: 'Confirmed wording.',
    reviewedByUid: 'admin-test',
  });
  assert.equal(resolved?.status, 'resolved');
  assert.ok(listAiReportsForAdmin().some((r) => r.id === report.id));

  const stats = getAggregatedAiUsageStats();
  assert.ok(stats.totalRequests >= 1);
  assert.ok(stats.byLanguage.hi >= 1);

  // Restore previous config
  updateAiFeatureConfig(prevConfig, 'test-restore');
});

test('Saved scans isolate strictly by student UID and expose only explicit submissions to Admin review', () => {
  const stuA = `scan-stu-a-${Date.now()}`;
  const stuB = `scan-stu-b-${Date.now()}`;

  const privateScan = saveOrUpdateStudentScan({
    studentId: stuA,
    title: 'Private Algebra Page',
    boardId: 'board-cbse',
    classLevel: 10,
    language: 'en',
    combinedOriginalText: 'x^2 - 5x + 6 = 0',
    combinedCorrectedText: 'x^2 - 5x + 6 = 0 => (x-2)(x-3)=0',
    pages: [],
    reviewStatus: 'private',
  });

  // Strict student UID isolation
  assert.equal(getStudentSavedScan(stuB, privateScan.id), null);
  assert.equal(deleteStudentScan(stuB, privateScan.id), false);
  assert.equal(listStudentSavedScans(stuB).length, 0);
  assert.equal(listStudentSavedScans(stuA).length, 1);

  // Private scan must NOT leak into admin review queue
  assert.equal(listSubmittedScansForAdmin().some((s) => s.id === privateScan.id), false);
  assert.equal(
    reviewStudentScanAsAdmin({
      id: privateScan.id,
      reviewStatus: 'verified',
      reviewedByUid: 'admin-1',
    }),
    null
  );

  // Student cannot self-publish; submitting enters admin review queue
  const submitted = saveOrUpdateStudentScan({
    ...privateScan,
    id: privateScan.id,
    studentId: stuA,
    reviewStatus: 'submitted_for_review',
  });
  assert.equal(submitted.reviewStatus, 'submitted_for_review');
  assert.equal(listSubmittedScansForAdmin().some((s) => s.id === submitted.id), true);

  const reviewed = reviewStudentScanAsAdmin({
    id: submitted.id,
    reviewStatus: 'published',
    correctedText: 'Verified Quadratic: (x-2)(x-3)=0 -> x=2,3',
    reviewerNotes: 'Verified clear solution.',
    reviewedByUid: 'admin-1',
  });
  assert.equal(reviewed?.reviewStatus, 'published');
  assert.equal(reviewed?.combinedCorrectedText, 'Verified Quadratic: (x-2)(x-3)=0 -> x=2,3');

  assert.equal(deleteStudentScan(stuA, privateScan.id), true);
});

