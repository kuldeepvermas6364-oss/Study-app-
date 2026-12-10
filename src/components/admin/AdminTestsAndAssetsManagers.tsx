import {
  ClipboardCheck,
  Edit2,
  Eye,
  FileUp,
  HardDriveUpload,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  authorizeAdminTeamMember,
  createAdminTest,
  createAdminTestQuestion,
  deleteAdminAsset,
  deleteAdminTest,
  deleteAdminTestQuestion,
  fetchAdminTestQuestions,
  replaceAdminAsset,
  revokeAdminTeamMember,
  updateAdminSettings,
  updateAdminTeamMember,
  updateAdminTest,
  uploadAdminAsset,
} from '../../services/apiClient.ts';
import { ALLOWED_PUBLISH_STATUSES } from '../../shared/domain/adminValidation.ts';
import {
  canDeleteRecords,
  canManageAdmins,
  canManageAppSettings,
  canWriteCurriculumAndContent,
} from '../../shared/domain/rbac.ts';
import type {
  AdminRole,
  AdminUserProfile,
  AppSettingsRecord,
  PracticeTest,
  PublishStatus,
  TestQuestion,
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

  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Question builder state
  const [selectedTest, setSelectedTest] = useState<PracticeTest | null>(null);
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [qText, setQText] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIndex, setCorrectIndex] = useState(0);
  const [marks, setMarks] = useState(1);
  const [explanation, setExplanation] = useState('');

  const activeSubject = data.subjects.find((s) => s.id === subjectId) ?? data.subjects[0] ?? null;
  const subjectChapters = data.chapters.filter((c) => activeSubject && c.subjectId === activeSubject.id);

  const openQuestionBuilder = async (test: PracticeTest) => {
    setSelectedTest(test);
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

  const handleSubmitTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSubject) {
      onFeedback('Create or select a subject before adding practice tests.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId,
        title,
        description,
        durationMinutes,
        status,
      };
      if (editingId) {
        await updateAdminTest(token, editingId, payload);
        onFeedback(`Updated practice test "${title}".`);
      } else {
        await createAdminTest(token, payload);
        onFeedback(`Created practice test "${title}".`);
      }
      setEditingId(null);
      setTitle('');
      setDescription('');
      setDurationMinutes(20);
      setStatus('draft');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save practice test.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleAddQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTest) return;
    const opts = [optA, optB, optC, optD].map((s) => s.trim()).filter(Boolean);
    if (opts.length < 2) {
      onFeedback('Enter at least 2 answer options.', true);
      return;
    }
    if (correctIndex >= opts.length) {
      onFeedback('Select a valid correct answer matching the filled options.', true);
      return;
    }
    setBusy(true);
    try {
      await createAdminTestQuestion(token, selectedTest.id, {
        orderIndex: questions.length + 1,
        questionText: qText,
        options: opts,
        correctOptionIndex: correctIndex,
        explanation,
        marks,
        status: selectedTest.status,
      });
      setQText('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setCorrectIndex(0);
      setMarks(1);
      setExplanation('');
      const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
      setQuestions(refreshed.questions);
      await onRefresh();
      onFeedback('Added question to practice test.');
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to add question.', true);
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
              {editingId ? 'Edit Practice Test' : 'Create Practice / Mock Test'}
            </h2>
            {editingId && (
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingId(null);
                  setTitle('');
                  setDescription('');
                }}
              >
                Cancel Edit
              </Button>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmitTest(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                <option value="">Full Subject Test</option>
                {subjectChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Ch {c.chapterNumber}: {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="tst-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Test Title *
              </label>
              <input
                id="tst-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Electrostatics Chapter Mastery Quiz"
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="tst-dur" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Duration (min)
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
                  Status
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
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="tst-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Instructions / Description
              </label>
              <input
                id="tst-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Syllabus coverage and audio/keyboard instructions for students"
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy || !activeSubject}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Saving...' : editingId ? 'Update Practice Test' : 'Create Practice Test'}</span>
              </Button>
            </div>
          </form>
        </SurfacePanel>
      )}

      {selectedTest && (
        <SurfacePanel highContrast={highContrast} className="space-y-4 border-blue-300 dark:border-blue-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Questions for: {selectedTest.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Correct answer indices and explanations stay hidden from students until server grading completes.
              </p>
            </div>
            <Button variant="secondary" onClick={() => setSelectedTest(null)}>
              Close Builder
            </Button>
          </div>

          {canWrite && (
            <form onSubmit={(e) => void handleAddQuestion(e)} className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-slate-950">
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
                  placeholder="Enter clear MCQ prompt..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label htmlFor="tq-correct" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Correct Option
                  </label>
                  <select
                    id="tq-correct"
                    value={correctIndex}
                    onChange={(e) => setCorrectIndex(Number(e.target.value))}
                    className={INPUT_CLASS}
                  >
                    <option value={0}>Option A</option>
                    <option value={1}>Option B</option>
                    <option value={2}>Option C</option>
                    <option value={3}>Option D</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="tq-marks" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Marks
                  </label>
                  <input
                    id="tq-marks"
                    type="number"
                    min={1}
                    max={20}
                    value={marks}
                    onChange={(e) => setMarks(Number(e.target.value))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="tq-exp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Solution Explanation
                  </label>
                  <input
                    id="tq-exp"
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder="Shown after submission"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <Button type="submit" variant="primary" disabled={busy}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Question #{questions.length + 1}</span>
              </Button>
            </form>
          )}

          {loadingQuestions ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">Loading questions...</p>
          ) : questions.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">No questions added to this test yet.</p>
          ) : (
            <div className="space-y-2">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Q{q.orderIndex}. {q.questionText} ({q.marks}m)
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Correct: {q.options[q.correctOptionIndex ?? 0] ?? 'N/A'}
                    </p>
                  </div>
                  {canDelete && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await deleteAdminTestQuestion(token, selectedTest.id, q.id);
                          const refreshed = await fetchAdminTestQuestions(token, selectedTest.id);
                          setQuestions(refreshed.questions);
                          await onRefresh();
                          onFeedback('Deleted test question.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Configured Practice Tests ({tests.length})
        </h3>
        {tests.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No practice tests created yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {tests.map((t) => (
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
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {t.questionCount ?? 0} questions · {t.totalMarks} marks · {t.durationMinutes} min
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => void openQuestionBuilder(t)}>
                      <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                      <span>Questions ({t.questionCount ?? 0})</span>
                    </Button>
                    {canWrite && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditingId(t.id);
                          setSubjectId(t.subjectId);
                          setChapterId(t.chapterId ?? '');
                          setTitle(t.title);
                          setDescription(t.description ?? '');
                          setDurationMinutes(t.durationMinutes);
                          setStatus(t.status);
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
                    itemLabel={t.title}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminTest(token, t.id);
                        setDeleteId(null);
                        if (selectedTest?.id === t.id) setSelectedTest(null);
                        onFeedback('Practice test deleted.');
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
// 16. File Storage & Media Assets Manager (Upload Progress, Replace, Delete)
// ---------------------------------------------------------------------------

export function AssetsManager({
  highContrast,
  token,
  adminRole,
  assets,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  assets: UploadedAssetRecord[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const canWrite = canWriteCurriculumAndContent(adminRole);
  const canDelete = canDeleteRecords(adminRole);

  const [kind, setKind] = useState<UploadAssetKind>('pdf');
  const [filterKind, setFilterKind] = useState<'all' | UploadAssetKind>('all');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [failedFile, setFailedFile] = useState<{ file: File; kind: UploadAssetKind } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<UploadedAssetRecord | null>(null);

  const handleUpload = async (file: File | null, targetKind = kind) => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(5);
    setUploadError(null);
    setFailedFile(null);
    try {
      const res = await uploadAdminAsset(token, targetKind, file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      onFeedback(`Stored "${res.fileName}" at ${res.storagePath ?? res.assetId}.`);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'File upload failed.';
      setUploadError(msg);
      setFailedFile({ file, kind: targetKind });
      onFeedback(msg, true);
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

  const visible = assets.filter((a) => (filterKind === 'all' ? true : a.kind === filterKind));

  return (
    <div className="space-y-6">
      {previewAsset &&
        (previewAsset.kind === 'pdf' ||
          previewAsset.kind === 'audio' ||
          previewAsset.kind === 'icon' ||
          previewAsset.kind === 'image') && (
          <AssetPreviewModal
            assetId={previewAsset.id}
            title={previewAsset.fileName}
            kind={previewAsset.kind}
            token={token}
            onClose={() => setPreviewAsset(null)}
          />
        )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Secure File Storage &amp; Asset Library
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Every uploaded file undergoes magic-byte signature validation, file-size enforcement,
            and structured path assignment before storage.
          </p>
        </div>

        {canWrite && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50 dark:bg-slate-950">
            <div className="flex flex-wrap items-center gap-3">
              <div className="space-y-1">
                <label htmlFor="asset-kind-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  File Category
                </label>
                <select
                  id="asset-kind-select"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as UploadAssetKind)}
                  className={INPUT_CLASS}
                >
                  <option value="pdf">PDF Document (Study Notes / Papers)</option>
                  <option value="docx">Word DOCX (Auto-Extract Text)</option>
                  <option value="audio">Audio Lesson (MP3/WAV/OGG/M4A)</option>
                  <option value="image">Educational Image / Diagram (PNG/JPG/WEBP)</option>
                  <option value="icon">Subject Icon (PNG/JPG/WEBP/SVG)</option>
                </select>
              </div>

              <div className="pt-5">
                <label
                  htmlFor="asset-upload-input"
                  className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer hover:bg-blue-800"
                >
                  <HardDriveUpload className="w-4 h-4" aria-hidden="true" />
                  <span>{uploading ? `Uploading (${uploadProgress}%)` : 'Upload Validated File'}</span>
                  <input
                    id="asset-upload-input"
                    type="file"
                    onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {(uploading || replacingId) && (
              <div className="space-y-1" role="status" aria-live="polite">
                <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-slate-300">
                  <span>Uploading file securely...</span>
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

            {uploadError && failedFile && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900 dark:text-red-200"
              >
                <span>{uploadError}</span>
                <Button
                  variant="secondary"
                  onClick={() => void handleUpload(failedFile.file, failedFile.kind)}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry Upload</span>
                </Button>
              </div>
            )}
          </div>
        )}

        <div role="group" aria-label="Filter stored files by category" className="flex flex-wrap gap-2">
          {(['all', 'pdf', 'docx', 'audio', 'image', 'icon'] as const).map((k) => (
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
                        {asset.fileName}
                      </span>
                      <StatusTag status={asset.status} />
                      <span className="text-[11px] font-mono uppercase text-blue-700 dark:text-blue-400">
                        {asset.kind}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {Math.max(1, Math.round(asset.byteSize / 1024))} KB ·{' '}
                      {asset.storageProvider ?? 'firestore_chunked'} ·{' '}
                      {asset.storagePath ?? asset.id}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {asset.kind !== 'docx' && (
                      <Button variant="secondary" onClick={() => setPreviewAsset(asset)}>
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Preview</span>
                      </Button>
                    )}
                    {canWrite && (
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
              <option value="reviewer">Reviewer (Verify PYQs, Papers &amp; Notes)</option>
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
                      <option value="reviewer">reviewer</option>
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
  const [maxUploadMegabytes, setMaxUploadMegabytes] = useState(settings?.maxUploadMegabytes ?? 3);
  const [allowStudentSelfRegistration, setAllowStudentSelfRegistration] = useState(
    settings?.allowStudentSelfRegistration ?? true
  );
  const [busy, setBusy] = useState(false);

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

  return (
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
            Max Upload Size (MB)
          </label>
          <input
            id="set-max-mb"
            type="number"
            min={1}
            max={50}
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
  );
}
