import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSearch,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ScanText,
  Sparkles,
  Square,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useOptionalAuth } from '../../context/AuthContext.tsx';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import {
  prepareOcrPagesSpeechSegments,
  prepareSpeechSegments,
  type SpeechSegment,
} from '../../shared/domain/speechPreparation.ts';
import {
  buildPdfExternalViewUrl,
  clampPdfPage,
  computeReadingProgressPercent,
  formatPdfLoadErrorMessage,
} from '../../shared/domain/studyMaterials.ts';
import type { ClassLevel, OcrPageExtraction, OcrProcessingStatus } from '../../shared/types/academic.ts';
import {
  loadPdfPageNotes,
  loadPdfTimerSettings,
  playStudyTimerChime,
  savePdfPageNote,
  savePdfTimerSettings,
  type PdfPageNote,
  type PdfTimerPhase,
  type PdfTimerSettings,
} from '../../shared/domain/pdfStudyTools.ts';
import { ErrorBoundary } from '../common/ErrorBoundary.tsx';
import { Button } from '../design-system/Button.tsx';
import { PdfCropOverlay } from './PdfCropOverlay.tsx';
import { PdfFloatingStudyPill } from './PdfFloatingStudyPill.tsx';
import { PdfStudySheet, type PdfStudySheetTab } from './PdfStudySheet.tsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface PdfReaderModalProps {
  assetId: string;
  title: string;
  allowDownload?: boolean;
  extractedOcrText?: string;
  ocrPages?: OcrPageExtraction[];
  ocrStatus?: OcrProcessingStatus;
  initialPage?: number;
  token?: string | null;
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  bookmarkedPages?: number[];
  ttsEnabled?: boolean;
  audioStatus?: 'idle' | 'playing' | 'paused' | 'stopped';
  activeAudioId?: string | null;
  onPageChange?: (pageNumber: number, totalPages: number) => void;
  onStudyProgress?: (info: {
    pageNumber: number;
    totalPages: number;
    durationDeltaSeconds: number;
    completed: boolean;
  }) => void;
  onBookmarkPage?: (pageNumber: number) => void;
  onStartAudio?: (
    id: string,
    title: string,
    text: string,
    audioUrl?: string,
    segments?: SpeechSegment[]
  ) => void;
  onPauseAudio?: () => void;
  onResumeAudio?: () => void;
  onStopAudio?: () => void;
  onRepeatParagraph?: () => void;
  onPreviousParagraph?: () => void;
  onNextParagraph?: () => void;
  onClose: () => void;
}

interface SearchPageMatch {
  pageNumber: number;
  snippet: string;
}

export function PdfReaderModal(props: PdfReaderModalProps) {
  return (
    <ErrorBoundary
      fullScreen
      title="PDF viewer hit a snag"
      description="The rest of VidyaSetu is safe. Close the viewer or reload to continue studying."
      resetLabel="Close PDF Viewer"
      onReset={props.onClose}
    >
      <PdfReaderModalInner {...props} />
    </ErrorBoundary>
  );
}

function PdfReaderModalInner({
  assetId,
  title,
  allowDownload = true,
  extractedOcrText = '',
  ocrPages = [],
  ocrStatus = 'none',
  initialPage = 1,
  token,
  boardId,
  classLevel,
  streamId,
  subjectId,
  subjectName,
  chapterId,
  chapterTitle,
  bookmarkedPages = [],
  ttsEnabled = true,
  audioStatus = 'idle',
  activeAudioId = null,
  onPageChange,
  onStudyProgress,
  onBookmarkPage,
  onStartAudio,
  onPauseAudio,
  onStopAudio,
  onRepeatParagraph,
  onPreviousParagraph,
  onNextParagraph,
  onClose,
}: PdfReaderModalProps) {
  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const closingRef = useRef(false);

  const auth = useOptionalAuth();
  const getFreshTokenRef = useRef(auth?.getFreshToken);
  getFreshTokenRef.current = auth?.getFreshToken;
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;
  const onStudyProgressRef = useRef(onStudyProgress);
  onStudyProgressRef.current = onStudyProgress;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [jumpInput, setJumpInput] = useState(String(Math.max(1, initialPage)));
  const [zoomScale, setZoomScale] = useState(1);
  const [fitToWidth, setFitToWidth] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searchMatches, setSearchMatches] = useState<SearchPageMatch[]>([]);

  const [showTextView, setShowTextView] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  // Study workspace state: sheet, crop mode, selection doubt, per-page notes, Pomodoro timer
  const [studySheetOpen, setStudySheetOpen] = useState(false);
  const [studySheetTab, setStudySheetTab] = useState<PdfStudySheetTab>('ai');
  const [cropMode, setCropMode] = useState(false);
  const [pendingCrop, setPendingCrop] = useState<{ dataUrl: string; mimeType: string } | null>(null);
  const [pendingSelectionText, setPendingSelectionText] = useState('');
  const [textSelectionCandidate, setTextSelectionCandidate] = useState('');
  const [notesMap, setNotesMap] = useState<Record<number, PdfPageNote>>(() => loadPdfPageNotes(assetId));

  const [timerSettings, setTimerSettings] = useState<PdfTimerSettings>(() => loadPdfTimerSettings());
  const [timerPhase, setTimerPhase] = useState<PdfTimerPhase>('focus');
  const [timerSeconds, setTimerSeconds] = useState<number>(() => loadPdfTimerSettings().focusMinutes * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerAlert, setTimerAlert] = useState<string | null>(null);
  const timerEndAtRef = useRef<number | null>(null);
  const pendingStudySecondsRef = useRef(0);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const numPagesRef = useRef(numPages);
  numPagesRef.current = numPages;

  const flushStudyProgress = useCallback((force = false) => {
    const delta = pendingStudySecondsRef.current;
    if (delta <= 0 && !force) return;
    pendingStudySecondsRef.current = 0;
    const total = Math.max(1, numPagesRef.current);
    const page = clampPdfPage(currentPageRef.current, total);
    onStudyProgressRef.current?.({
      pageNumber: page,
      totalPages: total,
      durationDeltaSeconds: delta,
      completed: total > 0 && page >= total,
    });
  }, []);

  useEffect(() => {
    if (loading || error) return;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pendingStudySecondsRef.current += 1;
      if (pendingStudySecondsRef.current >= 15) {
        flushStudyProgress();
      }
    }, 1000);
    return () => {
      window.clearInterval(id);
      flushStudyProgress();
    };
  }, [loading, error, flushStudyProgress]);

  useEffect(() => {
    setNotesMap(loadPdfPageNotes(assetId));
  }, [assetId]);

  useEffect(() => {
    if (!timerRunning) {
      timerEndAtRef.current = null;
      return;
    }
    if (timerEndAtRef.current === null) {
      timerEndAtRef.current = Date.now() + timerSeconds * 1000;
    }
    const id = window.setInterval(() => {
      if (timerEndAtRef.current === null) return;
      const remain = Math.max(0, Math.ceil((timerEndAtRef.current - Date.now()) / 1000));
      setTimerSeconds(remain);
      if (remain <= 0) {
        window.clearInterval(id);
        timerEndAtRef.current = null;
        setTimerRunning(false);
        if (timerSettings.soundEnabled) {
          playStudyTimerChime();
        }
        if (timerPhase === 'focus') {
          const nextSettings = {
            ...timerSettings,
            completedSessions: timerSettings.completedSessions + 1,
          };
          setTimerSettings(nextSettings);
          savePdfTimerSettings(nextSettings);
          setTimerPhase('break');
          setTimerSeconds(nextSettings.breakMinutes * 60);
          setTimerAlert(`Focus session complete! ${nextSettings.breakMinutes} min break lein.`);
        } else {
          setTimerPhase('focus');
          setTimerSeconds(timerSettings.focusMinutes * 60);
          setTimerAlert('Break khatam! Agla focus session start karein.');
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [timerRunning, timerPhase, timerSettings]);

  const handleToggleTimer = useCallback(() => {
    setTimerAlert(null);
    setTimerRunning((prev) => {
      if (!prev) {
        timerEndAtRef.current = Date.now() + timerSeconds * 1000;
        return true;
      }
      timerEndAtRef.current = null;
      return false;
    });
  }, [timerSeconds]);

  const handleResetTimer = useCallback(() => {
    timerEndAtRef.current = null;
    setTimerRunning(false);
    setTimerAlert(null);
    setTimerSeconds(
      (timerPhase === 'focus' ? timerSettings.focusMinutes : timerSettings.breakMinutes) * 60
    );
  }, [timerPhase, timerSettings.breakMinutes, timerSettings.focusMinutes]);

  const handleSkipTimerPhase = useCallback(() => {
    timerEndAtRef.current = null;
    setTimerRunning(false);
    setTimerAlert(null);
    const nextPhase: PdfTimerPhase = timerPhase === 'focus' ? 'break' : 'focus';
    setTimerPhase(nextPhase);
    setTimerSeconds(
      (nextPhase === 'focus' ? timerSettings.focusMinutes : timerSettings.breakMinutes) * 60
    );
  }, [timerPhase, timerSettings.breakMinutes, timerSettings.focusMinutes]);

  const handleUpdateTimerSettings = useCallback(
    (next: PdfTimerSettings) => {
      setTimerSettings(next);
      savePdfTimerSettings(next);
      if (!timerRunning) {
        setTimerSeconds((timerPhase === 'focus' ? next.focusMinutes : next.breakMinutes) * 60);
      }
    },
    [timerPhase, timerRunning]
  );

  const handleSavePageNote = useCallback(
    (pageNum: number, text: string) => {
      setNotesMap(savePdfPageNote(assetId, pageNum, text));
    },
    [assetId]
  );

  const handleCaptureFullPageSnapshot = useCallback((): { dataUrl: string; mimeType: string } | null => {
    const src = canvasRef.current;
    if (!src || src.width === 0 || src.height === 0) return null;
    try {
      const maxDim = 1400;
      const ratio = Math.min(1, maxDim / Math.max(src.width, src.height));
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(src.width * ratio));
      out.height = Math.max(1, Math.round(src.height * ratio));
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(src, 0, 0, out.width, out.height);
      return { dataUrl: out.toDataURL('image/jpeg', 0.85), mimeType: 'image/jpeg' };
    } catch {
      return null;
    }
  }, []);

  const handleCheckTextSelection = useCallback(() => {
    if (typeof window === 'undefined') return;
    const picked = window.getSelection()?.toString().trim() ?? '';
    setTextSelectionCandidate(picked.length >= 3 ? picked.slice(0, 1800) : '');
  }, []);

  const effectiveToken = token ?? auth?.idToken ?? null;

  const handleSafeClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    flushStudyProgress();
    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    } catch {
      // ignore cancel errors during teardown
    }
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore fullscreen exit errors
    }
    try {
      onCloseRef.current();
    } finally {
      closingRef.current = false;
    }
  }, [flushStudyProgress]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      try {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
      } catch {
        // ignore fullscreen exit errors
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    pageTextCacheRef.current.clear();

    const loadPdf = async () => {
      try {
        let resolvedToken = token ?? null;
        if (!resolvedToken && getFreshTokenRef.current) {
          resolvedToken = await getFreshTokenRef.current().catch(() => null);
        }

        const headers: Record<string, string> = {};
        if (resolvedToken) {
          headers.Authorization = `Bearer ${resolvedToken}`;
        }

        let res = await fetch(`/api/files/${encodeURIComponent(assetId)}`, { headers });
        if (res.status === 401 && getFreshTokenRef.current) {
          const refreshedToken = await getFreshTokenRef.current().catch(() => null);
          if (refreshedToken && refreshedToken !== resolvedToken) {
            res = await fetch(`/api/files/${encodeURIComponent(assetId)}`, {
              headers: { Authorization: `Bearer ${refreshedToken}` },
            });
          }
        }

        if (!res.ok) {
          const parsed = await readSafeJsonResponse<Record<string, unknown>>(res, 'PDF file');
          throw new Error(formatPdfLoadErrorMessage(res.status, parsed.data, parsed.isHtml));
        }

        const buf = await res.arrayBuffer();
        if (!active) return;

        if (allowDownload) {
          objectUrl = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
          setDownloadUrl(objectUrl);
        } else {
          setDownloadUrl(null);
        }

        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (!active) {
          loadingTaskRef.current = null;
          try {
            await Promise.resolve(doc.cleanup?.()).catch(() => {});
          } catch {
            // ignore teardown error
          }
          try {
            await Promise.resolve(loadingTask.destroy()).catch(() => {});
          } catch {
            // ignore teardown error
          }
          return;
        }

        loadingTaskRef.current = null;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        const startPage = clampPdfPage(initialPageRef.current, doc.numPages);
        setCurrentPage(startPage);
        setJumpInput(String(startPage));
        setLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to render this PDF file. It may be corrupted or unsupported.'
        );
        setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
      if (loadingTaskRef.current) {
        const taskToDestroy = loadingTaskRef.current;
        loadingTaskRef.current = null;
        try {
          void Promise.resolve(taskToDestroy.destroy()).catch(() => {});
        } catch {
          // ignore
        }
      }
      if (pdfDocRef.current) {
        const docToDestroy = pdfDocRef.current;
        pdfDocRef.current = null;
        try {
          void Promise.resolve(docToDestroy.cleanup?.()).catch(() => {});
        } catch {
          // ignore
        }
        try {
          const task = docToDestroy.loadingTask;
          if (task && typeof task.destroy === 'function') {
            void Promise.resolve(task.destroy()).catch(() => {});
          }
        } catch {
          // ignore
        }
      }
      // Free Android GPU backing canvas memory immediately on close
      const canvasEl = canvasRef.current;
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch {
          // ignore
        }
      }
      if (objectUrl) {
        const urlToRevoke = objectUrl;
        objectUrl = null;
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(urlToRevoke);
          } catch {
            // ignore
          }
        }, 1500);
      }
    };
  }, [assetId, token, allowDownload, reloadAttempt]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || loading || error) return;

    let cancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }

        const page = await doc.getPage(currentPage);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = Math.max(280, (canvasWrapRef.current?.clientWidth ?? 720) - 32);
        const effectiveScale = fitToWidth
          ? Math.max(0.5, Math.min(2.5, (containerWidth / baseViewport.width) * zoomScale))
          : Math.max(0.6, Math.min(2.5, zoomScale * 1.2));

        const rawDpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const viewport = page.getViewport({ scale: effectiveScale });
        // Cap canvas backing buffer size to prevent Android WebView / GPU white-screen crashes
        const MAX_CANVAS_SIDE = 2400;
        const MAX_CANVAS_PIXELS = 4_000_000;
        const sideCap = Math.min(
          1,
          MAX_CANVAS_SIDE / Math.max(1, viewport.width * rawDpr),
          MAX_CANVAS_SIDE / Math.max(1, viewport.height * rawDpr)
        );
        const areaCap = Math.min(
          1,
          Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, viewport.width * rawDpr * viewport.height * rawDpr))
        );
        const dpr = Math.max(0.5, rawDpr * Math.min(sideCap, areaCap));
        const context = canvas.getContext('2d');
        if (!context || cancelled) return;

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.max(1, Math.floor(viewport.width))}px`;
        canvas.style.height = `${Math.max(1, Math.floor(viewport.height))}px`;

        const renderContext = {
          canvasContext: context,
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        };

        const task = page.render(renderContext);
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
        if (cancelled) return;

        if (!pageTextCacheRef.current.has(currentPage)) {
          const textContent = await page.getTextContent();
          const joined = textContent.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          pageTextCacheRef.current.set(currentPage, joined);
        }
        setCurrentPageText(pageTextCacheRef.current.get(currentPage) ?? '');
      } catch (err: unknown) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to display PDF page.');
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [currentPage, zoomScale, fitToWidth, isExpanded, loading, error]);

  useEffect(() => {
    if (!loading && !error && numPages >= 1) {
      onPageChangeRef.current?.(currentPage, numPages);
      if (pendingStudySecondsRef.current >= 3 || currentPage >= numPages) {
        flushStudyProgress(currentPage >= numPages);
      }
    }
  }, [currentPage, numPages, loading, error, flushStudyProgress]);

  const goToPage = useCallback(
    (target: number) => {
      const clamped = clampPdfPage(target, numPages);
      setCurrentPage(clamped);
      setJumpInput(String(clamped));
      setAudioNotice(null);
    },
    [numPages]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleSafeClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        goToPage(currentPage - 1);
      } else if (e.key === 'ArrowRight') {
        goToPage(currentPage + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentPage, goToPage, handleSafeClose]);

  const handleJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    goToPage(Number(jumpInput));
  };

  const handleToggleFullscreen = async () => {
    const nextExpanded = !isExpanded;
    setIsExpanded(nextExpanded);
    try {
      if (nextExpanded && modalRootRef.current?.requestFullscreen && !document.fullscreenElement) {
        await modalRootRef.current.requestFullscreen();
      } else if (!nextExpanded && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe CSS fallback handles iframe environments cleanly
    }
  };

  const handleInPdfSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim().normalize('NFC').toLowerCase();
    if (!q) {
      setSearchMatches([]);
      setSearchNotice(null);
      return;
    }

    const doc = pdfDocRef.current;
    if (!doc) return;

    setSearching(true);
    setSearchNotice(null);
    const matches: SearchPageMatch[] = [];
    let embeddedTextFound = false;

    try {
      const maxSearchPages = Math.min(doc.numPages, 120);
      for (let p = 1; p <= maxSearchPages; p += 1) {
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          text = tc.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          pageTextCacheRef.current.set(p, text);
        }
        if (text.length > 0) embeddedTextFound = true;
        const lower = text.normalize('NFC').toLowerCase();
        const idx = lower.indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 32);
          const end = Math.min(text.length, idx + q.length + 72);
          matches.push({
            pageNumber: p,
            snippet: `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`,
          });
        }
      }

      setSearchMatches(matches);
      if (matches.length > 0) {
        goToPage(matches[0].pageNumber);
        setSearchNotice(`Found ${matches.length} page match(es) inside the PDF.`);
      } else if (!embeddedTextFound && extractedOcrText.trim()) {
        const ocrLower = extractedOcrText.normalize('NFC').toLowerCase();
        if (ocrLower.includes(q)) {
          setShowTextView(true);
          setSearchNotice('Matched inside verified OCR text transcript (shown in Text / OCR view).');
        } else {
          setSearchNotice('No matches found in PDF pages or verified OCR text.');
        }
      } else if (!embeddedTextFound) {
        setSearchNotice(
          'This scanned PDF has no embedded text layer. Ask an Admin to run OCR for searchable text.'
        );
      } else {
        setSearchNotice('No matching text found across document pages.');
      }
    } finally {
      setSearching(false);
    }
  };

  const currentOcrPage = useMemo(
    () => ocrPages.find((p) => Number(p.pageNumber) === currentPage) ?? null,
    [ocrPages, currentPage]
  );

  const pageReadableText = useMemo(() => {
    if (currentPageText.trim()) return currentPageText.trim();
    if (currentOcrPage) {
      return currentOcrPage.readable ? currentOcrPage.text.trim() : '';
    }
    if (numPages === 1 && extractedOcrText.trim()) {
      return extractedOcrText.trim();
    }
    return '';
  }, [currentPageText, currentOcrPage, numPages, extractedOcrText]);

  const handleReadCurrentPage = () => {
    if (!onStartAudio) return;
    if (pageReadableText) {
      setAudioNotice(null);
      const segs = prepareSpeechSegments(`## Page ${currentPage}\n\n${pageReadableText}`, {
        pageNumber: currentPage,
      });
      onStartAudio(
        `pdf-${assetId}-p${currentPage}`,
        `${title} (Page ${currentPage})`,
        pageReadableText,
        undefined,
        segs
      );
      return;
    }

    if (currentOcrPage && !currentOcrPage.readable) {
      setAudioNotice(
        `Page ${currentPage} could not be converted to readable text (${currentOcrPage.note || 'unreadable scan'}). Use visual zoom or ask an Admin to update OCR notes.`
      );
      return;
    }

    if (extractedOcrText.trim()) {
      setAudioNotice('Using verified full-document OCR transcript because embedded page text is unavailable.');
      const segs = prepareOcrPagesSpeechSegments(ocrPages, extractedOcrText, { title });
      onStartAudio(`pdf-${assetId}-ocr`, `${title} (OCR Transcript)`, extractedOcrText, undefined, segs);
      return;
    }

    setAudioNotice(
      `Readable text is unavailable for Page ${currentPage} (status: ${ocrStatus}). This appears to be a scanned PDF without OCR text.`
    );
  };

  const handleReadCompleteDocument = async () => {
    if (!onStartAudio) return;
    const doc = pdfDocRef.current;
    const collectedPages: OcrPageExtraction[] = [];

    if (doc) {
      const limit = Math.min(doc.numPages, 60);
      for (let p = 1; p <= limit; p += 1) {
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          try {
            const page = await doc.getPage(p);
            const tc = await page.getTextContent();
            text = tc.items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            pageTextCacheRef.current.set(p, text);
          } catch {
            text = '';
          }
        }
        const ocrFallback = ocrPages.find((op) => Number(op.pageNumber) === p);
        const resolvedText = text || (ocrFallback?.readable ? ocrFallback.text : '');
        collectedPages.push({
          pageNumber: p,
          text: resolvedText,
          language: ocrFallback?.language ?? 'English',
          readable: Boolean(resolvedText.trim()),
          note: ocrFallback?.note,
        });
      }
    }

    const hasEmbeddedOrOcrPages = collectedPages.some((p) => p.readable);
    const segments = hasEmbeddedOrOcrPages
      ? prepareOcrPagesSpeechSegments(collectedPages, extractedOcrText, { title })
      : prepareOcrPagesSpeechSegments(ocrPages, extractedOcrText, { title });

    if (segments.length === 0) {
      setAudioNotice(
        'Readable text is unavailable for this document. An Administrator can run Gemini OCR to extract readable pages.'
      );
      return;
    }

    setAudioNotice(null);
    onStartAudio(
      `pdf-${assetId}-full`,
      `${title} (Complete Document)`,
      segments.map((s) => s.displayText).join('\n\n'),
      undefined,
      segments
    );
  };

  const progressPct = computeReadingProgressPercent(currentPage, numPages);
  const pageIsBookmarked = bookmarkedPages.includes(currentPage);
  const isPdfAudioActive = Boolean(activeAudioId?.startsWith(`pdf-${assetId}`));

  return (
    <div
      ref={modalRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Reader: ${title}`}
      className={`fixed inset-0 z-50 flex flex-col bg-slate-950/85 ${
        isExpanded ? 'p-0' : 'p-2 sm:p-4'
      }`}
    >
      <div
        className={`flex flex-col flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 overflow-hidden shadow-2xl ${
          isExpanded ? 'rounded-none' : 'rounded-2xl max-w-6xl w-full mx-auto'
        }`}
      >
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
              Page {currentPage} of {numPages} · {progressPct}% read
            </p>
          </div>

          <div className="w-full sm:w-auto flex flex-wrap items-center justify-start sm:justify-end gap-1.5 shrink-0">
            <Button
              variant={searchOpen ? 'primary' : 'secondary'}
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Search inside PDF"
              className="px-2.5 text-xs"
            >
              <FileSearch className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
            </Button>

            <Button
              variant={showTextView ? 'primary' : 'secondary'}
              onClick={() => setShowTextView((v) => !v)}
              aria-pressed={showTextView}
              className="px-2.5 text-xs"
            >
              <ScanText className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{showTextView ? 'Page View' : 'Text / OCR'}</span>
            </Button>

            {onBookmarkPage && (
              <Button
                variant={pageIsBookmarked ? 'primary' : 'secondary'}
                onClick={() => onBookmarkPage(currentPage)}
                aria-pressed={pageIsBookmarked}
                aria-label={`Bookmark page ${currentPage}`}
                className="px-2.5 text-xs"
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {pageIsBookmarked ? `Saved p.${currentPage}` : `Save p.${currentPage}`}
                </span>
              </Button>
            )}

            {ttsEnabled && onStartAudio && (
              <>
                <Button
                  variant="audio"
                  onClick={handleReadCurrentPage}
                  className="px-2.5 text-xs"
                  aria-label={`Read PDF page ${currentPage} aloud`}
                >
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span>Listen Page</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleReadCompleteDocument()}
                  className="px-2.5 text-xs"
                  aria-label="Read complete PDF document aloud"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden md:inline">Read All</span>
                </Button>
              </>
            )}

            <a
              href={buildPdfExternalViewUrl(assetId)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open PDF in new tab or Google Drive viewer"
              className="min-h-11 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium bg-slate-100 text-slate-900 border border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span className="hidden md:inline">Open Tab</span>
            </a>

            {allowDownload && downloadUrl && (
              <a
                href={downloadUrl}
                download={`${title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`}
                className="min-h-11 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium bg-slate-100 text-slate-900 border border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span className="hidden md:inline">Download</span>
              </a>
            )}

            <Button
              variant="secondary"
              onClick={() => void handleToggleFullscreen()}
              aria-label={isExpanded ? 'Exit full screen' : 'Enter full screen'}
              className="px-2.5 text-xs"
            >
              {isExpanded ? (
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              )}
            </Button>

            <Button variant="secondary" onClick={handleSafeClose} aria-label="Close PDF reader" className="px-2.5">
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {/* Secondary Navigation, Audio Paragraph Controls & Zoom Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              disabled={loading || currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              aria-label="Previous PDF page"
              className="px-2.5 text-xs"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Prev Page</span>
            </Button>

            <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
              <label htmlFor="pdf-jump-page" className="sr-only">
                Jump to page number
              </label>
              <input
                id="pdf-jump-page"
                type="number"
                min={1}
                max={numPages}
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                onBlur={() => goToPage(Number(jumpInput))}
                className="w-14 min-h-11 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono text-xs text-slate-900 dark:text-slate-100"
              />
              <span className="font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">/ {numPages}</span>
            </form>

            <Button
              variant="secondary"
              disabled={loading || currentPage >= numPages}
              onClick={() => goToPage(currentPage + 1)}
              aria-label="Next PDF page"
              className="px-2.5 text-xs"
            >
              <span>Next Page</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>

          {isPdfAudioActive && (audioStatus === 'playing' || audioStatus === 'paused') && (
            <div className="flex flex-wrap items-center gap-1.5">
              {onPreviousParagraph && (
                <Button variant="secondary" onClick={onPreviousParagraph} className="px-2.5 text-xs">
                  Prev Para
                </Button>
              )}
              {onRepeatParagraph && (
                <Button variant="secondary" onClick={onRepeatParagraph} className="px-2.5 text-xs">
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Repeat Para</span>
                </Button>
              )}
              {onNextParagraph && (
                <Button variant="secondary" onClick={onNextParagraph} className="px-2.5 text-xs">
                  Next Para
                </Button>
              )}
              {audioStatus === 'playing' && onPauseAudio && (
                <Button variant="secondary" onClick={onPauseAudio} className="px-2.5 text-xs">
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </Button>
              )}
              {onStopAudio && (
                <Button variant="secondary" onClick={onStopAudio} className="px-2.5 text-xs">
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Stop</span>
                </Button>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              onClick={() => setZoomScale((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="px-2.5"
            >
              <ZoomOut className="w-4 h-4" aria-hidden="true" />
            </Button>
            <span className="font-mono w-12 text-center text-slate-700 dark:text-slate-300 tabular-nums">
              {Math.round(zoomScale * 100)}%
            </span>
            <Button
              variant="secondary"
              onClick={() => setZoomScale((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="px-2.5"
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              variant={fitToWidth ? 'primary' : 'secondary'}
              onClick={() => setFitToWidth((v) => !v)}
              aria-pressed={fitToWidth}
              className="px-2.5 text-xs"
            >
              Fit Width
            </Button>
          </div>
        </div>

        {timerAlert && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-teal-50 dark:bg-teal-950/60 border-b border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-100"
          >
            <span className="font-semibold">{timerAlert}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleTimer}
                className="min-h-8 px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                {timerPhase === 'break' ? 'Start Break' : 'Start Focus'}
              </button>
              <button
                type="button"
                onClick={() => setTimerAlert(null)}
                className="min-h-8 px-2 text-xs underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {audioNotice && (
          <div
            role="status"
            className="px-4 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200"
          >
            {audioNotice}
          </div>
        )}

        {searchOpen && (
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
            <form onSubmit={(e) => void handleInPdfSearch(e)} className="flex flex-wrap gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search English or Hindi words inside PDF..."
                aria-label="Search text inside PDF"
                className="flex-1 min-w-[200px] min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
              />
              <Button type="submit" variant="primary" disabled={searching}>
                <span>{searching ? 'Searching...' : 'Find'}</span>
              </Button>
            </form>
            {searchNotice && (
              <p className="text-xs text-slate-700 dark:text-slate-300" role="status">
                {searchNotice}
              </p>
            )}
            {searchMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {searchMatches.map((m) => (
                  <button
                    key={m.pageNumber}
                    type="button"
                    onClick={() => goToPage(m.pageNumber)}
                    className={`min-h-9 px-2.5 py-1 rounded-md text-xs font-mono cursor-pointer ${
                      m.pageNumber === currentPage
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                        : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                    }`}
                    title={m.snippet}
                  >
                    Page {m.pageNumber}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div
          ref={canvasWrapRef}
          className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950 p-3 sm:p-5 flex flex-col items-center"
        >
          {loading ? (
            <div className="my-auto text-center space-y-2 py-12" aria-busy="true">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Loading PDF study document...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preparing paginated canvas and search layer
              </p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="my-auto max-w-md rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-5 text-sm text-red-800 dark:text-red-200 space-y-3"
            >
              <p className="font-semibold">Unable to display PDF</p>
              <p className="text-xs leading-relaxed">{error}</p>
              <div className="pt-1">
                <Button
                  variant="secondary"
                  onClick={() => setReloadAttempt((n) => n + 1)}
                  className="text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry Loading PDF</span>
                </Button>
              </div>
            </div>
          ) : showTextView ? (
            <article
              onMouseUp={handleCheckTextSelection}
              onTouchEnd={handleCheckTextSelection}
              className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
            >
              {textSelectionCandidate && (
                <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/90 px-3 py-2 text-xs">
                  <span className="text-blue-900 dark:text-blue-100 truncate max-w-[60%]">
                    Selected: &ldquo;{textSelectionCandidate}&rdquo;
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingSelectionText(textSelectionCandidate);
                      setTextSelectionCandidate('');
                      setStudySheetTab('ai');
                      setStudySheetOpen(true);
                    }}
                    className="min-h-8 px-3 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ask AI</span>
                  </button>
                </div>
              )}

              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Accessible Text / OCR Layer — Page {currentPage}
              </h3>
              {currentPageText ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                    Embedded PDF Text (Page {currentPage})
                  </p>
                  <p className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                    {currentPageText}
                  </p>
                </div>
              ) : currentOcrPage ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    OCR Extracted Page {currentPage} ({currentOcrPage.language})
                  </p>
                  {currentOcrPage.readable && currentOcrPage.text.trim() ? (
                    <p className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                      {currentOcrPage.text}
                    </p>
                  ) : (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Page {currentPage} was unreadable during OCR ({currentOcrPage.note || 'no clear text detected'}).
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Page {currentPage} appears to be a scanned image without an embedded text layer.
                </p>
              )}

              {extractedOcrText.trim() && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                  <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    Verified Extracted OCR Transcript (Full Document)
                  </p>
                  <div className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                    {extractedOcrText}
                  </div>
                </div>
              )}
            </article>
          ) : (
            <div className="relative inline-block">
              <canvas
                ref={canvasRef}
                aria-label={`${title} page ${currentPage} of ${numPages}`}
                className="rounded-lg shadow-md border border-slate-300 dark:border-slate-700 bg-white max-w-none block"
              />
              {cropMode && (
                <PdfCropOverlay
                  canvasRef={canvasRef}
                  onCancel={() => setCropMode(false)}
                  onCapture={(dataUrl, mimeType) => {
                    setPendingCrop({ dataUrl, mimeType });
                    setCropMode(false);
                    setStudySheetTab('ai');
                    setStudySheetOpen(true);
                  }}
                />
              )}
            </div>
          )}
        </div>

        {!loading && !error && !cropMode && !studySheetOpen && (
          <PdfFloatingStudyPill
            timerSeconds={timerSeconds}
            timerRunning={timerRunning}
            timerPhase={timerPhase}
            hasPageNote={Boolean(notesMap[currentPage]?.text?.trim())}
            onToggleTimer={handleToggleTimer}
            onOpenSheet={(tab) => {
              if (tab) setStudySheetTab(tab);
              setStudySheetOpen(true);
            }}
          />
        )}

        <PdfStudySheet
          open={studySheetOpen}
          activeTab={studySheetTab}
          onTabChange={setStudySheetTab}
          onClose={() => setStudySheetOpen(false)}
          title={title}
          currentPage={currentPage}
          numPages={numPages}
          currentPageText={currentPageText || currentOcrPage?.text || ''}
          token={effectiveToken}
          boardId={boardId}
          classLevel={classLevel}
          streamId={streamId}
          subjectId={subjectId}
          subjectName={subjectName}
          chapterId={chapterId}
          chapterTitle={chapterTitle}
          pendingCrop={pendingCrop}
          pendingSelectionText={pendingSelectionText}
          onClearPendingCrop={() => setPendingCrop(null)}
          onClearPendingSelection={() => setPendingSelectionText('')}
          onStartCropMode={() => {
            if (showTextView) setShowTextView(false);
            setCropMode(true);
          }}
          onCaptureFullPageSnapshot={handleCaptureFullPageSnapshot}
          onJumpToPage={(pageNum) => goToPage(pageNum)}
          notesMap={notesMap}
          onSaveNote={handleSavePageNote}
          timerPhase={timerPhase}
          timerSeconds={timerSeconds}
          timerRunning={timerRunning}
          timerSettings={timerSettings}
          onToggleTimer={handleToggleTimer}
          onResetTimer={handleResetTimer}
          onSkipTimerPhase={handleSkipTimerPhase}
          onUpdateTimerSettings={handleUpdateTimerSettings}
          onSpeakText={
            onStartAudio
              ? (id, heading, text) => onStartAudio(id, heading, text)
              : undefined
          }
          onStopAudio={onStopAudio}
          isSpeakingId={audioStatus === 'playing' ? activeAudioId : null}
        />
      </div>
    </div>
  );
}
