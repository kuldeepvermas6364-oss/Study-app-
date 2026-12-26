import {
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  Edit2,
  Eye,
  FileUp,
  Globe,
  HardDriveUpload,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  authorizeAdminTeamMember,
  createAdminTest,
  createAdminTestQuestion,
  deleteAdminAsset,
  deleteAdminTest,
  deleteAdminTestQuestion,
  evaluateAdminTestAttempt,
  fetchAdminServicesStatus,
  fetchAdminTestAttempts,
  fetchAdminTestQuestions,
  generateAdminTestMcqs,
  importAdminTestQuestions,
  replaceAdminAsset,
  revokeAdminTeamMember,
  testAdminCloudinaryConnection,
  testAdminDuckDuckGoConnection,
  testAdminGroqConnection,
  updateAdminAssetMetadata,
  updateAdminSettings,
  updateAdminTeamMember,
  updateAdminTest,
  updateAdminTestQuestion,
  uploadAdminAsset,
  type AdminServicesStatusResponse,
  type GenerateAdminTestMcqsResponse,
  type GeneratedAdminMcqDraft,
} from '../../services/apiClient.ts';
import { ALLOWED_PUBLISH_STATUSES } from '../../shared/domain/adminValidation.ts';
import {
  canDeleteRecords,
  canManageAdmins,
  canManageAppSettings,
  canPublishContent,
  canVerifyContent,
  canWriteCurriculumAndContent,
} from '../../shared/domain/rbac.ts';
import {
  isObjectiveQuestionType,
  parseExplanationAndAnswerKey,
  parseQuestionTextAndPublicMeta,
  parseTestDescriptionAndMeta,
} from '../../shared/domain/testSystem.ts';
import {
  DEFAULT_MAX_UPLOAD_MEGABYTES,
  MAX_CONFIGURABLE_UPLOAD_MEGABYTES,
  detectUploadAssetKind,
  normalizeConfiguredMaxMegabytes,
} from '../../shared/domain/uploadSecurity.ts';
import { expandSelectedFilesWithZip } from '../../shared/domain/zipBatchExpand.ts';
import {
  BatchUploadQueue,
  createBatchQueueItem,
  type BatchQueueItem,
} from './BatchUploadQueue.tsx';
import type {
  AdminRole,
  AdminUserProfile,
  AppSettingsRecord,
  ClassLevel,
  DifficultyLevel,
  ExtendedQuestionType,
  PracticeTest,
  PublishStatus,
  RichTestAttemptRecord,
  TestAttempt,
  TestQuestion,
  TestType,
  UploadAssetKind,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import { AssetPreviewModal, DeleteConfirmBar, StatusTag } from './AdminSharedUi.tsx';

const INPUT_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100';

// ---------------------------------------------------------------------------
// 15. Practice Tests & Question Builder Manager
// ---------------------------------------------------------------------------

export function TestsManager({
  highContrast,
  token,
  adminRole,
  data,
  tests,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  data: ContentDataBundle;
  tests: Array<PracticeTest & { questionCount?: number }>;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const canWrite = canWriteCurriculumAndContent(adminRole);
  const canDelete = canDeleteRecords(adminRole);
  const canEvaluate = canVerifyContent(adminRole);

  // Test & Mock Exam Form State
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [instructionsText, setInstructionsText] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [testType, setTestType] = useState<TestType>('practice');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [negativeMarkingEnabled, setNegativeMarkingEnabled] = useState(false);
  const [negativeMarksPerWrong, setNegativeMarksPerWrong] = useState(0.25);
  const [randomizeQuestions, setRandomizeQuestions] = useState(false);
  const [randomizeOptions, setRandomizeOptions] = useState(false);
  const [questionPoolSize, setQuestionPoolSize] = useState(0);
  const [allowMultipleAttempts, setAllowMultipleAttempts] = useState(true);
  const [languagesInput, setLanguagesInput] = useState('English, Hindi');
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [attemptRules, setAttemptRules] = useState('');

  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Question builder state
  const [selectedTest, setSelectedTest] = useState<PracticeTest | null>(null);
  const [questions, setQuestions] = useState<Array<TestQuestion & { displayExplanation?: string }>>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qType, setQType] = useState<ExtendedQuestionType>('mcq');
  const [qText, setQText] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIndex, setCorrectIndex] = useState(0);
  const [correctIndices, setCorrectIndices] = useState<number[]>([0]);
  const [expectedNumerical, setExpectedNumerical] = useState('');
  const [numericalTolerance, setNumericalTolerance] = useState(0.01);
  const [modelAnswer, setModelAnswer] = useState('');
  const [topicName, setTopicName] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [qDifficulty, setQDifficulty] = useState<DifficultyLevel>('medium');
  const [diagramAssetId, setDiagramAssetId] = useState('');
  const [diagramCaption, setDiagramCaption] = useState('');
  const [marks, setMarks] = useState(1);
  const [explanation, setExplanation] = useState('');
  const [deleteQuestionId, setDeleteQuestionId] = useState<string | null>(null);

  // Bulk import state
  const [showImportBox, setShowImportBox] = useState(false);
  const [importText, setImportText] = useState('');

  // AI + DuckDuckGo MCQ Generator state
  const [showAiMcqPanel, setShowAiMcqPanel] = useState(false);
  const [aiMcqTopic, setAiMcqTopic] = useState('');
  const [aiMcqCount, setAiMcqCount] = useState(5);
  const [aiMcqDifficulty, setAiMcqDifficulty] = useState<DifficultyLevel>('medium');
  const [aiMcqLanguage, setAiMcqLanguage] = useState<'en' | 'hi'>('en');
  const [aiMcqUseWebSearch, setAiMcqUseWebSearch] = useState(true);
  const [generatingMcqs, setGeneratingMcqs] = useState(false);
  const [generatedMcqs, setGeneratedMcqs] = useState<GeneratedAdminMcqDraft[]>([]);
  const [selectedGeneratedIndices, setSelectedGeneratedIndices] = useState<number[]>([]);
  const [mcqSearchMeta, setMcqSearchMeta] = useState<Omit<GenerateAdminTestMcqsResponse, 'mcqs'> | null>(
    null
  );

  // Attempts & Manual Descriptive Evaluation state
  const [attemptsTest, setAttemptsTest] = useState<PracticeTest | null>(null);
  const [testAttempts, setTestAttempts] = useState<
    Array<
      TestAttempt & {
        studentName?: string;
        studentEmail?: string;
        richAttempt?: RichTestAttemptRecord;
      }
    >
  >([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);
  const [evaluatingAttempt, setEvaluatingAttempt] = useState<
    (TestAttempt & { studentName?: string; richAttempt?: RichTestAttemptRecord }) | null
  >(null);
  const [manualMarksByQ, setManualMarksByQ] = useState<Record<string, number>>({});
  const [manualCommentsByQ, setManualCommentsByQ] = useState<Record<string, string>>({});
  const [reviewerSummaryNote, setReviewerSummaryNote] = useState('');

  const activeSubject = data.subjects.find((s) => s.id === subjectId) ?? data.subjects[0] ?? null;
  const subjectChapters = data.chapters.filter((c) => activeSubject && c.subjectId === activeSubject.id);

  const resetTestForm = () => {
    setEditingId(null);
    setTitle('');
    setInstructionsText('');
    setDurationMinutes(30);
    setStatus('draft');
    setTestType('practice');
    setDifficulty('medium');
    setNegativeMarkingEnabled(false);
    setNegativeMarksPerWrong(0.25);
    setRandomizeQuestions(false);
    setRandomizeOptions(false);
    setQuestionPoolSize(0);
    setAllowMultipleAttempts(true);
    setLanguagesInput('English, Hindi');
    setAvailableFrom('');
    setAvailableUntil('');
    setAttemptRules('');
  };

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setQType('mcq');
    setQText('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectIndex(0);
    setCorrectIndices([0]);
    setExpectedNumerical('');
    setNumericalTolerance(0.01);
    setModelAnswer('');
    setTopicName('');
    setSectionName('');
    setQDifficulty('medium');
    setDiagramAssetId('');
    setDiagramCaption('');
    setMarks(1);
    setExplanation('');
  };

  const openQuestionBuilder = async (test: PracticeTest) => {
    setSelectedTest(test);
    setAttemptsTest(null);
    resetQuestionForm();
    const matchedChapter = data.chapters.find((c) => c.id === test.chapterId);
    setAiMcqTopic(matchedChapter?.title || test.title || '');
    setGeneratedMcqs([]);
    setSelectedGeneratedIndices([]);
    setMcqSearchMeta(null);
    setLoadingQuestions(true);
    try {
      const res = await fetchAdminTestQuestions(token, test.id);
      setQuestions(res.questions);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load test questions.', true);
    } finally {
      setLoadingQuestions(false);
    }
  };

  const openAttemptsViewer = async (test: PracticeTest) => {
    setAttemptsTest(test);
    setSelectedTest(null);
    setEvaluatingAttempt(null);
    setLoadingAttempts(true);
    try {
      const res = await fetchAdminTestAttempts(token, test.id);
      setTestAttempts(res.attempts);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load test attempts.', true);
    } finally {
      setLoadingAttempts(false);
    }
  };

  const handleSubmitTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSubject) {
      onFeedback('Create or select a subject before adding tests.', true);
      return;
    }
    setBusy(true);
    try {
      const availableLanguages = languagesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId,
        title,
        instructionsText,
        durationMinutes,
        status,
        testMeta: {
          testType,
          difficulty,
          negativeMarkingEnabled,
          negativeMarksPerWrong: negativeMarkingEnabled ? negativeMarksPerWrong : 0,
          randomizeQuestions,
          randomizeOptions,
          questionPoolSize: questionPoolSize > 0 ? questionPoolSize : undefined,
          allowMultipleAttempts,
          availableLanguages: availableLanguages.length > 0 ? availableLanguages : ['English'],
          availableFrom: availableFrom.trim() || undefined,
          availableUntil: availableUntil.trim() || undefined,
          attemptRules: attemptRules.trim() || undefined,
        },
      };
      if (editingId) {
        await updateAdminTest(token, editingId, payload);
        onFeedback(`Updated test "${title}".`);
      } else {
        await createAdminTest(token, payload);
        onFeedback(`Created test "${title}".`);
      }
      resetTestForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save test.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTest) return;

    let opts = [optA, optB, optC, optD].map((s) => s.trim()).filter(Boolean);
    if (qType === 'true_false') {
      opts = ['True', 'False'];
    } else if (!isObjectiveQuestionType(qType) || qType === 'numerical') {
      opts = ['Written / Numerical Response', 'Submitted for Review'];
    } else if (opts.length < 2) {
      onFeedback('Enter at least 2 answer options for MCQ / Multiple Select.', true);
      return;
    }

    if ((qType === 'mcq' || qType === 'true_false') && correctIndex >= opts.length) {
      onFeedback('Select a valid correct answer matching the filled options.', true);
      return;
    }

    const payload = {
      orderIndex: editingQuestionId
        ? questions.find((q) => q.id === editingQuestionId)?.orderIndex ?? questions.length + 1
        : questions.length + 1,
      questionType: qType,
      questionText: qText,
      options: opts,
      correctOptionIndex: qType === 'multiple_select' ? correctIndices[0] ?? 0 : correctIndex,
      explanation,
      marks,
      status: selectedTest.status,
      publicMeta: {
        questionType: qType,
        topicName: topicName.trim() || undefined,
        sectionName: sectionName.trim() || undefined,
        difficulty: qDifficulty,
        diagramAssetId: diagramAssetId.trim() || undefined,
        diagramCaption: diagramCaption.trim() || undefined,
      },
      answerKey: {
        correctOptionIndices: qType === 'multiple_select' ? correctIndices : undefined,
        expectedNumerical:
          qType === 'numerical' && expectedNumerical.trim() !== '' && Number.isFinite(Number(expectedNumerical))
            ? Number(expectedNumerical)
            : undefined,
        numericalTolerance: qType === 'numerical' ? numericalTolerance : undefined,
        modelAnswer: modelAnswer.trim() || undefined,
      },
    };

    setBusy(true);
    try {
      if (editingQuestionId) {
        await updateAdminTestQuestion(token, selectedTest.id, editingQuestionId, payload);
        onFeedback('Updated test question.');
      } else {
        await createAdminTestQuestion(token, selectedTest.id, payload);
        onFeedback('Added question to test.');
      }
      resetQuestionForm();
      const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
      setQuestions(refreshed.questions);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save question.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkImport = async () => {
    if (!selectedTest || !importText.trim()) return;
    setBusy(true);
    try {
      const res = await importAdminTestQuestions(token, selectedTest.id, importText);
      onFeedback(
        `Imported ${res.importedCount} question(s).${res.errors.length > 0 ? ` (${res.errors.length} skipped)` : ''}`
      );
      setImportText('');
      setShowImportBox(false);
      const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
      setQuestions(refreshed.questions);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to import questions.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAiMcqs = async () => {
    if (!selectedTest || generatingMcqs) return;
    if (aiMcqTopic.trim().length < 3) {
      onFeedback('Enter a topic or search query (min 3 characters) to generate MCQs.', true);
      return;
    }
    setGeneratingMcqs(true);
    try {
      const res = await generateAdminTestMcqs(token, selectedTest.id, {
        topic: aiMcqTopic.trim(),
        count: aiMcqCount,
        difficulty: aiMcqDifficulty,
        language: aiMcqLanguage,
        useWebSearch: aiMcqUseWebSearch,
      });
      setGeneratedMcqs(res.mcqs);
      setSelectedGeneratedIndices(res.mcqs.map((_, idx) => idx));
      setMcqSearchMeta({
        webSearchUsed: res.webSearchUsed,
        searchQuery: res.searchQuery,
        searchEngine: res.searchEngine,
        sources: res.sources,
        providerUsed: res.providerUsed,
        modelUsed: res.modelUsed,
      });
      onFeedback(
        `Generated ${res.mcqs.length} MCQ(s)${
          res.webSearchUsed ? ` using DuckDuckGo (${res.sources.length} source(s))` : ''
        }. Review and click "Add Selected MCQs to Test".`
      );
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to generate MCQs.', true);
    } finally {
      setGeneratingMcqs(false);
    }
  };

  const handleSaveGeneratedMcqs = async () => {
    if (!selectedTest || selectedGeneratedIndices.length === 0) return;
    const chosen = selectedGeneratedIndices
      .sort((a, b) => a - b)
      .map((idx) => generatedMcqs[idx])
      .filter(Boolean);
    if (chosen.length === 0) return;

    setBusy(true);
    try {
      const payload = chosen.map((q) => ({
        questionText: q.questionText,
        questionType: 'mcq',
        options: q.options,
        correctOptionIndex: q.correctOptionIndex,
        explanation: q.explanation,
        marks: q.marks,
        topicName: q.topicName,
        difficulty: q.difficulty,
      }));
      const res = await importAdminTestQuestions(token, selectedTest.id, JSON.stringify(payload));
      onFeedback(
        `Added ${res.importedCount} AI-generated MCQ(s) to "${selectedTest.title}".${
          res.errors.length > 0 ? ` (${res.errors.length} skipped)` : ''
        }`
      );
      setGeneratedMcqs([]);
      setSelectedGeneratedIndices([]);
      setMcqSearchMeta(null);
      setShowAiMcqPanel(false);
      const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
      setQuestions(refreshed.questions);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save generated MCQs.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitEvaluation = async (e: FormEvent) => {
    e.preventDefault();
    if (!evaluatingAttempt?.richAttempt || !attemptsTest) return;
    setBusy(true);
    try {
      const evals = evaluatingAttempt.richAttempt.results
        .filter((r) => r.requiresManualReview)
        .map((r) => ({
          questionId: r.questionId,
          marksAwarded: manualMarksByQ[r.questionId] ?? r.marksAwarded ?? 0,
          reviewerComment: manualCommentsByQ[r.questionId] ?? r.reviewerComment ?? '',
        }));

      const res = await evaluateAdminTestAttempt(token, evaluatingAttempt.id, {
        evaluations: evals,
        reviewerSummaryNote,
      });

      onFeedback(
        `Saved evaluation (${res.richAttempt?.obtainedMarksExact ?? 0}/${evaluatingAttempt.totalMarks}).${
          res.firestoreSynced
            ? ' Synced to Cloud Firestore.'
            : ' Recorded in reviewer store (Platform Admin role required to update Firestore test_attempts directly).'
        }`
      );
      setEvaluatingAttempt(null);
      const refreshed = await fetchAdminTestAttempts(token, attemptsTest.id);
      setTestAttempts(refreshed.attempts);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save evaluation.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {canWrite && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              {editingId ? 'Edit Practice Test / Mock Exam' : 'Create Practice Test / Mock Examination'}
            </h2>
            {editingId && (
              <Button variant="secondary" onClick={resetTestForm}>
                Cancel Edit
              </Button>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmitTest(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label htmlFor="tst-sub" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Subject *
              </label>
              <select
                id="tst-sub"
                value={activeSubject?.id ?? ''}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setChapterId('');
                }}
                className={INPUT_CLASS}
              >
                {data.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    Class {s.classLevel} · {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chapter (Optional)
              </label>
              <select
                id="tst-ch"
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Full Subject / Mock Exam</option>
                {subjectChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Ch {c.chapterNumber}: {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Test Category *
              </label>
              <select
                id="tst-type"
                value={testType}
                onChange={(e) => setTestType(e.target.value as TestType)}
                className={INPUT_CLASS}
              >
                <option value="practice">Practice Test</option>
                <option value="chapter">Chapter-wise Test</option>
                <option value="subject">Subject-wise Test</option>
                <option value="pyq_test">PYQ-Based Test</option>
                <option value="mock_exam">Full Mock Examination</option>
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="tst-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Test / Mock Exam Title *
              </label>
              <input
                id="tst-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. CBSE Class 12 Physics Board Mock Exam 01"
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-diff" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Difficulty Level
              </label>
              <select
                id="tst-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className={INPUT_CLASS}
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-dur" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Duration (minutes)
              </label>
              <input
                id="tst-dur"
                type="number"
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Review Workflow Status
              </label>
              <select
                id="tst-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PublishStatus)}
                className={INPUT_CLASS}
              >
                {ALLOWED_PUBLISH_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-langs" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Available Languages (comma-separated)
              </label>
              <input
                id="tst-langs"
                value={languagesInput}
                onChange={(e) => setLanguagesInput(e.target.value)}
                placeholder="English, Hindi"
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 space-y-1">
              <label htmlFor="tst-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Instructions &amp; Syllabus Coverage
              </label>
              <input
                id="tst-desc"
                value={instructionsText}
                onChange={(e) => setInstructionsText(e.target.value)}
                placeholder="Syllabus coverage, section rules, and audio/keyboard guidance"
                className={INPUT_CLASS}
              />
            </div>

            {/* Mock Exam Randomization, Negative Marking & Scheduling */}
            <div className="sm:col-span-2 lg:col-span-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50 dark:bg-slate-950 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={negativeMarkingEnabled}
                  onChange={(e) => setNegativeMarkingEnabled(e.target.checked)}
                />
                <span>Enable Negative Marking</span>
              </label>

              {negativeMarkingEnabled && (
                <div className="space-y-1">
                  <label htmlFor="tst-neg-val" className="block text-[11px] font-medium">
                    Deduct Marks / Wrong
                  </label>
                  <input
                    id="tst-neg-val"
                    type="number"
                    step="0.25"
                    min={0}
                    max={10}
                    value={negativeMarksPerWrong}
                    onChange={(e) => setNegativeMarksPerWrong(Number(e.target.value))}
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={randomizeQuestions}
                  onChange={(e) => setRandomizeQuestions(e.target.checked)}
                />
                <span>Randomize Question Order</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={randomizeOptions}
                  onChange={(e) => setRandomizeOptions(e.target.checked)}
                />
                <span>Randomize MCQ Options</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowMultipleAttempts}
                  onChange={(e) => setAllowMultipleAttempts(e.target.checked)}
                />
                <span>Allow Multiple Attempts</span>
              </label>

              <div className="space-y-1">
                <label htmlFor="tst-pool" className="block text-[11px] font-medium">
                  Question Pool Size (0 = All)
                </label>
                <input
                  id="tst-pool"
                  type="number"
                  min={0}
                  max={200}
                  value={questionPoolSize}
                  onChange={(e) => setQuestionPoolSize(Number(e.target.value))}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="tst-from" className="block text-[11px] font-medium">
                  Available From (Optional ISO/Date)
                </label>
                <input
                  id="tst-from"
                  type="datetime-local"
                  value={availableFrom}
                  onChange={(e) => setAvailableFrom(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="tst-until" className="block text-[11px] font-medium">
                  Available Until (Optional Date)
                </label>
                <input
                  id="tst-until"
                  type="datetime-local"
                  value={availableUntil}
                  onChange={(e) => setAvailableUntil(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <Button type="submit" variant="primary" disabled={busy || !activeSubject}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Saving...' : editingId ? 'Update Test / Mock Exam' : 'Create Test / Mock Exam'}</span>
              </Button>
            </div>
          </form>
        </SurfacePanel>
      )}

      {/* QUESTION BUILDER + BULK IMPORTER */}
      {selectedTest && (
        <SurfacePanel highContrast={highContrast} className="space-y-4 border-blue-300 dark:border-blue-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Question Bank Builder: {selectedTest.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Supports MCQ, Multiple-Select, True/False, Numerical, Short/Long Written, and Diagram questions. Answer keys stay hidden from students until grading.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canWrite && (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setShowAiMcqPanel((v) => !v);
                      setShowImportBox(false);
                    }}
                  >
                    <Globe className="w-4 h-4" aria-hidden="true" />
                    <span>{showAiMcqPanel ? 'Hide AI MCQ Generator' : 'AI + DuckDuckGo MCQ Generator'}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setShowImportBox((v) => !v);
                      setShowAiMcqPanel(false);
                    }}
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>{showImportBox ? 'Hide Bulk Import' : 'Bulk Import Questions'}</span>
                  </Button>
                </>
              )}
              <Button variant="secondary" onClick={() => setSelectedTest(null)}>
                Close Builder
              </Button>
            </div>
          </div>

          {showAiMcqPanel && canWrite && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                    <span>Generate MCQs with DuckDuckGo Search + Groq AI</span>
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Searches live web snippets for accurate definitions, formulas, and facts, then drafts 4-option MCQs ready to save into this test.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="sm:col-span-2 lg:col-span-2 space-y-1">
                  <label htmlFor="ai-mcq-topic" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Topic / Search Query *
                  </label>
                  <input
                    id="ai-mcq-topic"
                    type="text"
                    value={aiMcqTopic}
                    onChange={(e) => setAiMcqTopic(e.target.value)}
                    placeholder="e.g. Gauss Law & Electric Flux numericals"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ai-mcq-count" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    MCQ Count
                  </label>
                  <select
                    id="ai-mcq-count"
                    value={aiMcqCount}
                    onChange={(e) => setAiMcqCount(Number(e.target.value))}
                    className={INPUT_CLASS}
                  >
                    <option value={3}>3 MCQs</option>
                    <option value={5}>5 MCQs</option>
                    <option value={8}>8 MCQs</option>
                    <option value={10}>10 MCQs</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ai-mcq-diff" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Difficulty
                  </label>
                  <select
                    id="ai-mcq-diff"
                    value={aiMcqDifficulty}
                    onChange={(e) => setAiMcqDifficulty(e.target.value as DifficultyLevel)}
                    className={INPUT_CLASS}
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ai-mcq-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Language
                  </label>
                  <select
                    id="ai-mcq-lang"
                    value={aiMcqLanguage}
                    onChange={(e) => setAiMcqLanguage(e.target.value === 'hi' ? 'hi' : 'en')}
                    className={INPUT_CLASS}
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiMcqUseWebSearch}
                    onChange={(e) => setAiMcqUseWebSearch(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <span>Use DuckDuckGo Web Search Grounding (Recommended)</span>
                </label>

                <Button
                  variant="primary"
                  disabled={generatingMcqs || aiMcqTopic.trim().length < 3}
                  onClick={() => void handleGenerateAiMcqs()}
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                  <span>{generatingMcqs ? 'Searching & Generating MCQs...' : 'Search & Generate MCQs'}</span>
                </Button>
              </div>

              {generatedMcqs.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-emerald-200 dark:border-emerald-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {generatedMcqs.length} MCQ Draft(s) Ready
                      </span>
                      {mcqSearchMeta && (
                        <span className="ml-2 text-slate-600 dark:text-slate-400">
                          · {mcqSearchMeta.providerUsed} ({mcqSearchMeta.modelUsed})
                          {mcqSearchMeta.webSearchUsed
                            ? ` · DuckDuckGo (${mcqSearchMeta.sources.length} source(s))`
                            : ' · AI knowledge only'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setSelectedGeneratedIndices(
                            selectedGeneratedIndices.length === generatedMcqs.length
                              ? []
                              : generatedMcqs.map((_, idx) => idx)
                          )
                        }
                      >
                        {selectedGeneratedIndices.length === generatedMcqs.length
                          ? 'Deselect All'
                          : 'Select All'}
                      </Button>
                      <Button
                        variant="primary"
                        disabled={busy || selectedGeneratedIndices.length === 0}
                        onClick={() => void handleSaveGeneratedMcqs()}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {busy
                            ? 'Saving MCQs...'
                            : `Add Selected (${selectedGeneratedIndices.length}) to Test`}
                        </span>
                      </Button>
                    </div>
                  </div>

                  {mcqSearchMeta?.webSearchUsed && mcqSearchMeta.sources.length > 0 && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-[11px] space-y-1">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        DuckDuckGo Sources Used ({mcqSearchMeta.searchEngine}):
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {mcqSearchMeta.sources.slice(0, 4).map((src, sIdx) => (
                          <a
                            key={`${src.url}-${sIdx}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            title={src.extractedContent ? src.extractedContent.slice(0, 260) : src.snippet}
                            className="underline text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300 truncate max-w-xs"
                          >
                            {src.title}
                            {src.contentFetched ? ' (Full Content Read)' : ''}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <ul className="space-y-2.5">
                    {generatedMcqs.map((draft, idx) => {
                      const checked = selectedGeneratedIndices.includes(idx);
                      return (
                        <li
                          key={`${draft.questionText.slice(0, 24)}-${idx}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedGeneratedIndices((prev) => [...prev, idx]);
                                  } else {
                                    setSelectedGeneratedIndices((prev) =>
                                      prev.filter((i) => i !== idx)
                                    );
                                  }
                                }}
                                className="w-4 h-4 mt-0.5 shrink-0"
                              />
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                Q{idx + 1}. {draft.questionText}
                              </span>
                            </label>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                              {draft.difficulty} · {draft.marks}m
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-6">
                            {draft.options.map((opt, optIdx) => {
                              const isCorrect = optIdx === draft.correctOptionIndex;
                              return (
                                <div
                                  key={optIdx}
                                  className={`px-2.5 py-1.5 rounded border ${
                                    isCorrect
                                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {String.fromCharCode(65 + optIdx)}) {opt}
                                </div>
                              );
                            })}
                          </div>
                          <p className="pl-6 text-[11px] text-slate-600 dark:text-slate-400">
                            <strong>Explanation:</strong> {draft.explanation} · Topic: {draft.topicName}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}

          {showImportBox && canWrite && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Import Supported Question File (.json / .txt) or Paste Pipe-Delimited Lines
                </p>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 cursor-pointer hover:underline">
                  <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Load File</span>
                  <input
                    type="file"
                    accept=".json,.txt,.csv"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      void f.text().then((txt) => setImportText(txt));
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={4}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'Question Prompt | Opt A | Opt B | Opt C | Opt D | CorrectIndex(0-3) | Marks | Explanation\nOR JSON array: [{"questionText":"...","questionType":"mcq","options":["A","B"],"correctOptionIndex":0,"marks":2}]'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
              />
              <Button variant="primary" disabled={busy || !importText.trim()} onClick={() => void handleBulkImport()}>
                Run Bulk Question Import
              </Button>
            </div>
          )}

          {canWrite && (
            <form onSubmit={(e) => void handleSaveQuestion(e)} className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {editingQuestionId ? 'Edit Existing Question' : `Add Question #${questions.length + 1}`}
                </span>
                {editingQuestionId && (
                  <Button variant="secondary" onClick={resetQuestionForm}>
                    Cancel Edit
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label htmlFor="tq-type" className="block text-xs font-medium">Question Type</label>
                  <select
                    id="tq-type"
                    value={qType}
                    onChange={(e) => setQType(e.target.value as ExtendedQuestionType)}
                    className={INPUT_CLASS}
                  >
                    <option value="mcq">MCQ (Single Choice)</option>
                    <option value="multiple_select">Multiple Select (MSQ)</option>
                    <option value="true_false">True / False</option>
                    <option value="numerical">Numerical Value</option>
                    <option value="very_short">Very Short Answer</option>
                    <option value="short">Short Answer</option>
                    <option value="long">Long Answer</option>
                    <option value="diagram">Diagram-Based Question</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="tq-topic" className="block text-xs font-medium">Topic Tag (for Analytics)</label>
                  <input
                    id="tq-topic"
                    value={topicName}
                    onChange={(e) => setTopicName(e.target.value)}
                    placeholder="e.g. Coulomb's Law"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="tq-section" className="block text-xs font-medium">Section Name</label>
                  <input
                    id="tq-section"
                    value={sectionName}
                    onChange={(e) => setSectionName(e.target.value)}
                    placeholder="e.g. Section A"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="tq-marks" className="block text-xs font-medium">Marks</label>
                  <input
                    id="tq-marks"
                    type="number"
                    min={1}
                    max={100}
                    value={marks}
                    onChange={(e) => setMarks(Number(e.target.value))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="tq-text" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Question Prompt *
                </label>
                <textarea
                  id="tq-text"
                  required
                  rows={2}
                  value={qText}
                  onChange={(e) => setQText(e.target.value)}
                  placeholder="Enter clear question prompt..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              {(qType === 'mcq' || qType === 'multiple_select') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    aria-label="Option A"
                    value={optA}
                    onChange={(e) => setOptA(e.target.value)}
                    placeholder="Option A (Required)"
                    className={INPUT_CLASS}
                  />
                  <input
                    required
                    aria-label="Option B"
                    value={optB}
                    onChange={(e) => setOptB(e.target.value)}
                    placeholder="Option B (Required)"
                    className={INPUT_CLASS}
                  />
                  <input
                    aria-label="Option C"
                    value={optC}
                    onChange={(e) => setOptC(e.target.value)}
                    placeholder="Option C (Optional)"
                    className={INPUT_CLASS}
                  />
                  <input
                    aria-label="Option D"
                    value={optD}
                    onChange={(e) => setOptD(e.target.value)}
                    placeholder="Option D (Optional)"
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              {(qType === 'mcq' || qType === 'true_false') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="tq-correct" className="block text-xs font-medium">Correct Option</label>
                    <select
                      id="tq-correct"
                      value={correctIndex}
                      onChange={(e) => setCorrectIndex(Number(e.target.value))}
                      className={INPUT_CLASS}
                    >
                      {qType === 'true_false' ? (
                        <>
                          <option value={0}>True</option>
                          <option value={1}>False</option>
                        </>
                      ) : (
                        <>
                          <option value={0}>Option A</option>
                          <option value={1}>Option B</option>
                          <option value={2}>Option C</option>
                          <option value={3}>Option D</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>
              )}

              {qType === 'multiple_select' && (
                <div className="space-y-1">
                  <span className="block text-xs font-medium">Select All Correct Options:</span>
                  <div className="flex flex-wrap gap-3 text-xs">
                    {[0, 1, 2, 3].map((idx) => (
                      <label key={idx} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={correctIndices.includes(idx)}
                          onChange={(e) => {
                            setCorrectIndices((prev) => {
                              const set = new Set(prev);
                              if (e.target.checked) set.add(idx);
                              else set.delete(idx);
                              return Array.from(set).sort((a, b) => a - b);
                            });
                          }}
                        />
                        <span>Option {String.fromCharCode(65 + idx)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {qType === 'numerical' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="tq-num-exp" className="block text-xs font-medium">Expected Numerical Value</label>
                    <input
                      id="tq-num-exp"
                      type="number"
                      step="any"
                      value={expectedNumerical}
                      onChange={(e) => setExpectedNumerical(e.target.value)}
                      placeholder="e.g. 9.8"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="tq-num-tol" className="block text-xs font-medium">Allowed Tolerance (+/-)</label>
                    <input
                      id="tq-num-tol"
                      type="number"
                      step="0.01"
                      min={0}
                      value={numericalTolerance}
                      onChange={(e) => setNumericalTolerance(Number(e.target.value))}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              )}

              {(!isObjectiveQuestionType(qType) || qType === 'diagram') && (
                <div className="space-y-3">
                  {qType === 'diagram' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="tq-diag-id" className="block text-xs font-medium">Uploaded Image Asset ID</label>
                        <input
                          id="tq-diag-id"
                          value={diagramAssetId}
                          onChange={(e) => setDiagramAssetId(e.target.value)}
                          placeholder="Paste image asset ID from Assets tab"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="tq-diag-cap" className="block text-xs font-medium">Accessible Alt / Diagram Caption</label>
                        <input
                          id="tq-diag-cap"
                          value={diagramCaption}
                          onChange={(e) => setDiagramCaption(e.target.value)}
                          placeholder="Describe the diagram clearly for screen readers"
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  )}
                  <div className="space-y-1">
                    <label htmlFor="tq-model-ans" className="block text-xs font-medium">Model Answer Key (for Evaluators &amp; Review)</label>
                    <textarea
                      id="tq-model-ans"
                      rows={2}
                      value={modelAnswer}
                      onChange={(e) => setModelAnswer(e.target.value)}
                      placeholder="Reference marking points or expected derivation steps..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="tq-exp" className="block text-xs font-medium">Solution Explanation (Revealed After Submission)</label>
                <input
                  id="tq-exp"
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Step-by-step explanation shown to students after test grading"
                  className={INPUT_CLASS}
                />
              </div>

              <Button type="submit" variant="primary" disabled={busy}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{editingQuestionId ? 'Save Question Changes' : `Add Question #${questions.length + 1}`}</span>
              </Button>
            </form>
          )}

          {loadingQuestions ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">Loading questions...</p>
          ) : questions.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">No questions added to this test yet.</p>
          ) : (
            <div className="space-y-2">
              {questions.map((q) => {
                const parsedMeta = q.publicMeta ?? parseQuestionTextAndPublicMeta(q.questionText).publicMeta;
                const displayPrompt = q.displayQuestionText ?? parseQuestionTextAndPublicMeta(q.questionText).displayQuestionText;
                const parsedKey = q.answerKey ?? parseExplanationAndAnswerKey(q.explanation).answerKey;
                const displayExp = q.displayExplanation ?? parseExplanationAndAnswerKey(q.explanation).displayExplanation;

                return (
                  <div
                    key={q.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <p className="text-xs font-mono text-blue-700 dark:text-blue-400 uppercase">
                          Q{q.orderIndex} · {parsedMeta.questionType.replace('_', ' ')} · {q.marks}m
                          {parsedMeta.topicName ? ` · ${parsedMeta.topicName}` : ''}
                        </p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {displayPrompt}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {parsedMeta.questionType === 'numerical'
                            ? `Expected: ${parsedKey.expectedNumerical ?? 'Manual review'}`
                            : isObjectiveQuestionType(parsedMeta.questionType)
                            ? `Correct: ${q.options[q.correctOptionIndex ?? 0] ?? 'N/A'}`
                            : `Descriptive (Manual Evaluation)`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {canWrite && (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setEditingQuestionId(q.id);
                              setQType(parsedMeta.questionType);
                              setQText(displayPrompt);
                              setOptA(q.options[0] ?? '');
                              setOptB(q.options[1] ?? '');
                              setOptC(q.options[2] ?? '');
                              setOptD(q.options[3] ?? '');
                              setCorrectIndex(q.correctOptionIndex ?? 0);
                              setCorrectIndices(parsedKey.correctOptionIndices ?? [q.correctOptionIndex ?? 0]);
                              setExpectedNumerical(
                                typeof parsedKey.expectedNumerical === 'number'
                                  ? String(parsedKey.expectedNumerical)
                                  : ''
                              );
                              setNumericalTolerance(parsedKey.numericalTolerance ?? 0.01);
                              setModelAnswer(parsedKey.modelAnswer ?? '');
                              setTopicName(parsedMeta.topicName ?? '');
                              setSectionName(parsedMeta.sectionName ?? '');
                              setQDifficulty(parsedMeta.difficulty ?? 'medium');
                              setDiagramAssetId(parsedMeta.diagramAssetId ?? '');
                              setDiagramCaption(parsedMeta.diagramCaption ?? '');
                              setMarks(q.marks);
                              setExplanation(displayExp);
                            }}
                          >
                            <Edit2 className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button variant="secondary" disabled={busy} onClick={() => setDeleteQuestionId(q.id)}>
                            <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {deleteQuestionId === q.id && (
                      <DeleteConfirmBar
                        itemLabel={`Question #${q.orderIndex}`}
                        busy={busy}
                        onCancel={() => setDeleteQuestionId(null)}
                        onConfirm={async () => {
                          setBusy(true);
                          try {
                            await deleteAdminTestQuestion(token, selectedTest.id, q.id);
                            setDeleteQuestionId(null);
                            const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
                            setQuestions(refreshed.questions);
                            await onRefresh();
                            onFeedback('Deleted test question.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* VIEW TEST ATTEMPTS & MANUAL DESCRIPTIVE EVALUATION */}
      {attemptsTest && (
        <SurfacePanel highContrast={highContrast} className="space-y-4 border-teal-300 dark:border-teal-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Student Attempts &amp; Evaluation: {attemptsTest.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Inspect student submissions and manually score written/descriptive responses.
              </p>
            </div>
            <Button variant="secondary" onClick={() => setAttemptsTest(null)}>
              Close Attempts
            </Button>
          </div>

          {evaluatingAttempt && evaluatingAttempt.richAttempt && (
            <form
              onSubmit={(e) => void handleSubmitEvaluation(e)}
              className="rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20 p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Evaluating Attempt by {evaluatingAttempt.studentName} ({evaluatingAttempt.score}/{evaluatingAttempt.totalMarks})
                </p>
                <Button variant="secondary" onClick={() => setEvaluatingAttempt(null)}>
                  Cancel
                </Button>
              </div>

              {evaluatingAttempt.richAttempt.results.filter((r) => r.requiresManualReview).length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  This attempt contains objective questions only (auto-graded).
                </p>
              ) : (
                <div className="space-y-3">
                  {evaluatingAttempt.richAttempt.results
                    .filter((r) => r.requiresManualReview)
                    .map((r) => (
                      <div key={r.questionId} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950 space-y-2 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Q{r.orderIndex}. {r.questionText} (Max {r.maxMarks} marks)
                        </p>
                        <p className="text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 p-2 rounded">
                          <strong>Student Response:</strong> {r.textAnswer || r.numericalAnswer || 'No answer written'}
                        </p>
                        {r.modelAnswer && (
                          <p className="text-emerald-800 dark:text-emerald-300">
                            <strong>Model Key:</strong> {r.modelAnswer}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">Award Marks (0–{r.maxMarks})</label>
                            <input
                              type="number"
                              min={0}
                              max={r.maxMarks}
                              step="0.5"
                              value={manualMarksByQ[r.questionId] ?? r.marksAwarded}
                              onChange={(e) =>
                                setManualMarksByQ((prev) => ({
                                  ...prev,
                                  [r.questionId]: Number(e.target.value),
                                }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium mb-1">Evaluator Comment</label>
                            <input
                              value={manualCommentsByQ[r.questionId] ?? r.reviewerComment ?? ''}
                              onChange={(e) =>
                                setManualCommentsByQ((prev) => ({
                                  ...prev,
                                  [r.questionId]: e.target.value,
                                }))
                              }
                              placeholder="Constructive feedback for student"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Overall Evaluator Note</label>
                <input
                  value={reviewerSummaryNote}
                  onChange={(e) => setReviewerSummaryNote(e.target.value)}
                  placeholder="Optional overall feedback on descriptive attempt"
                  className={INPUT_CLASS}
                />
              </div>

              <Button type="submit" variant="primary" disabled={busy}>
                Save Manual Evaluation
              </Button>
            </form>
          )}

          {loadingAttempts ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">Loading attempts...</p>
          ) : testAttempts.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">No student attempts recorded for this test yet.</p>
          ) : (
            <div className="space-y-2">
              {testAttempts.map((att) => (
                <div
                  key={att.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {att.studentName} {att.studentEmail ? `(${att.studentEmail})` : ''}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {att.submittedAt ? new Date(att.submittedAt).toLocaleString() : '—'} · Mode: {att.modeUsed} ·{' '}
                      Status: {att.richAttempt?.evaluationStatus ?? 'auto_graded'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {att.richAttempt?.obtainedMarksExact ?? att.score} / {att.totalMarks} ({att.percentage}%)
                    </span>
                    {canEvaluate && att.richAttempt && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEvaluatingAttempt(att);
                          setReviewerSummaryNote(att.richAttempt?.reviewerSummaryNote ?? '');
                          const mInit: Record<string, number> = {};
                          const cInit: Record<string, string> = {};
                          att.richAttempt?.results.forEach((r) => {
                            if (r.requiresManualReview) {
                              mInit[r.questionId] = r.marksAwarded;
                              cInit[r.questionId] = r.reviewerComment ?? '';
                            }
                          });
                          setManualMarksByQ(mInit);
                          setManualCommentsByQ(cInit);
                        }}
                      >
                        Evaluate
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* CONFIGURED TESTS LIST */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Configured Practice Tests &amp; Mock Exams ({tests.length})
        </h3>
        {tests.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No practice tests or mock exams created yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {tests.map((t) => {
              const parsed = t.testMeta
                ? { instructionsText: t.instructionsText ?? '', testMeta: t.testMeta }
                : parseTestDescriptionAndMeta(t.description, t.chapterId);

              return (
                <div
                  key={t.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                          {t.title}
                        </span>
                        <StatusTag status={t.status} />
                        <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {parsed.testMeta.testType.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {t.questionCount ?? 0} questions · {t.totalMarks} marks · {t.durationMinutes} min
                        {parsed.testMeta.negativeMarkingEnabled
                          ? ` · -${parsed.testMeta.negativeMarksPerWrong} neg`
                          : ''}
                        {parsed.testMeta.randomizeQuestions ? ' · shuffled' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" onClick={() => void openQuestionBuilder(t)}>
                        <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Questions ({t.questionCount ?? 0})</span>
                      </Button>
                      <Button variant="secondary" onClick={() => void openAttemptsViewer(t)}>
                        <Users className="w-4 h-4" aria-hidden="true" />
                        <span>Attempts</span>
                      </Button>
                      {canWrite && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditingId(t.id);
                            setSubjectId(t.subjectId);
                            setChapterId(t.chapterId ?? '');
                            setTitle(t.title);
                            setInstructionsText(parsed.instructionsText);
                            setDurationMinutes(t.durationMinutes);
                            setStatus(t.status);
                            setTestType(parsed.testMeta.testType);
                            setDifficulty(parsed.testMeta.difficulty);
                            setNegativeMarkingEnabled(Boolean(parsed.testMeta.negativeMarkingEnabled));
                            setNegativeMarksPerWrong(parsed.testMeta.negativeMarksPerWrong ?? 0.25);
                            setRandomizeQuestions(Boolean(parsed.testMeta.randomizeQuestions));
                            setRandomizeOptions(Boolean(parsed.testMeta.randomizeOptions));
                            setQuestionPoolSize(parsed.testMeta.questionPoolSize ?? 0);
                            setAllowMultipleAttempts(parsed.testMeta.allowMultipleAttempts !== false);
                            setLanguagesInput((parsed.testMeta.availableLanguages ?? ['English']).join(', '));
                            setAvailableFrom(parsed.testMeta.availableFrom ?? '');
                            setAvailableUntil(parsed.testMeta.availableUntil ?? '');
                            setAttemptRules(parsed.testMeta.attemptRules ?? '');
                          }}
                        >
                          <Edit2 className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button variant="secondary" onClick={() => setDeleteId(t.id)}>
                          <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>
                  {deleteId === t.id && (
                    <DeleteConfirmBar
                      itemLabel={`${t.title} (Historical student test attempts will be preserved)`}
                      busy={busy}
                      onCancel={() => setDeleteId(null)}
                      onConfirm={async () => {
                        setBusy(true);
                        try {
                          await deleteAdminTest(token, t.id);
                          setDeleteId(null);
                          if (selectedTest?.id === t.id) setSelectedTest(null);
                          onFeedback('Practice test deleted (historical attempts preserved).');
                          await onRefresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 16. File Storage & Media Assets Manager (Upload Progress, Replace, Delete)
// ---------------------------------------------------------------------------

export function AssetsManager({
  highContrast,
  token,
  adminRole,
  data,
  assets,
  maxUploadMegabytes,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  data?: ContentDataBundle;
  assets: UploadedAssetRecord[];
  maxUploadMegabytes?: number;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const canWrite = canWriteCurriculumAndContent(adminRole);
  const canPublish = canPublishContent(adminRole);
  const canDelete = canDeleteRecords(adminRole);
  const activeMaxMb = normalizeConfiguredMaxMegabytes(maxUploadMegabytes);

  const [kind, setKind] = useState<UploadAssetKind>('pdf');
  const [title, setTitle] = useState('');
  const [accessLevel, setAccessLevel] = useState<'public' | 'authenticated'>('public');
  const [studyCategory, setStudyCategory] = useState('');
  const [publishImmediately, setPublishImmediately] = useState(canPublish);
  const [boardId, setBoardId] = useState(data?.boards[0]?.id ?? 'board-cbse');
  const [classLevel, setClassLevel] = useState<ClassLevel>(12);
  const [streamId, setStreamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');

  const [filterKind, setFilterKind] = useState<'all' | UploadAssetKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadQueue, setUploadQueue] = useState<BatchQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<UploadedAssetRecord | null>(null);

  const availableSubjects = (data?.subjects ?? []).filter(
    (s) =>
      (!boardId || s.boardId === boardId) &&
      Number(s.classLevel) === Number(classLevel) &&
      (!streamId || s.streamId === streamId)
  );
  const availableChapters = (data?.chapters ?? []).filter((c) => !subjectId || c.subjectId === subjectId);

  const enqueueFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const expanded = await expandSelectedFilesWithZip(fileList);
    if (expanded.files.length === 0) {
      onFeedback(expanded.warnings[0] || 'No usable files found in selection.', true);
      return;
    }
    const files = expanded.files;

    const newItems: BatchQueueItem[] = files.map((file, idx) => {
      const detectedKind = detectUploadAssetKind(file.name, file.type) ?? kind;
      const item = createBatchQueueItem(file, detectedKind, idx);
      if (files.length === 1 && title.trim()) {
        item.title = title.trim();
      }
      return item;
    });
    setUploadQueue((prev) => [...prev, ...newItems]);
    if (expanded.zipCount > 0 || expanded.warnings.length > 0) {
      const zipNote = expanded.zipCount > 0 ? ` extracted from ${expanded.zipCount} ZIP` : '';
      const warnNote = expanded.warnings.length > 0 ? ` · ${expanded.warnings[0]}` : '';
      onFeedback(`Added ${newItems.length} file(s)${zipNote} to upload queue.${warnNote}`);
    }
  };

  const uploadQueueItem = async (item: BatchQueueItem): Promise<boolean> => {
    setUploadQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 4, error: undefined } : q))
    );
    try {
      const res = await uploadAdminAsset(token, item.kind, item.file, {
        onProgress: (pct) => {
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
          );
        },
        title: item.title.trim() || undefined,
        status: publishImmediately && canPublish ? 'published' : 'draft',
        accessLevel,
        boardId: boardId || undefined,
        classLevel,
        streamId: streamId || undefined,
        subjectId: subjectId || undefined,
        chapterId: chapterId || undefined,
        studyCategory: studyCategory || undefined,
      });
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'done',
                progress: 100,
                meta: res.storageProvider ?? 'uploaded',
              }
            : q
        )
      );
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'File upload failed.';
      setUploadQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      return false;
    }
  };

  const handleUploadAllQueued = async () => {
    const pending = uploadQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) return;
    setUploading(true);
    let successCount = 0;
    let failCount = 0;

    try {
      // Upload 2 files concurrently to stay responsive while avoiding browser/API saturation
      for (let i = 0; i < pending.length; i += 2) {
        const batch = pending.slice(i, i + 2);
        const results = await Promise.all(batch.map((item) => uploadQueueItem(item)));
        for (const ok of results) {
          if (ok) successCount += 1;
          else failCount += 1;
        }
      }

      if (successCount > 0) {
        setTitle('');
        await onRefresh();
      }
      if (failCount === 0) {
        onFeedback(`Uploaded ${successCount} file(s) cleanly to storage.`);
      } else {
        onFeedback(
          `Uploaded ${successCount} file(s); ${failCount} failed. Use Retry on failed items.`,
          true
        );
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRetrySingleItem = async (id: string) => {
    const target = uploadQueue.find((q) => q.id === id);
    if (!target || uploading) return;
    setUploading(true);
    try {
      const ok = await uploadQueueItem(target);
      if (ok) {
        await onRefresh();
        onFeedback(`Uploaded "${target.file.name}" cleanly.`);
      } else {
        onFeedback(`Retry failed for "${target.file.name}".`, true);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleReplace = async (asset: UploadedAssetRecord, file: File | null) => {
    if (!file) return;
    setReplacingId(asset.id);
    setUploadProgress(5);
    try {
      await replaceAdminAsset(token, asset.id, asset.kind, file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      onFeedback(`Replaced "${asset.fileName}" cleanly.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to replace asset.', true);
    } finally {
      setReplacingId(null);
    }
  };

  const handleTogglePublish = async (asset: UploadedAssetRecord) => {
    if (!canPublish) return;
    setBusy(true);
    try {
      const nextStatus: PublishStatus = asset.status === 'published' ? 'draft' : 'published';
      await updateAdminAssetMetadata(token, asset.id, { status: nextStatus });
      onFeedback(`Updated "${asset.title || asset.fileName}" status to ${nextStatus}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update asset status.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccessLevel = async (asset: UploadedAssetRecord) => {
    if (!canWrite) return;
    setBusy(true);
    try {
      const nextAccess = asset.accessLevel === 'authenticated' ? 'public' : 'authenticated';
      await updateAdminAssetMetadata(token, asset.id, { accessLevel: nextAccess });
      onFeedback(
        `Set "${asset.title || asset.fileName}" access to ${
          nextAccess === 'authenticated' ? 'Student Login Required' : 'Public'
        }.`
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update asset access level.', true);
    } finally {
      setBusy(false);
    }
  };

  const visible = assets.filter((a) => {
    if (filterKind !== 'all' && a.kind !== filterKind) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hitTitle = (a.title || '').toLowerCase().includes(q);
      const hitFile = a.fileName.toLowerCase().includes(q);
      const hitPath = (a.storagePath || '').toLowerCase().includes(q);
      if (!hitTitle && !hitFile && !hitPath) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {previewAsset &&
        (previewAsset.kind === 'pdf' ||
          previewAsset.kind === 'audio' ||
          previewAsset.kind === 'video' ||
          previewAsset.kind === 'icon' ||
          previewAsset.kind === 'image') && (
          <AssetPreviewModal
            assetId={previewAsset.id}
            title={previewAsset.title || previewAsset.fileName}
            kind={previewAsset.kind}
            token={token}
            onClose={() => setPreviewAsset(null)}
          />
        )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Central Media Storage &amp; Asset Library (Cloudinary + Fallback)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Supports PDFs, DOCX, Audio Lessons, Video Lectures (MP4/WEBM/MOV), Diagrams, and Subject Icons
            with signed uploads, folder mapping (<code>vidyasetu/&lt;kind&gt;/&lt;year&gt;</code>), and role-based access control.
          </p>
        </div>

        {canWrite && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50 dark:bg-slate-950">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label htmlFor="asset-kind-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Default File Category (Auto-Detected for Batch)
                </label>
                <select
                  id="asset-kind-select"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as UploadAssetKind)}
                  className={INPUT_CLASS}
                >
                  <option value="pdf">PDF Document (up to {activeMaxMb} MB)</option>
                  <option value="docx">Word DOCX (up to {activeMaxMb} MB · Auto-Extract)</option>
                  <option value="audio">Audio Lesson (MP3/WAV/OGG/M4A · up to {activeMaxMb} MB)</option>
                  <option value="video">Video Lecture (MP4/WEBM/MOV · up to {Math.max(activeMaxMb, 50)} MB)</option>
                  <option value="image">Educational Image / Diagram (up to {Math.min(activeMaxMb, 25)} MB)</option>
                  <option value="icon">Subject Icon (PNG/JPG/WEBP)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="asset-title-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Display Title (Single File / Optional)
                </label>
                <input
                  id="asset-title-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Auto-filled from filenames in batch mode"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="asset-study-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Study Material Hub Section
                </label>
                <select
                  id="asset-study-cat"
                  value={studyCategory}
                  onChange={(e) => setStudyCategory(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">Auto-detect from file type</option>
                  <option value="pyq">PYQ (Previous Year Question)</option>
                  <option value="previous_papers">Previous Papers</option>
                  <option value="model_paper">Model Paper</option>
                  <option value="sample_paper">Sample Paper</option>
                  <option value="video_lessons">Video Lessons</option>
                  <option value="recorded_lectures">Recorded Lectures</option>
                  <option value="audio_lessons">Audio Lessons</option>
                  <option value="pdf">PDF / Study Document</option>
                  <option value="ncert_books">NCERT Books</option>
                  <option value="formula_sheets">Formula Sheets</option>
                  <option value="diagrams">Diagrams / Visual Aids</option>
                  <option value="worksheets">Worksheets</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="asset-access-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Delivery Access Policy
                </label>
                <select
                  id="asset-access-select"
                  value={accessLevel}
                  onChange={(e) => setAccessLevel(e.target.value === 'authenticated' ? 'authenticated' : 'public')}
                  className={INPUT_CLASS}
                >
                  <option value="public">Public (Published Curriculum)</option>
                  <option value="authenticated">Authenticated Students Only (Signed Proxy)</option>
                </select>
              </div>

              {data && (
                <>
                  <div className="space-y-1">
                    <label htmlFor="asset-board-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Board
                    </label>
                    <select
                      id="asset-board-select"
                      value={boardId}
                      onChange={(e) => {
                        setBoardId(e.target.value);
                        setSubjectId('');
                        setChapterId('');
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="">All Boards</option>
                      {data.boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="asset-class-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Class Level
                    </label>
                    <select
                      id="asset-class-select"
                      value={classLevel}
                      onChange={(e) => {
                        setClassLevel(Number(e.target.value) as ClassLevel);
                        setSubjectId('');
                        setChapterId('');
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value={10}>Class 10</option>
                      <option value={12}>Class 12</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="asset-subject-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Subject (Optional)
                    </label>
                    <select
                      id="asset-subject-select"
                      value={subjectId}
                      onChange={(e) => {
                        setSubjectId(e.target.value);
                        setChapterId('');
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="">All Stream Subjects</option>
                      {availableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="asset-chapter-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Chapter (Optional)
                    </label>
                    <select
                      id="asset-chapter-select"
                      value={chapterId}
                      onChange={(e) => setChapterId(e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="">General / All Chapters</option>
                      {availableChapters.map((c) => (
                        <option key={c.id} value={c.id}>
                          Ch {c.chapterNumber}: {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                enqueueFiles(e.dataTransfer.files);
              }}
              className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
                isDragging
                  ? 'border-blue-600 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  {canPublish && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={publishImmediately}
                        onChange={(e) => setPublishImmediately(e.target.checked)}
                        className="w-4 h-4"
                      />
                      <span>Publish immediately to student Study Material Hub</span>
                    </label>
                  )}
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Drag &amp; drop or select multiple PDF, DOCX, Audio, Video, or Image files (up to {activeMaxMb} MB per file).
                  </p>
                </div>

                <label
                  htmlFor="asset-upload-input"
                  className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer hover:bg-blue-800"
                >
                  <HardDriveUpload className="w-4 h-4" aria-hidden="true" />
                  <span>Select One or Multiple Files</span>
                  <input
                    id="asset-upload-input"
                    type="file"
                    multiple
                    disabled={uploading}
                    onChange={(e) => {
                      void enqueueFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <BatchUploadQueue
              heading="Multi-File Upload Queue"
              items={uploadQueue}
              busy={uploading}
              primaryActionLabel="Upload All Files"
              allowKindEdit={true}
              onUpdateTitle={(id, nextTitle) =>
                setUploadQueue((prev) => prev.map((q) => (q.id === id ? { ...q, title: nextTitle } : q)))
              }
              onUpdateKind={(id, nextKind) =>
                setUploadQueue((prev) => prev.map((q) => (q.id === id ? { ...q, kind: nextKind } : q)))
              }
              onRemove={(id) => setUploadQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItem={(id) => void handleRetrySingleItem(id)}
              onUploadAll={() => void handleUploadAllQueued()}
              onAddMore={() => document.getElementById('asset-upload-input')?.click()}
              onClearCompleted={() =>
                setUploadQueue((prev) => prev.filter((q) => q.status !== 'done'))
              }
              onClearAll={() => setUploadQueue([])}
            />

            {replacingId && (
              <div className="space-y-1" role="status" aria-live="polite">
                <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-slate-300">
                  <span>Replacing asset file...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-700 dark:bg-blue-400 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Filter stored files by category" className="flex flex-wrap gap-2">
            {(['all', 'pdf', 'docx', 'audio', 'video', 'image', 'icon'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterKind(k)}
                aria-pressed={filterKind === k}
                className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-semibold uppercase cursor-pointer ${
                  filterKind === k
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <label htmlFor="asset-search-input" className="sr-only">Search assets</label>
            <input
              id="asset-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search file name or title..."
              className="w-full min-h-11 pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Stored Media &amp; Document Assets ({visible.length})
        </h3>
        {visible.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No uploaded assets match the selected filter.
          </p>
        ) : (
          <div className="space-y-2.5">
            {visible.map((asset) => (
              <div
                key={asset.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {asset.title || asset.fileName}
                      </span>
                      <StatusTag status={asset.status} />
                      <span className="text-[11px] font-mono uppercase text-blue-700 dark:text-blue-400">
                        {asset.kind}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        {asset.accessLevel === 'authenticated' ? 'Auth Only' : 'Public'}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {asset.fileName} · {Math.max(1, Math.round(asset.byteSize / 1024))} KB ·{' '}
                      {asset.storageProvider ?? 'firestore_chunked'} ·{' '}
                      {asset.cloudinaryPublicId || asset.storagePath || asset.id}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {asset.kind !== 'docx' && (
                      <Button variant="secondary" onClick={() => setPreviewAsset(asset)}>
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Preview</span>
                      </Button>
                    )}
                    {canPublish && (
                      <Button
                        variant={asset.status === 'published' ? 'secondary' : 'primary'}
                        disabled={busy}
                        onClick={() => void handleTogglePublish(asset)}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>{asset.status === 'published' ? 'Set Draft' : 'Publish'}</span>
                      </Button>
                    )}
                    {canWrite && (
                      <>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void handleToggleAccessLevel(asset)}
                        >
                          <span>{asset.accessLevel === 'authenticated' ? 'Make Public' : 'Require Login'}</span>
                        </Button>
                        <label
                          htmlFor={`replace-${asset.id}`}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <FileUp className="w-4 h-4" aria-hidden="true" />
                          <span>{replacingId === asset.id ? `${uploadProgress}%` : 'Replace'}</span>
                          <input
                            id={`replace-${asset.id}`}
                            type="file"
                            onChange={(e) => void handleReplace(asset, e.target.files?.[0] ?? null)}
                            className="sr-only"
                          />
                        </label>
                      </>
                    )}
                    {canDelete && (
                      <Button variant="secondary" onClick={() => setDeleteId(asset.id)}>
                        <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {deleteId === asset.id && (
                  <DeleteConfirmBar
                    itemLabel={asset.fileName}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminAsset(token, asset.id);
                        setDeleteId(null);
                        onFeedback(`Deleted asset "${asset.fileName}".`);
                        await onRefresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 17. Admin Roles & Team Authorization (Super Admin Only — No Public Signup)
// ---------------------------------------------------------------------------

export function AdminTeamManager({
  highContrast,
  token,
  currentAdminUid,
  currentAdminRole,
  admins,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  currentAdminUid: string;
  currentAdminRole: AdminRole;
  admins: AdminUserProfile[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const isSuperAdmin = canManageAdmins(currentAdminRole);
  const [uid, setUid] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AdminRole>('content_manager');
  const [busy, setBusy] = useState(false);

  if (!isSuperAdmin) {
    return (
      <SurfacePanel highContrast={highContrast} className="space-y-2">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          Super Admin Restricted
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Only a Super Admin can authorize new administrator accounts or change role assignments.
        </p>
      </SurfacePanel>
    );
  }

  const handleAuthorize = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await authorizeAdminTeamMember(token, { uid, email, fullName, role });
      setUid('');
      setEmail('');
      setFullName('');
      onFeedback(`Authorized ${email} as ${role}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to authorize admin.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Authorize Administrator (No Public Signup)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Grant Super Admin, Admin, Content Manager, or Reviewer access to an existing verified
              Firebase account by UID and Email.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleAuthorize(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="adm-uid" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Firebase User UID *
            </label>
            <input
              id="adm-uid"
              required
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="Paste user UID from Firebase Authentication"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="adm-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Verified Email Address *
            </label>
            <input
              id="adm-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="faculty@vidyasetu.org"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="adm-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Full Name *
            </label>
            <input
              id="adm-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Academic Coordinator Name"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="adm-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              RBAC Role *
            </label>
            <select
              id="adm-role"
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole)}
              className={INPUT_CLASS}
            >
              <option value="super_admin">Super Admin (Full Control &amp; Team Roles)</option>
              <option value="admin">Admin (Content, Students &amp; Settings)</option>
              <option value="content_manager">Content Manager (Curriculum, Assets &amp; Publish)</option>
              <option value="video_manager">Video Manager (Videos, Quality, Playlists &amp; Publish)</option>
              <option value="editor">Editor (Upload, Metadata, Playlists &amp; Subtitles)</option>
              <option value="reviewer">Reviewer (Verify PYQs, Papers &amp; Notes)</option>
              <option value="viewer">Viewer (Read-Only Analytics &amp; Audit Viewer)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Authorizing...' : 'Grant Administrator Role'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Authorized Administrators ({admins.length})
        </h3>
        <div className="space-y-2.5">
          {admins.map((member) => {
            const isSelf = member.uid === currentAdminUid;
            return (
              <div
                key={member.uid}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {member.fullName}
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300">
                      {member.role}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {member.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {member.email} · UID: {member.uid}
                  </p>
                </div>

                {!isSelf && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Change role for ${member.email}`}
                      value={member.role}
                      disabled={busy}
                      onChange={async (e) => {
                        setBusy(true);
                        try {
                          await updateAdminTeamMember(token, member.uid, {
                            role: e.target.value as AdminRole,
                          });
                          onFeedback(`Updated role for ${member.email}.`);
                          await onRefresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="min-h-11 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="super_admin">super_admin</option>
                      <option value="admin">admin</option>
                      <option value="content_manager">content_manager</option>
                      <option value="video_manager">video_manager</option>
                      <option value="editor">editor</option>
                      <option value="reviewer">reviewer</option>
                      <option value="viewer">viewer</option>
                    </select>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const nextStatus = member.status === 'active' ? 'suspended' : 'active';
                          await updateAdminTeamMember(token, member.uid, { status: nextStatus });
                          onFeedback(`Set ${member.email} status to ${nextStatus}.`);
                          await onRefresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {member.status === 'active' ? 'Suspend' : 'Activate'}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await revokeAdminTeamMember(token, member.uid);
                          onFeedback(`Revoked admin access for ${member.email}.`);
                          await onRefresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 18. Platform App Settings Manager (Admin & Super Admin)
// ---------------------------------------------------------------------------

export function AppSettingsManager({
  highContrast,
  token,
  adminRole,
  settings,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  settings: AppSettingsRecord | null;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const canManage = canManageAppSettings(adminRole);
  const [platformBanner, setPlatformBanner] = useState(settings?.platformBanner ?? '');
  const [pyqLookbackYears, setPyqLookbackYears] = useState(settings?.pyqLookbackYears ?? 5);
  const [maxUploadMegabytes, setMaxUploadMegabytes] = useState(
    settings?.maxUploadMegabytes ?? DEFAULT_MAX_UPLOAD_MEGABYTES
  );
  const [allowStudentSelfRegistration, setAllowStudentSelfRegistration] = useState(
    settings?.allowStudentSelfRegistration ?? true
  );
  const [busy, setBusy] = useState(false);

  const [servicesStatus, setServicesStatus] = useState<AdminServicesStatusResponse | null>(null);
  const [testingCloud, setTestingCloud] = useState(false);
  const [testingGroq, setTestingGroq] = useState(false);
  const [testingDuckDuckGo, setTestingDuckDuckGo] = useState(false);
  const [serviceTestResult, setServiceTestResult] = useState<{
    service: 'cloudinary' | 'groq' | 'duckduckgo';
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    fetchAdminServicesStatus(token)
      .then((res) => setServicesStatus(res))
      .catch(() => {});
  }, [token]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateAdminSettings(token, {
        platformBanner,
        pyqLookbackYears,
        maxUploadMegabytes,
        allowStudentSelfRegistration,
      });
      onFeedback('Saved global platform configuration in Cloud Firestore.');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save settings.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTestCloudinary = async () => {
    if (!canManage || testingCloud) return;
    setTestingCloud(true);
    try {
      const res = await testAdminCloudinaryConnection(token);
      setServiceTestResult({ service: 'cloudinary', ok: res.ok, message: res.message });
      onFeedback(res.message, !res.ok);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Cloudinary connection check failed.';
      setServiceTestResult({ service: 'cloudinary', ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setTestingCloud(false);
    }
  };

  const handleTestGroq = async () => {
    if (!canManage || testingGroq) return;
    setTestingGroq(true);
    try {
      const res = await testAdminGroqConnection(token);
      setServiceTestResult({ service: 'groq', ok: res.ok, message: res.message });
      onFeedback(res.message, !res.ok);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Groq connection check failed.';
      setServiceTestResult({ service: 'groq', ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setTestingGroq(false);
    }
  };

  const handleTestDuckDuckGo = async () => {
    if (!canManage || testingDuckDuckGo) return;
    setTestingDuckDuckGo(true);
    try {
      const res = await testAdminDuckDuckGoConnection(token);
      setServiceTestResult({ service: 'duckduckgo', ok: res.ok, message: res.message });
      onFeedback(res.message, !res.ok);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'DuckDuckGo connection check failed.';
      setServiceTestResult({ service: 'duckduckgo', ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setTestingDuckDuckGo(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-5">
        <div className="flex items-start gap-3">
          <Sliders className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Platform Settings &amp; Governance
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Configure global PYQ lookback window, student self-registration policy, and upload limits.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="set-banner" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Platform Study Notice (Optional)
            </label>
            <input
              id="set-banner"
              disabled={!canManage}
              value={platformBanner}
              onChange={(e) => setPlatformBanner(e.target.value)}
              placeholder="e.g. Board Exam PYQ Archive Updated for Class 10 & 12"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="set-pyq-years" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              PYQ Lookback Years (Default 5)
            </label>
            <input
              id="set-pyq-years"
              type="number"
              min={1}
              max={25}
              disabled={!canManage}
              value={pyqLookbackYears}
              onChange={(e) => setPyqLookbackYears(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="set-max-mb" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Max Upload Size (MB, Default {DEFAULT_MAX_UPLOAD_MEGABYTES} — up to {MAX_CONFIGURABLE_UPLOAD_MEGABYTES} MB)
            </label>
            <input
              id="set-max-mb"
              type="number"
              min={1}
              max={MAX_CONFIGURABLE_UPLOAD_MEGABYTES}
              disabled={!canManage}
              value={maxUploadMegabytes}
              onChange={(e) => setMaxUploadMegabytes(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={allowStudentSelfRegistration}
                onChange={(e) => setAllowStudentSelfRegistration(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Allow public Class 10 &amp; Class 12 student self-registration</span>
            </label>
          </div>

          {canManage && (
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>
                <Settings className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Saving...' : 'Save App Settings'}</span>
              </Button>
            </div>
          )}
        </form>
      </SurfacePanel>

      {/* Cloudinary, Groq & DuckDuckGo Server-Side Service Integration Diagnostics */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Central Media (Cloudinary), Groq AI &amp; DuckDuckGo Search Status</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Environment variables remain strictly server-side and are never exposed to the client bundle.
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => void fetchAdminServicesStatus(token).then(setServicesStatus).catch(() => {})}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Check Status</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100">Cloudinary Media Storage</span>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[11px] whitespace-nowrap shrink-0 ${
                  servicesStatus?.cloudinary.configured
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {servicesStatus?.cloudinary.configured ? 'Configured' : 'Fallback Mode'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {servicesStatus?.cloudinary.configured
                ? `Cloud Name: ${servicesStatus.cloudinary.cloudName} · Signed uploads & Range streaming active.`
                : 'Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the server to enable CDN storage.'}
            </p>
            {canManage && (
              <Button variant="secondary" onClick={() => void handleTestCloudinary()} disabled={testingCloud}>
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{testingCloud ? 'Testing Cloudinary...' : 'Test Cloudinary Connection'}</span>
              </Button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100">Groq Free AI Provider</span>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[11px] whitespace-nowrap shrink-0 ${
                  servicesStatus?.groq.configured
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {servicesStatus?.groq.configured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {servicesStatus?.groq.configured
                ? `Text Model: ${servicesStatus.groq.activeModel} · Vision: ${servicesStatus.groq.visionModel}`
                : 'Set GROQ_API_KEY (and optional GROQ_MODEL) on the server to activate AI Teacher, VidyaBot, and Scanner OCR.'}
            </p>
            {canManage && (
              <Button variant="secondary" onClick={() => void handleTestGroq()} disabled={testingGroq}>
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{testingGroq ? 'Testing Groq...' : 'Test Groq Connection'}</span>
              </Button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100">DuckDuckGo Web Search</span>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[11px] whitespace-nowrap shrink-0 ${
                  servicesStatus?.duckduckgo?.enabled !== false
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {servicesStatus?.duckduckgo?.enabled !== false ? 'Ready (No Key)' : 'Disabled'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {servicesStatus?.duckduckgo?.enabled !== false
                ? 'Live web & educational lookup active (Zero API key required). Powers Vidya AI web grounding & Admin MCQ Generator.'
                : 'DuckDuckGo web search is disabled in AI Management settings.'}
            </p>
            {canManage && (
              <Button variant="secondary" onClick={() => void handleTestDuckDuckGo()} disabled={testingDuckDuckGo}>
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{testingDuckDuckGo ? 'Testing DuckDuckGo...' : 'Test DuckDuckGo Search'}</span>
              </Button>
            )}
          </div>
        </div>

        {serviceTestResult && (
          <div
            role="status"
            className={`rounded-lg border p-3 text-xs ${
              serviceTestResult.ok
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                : 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
            }`}
          >
            <strong>
              {serviceTestResult.service === 'cloudinary'
                ? 'Cloudinary'
                : serviceTestResult.service === 'duckduckgo'
                ? 'DuckDuckGo Web Search'
                : 'Groq AI'}
              :
            </strong>{' '}
            {serviceTestResult.message}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
