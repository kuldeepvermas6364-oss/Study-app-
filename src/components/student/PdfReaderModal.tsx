import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  ExternalLink,
  FileSearch,
  Highlighter,
  ImageDown,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  MoreVertical,
  Pause,
  Pencil,
  RotateCcw,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  Trash2,
  Undo2,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { useOptionalAuth } from '../../context/AuthContext.tsx';
import { reportPdfOpenError, type PdfErrorCode } from '../../services/apiClient.ts';
import {
  fetchPdfBytesFast,
  invalidateCachedPdf,
  loadPdfAnnotations,
  savePdfAnnotations,
  type AnnotationTool,
  type NormalizedPoint,
  type PageAnnotationItem,
  type PdfAnnotationsMap,
  type StrokeAnnotation,
} from '../../services/pdfFastCache.ts';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import {
  prepareOcrPagesSpeechSegments,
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
import { AuthRequiredDownloadModal } from './AuthRequiredDownloadModal.tsx';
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

type ReadingFilter = 'normal' | 'sepia' | 'night';
type StrokeSize = 'sm' | 'md' | 'lg';
type ExtendedDrawTool = AnnotationTool | 'eraser';

const PEN_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#dc2626', label: 'Red' },
  { hex: '#1d4ed8', label: 'Blue' },
  { hex: '#0f172a', label: 'Black' },
  { hex: '#15803d', label: 'Green' },
  { hex: '#7c3aed', label: 'Purple' },
  { hex: '#ea580c', label: 'Orange' },
  { hex: '#db2777', label: 'Pink' },
  { hex: '#0d9488', label: 'Teal' },
];

const MARKER_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#facc15', label: 'Yellow' },
  { hex: '#4ade80', label: 'Neon Green' },
  { hex: '#38bdf8', label: 'Sky Blue' },
  { hex: '#f472b6', label: 'Pink' },
  { hex: '#fb923c', label: 'Orange' },
  { hex: '#c084fc', label: 'Lavender' },
  { hex: '#fb7185', label: 'Coral' },
];

const NOTE_PIN_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#fef08a', label: 'Yellow' },
  { hex: '#bbf7d0', label: 'Mint' },
  { hex: '#bae6fd', label: 'Sky' },
  { hex: '#fbcfe8', label: 'Pink' },
  { hex: '#fed7aa', label: 'Peach' },
];

const STROKE_WIDTH_MAP: Record<'pen' | 'highlighter', Record<StrokeSize, number>> = {
  pen: { sm: 0.0028, md: 0.005, lg: 0.009 },
  highlighter: { sm: 0.015, md: 0.025, lg: 0.038 },
};

const MAX_PRERENDERED_PAGES = 5;

function touchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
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
  const prerenderCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const closingRef = useRef(false);

  // Touch gesture state (60fps GPU-accelerated swipe & pinch zoom)
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef(1);
  const swipeStartXRef = useRef<number | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const lastTapAtRef = useRef<number>(0);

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
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [servedFromCache, setServedFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [repairingLinks, setRepairingLinks] = useState(false);
  const [reloadAttempt, setReloadAttempt] = useState(0);

  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [jumpInput, setJumpInput] = useState(String(Math.max(1, initialPage)));
  const [zoomScale, setZoomScale] = useState(1);
  const [livePinchScale, setLivePinchScale] = useState(1);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [fitToWidth, setFitToWidth] = useState(true);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [readingFilter, setReadingFilter] = useState<ReadingFilter>('normal');
  const [isExpanded, setIsExpanded] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [thumbnails, setThumbnails] = useState<Array<{ page: number; dataUrl: string }>>([]);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [viewTrayOpen, setViewTrayOpen] = useState(false);
  const [jumpPopoverOpen, setJumpPopoverOpen] = useState(false);

  // Smooth directional page-turn animation state
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const [slideSeq, setSlideSeq] = useState(0);
  const [exitGhost, setExitGhost] = useState<{
    id: number;
    dataUrl: string;
    dir: 1 | -1;
    w: number;
    h: number;
  } | null>(null);

  // Annotation / Multi-Color Marker Edit tools state
  const [editBarOpen, setEditBarOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ExtendedDrawTool>('none');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [markerColor, setMarkerColor] = useState<string>(MARKER_COLORS[0].hex);
  const [notePinColor, setNotePinColor] = useState<string>(NOTE_PIN_COLORS[0].hex);
  const [strokeSize, setStrokeSize] = useState<StrokeSize>('md');
  const [annotationsMap, setAnnotationsMap] = useState<PdfAnnotationsMap>(() =>
    loadPdfAnnotations(assetId)
  );
  const [activeStroke, setActiveStroke] = useState<StrokeAnnotation | null>(null);
  const [canvasCssSize, setCanvasCssSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [pendingNoteCoord, setPendingNoteCoord] = useState<{ x: number; y: number } | null>(null);
  const [noteDraftText, setNoteDraftText] = useState('');

  // Mandatory Sign Up gate for downloads
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingDownloadAction, setPendingDownloadAction] = useState<'pdf' | 'png' | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searchMatches, setSearchMatches] = useState<SearchPageMatch[]>([]);

  const [showTextView, setShowTextView] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  // Study workspace state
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

  const effectiveToken = token ?? auth?.idToken ?? null;
  const isSignedIn = Boolean(auth?.user && effectiveToken);
  const isAdmin = Boolean(auth?.adminProfile);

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
    setNotesMap(loadPdfPageNotes(assetId));
    setAnnotationsMap(loadPdfAnnotations(assetId));
    prerenderCacheRef.current.clear();
    setThumbnails([]);
  }, [assetId]);

  useEffect(() => {
    if (loading || error) return;
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pendingStudySecondsRef.current += 1;
      if (pendingStudySecondsRef.current >= 120) flushStudyProgress();
    }, 1000);
    return () => {
      window.clearInterval(id);
      flushStudyProgress();
    };
  }, [loading, error, flushStudyProgress]);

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
        if (timerSettings.soundEnabled) playStudyTimerChime();
        if (timerPhase === 'focus') {
          const nextSettings = { ...timerSettings, completedSessions: timerSettings.completedSessions + 1 };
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

  const handleSafeClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    flushStudyProgress();
    try {
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    } catch {
      // ignore
    }
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore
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
    };
  }, []);

  // Fast PDF Loader with Client LRU Cache & Streaming Progress
  useEffect(() => {
    let active = true;
    const abortCtrl = new AbortController();
    setLoading(true);
    setLoadProgress(0);
    setError(null);
    setErrorCode(null);
    pageTextCacheRef.current.clear();
    prerenderCacheRef.current.clear();

    const loadPdf = async () => {
      try {
        const result = await fetchPdfBytesFast({
          assetId,
          token: effectiveToken,
          getFreshToken: getFreshTokenRef.current,
          forceRefresh: reloadAttempt > 0,
          onProgress: (pct) => {
            if (active) setLoadProgress(pct);
          },
          signal: abortCtrl.signal,
        });
        if (!active) return;
        setServedFromCache(result.fromCache);

        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(result.bytes) });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (!active) {
          loadingTaskRef.current = null;
          void Promise.resolve(doc.cleanup?.()).catch(() => {});
          void Promise.resolve(loadingTask.destroy()).catch(() => {});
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
        if (!active || (err instanceof Error && err.name === 'AbortError')) return;
        const maybeResp = (err as { response?: Response })?.response;
        if (maybeResp) {
          const parsed = await readSafeJsonResponse<Record<string, unknown>>(maybeResp, 'PDF file');
          const code = typeof parsed.data?.code === 'string' ? parsed.data.code : null;
          const formatted = formatPdfLoadErrorMessage(maybeResp.status, parsed.data, parsed.isHtml);
          setErrorCode(code);
          setError(formatted);
          void reportPdfOpenError({
            assetId,
            code: (code as PdfErrorCode) || (maybeResp.status === 404 ? 'ASSET_NOT_FOUND' : maybeResp.status === 403 ? 'DRAFT_OR_RESTRICTED' : 'UPSTREAM_STORAGE_ERROR'),
            message: formatted,
            httpStatus: maybeResp.status,
            title,
            subjectId,
          });
        } else {
          const fallbackMsg =
            err instanceof Error
              ? err.message
              : 'Unable to render this PDF file. It may be corrupted or unsupported.';
          setError(fallbackMsg);
          void reportPdfOpenError({
            assetId,
            code: /fetch|network|load failed/i.test(fallbackMsg)
              ? 'NETWORK_ERROR'
              : 'RENDER_OR_CORRUPT_ERROR',
            message: fallbackMsg,
            title,
            subjectId,
          });
        }
        setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      abortCtrl.abort();
      try {
        renderTaskRef.current?.cancel();
        renderTaskRef.current = null;
      } catch {
        // ignore
      }
      if (loadingTaskRef.current) {
        const task = loadingTaskRef.current;
        loadingTaskRef.current = null;
        void Promise.resolve(task.destroy()).catch(() => {});
      }
      if (pdfDocRef.current) {
        const doc = pdfDocRef.current;
        pdfDocRef.current = null;
        void Promise.resolve(doc.cleanup?.()).catch(() => {});
        if (doc.loadingTask && typeof doc.loadingTask.destroy === 'function') {
          void Promise.resolve(doc.loadingTask.destroy()).catch(() => {});
        }
      }
    };
  }, [assetId, effectiveToken, reloadAttempt]);

  const computePageRenderMetrics = useCallback(
    (page: pdfjsLib.PDFPageProxy) => {
      const baseViewport = page.getViewport({ scale: 1, rotation });
      const containerWidth = Math.max(280, (canvasWrapRef.current?.clientWidth ?? 720) - 24);
      const effectiveScale = fitToWidth
        ? Math.max(0.5, Math.min(3, (containerWidth / baseViewport.width) * zoomScale))
        : Math.max(0.6, Math.min(3, zoomScale * 1.15));
      const rawDpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const viewport = page.getViewport({ scale: effectiveScale, rotation });
      const MAX_CANVAS_SIDE = 2400;
      const MAX_CANVAS_PIXELS = 4_200_000;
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
      return { viewport, dpr, effectiveScale };
    },
    [fitToWidth, zoomScale, rotation]
  );

  // Fast canvas render + silent background pre-render of adjacent pages
  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || loading || error || showTextView) return;

    let cancelled = false;
    const keyFor = (p: number) => `${p}:${fitToWidth ? 'w' : 'f'}:${zoomScale}:${rotation}`;

    const paintFromCached = (cachedCanvas: HTMLCanvasElement, cssW: number, cssH: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = cachedCanvas.width;
      canvas.height = cachedCanvas.height;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      ctx.drawImage(cachedCanvas, 0, 0);
      setCanvasCssSize({ w: cssW, h: cssH });
    };

    const prerenderPage = async (pageNum: number) => {
      if (pageNum < 1 || pageNum > doc.numPages) return;
      const key = keyFor(pageNum);
      if (prerenderCacheRef.current.has(key)) return;
      try {
        const page = await doc.getPage(pageNum);
        const { viewport, dpr } = computePageRenderMetrics(page);
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(viewport.width * dpr));
        off.height = Math.max(1, Math.floor(viewport.height * dpr));
        const offCtx = off.getContext('2d');
        if (!offCtx) return;
        await page.render({
          canvasContext: offCtx,
          canvas: off,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        }).promise;
        if (prerenderCacheRef.current.size >= MAX_PRERENDERED_PAGES) {
          const firstKey = prerenderCacheRef.current.keys().next().value;
          if (firstKey) prerenderCacheRef.current.delete(firstKey);
        }
        prerenderCacheRef.current.set(key, off);
      } catch {
        // Silent background pre-render failure is non-fatal
      }
    };

    const renderCurrent = async () => {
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

        const { viewport, dpr } = computePageRenderMetrics(page);
        const cssW = Math.max(1, Math.floor(viewport.width));
        const cssH = Math.max(1, Math.floor(viewport.height));
        const cacheKey = keyFor(currentPage);
        const cachedOff = prerenderCacheRef.current.get(cacheKey);

        if (cachedOff) {
          paintFromCached(cachedOff, cssW, cssH);
        } else {
          const ctx = canvas.getContext('2d');
          if (!ctx || cancelled) return;
          canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
          canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
          canvas.style.width = `${cssW}px`;
          canvas.style.height = `${cssH}px`;
          setCanvasCssSize({ w: cssW, h: cssH });

          const task = page.render({
            canvasContext: ctx,
            canvas,
            viewport,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          });
          renderTaskRef.current = task;
          await task.promise;
          if (renderTaskRef.current === task) renderTaskRef.current = null;
          if (cancelled) return;

          // Store current page into prerender cache
          const snap = document.createElement('canvas');
          snap.width = canvas.width;
          snap.height = canvas.height;
          snap.getContext('2d')?.drawImage(canvas, 0, 0);
          if (prerenderCacheRef.current.size >= MAX_PRERENDERED_PAGES) {
            const firstKey = prerenderCacheRef.current.keys().next().value;
            if (firstKey) prerenderCacheRef.current.delete(firstKey);
          }
          prerenderCacheRef.current.set(cacheKey, snap);
        }

        // Cache text layer
        if (!pageTextCacheRef.current.has(currentPage)) {
          const tc = await page.getTextContent();
          const joined = tc.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          pageTextCacheRef.current.set(currentPage, joined);
        }
        setCurrentPageText(pageTextCacheRef.current.get(currentPage) ?? '');

        // Silently pre-render next & previous pages for instant sliding!
        if (!cancelled) {
          window.setTimeout(() => {
            if (!cancelled) {
              void prerenderPage(currentPage + 1);
              void prerenderPage(currentPage - 1);
            }
          }, 40);
        }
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

    void renderCurrent();
    return () => {
      cancelled = true;
    };
  }, [currentPage, zoomScale, fitToWidth, rotation, isExpanded, loading, error, showTextView, computePageRenderMetrics]);

  // Lazy Thumbnail Strip builder
  useEffect(() => {
    if (!showThumbnails || !pdfDocRef.current || thumbnails.length > 0) return;
    let active = true;
    const doc = pdfDocRef.current;
    const buildThumbs = async () => {
      const cap = Math.min(doc.numPages, 24);
      const list: Array<{ page: number; dataUrl: string }> = [];
      for (let p = 1; p <= cap; p += 1) {
        if (!active) break;
        try {
          const pg = await doc.getPage(p);
          const vp = pg.getViewport({ scale: 0.22 });
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.floor(vp.width));
          c.height = Math.max(1, Math.floor(vp.height));
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          await pg.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
          list.push({ page: p, dataUrl: c.toDataURL('image/jpeg', 0.65) });
          if (active && (p % 4 === 0 || p === cap)) {
            setThumbnails([...list]);
          }
        } catch {
          // ignore thumb error
        }
      }
    };
    void buildThumbs();
    return () => {
      active = false;
    };
  }, [showThumbnails, thumbnails.length]);

  useEffect(() => {
    if (!loading && !error && numPages >= 1) {
      onPageChangeRef.current?.(currentPage, numPages);
      if (pendingStudySecondsRef.current >= 30 || currentPage >= numPages) {
        flushStudyProgress(currentPage >= numPages);
      }
    }
  }, [currentPage, numPages, loading, error, flushStudyProgress]);

  const goToPage = useCallback(
    (target: number) => {
      const clamped = clampPdfPage(target, numPages);
      setJumpInput(String(clamped));
      setAudioNotice(null);
      setSwipeOffsetX(0);
      setJumpPopoverOpen(false);
      if (clamped === currentPage) return;

      const dir: 1 | -1 = clamped > currentPage ? 1 : -1;
      setSlideDirection(dir);

      // Capture lightweight snapshot of outgoing page so it glides out smoothly while next page slides in
      const src = canvasRef.current;
      if (src && src.width > 0 && src.height > 0 && !showTextView && !loading && !error) {
        try {
          const ghostId = Date.now();
          const dataUrl = src.toDataURL('image/jpeg', 0.6);
          setExitGhost({
            id: ghostId,
            dataUrl,
            dir,
            w: canvasCssSize.w || src.clientWidth || 320,
            h: canvasCssSize.h || src.clientHeight || 420,
          });
          window.setTimeout(() => {
            setExitGhost((prev) => (prev && prev.id === ghostId ? null : prev));
          }, 340);
        } catch {
          // Non-fatal: still animate incoming page
        }
      }

      setSlideSeq((s) => s + 1);
      setCurrentPage(clamped);
    },
    [numPages, currentPage, showTextView, loading, error, canvasCssSize.w, canvasCssSize.h]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (authModalOpen) {
          setAuthModalOpen(false);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        handleSafeClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') goToPage(currentPage - 1);
      else if (e.key === 'ArrowRight') goToPage(currentPage + 1);
      else if (e.key === '+' || e.key === '=') setZoomScale((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))));
      else if (e.key === '-') setZoomScale((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentPage, goToPage, handleSafeClose, authModalOpen]);

  // Smooth Touch Gestures: Pinch-to-Zoom, Double-Tap Zoom, Horizontal Page Swipe
  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (activeTool !== 'none' || cropMode) return;
    if (e.touches.length === 2) {
      pinchStartDistRef.current = touchDistance(e.touches[0], e.touches[1]);
      pinchStartScaleRef.current = zoomScale;
      swipeStartXRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapAtRef.current < 280) {
        lastTapAtRef.current = 0;
        setZoomScale((prev) => (prev > 1.25 ? 1 : 2));
        setFitToWidth(true);
        return;
      }
      lastTapAtRef.current = now;
      if (zoomScale <= 1.08 && numPages > 1) {
        swipeStartXRef.current = e.touches[0].clientX;
        swipeStartYRef.current = e.touches[0].clientY;
      }
    }
  };

  const handleTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (activeTool !== 'none' || cropMode) return;
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const nextDist = touchDistance(e.touches[0], e.touches[1]);
      const ratio = nextDist / Math.max(10, pinchStartDistRef.current);
      setLivePinchScale(Math.max(0.6, Math.min(2.6, ratio)));
      return;
    }
    if (e.touches.length === 1 && swipeStartXRef.current !== null && swipeStartYRef.current !== null) {
      const dx = e.touches[0].clientX - swipeStartXRef.current;
      const dy = e.touches[0].clientY - swipeStartYRef.current;
      if (Math.abs(dx) > Math.abs(dy) * 1.15 && Math.abs(dx) > 8) {
        // Gentle elastic drag at first/last page boundaries
        const atStartEdge = currentPage <= 1 && dx > 0;
        const atEndEdge = currentPage >= numPages && dx < 0;
        const resisted = atStartEdge || atEndEdge ? dx * 0.25 : dx;
        setSwipeOffsetX(Math.max(-220, Math.min(220, resisted)));
      }
    }
  };

  const handleTouchEnd = () => {
    if (pinchStartDistRef.current !== null) {
      const nextZoom = Math.max(0.75, Math.min(2.5, Number((pinchStartScaleRef.current * livePinchScale).toFixed(2))));
      pinchStartDistRef.current = null;
      setLivePinchScale(1);
      setZoomScale(nextZoom);
      return;
    }
    if (swipeStartXRef.current !== null) {
      if (swipeOffsetX <= -55 && currentPage < numPages) {
        goToPage(currentPage + 1);
      } else if (swipeOffsetX >= 55 && currentPage > 1) {
        goToPage(currentPage - 1);
      } else {
        setSwipeOffsetX(0);
      }
      swipeStartXRef.current = null;
      swipeStartYRef.current = null;
    }
  };

  // ---------------- Annotation / Quick Edit Handlers ----------------
  const currentPageAnnotations = useMemo(
    () => annotationsMap[currentPage] ?? [],
    [annotationsMap, currentPage]
  );

  const commitAnnotations = useCallback(
    (nextMap: PdfAnnotationsMap) => {
      setAnnotationsMap(nextMap);
      savePdfAnnotations(assetId, nextMap);
    },
    [assetId]
  );

  const getNormalizedPoint = (e: ReactPointerEvent<SVGSVGElement>): NormalizedPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const eraseAnnotationNear = useCallback(
    (pt: NormalizedPoint) => {
      const threshold = 0.045;
      const nextItems = currentPageAnnotations.filter((ann) => {
        if (ann.kind === 'note') {
          return Math.hypot(ann.x - pt.x, ann.y - pt.y) > threshold * 1.6;
        }
        return !ann.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= threshold);
      });
      if (nextItems.length !== currentPageAnnotations.length) {
        commitAnnotations({ ...annotationsMap, [currentPage]: nextItems });
      }
    },
    [currentPageAnnotations, annotationsMap, currentPage, commitAnnotations]
  );

  const handleAnnotatePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (activeTool === 'none') return;
    e.stopPropagation();
    const pt = getNormalizedPoint(e);
    if (activeTool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      eraseAnnotationNear(pt);
      return;
    }
    if (activeTool === 'note') {
      setPendingNoteCoord(pt);
      setNoteDraftText('');
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveStroke({
      id: `ann-${Date.now()}`,
      kind: activeTool,
      color: activeTool === 'highlighter' ? markerColor : penColor,
      width: STROKE_WIDTH_MAP[activeTool][strokeSize],
      points: [pt],
    });
  };

  const handleAnnotatePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (activeTool === 'eraser' && e.buttons === 1) {
      e.stopPropagation();
      eraseAnnotationNear(getNormalizedPoint(e));
      return;
    }
    if (!activeStroke) return;
    e.stopPropagation();
    const pt = getNormalizedPoint(e);
    setActiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
  };

  const handleAnnotatePointerUp = () => {
    if (!activeStroke) return;
    if (activeStroke.points.length >= 2) {
      const nextPageItems: PageAnnotationItem[] = [...currentPageAnnotations, activeStroke];
      commitAnnotations({ ...annotationsMap, [currentPage]: nextPageItems });
    }
    setActiveStroke(null);
  };

  const handleUndoAnnotation = () => {
    if (currentPageAnnotations.length === 0) return;
    commitAnnotations({
      ...annotationsMap,
      [currentPage]: currentPageAnnotations.slice(0, -1),
    });
  };

  const handleClearPageAnnotations = () => {
    if (currentPageAnnotations.length === 0) return;
    commitAnnotations({ ...annotationsMap, [currentPage]: [] });
  };

  const handleSaveTextMarker = () => {
    if (!pendingNoteCoord || !noteDraftText.trim()) {
      setPendingNoteCoord(null);
      return;
    }
    const nextItem: PageAnnotationItem = {
      id: `note-${Date.now()}`,
      kind: 'note',
      x: pendingNoteCoord.x,
      y: pendingNoteCoord.y,
      text: noteDraftText.trim().slice(0, 140),
      color: notePinColor,
    };
    commitAnnotations({ ...annotationsMap, [currentPage]: [...currentPageAnnotations, nextItem] });
    setPendingNoteCoord(null);
    setNoteDraftText('');
  };

  // ---------------- Mandatory Sign Up Download Execution ----------------
  const executeVerifiedPdfDownload = useCallback(async () => {
    setDownloading(true);
    setDownloadNotice(null);
    try {
      let tok = effectiveToken;
      if (!tok && getFreshTokenRef.current) {
        tok = await getFreshTokenRef.current().catch(() => null);
      }
      if (!tok) {
        setPendingDownloadAction('pdf');
        setAuthModalOpen(true);
        return;
      }
      const res = await fetch(`/api/files/${encodeURIComponent(assetId)}?download=1`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.status === 401) {
        setPendingDownloadAction('pdf');
        setAuthModalOpen(true);
        return;
      }
      if (!res.ok) {
        const parsed = await readSafeJsonResponse<Record<string, unknown>>(res, 'PDF download');
        throw new Error(formatPdfLoadErrorMessage(res.status, parsed.data, parsed.isHtml));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setDownloadNotice('PDF download start ho gaya!');
    } catch (err) {
      setDownloadNotice(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  }, [assetId, effectiveToken, title]);

  const executeExportAnnotatedPng = useCallback(() => {
    const base = canvasRef.current;
    if (!base) return;
    const out = document.createElement('canvas');
    out.width = base.width;
    out.height = base.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(base, 0, 0);

    for (const ann of currentPageAnnotations) {
      if (ann.kind === 'pen' || ann.kind === 'highlighter') {
        ctx.save();
        ctx.strokeStyle = ann.color;
        ctx.globalAlpha = ann.kind === 'highlighter' ? 0.35 : 0.95;
        ctx.lineWidth = Math.max(2, ann.width * out.width);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ann.points.forEach((pt, idx) => {
          const px = pt.x * out.width;
          const py = pt.y * out.height;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `${title.replace(/[^a-zA-Z0-9_-]+/g, '_')}_p${currentPage}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setDownloadNotice(`Page ${currentPage} PNG saved!`);
  }, [currentPageAnnotations, currentPage, title]);

  const handleRequestDownload = (action: 'pdf' | 'png') => {
    if (!isSignedIn) {
      setPendingDownloadAction(action);
      setAuthModalOpen(true);
      return;
    }
    if (action === 'pdf') void executeVerifiedPdfDownload();
    else executeExportAnnotatedPng();
  };

  const handleRepairPublishedLinks = async () => {
    if (!effectiveToken) return;
    setRepairingLinks(true);
    try {
      const res = await fetch('/api/admin/assets/sync-published-links', {
        method: 'POST',
        headers: { Authorization: `Bearer ${effectiveToken}` },
      });
      if (!res.ok) throw new Error('Sync failed.');
      invalidateCachedPdf(assetId);
      setReloadAttempt((n) => n + 1);
    } catch (e) {
      setDownloadNotice(e instanceof Error ? e.message : 'Unable to sync linked PDFs.');
    } finally {
      setRepairingLinks(false);
    }
  };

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
        if (extractedOcrText.normalize('NFC').toLowerCase().includes(q)) {
          setShowTextView(true);
          setSearchNotice('Matched inside verified OCR transcript.');
        } else {
          setSearchNotice('No matches found in PDF pages or verified OCR text.');
        }
      } else if (!embeddedTextFound) {
        setSearchNotice('This scanned PDF has no embedded text layer. Ask an Admin to run OCR.');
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
    if (currentOcrPage) return currentOcrPage.readable ? currentOcrPage.text.trim() : '';
    if (numPages === 1 && extractedOcrText.trim()) return extractedOcrText.trim();
    return '';
  }, [currentPageText, currentOcrPage, numPages, extractedOcrText]);

  const handleReadCurrentPage = () => {
    if (!onStartAudio) return;
    if (pageReadableText) {
      setAudioNotice(null);
      const segs = prepareOcrPagesSpeechSegments(
        [{ pageNumber: currentPage, text: pageReadableText, language: 'Hindi', readable: true }],
        pageReadableText,
        { title }
      );
      onStartAudio(`pdf-${assetId}-p${currentPage}`, `${title} (Page ${currentPage})`, pageReadableText, undefined, segs);
      return;
    }
    setAudioNotice(`Readable text unavailable for Page ${currentPage} (status: ${ocrStatus}).`);
  };

  const progressPct = computeReadingProgressPercent(currentPage, numPages);
  const pageIsBookmarked = bookmarkedPages.includes(currentPage);
  const isPdfAudioActive = Boolean(activeAudioId?.startsWith(`pdf-${assetId}`));
  const canvasFilterClass =
    readingFilter === 'night'
      ? 'invert hue-rotate-180'
      : readingFilter === 'sepia'
      ? 'sepia-[.35] contrast-[0.96]'
      : '';

  const activePalette =
    activeTool === 'highlighter'
      ? MARKER_COLORS
      : activeTool === 'note'
      ? NOTE_PIN_COLORS
      : PEN_COLORS;
  const activeColorValue =
    activeTool === 'highlighter'
      ? markerColor
      : activeTool === 'note'
      ? notePinColor
      : penColor;

  const setActiveColorValue = (hex: string) => {
    if (activeTool === 'highlighter') setMarkerColor(hex);
    else if (activeTool === 'note') setNotePinColor(hex);
    else setPenColor(hex);
  };

  return (
    <div
      ref={modalRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Reader: ${title}`}
      className={`fixed inset-0 z-50 flex flex-col bg-slate-950/95 h-[100dvh] ${
        isExpanded ? 'p-0' : 'p-0 sm:p-3'
      }`}
    >
      <div
        className={`relative flex flex-col flex-1 min-h-0 bg-white dark:bg-slate-900 overflow-hidden shadow-2xl ${
          isExpanded
            ? 'rounded-none border-0'
            : 'rounded-none sm:rounded-2xl sm:border border-slate-300 dark:border-slate-700 max-w-6xl w-full mx-auto'
        }`}
      >
        {/* Android-First Single-Row App Bar (Close button NEVER overflows!) */}
        <header className="relative z-30 flex items-center gap-1.5 px-2 sm:px-3 h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pt-[env(safe-area-inset-top)]">
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Close PDF reader"
            className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-transform cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1 pr-1">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate leading-tight">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate">
              Page {currentPage}/{numPages} · {progressPct}% read
              {servedFromCache ? ' · Fast cache' : ''}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
              aria-label="Search inside PDF"
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                searchOpen
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileSearch className="w-5 h-5" aria-hidden="true" />
            </button>

            {allowDownload && (
              <button
                type="button"
                disabled={downloading}
                onClick={() => handleRequestDownload('pdf')}
                aria-label={isSignedIn ? 'Download PDF' : 'Sign up required to download PDF'}
                className="h-9 px-3 rounded-full bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform cursor-pointer disabled:opacity-50"
              >
                {isSignedIn ? (
                  <Download className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="hidden min-[380px]:inline">
                  {downloading ? '...' : isSignedIn ? 'PDF' : 'Save'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-expanded={moreMenuOpen}
              aria-label="More PDF options"
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                moreMenuOpen
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MoreVertical className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Overflow Menu Dropdown (Keeps top bar super clean on Android!) */}
          <AnimatePresence>
            {moreMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                role="menu"
                className="absolute right-2 top-full mt-1 z-40 w-56 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-1.5 space-y-0.5 text-sm"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowTextView((v) => !v);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ScanText className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>{showTextView ? 'Show PDF Pages' : 'OCR / Text Mode'}</span>
                </button>
                {onBookmarkPage && (
                  <button
                    type="button"
                    onClick={() => {
                      onBookmarkPage(currentPage);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Bookmark
                      className={`w-4 h-4 ${pageIsBookmarked ? 'text-amber-500 fill-amber-500' : 'text-slate-600 dark:text-slate-300'}`}
                      aria-hidden="true"
                    />
                    <span>{pageIsBookmarked ? 'Bookmarked' : `Bookmark Page ${currentPage}`}</span>
                  </button>
                )}
                {ttsEnabled && onStartAudio && (
                  <button
                    type="button"
                    onClick={() => {
                      handleReadCurrentPage();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                    <span>Read Page Aloud</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setStudySheetTab('ai');
                    setStudySheetOpen(true);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>Study Tools &amp; Timer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleToggleFullscreen();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span>{isExpanded ? 'Exit Full Screen' : 'Full Screen'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleSafeClose();
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  <span>Close Viewer</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Tiny Top Reading Progress Hairline */}
        <div className="h-0.5 bg-slate-200 dark:bg-slate-800 shrink-0">
          <div
            className="h-full bg-blue-600 dark:bg-blue-400 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {downloadNotice && (
          <div
            role="status"
            className="px-4 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2"
          >
            <span>{downloadNotice}</span>
            <button
              type="button"
              onClick={() => setDownloadNotice(null)}
              className="underline cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        {timerAlert && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-teal-50 dark:bg-teal-950/60 border-b border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-100"
          >
            <span className="font-semibold">{timerAlert}</span>
            <button
              type="button"
              onClick={handleToggleTimer}
              className="min-h-8 px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              {timerPhase === 'break' ? 'Start Break' : 'Start Focus'}
            </button>
          </div>
        )}

        {isPdfAudioActive && (audioStatus === 'playing' || audioStatus === 'paused') && (
          <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
            {onPreviousParagraph && (
              <Button variant="secondary" onClick={onPreviousParagraph} className="min-h-8 px-2 text-xs">
                Prev Para
              </Button>
            )}
            {onRepeatParagraph && (
              <Button variant="secondary" onClick={onRepeatParagraph} className="min-h-8 px-2 text-xs">
                Repeat
              </Button>
            )}
            {onNextParagraph && (
              <Button variant="secondary" onClick={onNextParagraph} className="min-h-8 px-2 text-xs">
                Next Para
              </Button>
            )}
            {audioStatus === 'playing' && onPauseAudio && (
              <Button variant="secondary" onClick={onPauseAudio} className="min-h-8 px-2 text-xs">
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            )}
            {onStopAudio && (
              <Button variant="secondary" onClick={onStopAudio} className="min-h-8 px-2 text-xs">
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}

        {audioNotice && (
          <div role="status" className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            {audioNotice}
          </div>
        )}

        {searchOpen && (
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
            <form onSubmit={(e) => void handleInPdfSearch(e)} className="flex flex-wrap gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search English or Hindi words inside PDF..."
                className="flex-1 min-w-[180px] min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <Button type="submit" variant="primary" disabled={searching} className="min-h-10">
                <span>{searching ? 'Searching...' : 'Find'}</span>
              </Button>
            </form>
            {searchNotice && <p className="text-xs text-slate-700 dark:text-slate-300">{searchNotice}</p>}
            {searchMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {searchMatches.map((m) => (
                  <button
                    key={m.pageNumber}
                    type="button"
                    onClick={() => goToPage(m.pageNumber)}
                    className={`min-h-8 px-2 rounded text-xs font-mono cursor-pointer ${
                      m.pageNumber === currentPage
                        ? 'bg-blue-700 text-white'
                        : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    p.{m.pageNumber}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Viewer Area with Swipe + Pinch Zoom + Thumbnails */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {showThumbnails && !loading && !error && (
            <aside className="w-24 sm:w-28 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-y-auto p-2 space-y-2">
              {thumbnails.length === 0 ? (
                <p className="text-[11px] text-center text-slate-500 pt-4">Loading pages...</p>
              ) : (
                thumbnails.map((th) => (
                  <button
                    key={th.page}
                    type="button"
                    onClick={() => goToPage(th.page)}
                    className={`w-full rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                      th.page === currentPage
                        ? 'border-blue-700 ring-2 ring-blue-300 dark:ring-blue-800'
                        : 'border-transparent hover:border-slate-400'
                    }`}
                  >
                    <img src={th.dataUrl} alt={`Page ${th.page}`} className="w-full block bg-white" />
                    <span className="block text-[10px] font-mono py-0.5 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300">
                      p.{th.page}
                    </span>
                  </button>
                ))
              )}
            </aside>
          )}

          <div
            ref={canvasWrapRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950 p-2 sm:p-4 flex flex-col items-center touch-pan-y"
          >
            {loading ? (
              <div className="my-auto text-center space-y-3 py-12 w-full max-w-xs" aria-busy="true">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Opening PDF at high speed...
                </p>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-700 dark:bg-blue-400 transition-all duration-150"
                    style={{ width: `${Math.max(12, loadProgress ?? 20)}%` }}
                  />
                </div>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {loadProgress !== null ? `${loadProgress}% loaded` : 'Connecting to fast cache...'}
                </p>
              </div>
            ) : error ? (
              <div
                role="alert"
                className="my-auto max-w-md rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-5 text-sm text-red-900 dark:text-red-100 space-y-3"
              >
                <p className="font-bold">PDF open nahi ho payi</p>
                <p className="text-xs leading-relaxed">{error}</p>
                <p className="text-[11px] opacity-80">
                  Is error ki soochna Admin Panel (PDF Error Alerts) ko bhej di gayi hai.
                </p>
                {errorCode === 'CLOUDINARY_PDF_BLOCKED' && (
                  <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 p-3 text-xs text-amber-950 dark:text-amber-100 space-y-1">
                    <p className="font-semibold">Quick 10-second fix (Admin):</p>
                    <p>
                      Cloudinary Console → Settings → Security → <strong>&ldquo;Allow delivery of PDF and ZIP files&rdquo;</strong> ON karke Save karein. Uske baad sabhi PDFs turant open hongi!
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      invalidateCachedPdf(assetId);
                      setReloadAttempt((n) => n + 1);
                    }}
                    className="min-h-10 text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry Loading PDF</span>
                  </Button>
                  {isAdmin && errorCode === 'DRAFT_OR_RESTRICTED' && (
                    <Button
                      variant="primary"
                      disabled={repairingLinks}
                      onClick={() => void handleRepairPublishedLinks()}
                      className="min-h-10 text-xs"
                    >
                      <span>{repairingLinks ? 'Syncing...' : 'Publish All Linked PDFs'}</span>
                    </Button>
                  )}
                  <a
                    href={buildPdfExternalViewUrl(assetId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-10 inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Direct</span>
                  </a>
                  <Button variant="secondary" onClick={handleSafeClose} className="min-h-10 text-xs">
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Close</span>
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
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/90 px-3 py-2 text-xs">
                    <span className="truncate">&ldquo;{textSelectionCandidate}&rdquo;</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingSelectionText(textSelectionCandidate);
                        setTextSelectionCandidate('');
                        setStudySheetTab('ai');
                        setStudySheetOpen(true);
                      }}
                      className="min-h-8 px-3 rounded-lg bg-blue-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ask AI</span>
                    </button>
                  </div>
                )}
                <h3 className="font-display text-base font-bold">
                  Text / OCR Layer — Page {currentPage}
                </h3>
                <p className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                  {currentPageText || currentOcrPage?.text || extractedOcrText || 'No embedded text or OCR available for this page.'}
                </p>
              </article>
            ) : (
              <div className="relative w-full flex justify-center overflow-x-clip">
                {/* Outgoing page ghost slides smoothly off-screen during page turn */}
                <AnimatePresence>
                  {exitGhost && (
                    <motion.img
                      key={exitGhost.id}
                      src={exitGhost.dataUrl}
                      alt=""
                      aria-hidden="true"
                      initial={{ x: 0, opacity: 1, scale: 1, rotate: 0 }}
                      animate={{
                        x: exitGhost.dir > 0 ? '-105%' : '105%',
                        opacity: 0.25,
                        scale: 0.94,
                        rotate: exitGhost.dir > 0 ? -2.2 : 2.2,
                      }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      style={{ width: exitGhost.w, height: exitGhost.h }}
                      className={`pointer-events-none absolute top-0 z-20 rounded-lg shadow-2xl border border-slate-300 dark:border-slate-700 bg-white object-contain ${canvasFilterClass}`}
                    />
                  )}
                </AnimatePresence>

                {/* Active Page with live finger swipe follow + directional slide-in */}
                <motion.div
                  key={slideSeq}
                  initial={
                    slideSeq === 0
                      ? false
                      : {
                          x: slideDirection > 0 ? '42%' : '-42%',
                          opacity: 0.35,
                          scale: 0.96,
                          rotate: slideDirection > 0 ? 1.4 : -1.4,
                        }
                  }
                  animate={{ x: 0, opacity: 1, scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 32, mass: 0.85 }}
                  className="relative inline-block"
                >
                  <div
                    style={{
                      transform: `translate3d(${swipeOffsetX}px, 0, 0) scale(${livePinchScale}) rotate(${swipeOffsetX * 0.015}deg)`,
                      opacity: Math.max(0.65, 1 - Math.abs(swipeOffsetX) / 480),
                      transition:
                        swipeOffsetX === 0 && livePinchScale === 1
                          ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease'
                          : 'none',
                      transformOrigin: 'top center',
                    }}
                    className="relative inline-block will-change-transform"
                  >
                    <canvas
                      ref={canvasRef}
                      aria-label={`${title} page ${currentPage} of ${numPages}`}
                      className={`rounded-lg shadow-lg border border-slate-300 dark:border-slate-700 bg-white max-w-none block ${canvasFilterClass}`}
                    />

                    {/* Normalized Annotation SVG Layer */}
                    {canvasCssSize.w > 0 && (
                      <svg
                        width={canvasCssSize.w}
                        height={canvasCssSize.h}
                        viewBox="0 0 1 1"
                        preserveAspectRatio="none"
                        onPointerDown={handleAnnotatePointerDown}
                        onPointerMove={handleAnnotatePointerMove}
                        onPointerUp={handleAnnotatePointerUp}
                        onPointerCancel={handleAnnotatePointerUp}
                        className={`absolute inset-0 ${
                          activeTool !== 'none'
                            ? 'pointer-events-auto cursor-crosshair touch-none'
                            : 'pointer-events-none'
                        }`}
                      >
                        {[...currentPageAnnotations, ...(activeStroke ? [activeStroke] : [])].map((ann) => {
                          if (ann.kind === 'pen' || ann.kind === 'highlighter') {
                            const d = ann.points
                              .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                              .join(' ');
                            return (
                              <path
                                key={ann.id}
                                d={d}
                                fill="none"
                                stroke={ann.color}
                                strokeWidth={ann.width}
                                strokeOpacity={ann.kind === 'highlighter' ? 0.38 : 0.95}
                                strokeLinecap={ann.kind === 'highlighter' ? 'butt' : 'round'}
                                strokeLinejoin="round"
                              />
                            );
                          }
                          return null;
                        })}
                      </svg>
                    )}

                    {/* Sticky Note Markers (with custom chosen color!) */}
                    {currentPageAnnotations
                      .filter((a): a is Extract<PageAnnotationItem, { kind: 'note' }> => a.kind === 'note')
                      .map((note) => (
                        <div
                          key={note.id}
                          style={{
                            left: `${note.x * 100}%`,
                            top: `${note.y * 100}%`,
                            backgroundColor: note.color || '#fef08a',
                          }}
                          className="absolute -translate-x-1/2 -translate-y-full max-w-[165px] rounded-md text-slate-900 border border-slate-900/20 shadow-md px-2 py-1 text-[11px] leading-tight pointer-events-auto"
                        >
                          {note.text}
                        </div>
                      ))}

                    {pendingNoteCoord && (
                      <div
                        style={{
                          left: `${Math.min(72, pendingNoteCoord.x * 100)}%`,
                          top: `${Math.min(78, pendingNoteCoord.y * 100)}%`,
                        }}
                        className="absolute z-20 w-52 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl p-2.5 space-y-2"
                      >
                        <textarea
                          rows={2}
                          value={noteDraftText}
                          onChange={(e) => setNoteDraftText(e.target.value)}
                          placeholder="Short note (e.g. VVI formula)"
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs bg-white dark:bg-slate-950"
                          autoFocus
                        />
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {NOTE_PIN_COLORS.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                onClick={() => setNotePinColor(c.hex)}
                                aria-label={`Note color ${c.label}`}
                                style={{ backgroundColor: c.hex }}
                                className={`w-5 h-5 rounded-full border border-slate-400 cursor-pointer ${
                                  notePinColor === c.hex ? 'ring-2 ring-blue-700 ring-offset-1' : ''
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPendingNoteCoord(null)}
                              className="px-2 py-1 text-[11px] underline cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handleSaveTextMarker}
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Pin
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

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
                </motion.div>

                {/* Live Directional Swipe Hint Badge */}
                {Math.abs(swipeOffsetX) > 28 && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-40 px-3 py-2 rounded-full bg-slate-900/85 text-white text-xs font-bold shadow-xl flex items-center gap-1 ${
                      swipeOffsetX < 0 ? 'right-3' : 'left-3'
                    }`}
                  >
                    {swipeOffsetX < 0 ? (
                      <>
                        <span>{currentPage < numPages ? `Page ${currentPage + 1}` : 'Last'}</span>
                        <ChevronRight className="w-4 h-4" />
                      </>
                    ) : (
                      <>
                        <ChevronLeft className="w-4 h-4" />
                        <span>{currentPage > 1 ? `Page ${currentPage - 1}` : 'First'}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Multi-Color Marker / Pen / Eraser Tray (Android Thumb-Friendly) */}
        <AnimatePresence>
          {editBarOpen && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.18 }}
              className="relative z-30 border-t border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 px-3 py-2.5 space-y-2.5 shadow-lg"
            >
              {/* Row 1: Tool Selector + Undo / Clear / Save PNG */}
              <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTool(activeTool === 'highlighter' ? 'none' : 'highlighter')}
                    className={`min-h-9 px-3 rounded-full inline-flex items-center gap-1 text-xs font-bold cursor-pointer ${
                      activeTool === 'highlighter'
                        ? 'bg-amber-400 text-slate-950 shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Marker</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool(activeTool === 'pen' ? 'none' : 'pen')}
                    className={`min-h-9 px-3 rounded-full inline-flex items-center gap-1 text-xs font-bold cursor-pointer ${
                      activeTool === 'pen'
                        ? 'bg-blue-700 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool(activeTool === 'note' ? 'none' : 'note')}
                    className={`min-h-9 px-3 rounded-full inline-flex items-center gap-1 text-xs font-bold cursor-pointer ${
                      activeTool === 'note'
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool(activeTool === 'eraser' ? 'none' : 'eraser')}
                    aria-label="Eraser tool"
                    className={`min-h-9 px-2.5 rounded-full inline-flex items-center gap-1 text-xs font-bold cursor-pointer ${
                      activeTool === 'eraser'
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={currentPageAnnotations.length === 0}
                    onClick={handleUndoAnnotation}
                    aria-label="Undo last mark"
                    className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={currentPageAnnotations.length === 0}
                    onClick={handleClearPageAnnotations}
                    aria-label="Clear page marks"
                    className="w-9 h-9 rounded-full bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestDownload('png')}
                    aria-label="Save annotated page as PNG"
                    className="min-h-9 px-2.5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
                  >
                    <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">PNG</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Rich Multi-Color Swatches + Stroke Size (S / M / L) */}
              {activeTool !== 'eraser' && (
                <div className="flex items-center justify-between gap-3">
                  <div
                    role="group"
                    aria-label={activeTool === 'highlighter' ? 'Marker colors' : 'Pen colors'}
                    className="flex items-center gap-2 overflow-x-auto py-0.5 pr-1"
                  >
                    {activePalette.map((swatch) => {
                      const selected = activeColorValue === swatch.hex;
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() => {
                            if (activeTool === 'none') setActiveTool('highlighter');
                            setActiveColorValue(swatch.hex);
                          }}
                          aria-label={`${swatch.label} color`}
                          title={swatch.label}
                          style={{ backgroundColor: swatch.hex }}
                          className={`w-7 h-7 shrink-0 rounded-full border border-slate-900/20 transition-transform cursor-pointer ${
                            selected
                              ? 'scale-110 ring-2 ring-offset-2 ring-blue-700 dark:ring-blue-400'
                              : 'hover:scale-105'
                          }`}
                        />
                      );
                    })}
                  </div>

                  {(activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'none') && (
                    <div className="flex items-center gap-1 shrink-0 bg-slate-100 dark:bg-slate-800 rounded-full p-0.5">
                      {(['sm', 'md', 'lg'] as StrokeSize[]).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setStrokeSize(sz)}
                          aria-label={`Stroke size ${sz}`}
                          className={`w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
                            strokeSize === sz
                              ? 'bg-white dark:bg-slate-950 shadow-sm'
                              : 'hover:bg-white/60 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span
                            className="rounded-full bg-slate-900 dark:bg-slate-100 block"
                            style={{
                              width: sz === 'sm' ? 5 : sz === 'md' ? 9 : 13,
                              height: sz === 'sm' ? 5 : sz === 'md' ? 9 : 13,
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Collapsible Zoom / Rotate / Eye-Care View Drawer */}
        <AnimatePresence>
          {viewTrayOpen && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.16 }}
              className="relative z-30 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 space-y-2.5 shadow-lg text-xs"
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                  aria-label="Zoom out"
                  className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" aria-hidden="true" />
                </button>
                <input
                  type="range"
                  min={75}
                  max={250}
                  step={5}
                  value={Math.round(zoomScale * 100)}
                  onChange={(e) => {
                    setFitToWidth(true);
                    setZoomScale(Number(e.target.value) / 100);
                  }}
                  aria-label="Zoom percentage slider"
                  className="flex-1 accent-blue-700 cursor-pointer"
                />
                <span className="font-mono font-bold w-11 text-center tabular-nums">
                  {Math.round(zoomScale * livePinchScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  aria-label="Zoom in"
                  className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFitToWidth(true);
                      setZoomScale(1);
                    }}
                    className="min-h-9 px-3 rounded-full bg-slate-100 dark:bg-slate-800 font-semibold cursor-pointer"
                  >
                    Fit Width
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
                    className="min-h-9 px-3 rounded-full bg-slate-100 dark:bg-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Rotate</span>
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-full">
                  {(['normal', 'sepia', 'night'] as ReadingFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReadingFilter(f)}
                      aria-label={`Reading filter ${f}`}
                      className={`min-h-8 px-2.5 rounded-full font-semibold capitalize inline-flex items-center gap-1 cursor-pointer ${
                        readingFilter === f
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {f === 'night' ? (
                        <Moon className="w-3 h-3" aria-hidden="true" />
                      ) : f === 'normal' ? (
                        <Sun className="w-3 h-3" aria-hidden="true" />
                      ) : null}
                      <span>{f}</span>
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick Page Jump Popover */}
        {jumpPopoverOpen && (
          <form
            onSubmit={handleJumpSubmit}
            className="absolute bottom-16 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl px-3 py-1.5"
          >
            <input
              type="number"
              min={1}
              max={numPages}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              aria-label="Jump to page number"
              autoFocus
              className="w-16 min-h-9 px-2 rounded-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center font-mono text-sm tabular-nums"
            />
            <span className="text-xs font-mono text-slate-500">/ {numPages}</span>
            <Button type="submit" variant="primary" className="min-h-9 px-3 text-xs rounded-full">
              Go
            </Button>
          </form>
        )}

        {/* Android Thumb-Friendly Bottom Control Bar */}
        <footer className="relative z-30 shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 py-1.5 pb-[max(env(safe-area-inset-bottom),0.5rem)] flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={loading || currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              aria-label="Previous PDF page"
              className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center disabled:opacity-35 active:scale-95 transition-transform cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setJumpPopoverOpen((v) => !v)}
              aria-label="Jump to page"
              className="min-h-10 px-2.5 rounded-full bg-slate-100 dark:bg-slate-800 font-mono text-xs font-bold tabular-nums cursor-pointer whitespace-nowrap"
            >
              {currentPage} / {numPages}
            </button>

            <button
              type="button"
              disabled={loading || currentPage >= numPages}
              onClick={() => goToPage(currentPage + 1)}
              aria-label="Next PDF page"
              className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 inline-flex items-center justify-center disabled:opacity-35 active:scale-95 transition-transform cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setViewTrayOpen(false);
                setEditBarOpen((prev) => {
                  const next = !prev;
                  if (next && activeTool === 'none') setActiveTool('highlighter');
                  if (!next) setActiveTool('none');
                  return next;
                });
              }}
              aria-label="Marker and annotation colors"
              className={`min-h-10 px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                editBarOpen
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
              }`}
            >
              <Highlighter className="w-4 h-4" aria-hidden="true" />
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-900/30"
                style={{
                  backgroundColor:
                    activeTool === 'pen' ? penColor : activeTool === 'note' ? notePinColor : markerColor,
                }}
                aria-hidden="true"
              />
              <span className="hidden min-[380px]:inline">Marker</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditBarOpen(false);
                setActiveTool('none');
                setViewTrayOpen((v) => !v);
              }}
              aria-label="Zoom, rotate and reading filter"
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                viewTrayOpen
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowThumbnails((v) => !v)}
              aria-label="Toggle page thumbnails"
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                showThumbnails
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
              }`}
            >
              <LayoutGrid className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </footer>

        {!loading && !error && !cropMode && !studySheetOpen && !editBarOpen && !viewTrayOpen && (
          <div className="hidden sm:block">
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
          </div>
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
            onStartAudio ? (id, heading, text) => onStartAudio(id, heading, text) : undefined
          }
          onStopAudio={onStopAudio}
          isSpeakingId={audioStatus === 'playing' ? activeAudioId : null}
        />

        <AuthRequiredDownloadModal
          open={authModalOpen}
          title={title}
          onClose={() => {
            setAuthModalOpen(false);
            setPendingDownloadAction(null);
          }}
          onAuthenticated={() => {
            setAuthModalOpen(false);
            const action = pendingDownloadAction;
            setPendingDownloadAction(null);
            window.setTimeout(() => {
              if (action === 'pdf') void executeVerifiedPdfDownload();
              else if (action === 'png') executeExportAnnotatedPng();
            }, 350);
          }}
        />
      </div>
    </div>
  );
}
