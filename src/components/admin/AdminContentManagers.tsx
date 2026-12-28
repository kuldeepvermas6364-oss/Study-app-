import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  Eye,
  FileUp,
  Headphones,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  analyzeAdminRepeatedQuestions,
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
  extractAdminPyqsFromPaper,
  fetchAdminPyqAnalytics,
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
import {
  enrichRepeatedClusters,
  type BoardFiveYearWindow,
  type BoardPyqAnalyticsSummary,
} from '../../shared/domain/pyqEngine.ts';
import {
  getAudioLessonSaveReadiness,
  getNoteSaveReadiness,
} from '../../shared/domain/publishReadiness.ts';
import {
  detectUploadAssetKind,
  normalizeConfiguredMaxMegabytes,
} from '../../shared/domain/uploadSecurity.ts';
import { expandSelectedFilesWithZip } from '../../shared/domain/zipBatchExpand.ts';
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
import { PdfReaderModal } from '../student/PdfReaderModal.tsx';
import type { CurriculumDataBundle } from './AdminCurriculumManagers.tsx';
import {
  extractTextLayerFromPdfAsset,
  runGeminiOcrOnPdfPages,
} from './AdminPdfLibraryManager.tsx';
import {
  AssetPreviewModal,
  DeleteConfirmBar,
  StatusTag,
  VerificationTag,
} from './AdminSharedUi.tsx';
import {
  BatchUploadQueue,
  createBatchQueueItem,
  type BatchQueueItem,
} from './BatchUploadQueue.tsx';
import { QuickCurriculumSetup } from './QuickCurriculumSetup.tsx';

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
  maxUploadMegabytes?: number;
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
  maxUploadMegabytes,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const activeMaxMb = normalizeConfiguredMaxMegabytes(maxUploadMegabytes);
  const [chapterId, setChapterId] = useState(data.chapters[0]?.id ?? '');
  const [topicId, setTopicId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [contentType, setContentType] = useState<NoteContentType>('text_lesson');
  const [contentMarkdown, setContentMarkdown] = useState('');
  const [documentAssetId, setDocumentAssetId] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedDoc, setFailedDoc] = useState<{ file: File; kind: 'pdf' | 'docx' } | null>(null);
  const [docQueue, setDocQueue] = useState<BatchQueueItem[]>([]);
  const [queueUploading, setQueueUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewNote, setPreviewNote] = useState<StudyNote | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{ id: string; title: string } | null>(null);
  const [showQuickChapter, setShowQuickChapter] = useState(false);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;
  const chapterTopics = data.topics.filter(
    (t) => activeChapter && t.chapterId === activeChapter.id
  );
  const noteReadiness = getNoteSaveReadiness({
    hasChapter: Boolean(activeChapter),
    uploading,
    busy,
    isEditing: Boolean(editingId),
    status,
    hasDocumentOrText: Boolean(documentAssetId || contentMarkdown.trim()),
  });

  const resolveNoteFileKind = (
    file: File,
    fallback: 'pdf' | 'docx' = 'pdf'
  ): { kind: 'pdf' | 'docx' | null; detectedLabel: string } => {
    const detected = detectUploadAssetKind(file.name, file.type);
    if (detected === 'pdf' || detected === 'docx') {
      return { kind: detected, detectedLabel: detected.toUpperCase() };
    }
    if (detected === null) {
      const extMatch = file.name.trim().toLowerCase().match(/\.[a-z0-9]+$/);
      if (extMatch && extMatch[0] !== '.pdf' && extMatch[0] !== '.docx') {
        return { kind: null, detectedLabel: extMatch[0] };
      }
      return { kind: fallback, detectedLabel: fallback.toUpperCase() };
    }
    return { kind: null, detectedLabel: detected.toUpperCase() };
  };

  const handleDocUpload = async (file: File | null, fallbackKind: 'pdf' | 'docx' = 'pdf') => {
    if (!file) return;
    const resolved = resolveNoteFileKind(file, fallbackKind);
    if (!resolved.kind) {
      const msg = `Unsupported file type (${resolved.detectedLabel}). Please select a PDF or DOCX file.`;
      setUploadError(msg);
      onFeedback(msg, true);
      return;
    }
    const kind = resolved.kind;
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
        onFeedback(`Auto-detected DOCX — uploaded "${res.fileName}" and extracted readable text.`);
      } else {
        setContentType('pdf_note');
        onFeedback(`Auto-detected PDF — uploaded "${res.fileName}" cleanly.`);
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

  const handleDocFilesSelected = async (
    fileList: FileList | null,
    fallbackKind: 'pdf' | 'docx' = 'pdf'
  ) => {
    if (!fileList || fileList.length === 0) return;
    const expanded = await expandSelectedFilesWithZip(fileList);
    if (expanded.files.length === 0) {
      onFeedback(
        expanded.warnings[0] || 'No valid PDF or DOCX files found in selection.',
        true
      );
      return;
    }
    const files = expanded.files;
    let pdfCount = 0;
    let docxCount = 0;
    let unsupportedCount = 0;
    const items: BatchQueueItem[] = files.map((file, idx) => {
      const resolved = resolveNoteFileKind(file, fallbackKind);
      if (resolved.kind === 'pdf') pdfCount += 1;
      else if (resolved.kind === 'docx') docxCount += 1;
      else unsupportedCount += 1;

      const safeKind: 'pdf' | 'docx' = resolved.kind ?? fallbackKind;
      const item = createBatchQueueItem(file, safeKind, idx);
      if (resolved.kind) {
        item.meta = `${resolved.detectedLabel} (auto)`;
      } else {
        item.status = 'error';
        item.error = `Unsupported file (${resolved.detectedLabel}). Upload PDF or DOCX files only.`;
        item.meta = resolved.detectedLabel;
      }
      return item;
    });
    setDocQueue((prev) => [...prev, ...items]);
    const parts: string[] = [];
    if (pdfCount > 0) parts.push(`${pdfCount} PDF`);
    if (docxCount > 0) parts.push(`${docxCount} DOCX`);
    if (unsupportedCount > 0) parts.push(`${unsupportedCount} unsupported`);
    const zipNote =
      expanded.zipCount > 0
        ? ` extracted from ${expanded.zipCount} ZIP`
        : '';
    const warnNote = expanded.warnings.length > 0 ? ` · ${expanded.warnings[0]}` : '';
    onFeedback(
      `Added ${items.length} file(s)${zipNote} to queue (${parts.join(', ')} — auto-detected).${warnNote}`,
      unsupportedCount > 0 && pdfCount === 0 && docxCount === 0
    );
  };

  const uploadQueuedNoteItem = async (item: BatchQueueItem): Promise<boolean> => {
    if (!activeChapter || !activeSubject) {
      setDocQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'error', error: 'Select a chapter first.' } : q
        )
      );
      return false;
    }
    const resolved = resolveNoteFileKind(item.file, item.kind === 'docx' ? 'docx' : 'pdf');
    if (!resolved.kind) {
      setDocQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'error',
                error: `Unsupported file (${resolved.detectedLabel}). Upload PDF or DOCX files only.`,
              }
            : q
        )
      );
      return false;
    }
    const kind: 'pdf' | 'docx' = resolved.kind;
    setDocQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              kind,
              meta: `${kind.toUpperCase()} (auto)`,
              status: 'uploading',
              progress: 4,
              error: undefined,
            }
          : q
      )
    );
    try {
      const res = await uploadAdminAsset(token, kind, item.file, {
        onProgress: (pct) => {
          setDocQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: Math.min(92, pct) } : q))
          );
        },
        title: item.title.trim() || undefined,
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId: topicId || undefined,
      });
      await createAdminNote(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId,
        title: item.title.trim() || item.file.name.replace(/\.(pdf|docx)$/i, ''),
        language,
        contentType: kind === 'docx' ? 'docx_note' : 'pdf_note',
        contentMarkdown: kind === 'docx' ? res.extractedText ?? '' : '',
        documentAssetId: res.assetId,
        audioContentId: '',
        status,
      });
      setDocQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'done', progress: 100, kind, meta: `${kind.toUpperCase()} saved` }
            : q
        )
      );
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Note upload failed.';
      setDocQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      return false;
    }
  };

  const handleUploadAllNotesQueue = async () => {
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a subject chapter before uploading batch notes.', true);
      return;
    }
    const pending = docQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) return;
    setQueueUploading(true);
    let successCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < pending.length; i += 2) {
        const batch = pending.slice(i, i + 2);
        const results = await Promise.all(batch.map((item) => uploadQueuedNoteItem(item)));
        for (const ok of results) {
          if (ok) successCount += 1;
          else failCount += 1;
        }
      }
      if (successCount > 0) {
        await onRefresh();
      }
      if (failCount === 0) {
        onFeedback(`Uploaded and saved ${successCount} study note(s) cleanly.`);
      } else {
        onFeedback(`Saved ${successCount} note(s); ${failCount} failed. Use Retry on failed items.`, true);
      }
    } finally {
      setQueueUploading(false);
    }
  };

  const handleRetryNoteQueueItem = async (id: string) => {
    const target = docQueue.find((q) => q.id === id);
    if (!target || queueUploading) return;
    setQueueUploading(true);
    try {
      const ok = await uploadQueuedNoteItem(target);
      if (ok) {
        await onRefresh();
        onFeedback(`Saved note "${target.title || target.file.name}".`);
      } else {
        onFeedback(`Retry failed for "${target.file.name}".`, true);
      }
    } finally {
      setQueueUploading(false);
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
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="note-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chapter *
              </label>
              {activeChapter && (
                <button
                  type="button"
                  onClick={() => setShowQuickChapter((prev) => !prev)}
                  className="text-[11px] font-medium text-blue-700 dark:text-blue-400 underline cursor-pointer"
                >
                  {showQuickChapter ? 'Hide Quick Chapter' : '+ Quick Add Chapter'}
                </button>
              )}
            </div>
            <select
              id="note-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.length === 0 ? (
                <option value="">No chapters created yet — create one below</option>
              ) : (
                data.chapters.map((c) => {
                  const sub = data.subjects.find((s) => s.id === c.subjectId);
                  return (
                    <option key={c.id} value={c.id}>
                      {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                    </option>
                  );
                })
              )}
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

          {(!activeChapter || showQuickChapter) && (
            <div className="sm:col-span-2">
              <QuickCurriculumSetup
                token={token}
                data={data}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
                itemLabel={documentAssetId ? 'PDF/DOCX file' : 'study note'}
                onChapterCreated={(ch) => {
                  setChapterId(ch.id);
                  setShowQuickChapter(false);
                }}
                onClose={activeChapter ? () => setShowQuickChapter(false) : undefined}
              />
            </div>
          )}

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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                Publish Status
              </label>
              <select
                id="note-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PublishStatus)}
                className={INPUT_CLASS}
              >
                {ALLOWED_PUBLISH_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st === 'published' ? 'published (Live for students)' : st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Auto-Detect PDF & DOCX Multi-File Upload */}
          <div className="sm:col-span-2 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="note-auto-upload"
                className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-blue-700 text-white hover:bg-blue-800 text-xs font-semibold cursor-pointer"
              >
                <FileUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {uploading
                    ? `Uploading (${uploadProgress}%)`
                    : `Select PDF or DOCX File(s) · Auto-detect (up to ${activeMaxMb} MB)`}
                </span>
                <input
                  id="note-auto-upload"
                  type="file"
                  multiple
                  disabled={uploading || queueUploading}
                  onChange={(e) => {
                    void handleDocFilesSelected(e.target.files, 'pdf');
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>

              {documentAssetId && (
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  Attached Asset: {documentAssetId}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Extensions (.pdf / .docx) are auto-detected. Select multiple files directly, keep tapping <strong>Add More</strong>, or pick a single <strong>.zip</strong> file containing 15–20+ PDFs/DOCX to queue them all at once.
            </p>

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

            <BatchUploadQueue
              heading="Batch Notes Upload Queue"
              items={docQueue}
              busy={queueUploading}
              primaryActionLabel="Upload & Save Notes"
              onUpdateTitle={(id, nextTitle) =>
                setDocQueue((prev) => prev.map((q) => (q.id === id ? { ...q, title: nextTitle } : q)))
              }
              onRemove={(id) => setDocQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItem={(id) => void handleRetryNoteQueueItem(id)}
              onUploadAll={() => void handleUploadAllNotesQueue()}
              onAddMore={() => document.getElementById('note-auto-upload')?.click()}
              onClearCompleted={() => setDocQueue((prev) => prev.filter((q) => q.status !== 'done'))}
              onClearAll={() => setDocQueue([])}
            />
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

          <div className="sm:col-span-2 space-y-2.5">
            {noteReadiness.blockingReason && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{noteReadiness.blockingReason}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="primary" disabled={!noteReadiness.canSubmit}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{noteReadiness.actionLabel}</span>
              </Button>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {status === 'published'
                  ? 'Status is set to Published — saving publishes this PDF/note to students immediately.'
                  : 'Saving as draft? You can click Publish anytime in Saved Study Notes below.'}
              </span>
            </div>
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
                      variant={n.status === 'published' ? 'secondary' : 'primary'}
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const next = n.status === 'published' ? 'draft' : 'published';
                          await transitionAdminPublishingStatus(token, 'notes', n.id, next);
                          onFeedback(`Note "${n.title}" set to ${next}.`);
                          await onRefresh();
                        } catch (err: unknown) {
                          onFeedback(
                            err instanceof Error ? err.message : 'Unable to update note publish status.',
                            true
                          );
                        } finally {
                          setBusy(false);
                        }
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
  const [examName, setExamName] = useState('');
  const [paperSetCode, setPaperSetCode] = useState('SET-1');
  const [language, setLanguage] = useState('English');
  const [sourcePaperId, setSourcePaperId] = useState('');
  const [questionFormat, setQuestionFormat] = useState<QuestionFormat>('short_answer');
  const [marks, setMarks] = useState(3);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [questionText, setQuestionText] = useState('');
  const [questionImageAssetId, setQuestionImageAssetId] = useState('');
  const [previewImageId, setPreviewImageId] = useState<string | null>(null);
  const [mcqOptions, setMcqOptions] = useState<string[]>(['', '', '', '']);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(0);
  const [answerText, setAnswerText] = useState('');
  const [explanationText, setExplanationText] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('pending_review');
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [duplicateConflictMsg, setDuplicateConflictMsg] = useState<string | null>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);

  const [importText, setImportText] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Admin PYQ filters & analytics
  const [filterSubjectId, setFilterSubjectId] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterVerStatus, setFilterVerStatus] = useState<string>('all');
  const [analytics, setAnalytics] = useState<{
    summary: BoardPyqAnalyticsSummary;
    boardWindows: Array<BoardFiveYearWindow & { boardCode: string; boardName: string }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminPyqAnalytics(token)
      .then((res) => {
        if (active) setAnalytics(res);
      })
      .catch(() => {
        // Keep UI responsive even if analytics refresh fails temporarily
      });
    return () => {
      active = false;
    };
  }, [token, data.pyqs.length, data.papers.length]);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;

  const subjectPapers = activeSubject
    ? data.papers.filter((p) => p.subjectId === activeSubject.id)
    : data.papers;

  const resetForm = () => {
    setEditingId(null);
    setExamName('');
    setLanguage('English');
    setSourcePaperId('');
    setQuestionImageAssetId('');
    setMcqOptions(['', '', '', '']);
    setCorrectOptionIndex(0);
    setQuestionText('');
    setAnswerText('');
    setExplanationText('');
    setVerificationStatus('pending_review');
    setStatus('draft');
    setDuplicateConflictMsg(null);
    setAllowDuplicate(false);
  };

  const handleUploadQuestionImage = async (file: File | null) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await uploadAdminAsset(token, 'image', file);
      setQuestionImageAssetId(res.assetId);
      onFeedback(`Uploaded question diagram/image "${res.fileName}".`);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Diagram upload failed.', true);
    } finally {
      setUploadingImage(false);
    }
  };

  const submitPyqPayload = async (forceAllowDuplicate: boolean) => {
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a chapter first.', true);
      return;
    }
    setBusy(true);
    setDuplicateConflictMsg(null);
    try {
      const cleanedOptions =
        questionFormat === 'mcq'
          ? mcqOptions.map((o) => o.trim()).filter(Boolean)
          : [];
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId: '',
        examYear,
        examName,
        paperSetCode,
        language,
        questionText,
        questionImageAssetId,
        questionFormat,
        options: cleanedOptions,
        correctOptionIndex:
          questionFormat === 'mcq' && cleanedOptions.length >= 2
            ? Math.min(Math.max(0, correctOptionIndex), cleanedOptions.length - 1)
            : null,
        marks,
        answerText,
        explanationText,
        difficulty,
        sourcePaperId,
        sourceType: 'manual',
        verificationStatus,
        status,
        allowDuplicate: forceAllowDuplicate,
      };
      if (editingId) {
        await updateAdminPyq(token, editingId, payload);
        onFeedback('Updated PYQ entry.');
      } else {
        await createAdminPyq(token, payload);
        onFeedback('Created PYQ entry.');
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to save PYQ.';
      if (/duplicate/i.test(msg)) {
        setDuplicateConflictMsg(msg);
      }
      onFeedback(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitPyqPayload(allowDuplicate);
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
        examName,
        language,
        rawText: importText,
      });
      setImportText('');
      const skippedMsg =
        res.skippedDuplicateCount && res.skippedDuplicateCount > 0
          ? ` (${res.skippedDuplicateCount} duplicate matches skipped)`
          : '';
      onFeedback(
        `Imported ${res.importedCount} questions strictly as Pending Review drafts${skippedMsg}.`
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Import failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const filteredPyqs = data.pyqs.filter((q) => {
    if (filterSubjectId && q.subjectId !== filterSubjectId) return false;
    if (filterYear && String(q.examYear) !== filterYear) return false;
    if (filterVerStatus !== 'all' && q.verificationStatus !== filterVerStatus) return false;
    return true;
  });

  const availableYears = Array.from(new Set(data.pyqs.map((q) => q.examYear))).sort(
    (a, b) => b - a
  );

  return (
    <div className="space-y-6">
      {previewImageId && (
        <AssetPreviewModal
          assetId={previewImageId}
          title="Question Diagram Preview"
          kind="image"
          token={token}
          onClose={() => setPreviewImageId(null)}
        />
      )}

      {/* Evidence-Based 5-Year PYQ Analytics Strip */}
      {analytics && (
        <SurfacePanel highContrast={highContrast} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              5-Year Board PYQ Coverage & Verification Summary
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Verified & Published: {analytics.summary.verifiedPublishedPyqs} · Pending Review:{' '}
              {analytics.summary.pendingReviewPyqs} · Papers: {analytics.summary.verifiedPapers}/
              {analytics.summary.verifiedPapers + analytics.summary.pendingReviewPapers}
            </span>
          </div>
          {analytics.boardWindows.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {analytics.boardWindows.map((w) => (
                <div
                  key={w.boardId}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs space-y-1 bg-slate-50/60 dark:bg-slate-950/60"
                >
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {w.boardCode} — {w.boardName}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    {w.latestExamYear ? (
                      <>
                        5-Yr Window:{' '}
                        <span className="font-mono">
                          {w.windowYears[w.windowYears.length - 1]}–{w.latestExamYear}
                        </span>{' '}
                        · Available: {w.availableYears.join(', ') || 'None'}
                      </>
                    ) : (
                      'No verified papers or PYQs added yet.'
                    )}
                  </div>
                  {w.missingYears.length > 0 && (
                    <div className="text-amber-700 dark:text-amber-300">
                      Missing years in window: {w.missingYears.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit PYQ Question' : 'Add Previous Year Question (PYQ)'}
          </h2>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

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
              {data.chapters.length === 0 ? (
                <option value="">No chapters created yet — create one below</option>
              ) : (
                data.chapters.map((c) => {
                  const sub = data.subjects.find((s) => s.id === c.subjectId);
                  return (
                    <option key={c.id} value={c.id}>
                      {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {!activeChapter && (
            <div className="sm:col-span-3">
              <QuickCurriculumSetup
                token={token}
                data={data}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
                itemLabel="PYQ"
                onChapterCreated={(ch) => setChapterId(ch.id)}
              />
            </div>
          )}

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
            <label htmlFor="pyq-exam-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Exam / Series Name
            </label>
            <input
              id="pyq-exam-name"
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="e.g. Board Annual Exam / Compartment"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language
            </label>
            <select
              id="pyq-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Bilingual">Bilingual</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pyq-paper-link" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Official Source Paper (Optional)
            </label>
            <select
              id="pyq-paper-link"
              value={sourcePaperId}
              onChange={(e) => setSourcePaperId(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">None linked</option>
              {subjectPapers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.examYear} — {p.title}
                </option>
              ))}
            </select>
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
              Question Text * (English or Hindi Devanagari supported)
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

          {/* Optional Diagram / Figure Attachment */}
          <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
            <label
              htmlFor="pyq-diagram-upload"
              className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ImageIcon className="w-4 h-4" aria-hidden="true" />
              <span>{uploadingImage ? 'Uploading Image...' : 'Attach Diagram / Image (Optional)'}</span>
              <input
                id="pyq-diagram-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => void handleUploadQuestionImage(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
            {questionImageAssetId && (
              <>
                <Button variant="secondary" onClick={() => setPreviewImageId(questionImageAssetId)}>
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Preview Diagram</span>
                </Button>
                <Button variant="secondary" onClick={() => setQuestionImageAssetId('')}>
                  Remove Diagram
                </Button>
              </>
            )}
          </div>

          {/* MCQ Options Builder */}
          {questionFormat === 'mcq' && (
            <div className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  MCQ Answer Options (Select Correct Option)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {mcqOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="pyq-mcq-correct"
                      checked={correctOptionIndex === idx}
                      onChange={() => setCorrectOptionIndex(idx)}
                      aria-label={`Mark option ${idx + 1} as correct`}
                      className="w-4 h-4 shrink-0"
                    />
                    <input
                      value={opt}
                      onChange={(e) => {
                        const next = [...mcqOptions];
                        next[idx] = e.target.value;
                        setMcqOptions(next);
                      }}
                      placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                      className={INPUT_CLASS}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="pyq-ans" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Verified Answer Key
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
                Step-by-Step Explanation / Marking Scheme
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

          {duplicateConflictMsg && (
            <div
              role="alert"
              className="sm:col-span-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{duplicateConflictMsg}</span>
              </div>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void submitPyqPayload(true)}
              >
                Save Anyway as Distinct Question
              </Button>
            </div>
          )}

          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Allow duplicate bypass if intentionally saving a separate set variant</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {!activeChapter && (
                <span className="text-xs text-amber-800 dark:text-amber-300">
                  Create a Chapter above first to save PYQs.
                </span>
              )}
              <Button type="submit" variant="primary" disabled={busy || !activeChapter}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Saving...' : editingId ? 'Update PYQ' : 'Save PYQ'}</span>
              </Button>
            </div>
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
            placeholder="Paste one question per line (e.g. Q1. State Gauss's Law in electrostatics [3 marks]). Duplicate matches are skipped and new entries remain Pending Review until verified."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
          <Button type="submit" variant="secondary" disabled={busy || !importText.trim() || !activeChapter}>
            Import as Pending Review Drafts
          </Button>
        </form>
      </SurfacePanel>

      {/* List PYQs with Filters */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            PYQ Bank ({filteredPyqs.length} of {data.pyqs.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter PYQs by Subject"
              value={filterSubjectId}
              onChange={(e) => setFilterSubjectId(e.target.value)}
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">All Subjects</option>
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  Class {s.classLevel} · {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter PYQs by Year"
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">All Years</option>
              {availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter PYQs by Verification Status"
              value={filterVerStatus}
              onChange={(e) => setFilterVerStatus(e.target.value)}
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="all">All Verification States</option>
              <option value="verified">Verified</option>
              <option value="pending_review">Pending Review</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>

        {filteredPyqs.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">No PYQs match the selected filters.</p>
        ) : (
          <div className="space-y-2.5">
            {filteredPyqs.map((q) => (
              <div
                key={q.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                        {q.examYear} · {q.marks}m · {q.questionFormat.replace(/_/g, ' ')}
                      </span>
                      {q.language && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {q.language}
                        </span>
                      )}
                      {q.questionImageAssetId && (
                        <button
                          type="button"
                          onClick={() => setPreviewImageId(q.questionImageAssetId || null)}
                          className="text-[11px] font-medium text-blue-700 dark:text-blue-400 underline cursor-pointer"
                        >
                          View Diagram
                        </button>
                      )}
                      <VerificationTag status={q.verificationStatus} />
                      <StatusTag status={q.status} />
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100">{q.questionText}</p>
                    {q.questionFormat === 'mcq' && Array.isArray(q.options) && q.options.length > 0 && (
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 text-xs text-slate-600 dark:text-slate-300">
                        {q.options.map((opt, idx) => (
                          <li
                            key={idx}
                            className={
                              q.correctOptionIndex === idx
                                ? 'font-semibold text-teal-700 dark:text-teal-300'
                                : ''
                            }
                          >
                            {String.fromCharCode(65 + idx)}. {opt}
                          </li>
                        ))}
                      </ul>
                    )}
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
                      aria-label={`Edit PYQ ${q.examYear}`}
                      onClick={() => {
                        setEditingId(q.id);
                        setChapterId(q.chapterId);
                        setExamYear(q.examYear);
                        setExamName(q.examName ?? '');
                        setPaperSetCode(q.paperSetCode);
                        setLanguage(q.language ?? 'English');
                        setSourcePaperId(q.sourcePaperId ?? '');
                        setQuestionFormat(q.questionFormat);
                        setQuestionImageAssetId(q.questionImageAssetId ?? '');
                        const padded = Array.isArray(q.options) ? [...q.options] : [];
                        while (padded.length < 4) padded.push('');
                        setMcqOptions(padded.slice(0, 4));
                        setCorrectOptionIndex(
                          typeof q.correctOptionIndex === 'number' && q.correctOptionIndex >= 0
                            ? q.correctOptionIndex
                            : 0
                        );
                        setMarks(q.marks);
                        setDifficulty(q.difficulty);
                        setQuestionText(q.questionText);
                        setAnswerText(q.answerText);
                        setExplanationText(q.explanationText);
                        setVerificationStatus(q.verificationStatus);
                        setStatus(q.status ?? 'draft');
                        setDuplicateConflictMsg(null);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={`Delete PYQ ${q.examYear}`}
                      onClick={() => setDeleteId(q.id)}
                    >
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
// 9. Question Paper Management (PDF Upload + Preview + Extraction + Verify)
// ---------------------------------------------------------------------------

export function QuestionPaperManager({
  highContrast,
  token,
  data,
  maxUploadMegabytes,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const activeMaxMb = normalizeConfiguredMaxMegabytes(maxUploadMegabytes);
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [examYear, setExamYear] = useState(new Date().getFullYear() - 1);
  const [examName, setExamName] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [totalMarks, setTotalMarks] = useState(70);
  const [pdfAssetId, setPdfAssetId] = useState('');
  const [fileName, setFileName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [paperQueue, setPaperQueue] = useState<BatchQueueItem[]>([]);
  const [queueUploading, setQueueUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [extractingPaperId, setExtractingPaperId] = useState<string | null>(null);
  const [extractStatusLabel, setExtractStatusLabel] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewPaper, setPreviewPaper] = useState<QuestionPaper | null>(null);
  const [publishImmediately, setPublishImmediately] = useState(true);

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

  const handlePaperFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const expanded = await expandSelectedFilesWithZip(fileList);
    if (expanded.files.length === 0) {
      onFeedback(
        expanded.warnings[0] || 'No valid PDF question papers found in selection.',
        true
      );
      return;
    }
    const files = expanded.files;
    let pdfCount = 0;
    let invalidCount = 0;
    const items = files.map((file, idx) => {
      const detected = detectUploadAssetKind(file.name, file.type);
      const item = createBatchQueueItem(file, 'pdf', idx);
      if (detected === 'pdf') {
        pdfCount += 1;
        item.meta = 'PDF (auto)';
      } else {
        invalidCount += 1;
        item.status = 'error';
        item.error = `Unsupported file (${detected ? detected.toUpperCase() : file.name.split('.').pop() || 'unknown'}). Select PDF question papers.`;
      }
      return item;
    });
    setPaperQueue((prev) => [...prev, ...items]);
    const zipNote = expanded.zipCount > 0 ? ` extracted from ${expanded.zipCount} ZIP` : '';
    const warnNote = expanded.warnings.length > 0 ? ` · ${expanded.warnings[0]}` : '';
    onFeedback(
      invalidCount > 0
        ? `Added ${pdfCount} PDF(s)${zipNote}; ${invalidCount} non-PDF file(s) flagged.${warnNote}`
        : `Added ${items.length} question paper PDF(s)${zipNote} to batch upload queue.${warnNote}`,
      invalidCount > 0 && pdfCount === 0
    );
  };

  const uploadQueuedPaperItem = async (item: BatchQueueItem): Promise<boolean> => {
    if (!activeSubject) {
      setPaperQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'error', error: 'Select a subject first.' } : q
        )
      );
      return false;
    }
    setPaperQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 4, error: undefined } : q))
    );
    try {
      const res = await uploadAdminAsset(token, 'pdf', item.file, {
        onProgress: (pct) => {
          setPaperQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: Math.min(92, pct) } : q))
          );
        },
        title: item.title.trim() || undefined,
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        studyCategory: 'pyq',
        status: publishImmediately ? 'published' : 'draft',
      });
      await createAdminQuestionPaper(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        examYear,
        examName,
        title: item.title.trim() || item.file.name.replace(/\.pdf$/i, ''),
        language,
        totalMarks,
        pdfAssetId: res.assetId,
        fileName: res.fileName,
        verificationStatus: publishImmediately ? 'verified' : 'pending_review',
        status: publishImmediately ? 'published' : 'draft',
      });
      setPaperQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'done', progress: 100, meta: String(examYear) } : q
        )
      );
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Question paper upload failed.';
      setPaperQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      return false;
    }
  };

  const handleUploadAllPapersQueue = async () => {
    if (!activeSubject) {
      onFeedback('Select a subject before uploading batch question papers.', true);
      return;
    }
    const pending = paperQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) return;
    setQueueUploading(true);
    let successCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < pending.length; i += 2) {
        const batch = pending.slice(i, i + 2);
        const results = await Promise.all(batch.map((item) => uploadQueuedPaperItem(item)));
        for (const ok of results) {
          if (ok) successCount += 1;
          else failCount += 1;
        }
      }
      if (successCount > 0) {
        await onRefresh();
      }
      if (failCount === 0) {
        onFeedback(`Uploaded and saved ${successCount} question paper(s) cleanly.`);
      } else {
        onFeedback(
          `Saved ${successCount} paper(s); ${failCount} failed. Use Retry on failed items.`,
          true
        );
      }
    } finally {
      setQueueUploading(false);
    }
  };

  const handleRetryPaperQueueItem = async (id: string) => {
    const target = paperQueue.find((q) => q.id === id);
    if (!target || queueUploading) return;
    setQueueUploading(true);
    try {
      const ok = await uploadQueuedPaperItem(target);
      if (ok) {
        await onRefresh();
        onFeedback(`Saved question paper "${target.title || target.file.name}".`);
      } else {
        onFeedback(`Retry failed for "${target.file.name}".`, true);
      }
    } finally {
      setQueueUploading(false);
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
        examName,
        title,
        language,
        totalMarks,
        pdfAssetId,
        fileName,
        verificationStatus: publishImmediately ? 'verified' : 'pending_review',
        status: publishImmediately ? 'published' : 'draft',
      });
      setExamName('');
      setTitle('');
      setPdfAssetId('');
      setFileName('');
      onFeedback(
        publishImmediately
          ? 'Question paper Published & Verified — now LIVE in student PYQ Bank!'
          : 'Question paper saved as Pending Review draft.'
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save question paper.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleExtractPyqsFromPaper = async (paper: QuestionPaper) => {
    setExtractingPaperId(paper.id);
    setExtractStatusLabel('Inspecting question paper PDF text layer...');
    try {
      const textLayer = await extractTextLayerFromPdfAsset({
        token,
        assetId: paper.pdfAssetId,
        maxPages: 12,
        onPageProgress: (cur, tot) =>
          setExtractStatusLabel(`Reading PDF text layer (page ${cur} of ${tot})...`),
      });

      let rawText = textLayer.text;
      if (!textLayer.hasReadableText) {
        setExtractStatusLabel('Scanned PDF detected — running Gemini Vision OCR on pages...');
        const ocrResult = await runGeminiOcrOnPdfPages({
          token,
          assetId: paper.pdfAssetId,
          startPage: 1,
          endPage: Math.min(6, textLayer.pageCount),
          languageHint: paper.language || 'English',
          onPageProgress: (cur, tot) =>
            setExtractStatusLabel(`Gemini OCR extracting page ${cur} of ${tot}...`),
        });
        rawText = ocrResult.markdown;
      }

      if (!rawText.trim()) {
        onFeedback('No readable text could be extracted from this PDF paper.', true);
        return;
      }

      setExtractStatusLabel('Extracting structured PYQ drafts for Admin review...');
      const extracted = await extractAdminPyqsFromPaper(token, {
        paperId: paper.id,
        rawText,
      });

      onFeedback(
        `Extracted ${extracted.extractedCount} PYQ drafts into Pending Review (${extracted.skippedDuplicateCount} duplicates skipped). Original PDF preserved untouched.`
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to extract PYQs from question paper.',
        true
      );
    } finally {
      setExtractingPaperId(null);
      setExtractStatusLabel('');
    }
  };

  return (
    <div className="space-y-6">
      {previewPaper && (
        <PdfReaderModal
          assetId={previewPaper.pdfAssetId}
          title={`${previewPaper.examYear} — ${previewPaper.title}`}
          allowDownload={true}
          token={token}
          ttsEnabled={false}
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
              {data.subjects.length === 0 ? (
                <option value="">No subjects created yet — create one below</option>
              ) : (
                data.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    Class {s.classLevel} · {s.code} — {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {!activeSubject && (
            <div className="sm:col-span-3">
              <QuickCurriculumSetup
                mode="subject_only"
                token={token}
                data={data}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
                itemLabel="question paper"
                onSubjectCreated={(sub) => setSubjectId(sub.id)}
              />
            </div>
          )}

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
            <label htmlFor="qp-exam-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Exam Name / Set
            </label>
            <input
              id="qp-exam-name"
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="e.g. Annual Board Exam Set-1"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="qp-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language
            </label>
            <select
              id="qp-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Bilingual">Bilingual</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="qp-total-marks" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Total Marks
            </label>
            <input
              id="qp-total-marks"
              type="number"
              min={10}
              max={200}
              value={totalMarks}
              onChange={(e) => setTotalMarks(Number(e.target.value))}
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
                  <span>
                    {uploading
                      ? `Uploading PDF (${uploadProgress}%)`
                      : `Select Question Paper PDF(s) (up to ${activeMaxMb} MB)`}
                  </span>
                  <input
                    id="qp-pdf-file"
                    type="file"
                    multiple
                    disabled={uploading || queueUploading}
                    onChange={(e) => {
                      void handlePaperFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
                {fileName && (
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    Uploaded: {fileName}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Select multiple PDFs directly, tap <strong>Add More</strong>, or pick a <strong>.zip</strong> archive containing 15–20+ PDFs (useful if Android picker shows 1/1).
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {(!activeSubject || !pdfAssetId) && (
                  <span className="text-xs text-amber-800 dark:text-amber-300">
                    {!activeSubject
                      ? 'Create a Subject above first.'
                      : 'Upload a PDF file first to save.'}
                  </span>
                )}
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishImmediately}
                    onChange={(e) => setPublishImmediately(e.target.checked)}
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Publish &amp; Verify Immediately (Seedha PYQ mein dikhao)</span>
                </label>
                <Button type="submit" variant="primary" disabled={busy || uploading || !pdfAssetId || !activeSubject}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Saving...' : publishImmediately ? 'Upload & Publish Paper' : 'Save Draft Paper'}</span>
                </Button>
              </div>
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

            <BatchUploadQueue
              heading="Batch Question Paper Upload Queue"
              items={paperQueue}
              busy={queueUploading}
              primaryActionLabel="Upload & Save Papers"
              onUpdateTitle={(id, nextTitle) =>
                setPaperQueue((prev) => prev.map((q) => (q.id === id ? { ...q, title: nextTitle } : q)))
              }
              onRemove={(id) => setPaperQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItem={(id) => void handleRetryPaperQueueItem(id)}
              onUploadAll={() => void handleUploadAllPapersQueue()}
              onAddMore={() => document.getElementById('qp-pdf-file')?.click()}
              onClearCompleted={() => setPaperQueue((prev) => prev.filter((q) => q.status !== 'done'))}
              onClearAll={() => setPaperQueue([])}
            />
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Uploaded Question Papers ({data.papers.length})
          </h3>
          {extractStatusLabel && (
            <span role="status" className="text-xs font-medium text-blue-700 dark:text-blue-400">
              {extractStatusLabel}
            </span>
          )}
        </div>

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
                      Year: {p.examYear} · Language: {p.language}
                      {p.totalMarks ? ` · ${p.totalMarks} Marks` : ''}
                      {typeof p.extractedDraftCount === 'number' && p.extractedDraftCount > 0
                        ? ` · ${p.extractedDraftCount} Extracted PYQ Drafts`
                        : ''}
                      {' · '}File: {p.fileName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => setPreviewPaper(p)}>
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>Preview PDF</span>
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={extractingPaperId !== null}
                      onClick={() => void handleExtractPyqsFromPaper(p)}
                    >
                      <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                      <span>
                        {extractingPaperId === p.id ? 'Extracting...' : 'Extract PYQ Drafts'}
                      </span>
                    </Button>
                    {p.verificationStatus !== 'verified' && (
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await updateAdminQuestionPaper(token, p.id, {
                              ...p,
                              verificationStatus: 'verified',
                              status: 'published',
                            });
                            onFeedback('Question paper Verified & Published — now LIVE in PYQ Bank!');
                            await onRefresh();
                          } catch (err: unknown) {
                            onFeedback(
                              err instanceof Error ? err.message : 'Unable to publish question paper.',
                              true
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>Verify &amp; Publish</span>
                      </Button>
                    )}
                    <Button
                      variant={p.verificationStatus === 'verified' && p.status !== 'published' ? 'primary' : 'secondary'}
                      disabled={busy || p.verificationStatus !== 'verified'}
                      title={
                        p.verificationStatus !== 'verified'
                          ? 'Click Verify first before publishing'
                          : undefined
                      }
                      onClick={async () => {
                        setBusy(true);
                        try {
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
                        } catch (err: unknown) {
                          onFeedback(
                            err instanceof Error ? err.message : 'Unable to update paper status.',
                            true
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {p.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={`Delete question paper ${p.title}`}
                      onClick={() => setDeleteId(p.id)}
                    >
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

interface AiClusterCandidate {
  category: PyqRepetitionCategory;
  canonicalConceptTitle: string;
  linkedPyqIds: string[];
  rationale: string;
}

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
  const [analyzing, setAnalyzing] = useState(false);
  const [aiCandidates, setAiCandidates] = useState<AiClusterCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeSubjectId = subjectId || data.subjects[0]?.id || '';
  const verifiedSubjectPyqs = data.pyqs.filter(
    (q) => q.subjectId === activeSubjectId && q.verificationStatus === 'verified'
  );

  const enrichedAll = enrichRepeatedClusters({
    clusters: data.clusters,
    pyqs: data.pyqs,
    papers: data.papers,
  });
  const enrichedById = new Map(
    [
      ...enrichedAll.exactRepeat,
      ...enrichedAll.similarWording,
      ...enrichedAll.repeatedConcept,
    ].map((c) => [c.id, c])
  );

  const togglePyq = (id: string) => {
    setSelectedPyqIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAnalyzeWithAi = async () => {
    if (!activeSubjectId) return;
    setAnalyzing(true);
    try {
      const res = await analyzeAdminRepeatedQuestions(token, activeSubjectId);
      setAiCandidates(res.suggestions);
      if (res.suggestions.length === 0) {
        onFeedback('AI found no new repeated clusters among verified PYQs in this subject.');
      } else {
        onFeedback(
          `Found ${res.suggestions.length} candidate cluster suggestions for human review (never auto-published).`
        );
      }
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to analyze repeated questions.', true);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveCandidate = async (
    cand: AiClusterCandidate,
    idx: number,
    publishNow: boolean
  ) => {
    setBusy(true);
    try {
      await createAdminRepeatedCluster(token, {
        subjectId: activeSubjectId,
        chapterId: '',
        category: cand.category,
        canonicalConceptTitle: cand.canonicalConceptTitle,
        linkedPyqIds: cand.linkedPyqIds,
        verificationStatus: publishNow ? 'verified' : 'pending_review',
        reviewerNotes: cand.rationale,
        status: publishNow ? 'published' : 'draft',
        aiSuggested: true,
      });
      setAiCandidates((prev) => prev.filter((_, i) => i !== idx));
      onFeedback(
        publishNow
          ? 'Approved and published verified repeated-question cluster.'
          : 'Saved candidate cluster as Pending Review draft.'
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save suggested cluster.', true);
    } finally {
      setBusy(false);
    }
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Repeated Question Clusters (Verified PYQs Only)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Exact repeats, similar-wording variants, and repeated concepts remain strictly separated. Repeat counts and per-year marks derive automatically from linked verified PYQs.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={analyzing || verifiedSubjectPyqs.length < 2}
            onClick={() => void handleAnalyzeWithAi()}
          >
            <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>{analyzing ? 'Analyzing Verified PYQs...' : 'Suggest Clusters via AI Review'}</span>
          </Button>
        </div>

        {/* AI Suggestion Review Queue */}
        {aiCandidates.length > 0 && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              AI-Suggested Candidate Clusters (Requires Human Review)
            </h3>
            <div className="space-y-2.5">
              {aiCandidates.map((cand, idx) => (
                <div
                  key={`${cand.canonicalConceptTitle}-${idx}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {cand.category.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {cand.linkedPyqIds.length} verified PYQs linked
                    </span>
                  </div>
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {cand.canonicalConceptTitle}
                  </p>
                  {cand.rationale && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{cand.rationale}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() => void handleSaveCandidate(cand, idx, true)}
                    >
                      Approve & Publish
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleSaveCandidate(cand, idx, false)}
                    >
                      Save Pending Review
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        setAiCandidates((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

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
                setAiCandidates([]);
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
            {data.clusters.map((c) => {
              const enriched = enrichedById.get(c.id);
              return (
                <div
                  key={c.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-0">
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
                        Verified Appearances: {enriched?.appearanceCount ?? c.appearanceCount} · Years:{' '}
                        {(enriched?.examYears ?? c.examYears).join(', ')}
                      </p>
                      {enriched && enriched.marksByYear.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {enriched.marksByYear.map((m) => (
                            <span
                              key={m.pyqId}
                              className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                            >
                              {m.year}: {m.marks}m ({m.paperTitle || m.paperSetCode})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <Button
                      variant="secondary"
                      aria-label={`Delete cluster ${c.canonicalConceptTitle}`}
                      onClick={() => setDeleteId(c.id)}
                    >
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
              );
            })}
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
  maxUploadMegabytes,
  onRefresh,
  onFeedback,
}: ContentManagerProps) {
  const activeMaxMb = normalizeConfiguredMaxMegabytes(maxUploadMegabytes);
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
  const [audioQueue, setAudioQueue] = useState<BatchQueueItem[]>([]);
  const [queueUploading, setQueueUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewAudio, setPreviewAudio] = useState<AudioContentItem | null>(null);
  const [showQuickChapter, setShowQuickChapter] = useState(false);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;
  const activeSubject = activeChapter
    ? data.subjects.find((s) => s.id === activeChapter.subjectId) ?? null
    : null;
  const audioReadiness = getAudioLessonSaveReadiness({
    hasChapter: Boolean(activeChapter),
    uploading,
    busy,
    isEditing: Boolean(editingId),
    status,
  });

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

  const handleAudioFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const expanded = await expandSelectedFilesWithZip(fileList);
    if (expanded.files.length === 0) {
      onFeedback(
        expanded.warnings[0] || 'No valid audio files found in selection.',
        true
      );
      return;
    }
    const files = expanded.files;
    let audioCount = 0;
    let invalidCount = 0;
    const items = files.map((file, idx) => {
      const detected = detectUploadAssetKind(file.name, file.type);
      const item = createBatchQueueItem(file, 'audio', idx);
      if (detected === 'audio') {
        audioCount += 1;
        item.meta = 'Audio (auto)';
      } else {
        invalidCount += 1;
        item.status = 'error';
        item.error = `Unsupported file (${detected ? detected.toUpperCase() : file.name.split('.').pop() || 'unknown'}). Select audio files (MP3/WAV/OGG/M4A/WEBM).`;
      }
      return item;
    });
    setAudioQueue((prev) => [...prev, ...items]);
    const zipNote = expanded.zipCount > 0 ? ` extracted from ${expanded.zipCount} ZIP` : '';
    const warnNote = expanded.warnings.length > 0 ? ` · ${expanded.warnings[0]}` : '';
    onFeedback(
      invalidCount > 0
        ? `Added ${audioCount} audio file(s)${zipNote}; ${invalidCount} non-audio file(s) flagged.${warnNote}`
        : `Added ${items.length} audio file(s)${zipNote} to batch upload queue.${warnNote}`,
      invalidCount > 0 && audioCount === 0
    );
  };

  const uploadQueuedAudioItem = async (item: BatchQueueItem): Promise<boolean> => {
    if (!activeChapter || !activeSubject) {
      setAudioQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'error', error: 'Select a chapter first.' } : q
        )
      );
      return false;
    }
    setAudioQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 4, error: undefined } : q))
    );
    try {
      const res = await uploadAdminAsset(token, 'audio', item.file, {
        onProgress: (pct) => {
          setAudioQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: Math.min(92, pct) } : q))
          );
        },
        title: item.title.trim() || undefined,
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
      });
      await createAdminAudioLesson(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterId: activeChapter.id,
        topicId: '',
        title: item.title.trim() || item.file.name.replace(/\.[^.]+$/, ''),
        description,
        languageCode,
        audioAssetId: res.assetId,
        durationSeconds,
        transcriptText: '',
        status,
      });
      setAudioQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'done', progress: 100, meta: languageCode } : q
        )
      );
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Audio upload failed.';
      setAudioQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      return false;
    }
  };

  const handleUploadAllAudioQueue = async () => {
    if (!activeChapter || !activeSubject) {
      onFeedback('Select a chapter before uploading batch audio lessons.', true);
      return;
    }
    const pending = audioQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) return;
    setQueueUploading(true);
    let successCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < pending.length; i += 2) {
        const batch = pending.slice(i, i + 2);
        const results = await Promise.all(batch.map((item) => uploadQueuedAudioItem(item)));
        for (const ok of results) {
          if (ok) successCount += 1;
          else failCount += 1;
        }
      }
      if (successCount > 0) {
        await onRefresh();
      }
      if (failCount === 0) {
        onFeedback(`Uploaded and saved ${successCount} audio lesson(s) cleanly.`);
      } else {
        onFeedback(
          `Saved ${successCount} audio lesson(s); ${failCount} failed. Use Retry on failed items.`,
          true
        );
      }
    } finally {
      setQueueUploading(false);
    }
  };

  const handleRetryAudioQueueItem = async (id: string) => {
    const target = audioQueue.find((q) => q.id === id);
    if (!target || queueUploading) return;
    setQueueUploading(true);
    try {
      const ok = await uploadQueuedAudioItem(target);
      if (ok) {
        await onRefresh();
        onFeedback(`Saved audio lesson "${target.title || target.file.name}".`);
      } else {
        onFeedback(`Retry failed for "${target.file.name}".`, true);
      }
    } finally {
      setQueueUploading(false);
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
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="aud-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chapter *
              </label>
              {activeChapter && (
                <button
                  type="button"
                  onClick={() => setShowQuickChapter((prev) => !prev)}
                  className="text-[11px] font-medium text-blue-700 dark:text-blue-400 underline cursor-pointer"
                >
                  {showQuickChapter ? 'Hide Quick Chapter' : '+ Quick Add Chapter'}
                </button>
              )}
            </div>
            <select
              id="aud-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.length === 0 ? (
                <option value="">No chapters created yet — create one below</option>
              ) : (
                data.chapters.map((c) => {
                  const sub = data.subjects.find((s) => s.id === c.subjectId);
                  return (
                    <option key={c.id} value={c.id}>
                      {sub ? `Class ${sub.classLevel} ${sub.code} · ` : ''}Ch {c.chapterNumber}: {c.title}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {(!activeChapter || showQuickChapter) && (
            <div className="sm:col-span-3">
              <QuickCurriculumSetup
                token={token}
                data={data}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
                itemLabel="audio lesson"
                onChapterCreated={(ch) => {
                  setChapterId(ch.id);
                  setShowQuickChapter(false);
                }}
                onClose={activeChapter ? () => setShowQuickChapter(false) : undefined}
              />
            </div>
          )}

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
                <span>
                  {uploading
                    ? `Uploading Audio (${uploadProgress}%)`
                    : `Upload Audio File(s) (MP3/WAV/OGG/M4A · up to ${activeMaxMb} MB)`}
                </span>
                <input
                  id="aud-file-input"
                  type="file"
                  multiple
                  disabled={uploading || queueUploading}
                  onChange={(e) => {
                    void handleAudioFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
              {audioAssetId && (
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  Audio attached: {audioAssetId}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Select multiple audio files directly, tap <strong>Add More</strong>, or pick a <strong>.zip</strong> archive containing multiple audio lessons.
            </p>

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

            <BatchUploadQueue
              heading="Batch Audio Lesson Upload Queue"
              items={audioQueue}
              busy={queueUploading}
              primaryActionLabel="Upload & Save Audio Lessons"
              onUpdateTitle={(id, nextTitle) =>
                setAudioQueue((prev) => prev.map((q) => (q.id === id ? { ...q, title: nextTitle } : q)))
              }
              onRemove={(id) => setAudioQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItem={(id) => void handleRetryAudioQueueItem(id)}
              onUploadAll={() => void handleUploadAllAudioQueue()}
              onAddMore={() => document.getElementById('aud-file-input')?.click()}
              onClearCompleted={() => setAudioQueue((prev) => prev.filter((q) => q.status !== 'done'))}
              onClearAll={() => setAudioQueue([])}
            />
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

          <div className="sm:col-span-3 space-y-2.5">
            {audioReadiness.blockingReason && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{audioReadiness.blockingReason}</span>
              </div>
            )}
            <Button type="submit" variant="primary" disabled={!audioReadiness.canSubmit}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{audioReadiness.actionLabel}</span>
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
                      variant={a.status === 'published' ? 'secondary' : 'primary'}
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const next = a.status === 'published' ? 'draft' : 'published';
                          await transitionAdminPublishingStatus(token, 'audio_content', a.id, next);
                          onFeedback(`Audio lesson "${a.title}" set to ${next}.`);
                          await onRefresh();
                        } catch (err: unknown) {
                          onFeedback(
                            err instanceof Error ? err.message : 'Unable to update audio status.',
                            true
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {a.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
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
