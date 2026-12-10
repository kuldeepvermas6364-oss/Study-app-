import {
  CheckCircle2,
  Edit2,
  Eye,
  FileUp,
  Headphones,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  createAdminAudioLesson,
  createAdminNote,
  createAdminPyq,
  createAdminQuestionPaper,
  createAdminRepeatedCluster,
  deleteAdminAudioLesson,
  deleteAdminNote,
  deleteAdminPyq,
  deleteAdminQuestionPaper,
  deleteAdminRepeatedCluster,
  importAdminPyqs,
  transitionAdminPublishingStatus,
  updateAdminAudioLesson,
  updateAdminNote,
  updateAdminPyq,
  updateAdminQuestionPaper,
  uploadAdminAsset,
} from '../../services/apiClient.ts';
import {
  ALLOWED_PUBLISH_STATUSES,
  ALLOWED_QUESTION_FORMATS,
  ALLOWED_VERIFICATION_STATUSES,
} from '../../shared/domain/adminValidation.ts';
import type {
  AudioContentItem,
  DifficultyLevel,
  NoteContentType,
  PdfDocument,
  PublishStatus,
  PyqQuestion,
  PyqRepetitionCategory,
  QuestionFormat,
  QuestionPaper,
  RepeatedQuestionCluster,
  StudyNote,
  VerificationStatus,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { CurriculumDataBundle } from './AdminCurriculumManagers.tsx';
import {
  AssetPreviewModal,
  DeleteConfirmBar,
  StatusTag,
  VerificationTag,
} from './AdminSharedUi.tsx';

export interface ContentDataBundle extends CurriculumDataBundle {
  notes: StudyNote[];
  pdfDocuments: PdfDocument[];
  pyqs: PyqQuestion[];
  papers: QuestionPaper[];
  clusters: RepeatedQuestionCluster[];
  audioLessons: AudioContentItem[];
}

interface ContentManagerProps {
  highContrast: boolean;
  token: string;
  data: ContentDataBundle;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const INPUT_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100';

// ---------------------------------------------------------------------------
// 7. Notes Management (Manual, PDF, DOCX + Auto Text Extract + Preview)
// ---------------------------------------------------------------------------

export function NotesManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const [chapterId, setChapterId] = useState(data.chapters[0]?.id ?? '');
  const [topicId, setTopicId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [contentType, setContentType] = useState<NoteContentType>('text_lesson');
  const [contentMarkdown, setContentMarkdown] = useState('');
  const [documentAssetId, setDocumentAssetId] = useState('');
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedDoc, setFailedDoc] = useState<{ file: File; kind: 'pdf' | 'docx' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewNote, setPreviewNote] = useState<StudyNote | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{ id: string; title: string } | null>(null);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;
  const chapterTopics = data.topics.filter(
    (t) => activeChapter && t.chapterId === activeChapter.id
  );

  const handleDocUpload = async (file: File | null, kind: 'pdf' | 'docx') => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(5);
    setUploadError(null);
    setFailedDoc(null);
    try {
      const res = await uploadAdminAsset(token, kind, file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      setDocumentAssetId(res.assetId);
      if (kind === 'docx') {
        setContentType('docx_note');
        if (res.extractedText && !contentMarkdown.trim()) {
          setContentMarkdown(res.extractedText);
        }
        onFeedback(`Uploaded DOCX "${res.fileName}" and extracted readable text.`);
      } else {
        setContentType('pdf_note');
        onFeedback(`Uploaded PDF "${res.fileName}" cleanly.`);
      }
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(pdf|docx)$/i, ''));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Document upload failed.';
      setUploadError(msg);
      setFailedDoc({ file, kind });
      onFeedback(msg, true);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a subject chapter first.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId,
        title,
        language,
        contentType,
        contentMarkdown,
        documentAssetId,
        audioContentId: '',
        status,
      };
      if (editingId) {
        await updateAdminNote(token, editingId, payload);
        onFeedback(`Updated note "${title}".`);
      } else {
        await createAdminNote(token, payload);
        onFeedback(`Created note "${title}".`);
      }
      setEditingId(null);
      setTitle('');
      setContentMarkdown('');
      setDocumentAssetId('');
      setContentType('text_lesson');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save note.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {previewPdf && (
        <AssetPreviewModal
          assetId={previewPdf.id}
          title={previewPdf.title}
          kind="pdf"
          token={token}
          onClose={() => setPreviewPdf(null)}
        />
      )}

      {previewNote && (
        <SurfacePanel highContrast={highContrast} className="space-y-3 border-blue-300 dark:border-blue-800">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Preview: {previewNote.title}
            </h3>
            <Button variant="secondary" onClick={() => setPreviewNote(null)}>
              Close Preview
            </Button>
          </div>
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200 max-h-72 overflow-y-auto p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            {previewNote.contentMarkdown || 'No plain text body provided (PDF-only note).'}
          </div>
        </SurfacePanel>
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit Study Note' : 'Create or Upload Study Note'}
          </h2>
          {editingId && (
            <Button
              variant="secondary"
              onClick={() => {
                setEditingId(null);
                setTitle('');
                setContentMarkdown('');
                setDocumentAssetId('');
              }}
            >
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="note-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter *
            </label>
            <select
              id="note-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.map((c) => {
                const sub = data.subjects.find((s) => s.id === c.subjectId);
                return (
                  <option key={c.id} value={c.id}>
                    {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="note-topic" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Topic (Optional)
            </label>
            <select
              id="note-topic"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">Entire Chapter</option>
              {chapterTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.orderIndex} {t.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="note-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Note Title *
            </label>
            <input
              id="note-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Coulomb's Law & Superposition Notes"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label htmlFor="note-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Language
              </label>
              <input
                id="note-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="note-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Type
              </label>
              <select
                id="note-type"
                value={contentType}
                onChange={(e) => setContentType(e.target.value as NoteContentType)}
                className={INPUT_CLASS}
              >
                <option value="text_lesson">Text Lesson</option>
                <option value="pdf_note">PDF Note</option>
                <option value="docx_note">DOCX Note</option>
                <option value="mixed">Mixed</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="note-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Status
              </label>
              <select
                id="note-status"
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

          {/* Safe PDF & DOCX Upload */}
          <div className="sm:col-span-2 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="note-pdf-upload"
                className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileUp className="w-4 h-4" aria-hidden="true" />
                <span>{uploading ? `Uploading (${uploadProgress}%)` : 'Attach PDF Note'}</span>
                <input
                  id="note-pdf-upload"
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => void handleDocUpload(e.target.files?.[0] ?? null, 'pdf')}
                  className="sr-only"
                />
              </label>

              <label
                htmlFor="note-docx-upload"
                className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{uploading ? `Extracting (${uploadProgress}%)` : 'Upload DOCX (Auto-Extract Text)'}</span>
                <input
                  id="note-docx-upload"
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={(e) => void handleDocUpload(e.target.files?.[0] ?? null, 'docx')}
                  className="sr-only"
                />
              </label>

              {documentAssetId && (
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  Attached Asset: {documentAssetId}
                </span>
              )}
            </div>

            {uploading && (
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="status" aria-label={`Upload ${uploadProgress}%`}>
                <div className="h-full bg-blue-700 dark:bg-blue-400 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}

            {uploadError && failedDoc && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-900 dark:text-red-200">
                <span>{uploadError}</span>
                <Button variant="secondary" onClick={() => void handleDocUpload(failedDoc.file, failedDoc.kind)}>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            )}
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="note-md" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Readable Lesson / Screen-Reader Text (Markdown or Plain Text)
            </label>
            <textarea
              id="note-md"
              rows={6}
              value={contentMarkdown}
              onChange={(e) => setContentMarkdown(e.target.value)}
              placeholder="Write clean headings, definitions, and accessible linear formula descriptions..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy || uploading || !activeChapter}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Study Note' : 'Save Study Note'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Saved Study Notes ({data.notes.length})
        </h3>
        {data.notes.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">No notes created yet.</p>
        ) : (
          <div className="space-y-2.5">
            {data.notes.map((n) => (
              <div
                key={n.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {n.title}
                      </span>
                      <StatusTag status={n.status} />
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {n.contentType ?? 'text_lesson'} · {n.language ?? 'English'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => setPreviewNote(n)}>
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>Preview</span>
                    </Button>
                    {n.documentAssetId && n.contentType === 'pdf_note' && (
                      <Button
                        variant="secondary"
                        onClick={() => setPreviewPdf({ id: n.documentAssetId!, title: n.title })}
                      >
                        <span>PDF</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const next = n.status === 'published' ? 'draft' : 'published';
                        await transitionAdminPublishingStatus(token, 'notes', n.id, next);
                        onFeedback(`Note "${n.title}" set to ${next}.`);
                        await onRefresh();
                      }}
                    >
                      {n.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(n.id);
                        setChapterId(n.chapterId);
                        setTopicId(n.topicId ?? '');
                        setTitle(n.title);
                        setLanguage(n.language ?? 'English');
                        setContentType(n.contentType ?? 'text_lesson');
                        setContentMarkdown(n.contentMarkdown);
                        setDocumentAssetId(n.documentAssetId ?? '');
                        setStatus(n.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(n.id)} aria-label={`Delete ${n.title}`}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === n.id && (
                  <DeleteConfirmBar
                    itemLabel={n.title}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminNote(token, n.id);
                        setDeleteId(null);
                        onFeedback(`Deleted note "${n.title}".`);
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
// 8. PYQ Management (Manual + Unverified Draft Import + Verification Gate)
// ---------------------------------------------------------------------------

export function PyqManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const [chapterId, setChapterId] = useState(data.chapters[0]?.id ?? '');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [examYear, setExamYear] = useState(new Date().getFullYear() - 1);
  const [paperSetCode, setPaperSetCode] = useState('SET-1');
  const [questionFormat, setQuestionFormat] = useState<QuestionFormat>('short_answer');
  const [marks, setMarks] = useState(3);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [questionText, setQuestionText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [explanationText, setExplanationText] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('pending_review');
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a chapter first.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId: '',
        examYear,
        paperSetCode,
        questionText,
        questionFormat,
        marks,
        answerText,
        explanationText,
        difficulty,
        sourceType: 'manual',
        verificationStatus,
        status,
      };
      if (editingId) {
        await updateAdminPyq(token, editingId, payload);
        onFeedback('Updated PYQ entry.');
      } else {
        await createAdminPyq(token, payload);
        onFeedback('Created PYQ entry.');
      }
      setEditingId(null);
      setQuestionText('');
      setAnswerText('');
      setExplanationText('');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save PYQ.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChapter || !activeSubject || !importText.trim()) return;
    setBusy(true);
    try {
      const res = await importAdminPyqs(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        examYear,
        rawText: importText,
      });
      setImportText('');
      onFeedback(
        `Imported ${res.importedCount} questions strictly as Pending Review drafts (never auto-published).`
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Import failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          {editingId ? 'Edit PYQ Question' : 'Add Previous Year Question (PYQ)'}
        </h2>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="pyq-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter *
            </label>
            <select
              id="pyq-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.map((c) => {
                const sub = data.subjects.find((s) => s.id === c.subjectId);
                return (
                  <option key={c.id} value={c.id}>
                    {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-year" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Exam Year *
            </label>
            <input
              id="pyq-year"
              type="number"
              min={1990}
              max={2100}
              required
              value={examYear}
              onChange={(e) => setExamYear(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-format" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Format
            </label>
            <select
              id="pyq-format"
              value={questionFormat}
              onChange={(e) => setQuestionFormat(e.target.value as QuestionFormat)}
              className={INPUT_CLASS}
            >
              {ALLOWED_QUESTION_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-marks" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Marks
            </label>
            <input
              id="pyq-marks"
              type="number"
              min={1}
              max={100}
              value={marks}
              onChange={(e) => setMarks(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-diff" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Difficulty
            </label>
            <select
              id="pyq-diff"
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
            <label htmlFor="pyq-set" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Paper Set Code
            </label>
            <input
              id="pyq-set"
              value={paperSetCode}
              onChange={(e) => setPaperSetCode(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-ver" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Verification Gate
            </label>
            <select
              id="pyq-ver"
              value={verificationStatus}
              onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
              className={INPUT_CLASS}
            >
              {ALLOWED_VERIFICATION_STATUSES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Publish Status
            </label>
            <select
              id="pyq-status"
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

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="pyq-qtext" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Question Text *
            </label>
            <textarea
              id="pyq-qtext"
              required
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="pyq-ans" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Answer Key
              </label>
              <textarea
                id="pyq-ans"
                rows={2}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pyq-exp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Step-by-Step Explanation
              </label>
              <textarea
                id="pyq-exp"
                rows={2}
                value={explanationText}
                onChange={(e) => setExplanationText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <Button type="submit" variant="primary" disabled={busy || !activeChapter}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update PYQ' : 'Save PYQ'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      {/* Verification-Gated Bulk Import */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Import Questions from Document Text (Held as Unverified Drafts)
        </h3>
        <form onSubmit={(e) => void handleImport(e)} className="space-y-3">
          <label htmlFor="pyq-import-box" className="sr-only">
            Paste extracted question lines
          </label>
          <textarea
            id="pyq-import-box"
            rows={4}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste one question per line (e.g. Q1. State Gauss's Law in electrostatics [3 marks]). Imported entries remain Pending Review until manually verified."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
          <Button type="submit" variant="secondary" disabled={busy || !importText.trim() || !activeChapter}>
            Import as Pending Review Drafts
          </Button>
        </form>
      </SurfacePanel>

      {/* List PYQs */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          PYQ Bank ({data.pyqs.length})
        </h3>
        {data.pyqs.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">No PYQs recorded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {data.pyqs.map((q) => (
              <div
                key={q.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                        {q.examYear} · {q.marks}m
                      </span>
                      <VerificationTag status={q.verificationStatus} />
                      <StatusTag status={q.status} />
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100">{q.questionText}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {q.verificationStatus !== 'verified' && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={async () => {
                          await transitionAdminPublishingStatus(token, 'pyqs', q.id, 'verified', 'verified');
                          onFeedback('PYQ marked as Verified.');
                          await onRefresh();
                        }}
                      >
                        <CheckCircle2 className="w-4 h-4 text-teal-600" aria-hidden="true" />
                        <span>Verify</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      disabled={busy || q.verificationStatus !== 'verified'}
                      onClick={async () => {
                        const next = q.status === 'published' ? 'verified' : 'published';
                        await transitionAdminPublishingStatus(token, 'pyqs', q.id, next, q.verificationStatus);
                        onFeedback(`PYQ status updated to ${next}.`);
                        await onRefresh();
                      }}
                    >
                      {q.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(q.id);
                        setChapterId(q.chapterId);
                        setExamYear(q.examYear);
                        setPaperSetCode(q.paperSetCode);
                        setQuestionFormat(q.questionFormat);
                        setMarks(q.marks);
                        setDifficulty(q.difficulty);
                        setQuestionText(q.questionText);
                        setAnswerText(q.answerText);
                        setExplanationText(q.explanationText);
                        setVerificationStatus(q.verificationStatus);
                        setStatus(q.status ?? 'draft');
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(q.id)}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === q.id && (
                  <DeleteConfirmBar
                    itemLabel={`${q.examYear} PYQ`}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminPyq(token, q.id);
                        setDeleteId(null);
                        onFeedback('PYQ deleted.');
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
// 9. Question Paper Management (PDF Upload + Preview + Verify)
// ---------------------------------------------------------------------------

export function QuestionPaperManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [examYear, setExamYear] = useState(new Date().getFullYear() - 1);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [pdfAssetId, setPdfAssetId] = useState('');
  const [fileName, setFileName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewPaper, setPreviewPaper] = useState<QuestionPaper | null>(null);

  const activeSubject = data.subjects.find((s) => s.id === subjectId) ?? data.subjects[0] ?? null;

  const handleUploadPdf = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(5);
    setUploadError(null);
    setFailedFile(null);
    try {
      const res = await uploadAdminAsset(token, 'pdf', file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      setPdfAssetId(res.assetId);
      setFileName(res.fileName);
      if (!title.trim()) setTitle(file.name.replace(/\.pdf$/i, ''));
      onFeedback(`Uploaded PDF "${res.fileName}".`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'PDF upload failed.';
      setUploadError(msg);
      setFailedFile(file);
      onFeedback(msg, true);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSubject || !pdfAssetId) {
      onFeedback('Select a subject and upload a PDF question paper first.', true);
      return;
    }
    setBusy(true);
    try {
      await createAdminQuestionPaper(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        examYear,
        title,
        language,
        pdfAssetId,
        fileName,
        verificationStatus: 'pending_review',
        status: 'draft',
      });
      setTitle('');
      setPdfAssetId('');
      setFileName('');
      onFeedback('Question paper saved as Pending Review draft.');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save question paper.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {previewPaper && (
        <AssetPreviewModal
          assetId={previewPaper.pdfAssetId}
          title={`${previewPaper.examYear} — ${previewPaper.title}`}
          kind="pdf"
          token={token}
          onClose={() => setPreviewPaper(null)}
        />
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          Upload Board Question Paper (PDF)
        </h2>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="qp-sub" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject *
            </label>
            <select
              id="qp-sub"
              value={activeSubject?.id ?? ''}
              onChange={(e) => setSubjectId(e.target.value)}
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
            <label htmlFor="qp-year" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Exam Year *
            </label>
            <input
              id="qp-year"
              type="number"
              min={1990}
              max={2100}
              required
              value={examYear}
              onChange={(e) => setExamYear(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="qp-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Paper Title *
            </label>
            <input
              id="qp-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. CBSE Class 12 Physics Set-1 Annual Paper"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="qp-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language
            </label>
            <input
              id="qp-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="qp-pdf-file"
                  className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <FileUp className="w-4 h-4" aria-hidden="true" />
                  <span>{uploading ? `Uploading PDF (${uploadProgress}%)` : 'Select Question Paper PDF (max 3 MB)'}</span>
                  <input
                    id="qp-pdf-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => void handleUploadPdf(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
                {fileName && (
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    Uploaded: {fileName}
                  </span>
                )}
              </div>

              <Button type="submit" variant="primary" disabled={busy || uploading || !pdfAssetId || !activeSubject}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Save Question Paper</span>
              </Button>
            </div>

            {uploading && (
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="status" aria-label={`Upload ${uploadProgress}%`}>
                <div className="h-full bg-blue-700 dark:bg-blue-400 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}

            {uploadError && failedFile && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-900 dark:text-red-200">
                <span>{uploadError}</span>
                <Button variant="secondary" onClick={() => void handleUploadPdf(failedFile)}>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            )}
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Uploaded Question Papers ({data.papers.length})
        </h3>
        {data.papers.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">No question papers uploaded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {data.papers.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {p.title}
                      </span>
                      <VerificationTag status={p.verificationStatus} />
                      <StatusTag status={p.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Year: {p.examYear} · Language: {p.language} · File: {p.fileName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => setPreviewPaper(p)}>
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>Preview PDF</span>
                    </Button>
                    {p.verificationStatus !== 'verified' && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          await updateAdminQuestionPaper(token, p.id, {
                            ...p,
                            verificationStatus: 'verified',
                            status: 'verified',
                          });
                          onFeedback('Question paper marked as Verified.');
                          await onRefresh();
                        }}
                      >
                        Verify
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      disabled={p.verificationStatus !== 'verified'}
                      onClick={async () => {
                        const next = p.status === 'published' ? 'verified' : 'published';
                        await transitionAdminPublishingStatus(
                          token,
                          'question_papers',
                          p.id,
                          next,
                          p.verificationStatus
                        );
                        onFeedback(`Question paper ${next}.`);
                        await onRefresh();
                      }}
                    >
                      {p.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(p.id)}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === p.id && (
                  <DeleteConfirmBar
                    itemLabel={p.title}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminQuestionPaper(token, p.id);
                        setDeleteId(null);
                        onFeedback('Question paper deleted.');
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
// 10. Repeated Question Management (Verified PYQs Only, Separated Categories)
// ---------------------------------------------------------------------------

export function RepeatedQuestionManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [category, setCategory] = useState<PyqRepetitionCategory>('exact_repeat');
  const [canonicalConceptTitle, setCanonicalConceptTitle] = useState('');
  const [reviewerNotes, setReviewerNotes] = useState('');
  const [selectedPyqIds, setSelectedPyqIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeSubjectId = subjectId || data.subjects[0]?.id || '';
  const verifiedSubjectPyqs = data.pyqs.filter(
    (q) => q.subjectId === activeSubjectId && q.verificationStatus === 'verified'
  );

  const togglePyq = (id: string) => {
    setSelectedPyqIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createAdminRepeatedCluster(token, {
        subjectId: activeSubjectId,
        chapterId: '',
        category,
        canonicalConceptTitle,
        linkedPyqIds: selectedPyqIds,
        verificationStatus: 'verified',
        reviewerNotes,
        status: 'published',
      });
      setCanonicalConceptTitle('');
      setReviewerNotes('');
      setSelectedPyqIds([]);
      onFeedback('Created and published verified repeated-question cluster.');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to create cluster.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Repeated Question Clusters (Verified PYQs Only)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Exact repeats, similar-wording variants, and repeated concepts remain strictly separated. Repeat counts derive automatically from linked verified PYQs.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="rep-sub" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject *
            </label>
            <select
              id="rep-sub"
              value={activeSubjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setSelectedPyqIds([]);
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
            <label htmlFor="rep-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Repetition Category *
            </label>
            <select
              id="rep-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as PyqRepetitionCategory)}
              className={INPUT_CLASS}
            >
              <option value="exact_repeat">Exact Repeat</option>
              <option value="similar_wording">Similar Wording</option>
              <option value="repeated_concept">Repeated Concept</option>
            </select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="rep-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Canonical Question / Concept Title *
            </label>
            <input
              id="rep-title"
              required
              value={canonicalConceptTitle}
              onChange={(e) => setCanonicalConceptTitle(e.target.value)}
              placeholder="e.g. Derive electric field due to dipole on equatorial line"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Link Verified PYQs ({selectedPyqIds.length} selected)
            </span>
            {verifiedSubjectPyqs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No verified PYQs in this subject yet. Verify PYQs in PYQ Management first.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                {verifiedSubjectPyqs.map((q) => (
                  <label
                    key={q.id}
                    className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer p-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPyqIds.includes(q.id)}
                      onChange={() => togglePyq(q.id)}
                      className="mt-0.5 w-4 h-4"
                    />
                    <span>
                      <strong className="font-mono">{q.examYear} ({q.marks}m):</strong> {q.questionText}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="rep-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Reviewer Notes
            </label>
            <input
              id="rep-notes"
              value={reviewerNotes}
              onChange={(e) => setReviewerNotes(e.target.value)}
              placeholder="Verification note explaining how linked PYQs match"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy || selectedPyqIds.length === 0}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Save Verified Cluster</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Repeated Question Clusters ({data.clusters.length})
        </h3>
        {data.clusters.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No repeated-question clusters created yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.clusters.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                        {c.category.replace(/_/g, ' ')}
                      </span>
                      <VerificationTag status={c.verificationStatus} />
                      <StatusTag status={c.status} />
                    </div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {c.canonicalConceptTitle}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Verified Appearances: {c.appearanceCount} · Years: {c.examYears.join(', ')}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => setDeleteId(c.id)}>
                    <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                  </Button>
                </div>
                {deleteId === c.id && (
                  <DeleteConfirmBar
                    itemLabel={c.canonicalConceptTitle}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminRepeatedCluster(token, c.id);
                        setDeleteId(null);
                        onFeedback('Cluster deleted.');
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
// 11. Audio Content Management
// ---------------------------------------------------------------------------

export function AudioContentManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const [chapterId, setChapterId] = useState(data.chapters[0]?.id ?? '');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [languageCode, setLanguageCode] = useState('en-IN');
  const [audioAssetId, setAudioAssetId] = useState('');
  const [durationSeconds, setDurationSeconds] = useState(120);
  const [transcriptText, setTranscriptText] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedAudio, setFailedAudio] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewAudio, setPreviewAudio] = useState<AudioContentItem | null>(null);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;

  const handleUploadAudio = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(5);
    setUploadError(null);
    setFailedAudio(null);
    try {
      const res = await uploadAdminAsset(token, 'audio', file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      setAudioAssetId(res.assetId);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
      onFeedback(`Uploaded audio "${res.fileName}".`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Audio upload failed.';
      setUploadError(msg);
      setFailedAudio(file);
      onFeedback(msg, true);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a chapter first.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId: '',
        title,
        description,
        languageCode,
        audioAssetId,
        durationSeconds,
        transcriptText,
        status,
      };
      if (editingId) {
        await updateAdminAudioLesson(token, editingId, payload);
        onFeedback(`Updated audio lesson "${title}".`);
      } else {
        await createAdminAudioLesson(token, payload);
        onFeedback(`Created audio lesson "${title}".`);
      }
      setEditingId(null);
      setTitle('');
      setDescription('');
      setAudioAssetId('');
      setTranscriptText('');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save audio lesson.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {previewAudio && previewAudio.audioAssetId && (
        <AssetPreviewModal
          assetId={previewAudio.audioAssetId}
          title={previewAudio.title}
          kind="audio"
          token={token}
          onClose={() => setPreviewAudio(null)}
        />
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          {editingId ? 'Edit Audio Lesson' : 'Add Audio Learning Content'}
        </h2>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="aud-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter *
            </label>
            <select
              id="aud-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.map((c) => {
                const sub = data.subjects.find((s) => s.id === c.subjectId);
                return (
                  <option key={c.id} value={c.id}>
                    {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="aud-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language Code
            </label>
            <select
              id="aud-lang"
              value={languageCode}
              onChange={(e) => setLanguageCode(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="en-IN">en-IN (English India)</option>
              <option value="hi-IN">hi-IN (Hindi India)</option>
            </select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="aud-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Audio Lesson Title *
            </label>
            <input
              id="aud-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Chapter 1 Audio Explanation"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="aud-dur" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Duration (seconds)
            </label>
            <input
              id="aud-dur"
              type="number"
              min={0}
              max={36000}
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="aud-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Lesson Summary
            </label>
            <input
              id="aud-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="aud-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Status
            </label>
            <select
              id="aud-status"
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

          <div className="sm:col-span-3 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="aud-file-input"
                className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Headphones className="w-4 h-4" aria-hidden="true" />
                <span>{uploading ? `Uploading Audio (${uploadProgress}%)` : 'Upload Audio File (MP3/WAV/OGG/M4A)'}</span>
                <input
                  id="aud-file-input"
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,.mp3,.wav,.ogg,.m4a,.webm"
                  onChange={(e) => void handleUploadAudio(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
              {audioAssetId && (
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  Audio attached: {audioAssetId}
                </span>
              )}
            </div>

            {uploading && (
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="status" aria-label={`Upload ${uploadProgress}%`}>
                <div className="h-full bg-blue-700 dark:bg-blue-400 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}

            {uploadError && failedAudio && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-900 dark:text-red-200">
                <span>{uploadError}</span>
                <Button variant="secondary" onClick={() => void handleUploadAudio(failedAudio)}>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            )}
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="aud-transcript" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Accessible Transcript / TTS Narration Script
            </label>
            <textarea
              id="aud-transcript"
              rows={4}
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder="Provide transcript for deaf/hard-of-hearing parity and TTS narration fallback..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="sm:col-span-3">
            <Button type="submit" variant="primary" disabled={busy || uploading || !activeChapter}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Audio Lesson' : 'Save Audio Lesson'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Audio Lessons ({data.audioLessons.length})
        </h3>
        {data.audioLessons.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">No audio lessons uploaded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {data.audioLessons.map((a) => (
              <div
                key={a.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {a.title}
                      </span>
                      <StatusTag status={a.status} />
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {a.languageCode} · {a.durationSeconds ?? 0}s
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.audioAssetId && (
                      <Button variant="secondary" onClick={() => setPreviewAudio(a)}>
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Listen</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(a.id);
                        setChapterId(a.chapterId ?? '');
                        setTitle(a.title);
                        setDescription(a.description ?? '');
                        setLanguageCode(a.languageCode);
                        setAudioAssetId(a.audioAssetId ?? '');
                        setDurationSeconds(a.durationSeconds ?? 120);
                        setTranscriptText(a.transcriptText);
                        setStatus(a.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(a.id)}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === a.id && (
                  <DeleteConfirmBar
                    itemLabel={a.title}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminAudioLesson(token, a.id);
                        setDeleteId(null);
                        onFeedback('Audio lesson deleted.');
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
