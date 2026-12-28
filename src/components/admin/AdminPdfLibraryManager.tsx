import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  ExternalLink,
  Eye,
  FileUp,
  FolderSearch,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  ScanText,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  createAdminPdfDocument,
  deleteAdminPdfDocument,
  readFileAsBase64,
  runAdminOcr,
  syncPublishedLinkedAssets,
  transitionAdminPublishingStatus,
  updateAdminPdfDocument,
  uploadAdminAsset,
} from '../../services/apiClient.ts';
import {
  openGoogleDrivePicker,
  type GooglePickerPickedFile,
} from '../../services/googlePickerService.ts';
import {
  ALLOWED_PUBLISH_STATUSES,
  ALLOWED_VERIFICATION_STATUSES,
} from '../../shared/domain/adminValidation.ts';
import { getPdfDocumentSaveReadiness } from '../../shared/domain/publishReadiness.ts';
import { combineOcrPagesToMarkdown } from '../../shared/domain/studyMaterials.ts';
import {
  detectUploadAssetKind,
  normalizeConfiguredMaxMegabytes,
} from '../../shared/domain/uploadSecurity.ts';
import { expandSelectedFilesWithZip } from '../../shared/domain/zipBatchExpand.ts';
import type {
  ClassLevel,
  OcrPageExtraction,
  OcrProcessingStatus,
  PdfDocument,
  PublishStatus,
  VerificationStatus,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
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

const INPUT_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100';

async function loadPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  return pdfjsLib;
}

export async function readLocalPdfPageCount(file: File): Promise<number> {
  const pdfjsLib = await loadPdfJs();
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  const doc = await loadingTask.promise;
  try {
    return doc.numPages;
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export async function extractTextLayerFromPdfAsset(params: {
  token: string;
  assetId: string;
  maxPages?: number;
  onPageProgress?: (current: number, total: number) => void;
}): Promise<{
  pageCount: number;
  text: string;
  hasReadableText: boolean;
}> {
  const pdfjsLib = await loadPdfJs();
  const res = await fetch(`/api/files/${encodeURIComponent(params.assetId)}`, {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch PDF asset (${res.status}) for text extraction.`);
  }
  const buf = await res.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  const doc = await loadingTask.promise;
  try {
    const limit = Math.min(doc.numPages, Math.max(1, params.maxPages ?? 15));
    const pageTexts: string[] = [];
    for (let p = 1; p <= limit; p += 1) {
      params.onPageProgress?.(p, limit);
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const lines = (textContent.items as Array<{ str?: string }>)
        .map((item) => item.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (lines) {
        pageTexts.push(`--- Page ${p} ---\n${lines}`);
      }
    }
    const combined = pageTexts.join('\n\n').trim();
    return {
      pageCount: doc.numPages,
      text: combined,
      hasReadableText: combined.replace(/--- Page \d+ ---/g, '').trim().length >= 80,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export async function runGeminiOcrOnPdfPages(params: {
  token: string;
  assetId: string;
  startPage: number;
  endPage: number;
  languageHint: string;
  onPageProgress?: (current: number, total: number) => void;
}): Promise<{
  pageCount: number;
  pages: OcrPageExtraction[];
  markdown: string;
  ocrStatus: OcrProcessingStatus;
}> {
  const pdfjsLib = await loadPdfJs();
  const res = await fetch(`/api/files/${encodeURIComponent(params.assetId)}`, {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch PDF asset (${res.status}) for OCR rendering.`);
  }
  const buf = await res.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  const doc = await loadingTask.promise;

  try {
    const start = Math.max(1, Math.min(doc.numPages, Math.floor(params.startPage) || 1));
    const end = Math.max(start, Math.min(doc.numPages, Math.floor(params.endPage) || start));
    const totalToProcess = end - start + 1;
    const pages: OcrPageExtraction[] = [];

    for (let p = start; p <= end; p += 1) {
      params.onPageProgress?.(p - start + 1, totalToProcess);
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1.75 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas 2D context is unavailable for PDF OCR.');
      }
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      const imageBase64 = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;

      const ocrRes = await runAdminOcr(params.token, {
        imageBase64,
        mimeType: 'image/png',
        pageNumber: p,
        languageHint: params.languageHint,
      });

      pages.push({
        pageNumber: p,
        text: ocrRes.extractedMarkdown,
        language: ocrRes.detectedLanguage,
        readable: ocrRes.readable,
        note: ocrRes.unreadableReason,
      });
    }

    const readableCount = pages.filter((p) => p.readable).length;
    const ocrStatus: OcrProcessingStatus =
      readableCount === pages.length
        ? 'completed'
        : readableCount > 0
          ? 'partial'
          : 'failed';

    return {
      pageCount: doc.numPages,
      pages,
      markdown: combineOcrPagesToMarkdown(pages),
      ocrStatus,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export async function runGeminiOcrOnImageFile(params: {
  token: string;
  file: File;
  languageHint: string;
}): Promise<{ markdown: string; readable: boolean; unreadableReason?: string }> {
  const imageBase64 = await readFileAsBase64(params.file);
  const res = await runAdminOcr(params.token, {
    imageBase64,
    mimeType: params.file.type || 'image/png',
    languageHint: params.languageHint,
  });
  return {
    markdown: res.readable
      ? res.extractedMarkdown
      : `[Unreadable image page: ${res.unreadableReason || 'OCR could not extract clear text.'}]`,
    readable: res.readable,
    unreadableReason: res.unreadableReason,
  };
}

export function PdfDocumentsManager({
  highContrast,
  token,
  data,
  maxUploadMegabytes,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  data: ContentDataBundle;
  maxUploadMegabytes?: number;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const activeMaxMb = normalizeConfiguredMaxMegabytes(maxUploadMegabytes);
  const [boardId, setBoardId] = useState(data.boards[0]?.id ?? '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(12);
  const [streamId, setStreamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [topicId, setTopicId] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [pdfAssetId, setPdfAssetId] = useState('');
  const [fileName, setFileName] = useState('');
  const [pageCount, setPageCount] = useState(1);
  const [extractedText, setExtractedText] = useState('');
  const [ocrPages, setOcrPages] = useState<OcrPageExtraction[]>([]);
  const [ocrStatus, setOcrStatus] = useState<OcrProcessingStatus>('none');
  const [allowDownload, setAllowDownload] = useState(true);
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('verified');
  const [status, setStatus] = useState<PublishStatus>('published');

  const [ocrStartPage, setOcrStartPage] = useState(1);
  const [ocrEndPage, setOcrEndPage] = useState(3);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrProgressLabel, setOcrProgressLabel] = useState('');
  const [ocrError, setOcrError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [pdfQueue, setPdfQueue] = useState<BatchQueueItem[]>([]);
  const [queueUploading, setQueueUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PdfDocument | null>(null);
  const [pickingDrive, setPickingDrive] = useState(false);
  const [pickedDriveFile, setPickedDriveFile] = useState<GooglePickerPickedFile | null>(null);

  const activeBoardId = boardId || data.boards[0]?.id || '';
  const filteredStreams = data.streams.filter(
    (s) =>
      (!activeBoardId || s.boardId === activeBoardId) &&
      Number(s.classLevel) === Number(classLevel)
  );
  const activeStreamId =
    filteredStreams.find((s) => s.id === streamId)?.id ?? filteredStreams[0]?.id ?? '';

  const filteredSubjects = data.subjects.filter(
    (s) =>
      (!activeBoardId || s.boardId === activeBoardId) &&
      Number(s.classLevel) === Number(classLevel) &&
      (!activeStreamId || s.streamId === activeStreamId)
  );
  const activeSubjectId =
    filteredSubjects.find((s) => s.id === subjectId)?.id ?? filteredSubjects[0]?.id ?? '';

  const filteredChapters = data.chapters.filter((c) => c.subjectId === activeSubjectId);
  const activeChapterId =
    filteredChapters.find((c) => c.id === chapterId)?.id ?? filteredChapters[0]?.id ?? '';

  const filteredTopics = data.topics.filter((t) => t.chapterId === activeChapterId);
  const pdfReadiness = getPdfDocumentSaveReadiness({
    hasSubject: Boolean(activeSubjectId),
    hasChapter: Boolean(activeChapterId),
    hasPdfAsset: Boolean(pdfAssetId),
    uploading,
    ocrRunning,
    busy,
    isEditing: Boolean(editingId),
    status,
    verificationStatus,
  });

  const handleUploadPdf = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(5);
    setUploadError(null);
    setFailedFile(null);
    try {
      const [detectedPages, res] = await Promise.all([
        readLocalPdfPageCount(file).catch(() => 1),
        uploadAdminAsset(token, 'pdf', file, {
          onProgress: (pct) => setUploadProgress(pct),
        }),
      ]);
      setPdfAssetId(res.assetId);
      setFileName(res.fileName);
      setPageCount(Math.max(1, detectedPages));
      setOcrStartPage(1);
      setOcrEndPage(Math.min(5, Math.max(1, detectedPages)));
      if (!title.trim()) setTitle(file.name.replace(/\.pdf$/i, ''));
      onFeedback(`Uploaded PDF "${res.fileName}" (${detectedPages} page(s)).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'PDF upload failed.';
      setUploadError(msg);
      setFailedFile(file);
      onFeedback(msg, true);
    } finally {
      setUploading(false);
    }
  };

  const handlePdfFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const expanded = await expandSelectedFilesWithZip(fileList);
    if (expanded.files.length === 0) {
      onFeedback(
        expanded.warnings[0] || 'No valid PDF files found in selection.',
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
        item.error =
          detected === 'docx'
            ? 'DOCX detected — upload DOCX files in the Notes tab instead.'
            : `Unsupported file (${detected ? detected.toUpperCase() : file.name.split('.').pop() || 'unknown'}). Upload PDF files here.`;
      }
      return item;
    });
    setPdfQueue((prev) => [...prev, ...items]);
    const zipNote = expanded.zipCount > 0 ? ` extracted from ${expanded.zipCount} ZIP` : '';
    const warnNote = expanded.warnings.length > 0 ? ` · ${expanded.warnings[0]}` : '';
    onFeedback(
      invalidCount > 0
        ? `Added ${pdfCount} PDF(s)${zipNote}; ${invalidCount} non-PDF file(s) flagged.${warnNote}`
        : `Added ${items.length} PDF file(s)${zipNote} to batch upload queue.${warnNote}`,
      invalidCount > 0 && pdfCount === 0
    );
  };

  const uploadQueuedPdfItem = async (item: BatchQueueItem): Promise<boolean> => {
    if (!activeBoardId || !activeStreamId || !activeSubjectId || !activeChapterId) {
      setPdfQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'error', error: 'Select Board, Class, Stream, Subject & Chapter first.' }
            : q
        )
      );
      return false;
    }
    setPdfQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 4, error: undefined } : q))
    );
    try {
      const [detectedPages, res] = await Promise.all([
        readLocalPdfPageCount(item.file).catch(() => 1),
        uploadAdminAsset(token, 'pdf', item.file, {
          onProgress: (pct) => {
            setPdfQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, progress: Math.min(92, pct) } : q))
            );
          },
          title: item.title.trim() || undefined,
          boardId: activeBoardId,
          classLevel,
          streamId: activeStreamId,
          subjectId: activeSubjectId,
          chapterId: activeChapterId,
          topicId: topicId || undefined,
          status: status === 'published' ? 'published' : 'draft',
        }),
      ]);
      const finalPages = Math.max(1, detectedPages);
      await createAdminPdfDocument(token, {
        boardId: activeBoardId,
        classLevel,
        streamId: activeStreamId,
        subjectId: activeSubjectId,
        chapterId: activeChapterId,
        topicId,
        title: item.title.trim() || item.file.name.replace(/\.pdf$/i, ''),
        language,
        pdfAssetId: res.assetId,
        fileName: res.fileName,
        pageCount: finalPages,
        extractedText: '',
        ocrPages: [],
        ocrStatus: 'none',
        allowDownload,
        verificationStatus,
        status,
      });
      setPdfQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'done', progress: 100, meta: `${finalPages} pages` }
            : q
        )
      );
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'PDF upload failed.';
      setPdfQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      return false;
    }
  };

  const handleUploadAllPdfQueue = async () => {
    if (!activeBoardId || !activeStreamId || !activeSubjectId || !activeChapterId) {
      onFeedback('Select Board, Class, Stream, Subject, and Chapter before uploading batch PDFs.', true);
      return;
    }
    const pending = pdfQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) return;
    setQueueUploading(true);
    let successCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < pending.length; i += 2) {
        const batch = pending.slice(i, i + 2);
        const results = await Promise.all(batch.map((item) => uploadQueuedPdfItem(item)));
        for (const ok of results) {
          if (ok) successCount += 1;
          else failCount += 1;
        }
      }
      if (successCount > 0) {
        await onRefresh();
      }
      if (failCount === 0) {
        onFeedback(`Uploaded and saved ${successCount} study PDF(s) to library.`);
      } else {
        onFeedback(`Saved ${successCount} PDF(s); ${failCount} failed. Use Retry on failed items.`, true);
      }
    } finally {
      setQueueUploading(false);
    }
  };

  const handleRetryPdfQueueItem = async (id: string) => {
    const target = pdfQueue.find((q) => q.id === id);
    if (!target || queueUploading) return;
    setQueueUploading(true);
    try {
      const ok = await uploadQueuedPdfItem(target);
      if (ok) {
        await onRefresh();
        onFeedback(`Saved PDF "${target.title || target.file.name}" to library.`);
      } else {
        onFeedback(`Retry failed for "${target.file.name}".`, true);
      }
    } finally {
      setQueueUploading(false);
    }
  };

  const handleRunOcr = async () => {
    if (!pdfAssetId) {
      onFeedback('Upload a PDF file before running Gemini OCR.', true);
      return;
    }
    setOcrRunning(true);
    setOcrError(null);
    setOcrProgressLabel('Preparing PDF pages for Gemini OCR...');
    try {
      const result = await runGeminiOcrOnPdfPages({
        token,
        assetId: pdfAssetId,
        startPage: ocrStartPage,
        endPage: ocrEndPage,
        languageHint: language,
        onPageProgress: (cur, tot) =>
          setOcrProgressLabel(`Extracting page ${cur} of ${tot} via Gemini OCR...`),
      });
      setPageCount(result.pageCount);
      setOcrPages(result.pages);
      setOcrStatus(result.ocrStatus);
      setExtractedText((prev) =>
        prev.trim() && ocrStartPage > 1
          ? `${prev.trim()}\n\n${result.markdown}`
          : result.markdown
      );
      onFeedback(
        `Gemini OCR finished (${result.ocrStatus}): processed ${result.pages.length} page(s). Review and edit extracted text below before verifying.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini OCR request failed.';
      setOcrError(msg);
      onFeedback(msg, true);
    } finally {
      setOcrRunning(false);
      setOcrProgressLabel('');
    }
  };

  const handlePickFromGoogleDrive = async () => {
    setPickingDrive(true);
    try {
      const files = await openGoogleDrivePicker('Select Study PDF or Reference from Google Drive');
      if (files && files.length > 0) {
        const picked = files[0];
        setPickedDriveFile(picked);
        if (!title.trim()) {
          setTitle(picked.name.replace(/\.pdf$/i, ''));
        }
        onFeedback(`Selected "${picked.name}" from Google Drive.`);
      }
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to open Google Drive Picker.',
        true
      );
    } finally {
      setPickingDrive(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setPdfAssetId('');
    setFileName('');
    setPageCount(1);
    setExtractedText('');
    setOcrPages([]);
    setOcrStatus('none');
    setAllowDownload(true);
    setVerificationStatus('verified');
    setStatus('published');
    setOcrError(null);
    setPickedDriveFile(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBoardId || !activeStreamId || !activeSubjectId || !activeChapterId || !pdfAssetId) {
      onFeedback(
        'Select Board, Class, Stream, Subject, Chapter, and upload a PDF file first.',
        true
      );
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeBoardId,
        classLevel,
        streamId: activeStreamId,
        subjectId: activeSubjectId,
        chapterId: activeChapterId,
        topicId,
        title,
        language,
        pdfAssetId,
        fileName,
        pageCount,
        extractedText,
        ocrPages,
        ocrStatus,
        allowDownload,
        verificationStatus,
        status,
      };
      if (editingId) {
        await updateAdminPdfDocument(token, editingId, payload);
        onFeedback(`Updated PDF study document "${title}".`);
      } else {
        await createAdminPdfDocument(token, payload);
        onFeedback(
          status === 'published' && verificationStatus === 'verified'
            ? `Saved & Published "${title}" — now LIVE in Study Hub & PYQ!`
            : `Saved PDF study document "${title}" as ${status}.`
        );
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save PDF study document.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {previewDoc && (
        <AssetPreviewModal
          assetId={previewDoc.pdfAssetId}
          title={previewDoc.title}
          kind="pdf"
          token={token}
          onClose={() => setPreviewDoc(null)}
        />
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              {editingId ? 'Edit PDF Study Document' : 'Upload Study PDF & Extract Gemini OCR'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Assign to Board → Class → Stream → Subject → Chapter → Topic. Run real Gemini OCR on scanned or multilingual English/Hindi pages and edit text before verifying.
            </p>
          </div>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Hierarchy Row */}
          <div className="space-y-1">
            <label htmlFor="pdfdoc-board" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Board *
            </label>
            <select
              id="pdfdoc-board"
              value={activeBoardId}
              onChange={(e) => {
                setBoardId(e.target.value);
                setStreamId('');
                setSubjectId('');
                setChapterId('');
                setTopicId('');
              }}
              className={INPUT_CLASS}
            >
              {data.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Class *
            </label>
            <select
              id="pdfdoc-class"
              value={classLevel}
              onChange={(e) => {
                setClassLevel(Number(e.target.value) as ClassLevel);
                setStreamId('');
                setSubjectId('');
                setChapterId('');
                setTopicId('');
              }}
              className={INPUT_CLASS}
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-stream" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Stream / Category *
            </label>
            <select
              id="pdfdoc-stream"
              value={activeStreamId}
              onChange={(e) => {
                setStreamId(e.target.value);
                setSubjectId('');
                setChapterId('');
                setTopicId('');
              }}
              className={INPUT_CLASS}
            >
              {filteredStreams.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-sub" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject *
            </label>
            <select
              id="pdfdoc-sub"
              value={activeSubjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId('');
                setTopicId('');
              }}
              className={INPUT_CLASS}
            >
              {filteredSubjects.length === 0 ? (
                <option value="">No subjects in selected stream</option>
              ) : (
                filteredSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter *
            </label>
            <select
              id="pdfdoc-ch"
              value={activeChapterId}
              onChange={(e) => {
                setChapterId(e.target.value);
                setTopicId('');
              }}
              className={INPUT_CLASS}
            >
              {filteredChapters.length === 0 ? (
                <option value="">No chapters in selected subject</option>
              ) : (
                filteredChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Ch {c.chapterNumber}: {c.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-topic" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Topic (Optional)
            </label>
            <select
              id="pdfdoc-topic"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">Entire Chapter</option>
              {filteredTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.orderIndex} {t.title}
                </option>
              ))}
            </select>
          </div>

          {(!activeSubjectId || !activeChapterId) && (
            <div className="sm:col-span-3">
              <QuickCurriculumSetup
                token={token}
                data={data}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
                defaultBoardId={activeBoardId}
                defaultClassLevel={classLevel}
                defaultStreamId={activeStreamId}
                defaultSubjectId={activeSubjectId}
                itemLabel="PDF file"
                onSubjectCreated={(sub) => {
                  setBoardId(sub.boardId);
                  setClassLevel(sub.classLevel);
                  setStreamId(sub.streamId);
                  setSubjectId(sub.id);
                }}
                onChapterCreated={(ch) => {
                  setSubjectId(ch.subjectId);
                  setChapterId(ch.id);
                }}
              />
            </div>
          )}

          {/* Metadata Row */}
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="pdfdoc-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Document Title *
            </label>
            <input
              id="pdfdoc-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Class 12 Physics Chapter 1 NCERT Annotated PDF"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language
            </label>
            <select
              id="pdfdoc-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi (हिन्दी)</option>
              <option value="Bilingual">Bilingual (English + Hindi)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-pages" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Page Count
            </label>
            <input
              id="pdfdoc-pages"
              type="number"
              min={1}
              max={5000}
              value={pageCount}
              onChange={(e) => setPageCount(Math.max(1, Number(e.target.value) || 1))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pdfdoc-ver" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Verification Gate
            </label>
            <select
              id="pdfdoc-ver"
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
            <label htmlFor="pdfdoc-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Publish Status
            </label>
            <select
              id="pdfdoc-status"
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

          {/* Upload & OCR Action Bar */}
          <div className="sm:col-span-3 space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="pdfdoc-file-input"
                  className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <FileUp className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {uploading
                      ? `Uploading (${uploadProgress}%)`
                      : `Upload Study PDF(s) (up to ${activeMaxMb} MB)`}
                  </span>
                  <input
                    id="pdfdoc-file-input"
                    type="file"
                    multiple
                    disabled={uploading || queueUploading}
                    onChange={(e) => {
                      void handlePdfFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>

                <Button
                  type="button"
                  variant="secondary"
                  disabled={pickingDrive || uploading || queueUploading}
                  onClick={() => void handlePickFromGoogleDrive()}
                >
                  <FolderSearch className="w-4 h-4" aria-hidden="true" />
                  <span>{pickingDrive ? 'Opening Drive...' : 'Pick from Google Drive'}</span>
                </Button>

                {fileName && (
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    {fileName} · {pageCount} page(s)
                  </span>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowDownload}
                  onChange={(e) => setAllowDownload(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Allow Student PDF Download</span>
              </label>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Select multiple PDFs directly, tap <strong>Add More</strong>, or pick a single <strong>.zip</strong> file containing 15–20+ PDFs (useful when Android file picker shows 1/1 radio buttons).
            </p>

            {pickedDriveFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2 text-xs text-slate-800 dark:text-slate-200">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-semibold truncate">
                    Drive Reference: {pickedDriveFile.name}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono truncate">
                    {pickedDriveFile.mimeType} · Upload a local copy if you also want server-hosted OCR &amp; offline PDF delivery.
                  </div>
                </div>
                {pickedDriveFile.url && (
                  <a
                    href={pickedDriveFile.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 shrink-0"
                  >
                    <span>Open in Drive</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            {uploading && (
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="status">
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
              heading="Batch Study PDF Upload Queue"
              items={pdfQueue}
              busy={queueUploading}
              primaryActionLabel="Upload & Save PDFs"
              onUpdateTitle={(id, nextTitle) =>
                setPdfQueue((prev) => prev.map((q) => (q.id === id ? { ...q, title: nextTitle } : q)))
              }
              onRemove={(id) => setPdfQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItem={(id) => void handleRetryPdfQueueItem(id)}
              onUploadAll={() => void handleUploadAllPdfQueue()}
              onAddMore={() => document.getElementById('pdfdoc-file-input')?.click()}
              onClearCompleted={() => setPdfQueue((prev) => prev.filter((q) => q.status !== 'done'))}
              onClearAll={() => setPdfQueue([])}
            />

            {/* Page-Wise Gemini OCR */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label htmlFor="ocr-start-pg" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  OCR Start Page
                </label>
                <input
                  id="ocr-start-pg"
                  type="number"
                  min={1}
                  max={pageCount}
                  value={ocrStartPage}
                  onChange={(e) => setOcrStartPage(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 min-h-11 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ocr-end-pg" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  OCR End Page
                </label>
                <input
                  id="ocr-end-pg"
                  type="number"
                  min={ocrStartPage}
                  max={pageCount}
                  value={ocrEndPage}
                  onChange={(e) => setOcrEndPage(Math.max(ocrStartPage, Number(e.target.value) || ocrStartPage))}
                  className="w-24 min-h-11 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <Button
                type="button"
                variant="secondary"
                disabled={ocrRunning || !pdfAssetId}
                onClick={() => void handleRunOcr()}
              >
                <ScanText className="w-4 h-4" aria-hidden="true" />
                <span>{ocrRunning ? 'Running Gemini OCR...' : 'Run Page-Wise Gemini OCR'}</span>
              </Button>

              {ocrProgressLabel && (
                <span className="text-xs font-mono text-blue-700 dark:text-blue-400" role="status">
                  {ocrProgressLabel}
                </span>
              )}
            </div>

            {ocrError && (
              <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-900 dark:text-red-200">
                {ocrError}
              </div>
            )}
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="pdfdoc-ocr-text" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Extracted Text / OCR Transcript (Editable in English &amp; हिन्दी before Verification)
            </label>
            <textarea
              id="pdfdoc-ocr-text"
              rows={7}
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder="Run Gemini OCR above or paste clean English/Hindi notes text..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm leading-relaxed text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="sm:col-span-3 space-y-2.5">
            {pdfReadiness.blockingReason && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{pdfReadiness.blockingReason}</span>
                </div>
                {pdfReadiness.needsVerificationFirst && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setVerificationStatus('verified')}
                  >
                    <CheckCircle2 className="w-4 h-4 text-teal-600" aria-hidden="true" />
                    <span>Mark Verification Gate Verified</span>
                  </Button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                variant="primary"
                disabled={!pdfReadiness.canSubmit}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{pdfReadiness.actionLabel}</span>
              </Button>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {status === 'published' && verificationStatus === 'verified'
                  ? 'Verified & Published — saving makes this PDF live for students immediately.'
                  : 'To publish after saving as draft, click Verify then Publish in the PDF Study Library below.'}
              </span>
            </div>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            PDF Study Library ({data.pdfDocuments.length})
          </h3>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await syncPublishedLinkedAssets(token);
                onFeedback(
                  `Synced ${result.syncedCount} of ${result.checkedCount} linked published PDF assets to public status.`
                );
                await onRefresh();
              } catch (err: unknown) {
                onFeedback(
                  err instanceof Error ? err.message : 'Unable to sync linked PDF assets.',
                  true
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Publish All Linked PDFs</span>
          </Button>
        </div>
        {data.pdfDocuments.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No study PDFs uploaded yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.pdfDocuments.map((doc) => {
              const sub = data.subjects.find((s) => s.id === doc.subjectId);
              const ch = data.chapters.find((c) => c.id === doc.chapterId);
              return (
                <div
                  key={doc.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                          {doc.title}
                        </span>
                        <VerificationTag status={doc.verificationStatus} />
                        <StatusTag status={doc.status} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Class {doc.classLevel} · {sub?.code ?? doc.subjectId}
                        {ch ? ` · Ch ${ch.chapterNumber}` : ''} · {doc.language} · {doc.pageCount} pages · OCR: {doc.ocrStatus}
                        {!doc.allowDownload ? ' · Download Disabled' : ''}
                      </p>
                      {doc.reviewComments && (
                        <p className="text-xs font-mono text-amber-800 dark:text-amber-300">
                          QC Comment: {doc.reviewComments}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="secondary" onClick={() => setPreviewDoc(doc)}>
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Preview</span>
                      </Button>
                      {doc.verificationStatus !== 'verified' && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await transitionAdminPublishingStatus(
                                token,
                                'pdf_documents',
                                doc.id,
                                'verified',
                                'verified'
                              );
                              onFeedback(`PDF "${doc.title}" marked as Verified. Click Publish to make it live for students.`);
                              await onRefresh();
                            } catch (err: unknown) {
                              onFeedback(
                                err instanceof Error ? err.message : 'Unable to verify PDF document.',
                                true
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          <CheckCircle2 className="w-4 h-4 text-teal-600" aria-hidden="true" />
                          <span>Verify</span>
                        </Button>
                      )}
                      <Button
                        variant={doc.status !== 'published' ? 'primary' : 'secondary'}
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const next = doc.status === 'published' ? 'draft' : 'published';
                            await transitionAdminPublishingStatus(
                              token,
                              'pdf_documents',
                              doc.id,
                              next,
                              doc.verificationStatus
                            );
                            onFeedback(`PDF "${doc.title}" updated to ${next}.`);
                            await onRefresh();
                          } catch (err: unknown) {
                            onFeedback(
                              err instanceof Error ? err.message : 'Unable to update PDF publish status.',
                              true
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {doc.status === 'published' ? 'Unpublish' : 'Publish'}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditingId(doc.id);
                          setBoardId(doc.boardId);
                          setClassLevel(doc.classLevel);
                          setStreamId(doc.streamId ?? '');
                          setSubjectId(doc.subjectId);
                          setChapterId(doc.chapterId ?? '');
                          setTopicId(doc.topicId ?? '');
                          setTitle(doc.title);
                          setLanguage(doc.language);
                          setPdfAssetId(doc.pdfAssetId);
                          setFileName(doc.fileName);
                          setPageCount(doc.pageCount);
                          setExtractedText(doc.extractedText);
                          setOcrPages(doc.ocrPages ?? []);
                          setOcrStatus(doc.ocrStatus);
                          setAllowDownload(doc.allowDownload);
                          setVerificationStatus(doc.verificationStatus);
                          setStatus(doc.status);
                          setOcrStartPage(1);
                          setOcrEndPage(Math.min(5, Math.max(1, doc.pageCount)));
                        }}
                      >
                        <Edit2 className="w-4 h-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => setDeleteId(doc.id)}
                        aria-label={`Delete ${doc.title}`}
                      >
                        <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  {deleteId === doc.id && (
                    <DeleteConfirmBar
                      itemLabel={doc.title}
                      busy={busy}
                      onCancel={() => setDeleteId(null)}
                      onConfirm={async () => {
                        setBusy(true);
                        try {
                          await deleteAdminPdfDocument(token, doc.id);
                          setDeleteId(null);
                          onFeedback(`Deleted PDF "${doc.title}".`);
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

export function QuickImageOcrButton({
  token,
  languageHint,
  onExtracted,
  onError,
}: {
  token: string;
  languageHint: string;
  onExtracted: (text: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const handleImagePick = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await runGeminiOcrOnImageFile({ token, file, languageHint });
      onExtracted(res.markdown);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Image OCR failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
      <ImageIcon className="w-4 h-4" aria-hidden="true" />
      <span>{busy ? 'Extracting Image OCR...' : 'Extract Text from Image (Gemini OCR)'}</span>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        disabled={busy}
        onChange={(e) => void handleImagePick(e.target.files?.[0] ?? null)}
        className="sr-only"
      />
    </label>
  );
}
