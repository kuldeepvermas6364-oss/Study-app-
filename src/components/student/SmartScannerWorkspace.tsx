import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Crop,
  FilePlus2,
  FileText,
  FolderOpen,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  deleteStudentSavedScan,
  fetchScannerServiceStatus,
  fetchStudentSavedScans,
  runScannerPageOcr,
  saveStudentScan,
  solveScannedQuestion,
  updateStudentSavedScan,
  type ScannerServiceStatusResponse,
} from '../../services/apiClient.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import {
  buildAccessibleScanSpeechScript,
  combineScannedPagesText,
  DEFAULT_IMAGE_TRANSFORM,
  filterSavedScans,
  SCAN_CATEGORY_LABELS,
} from '../../shared/domain/scanner.ts';
import { prepareSpeechSegments, type SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import type {
  Chapter,
  ClassLevel,
  EducationBoard,
  LearningMode,
  StudyNote,
  Subject,
} from '../../shared/types/academic.ts';
import type { AccessibilityPreferences, AudioSourceType } from '../../shared/types/accessibility.ts';
import type { AiLanguage, AiToolMode } from '../../shared/types/ai.ts';
import type {
  SavedScanDocument,
  SavedScanPageRecord,
  ScanCaptureCategory,
  ScanImageTransform,
  ScannedPageItem,
  ScanVisualSolveResponse,
} from '../../shared/types/scanner.ts';
import {
  captureVideoFrameToDataUrl,
  isCameraCaptureSupported,
  readImageFileAsDataUrl,
  startRearCameraStream,
  stopCameraStream,
  transformScanImage,
} from '../../utils/imageProcessing.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

interface SmartScannerWorkspaceProps {
  mode: LearningMode;
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  boards: EducationBoard[];
  subjects: Subject[];
  chapters: Chapter[];
  notes: StudyNote[];
  selectedBoardId: string;
  selectedClass: ClassLevel;
  selectedStreamId: string;
  audioState: CoordinatedAudioState;
  onStartAudio: (
    id: string,
    title?: string,
    text?: string,
    audioUrl?: string,
    sourceType?: AudioSourceType,
    segments?: SpeechSegment[]
  ) => void;
  onPauseAudio: () => void;
  onResumeAudio?: () => void;
  onStopAudio: () => void;
  onPreviousParagraph?: () => void;
  onNextParagraph?: () => void;
  onRepeatParagraph?: () => void;
  onSendToAiAssistant?: (payload: {
    toolMode: AiToolMode;
    title: string;
    materialText: string;
    subjectId?: string;
    chapterId?: string;
  }) => void;
  onOpenProfile: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

const CROP_PRESETS: Array<{
  label: string;
  rect: ScanImageTransform['cropRect'];
}> = [
  { label: 'Full Frame', rect: { xPct: 0, yPct: 0, wPct: 100, hPct: 100 } },
  { label: 'Center Focus (80%)', rect: { xPct: 10, yPct: 10, wPct: 80, hPct: 80 } },
  { label: 'Top Half', rect: { xPct: 0, yPct: 0, wPct: 100, hPct: 52 } },
  { label: 'Bottom Half', rect: { xPct: 0, yPct: 48, wPct: 100, hPct: 52 } },
];

function extractBase64Parts(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { mimeType: 'image/jpeg', base64: dataUrl };
  }
  return { mimeType: match[1], base64: match[2] };
}

export function SmartScannerWorkspace({
  mode,
  prefs,
  highContrast,
  boards,
  subjects,
  chapters,
  selectedBoardId,
  selectedClass,
  selectedStreamId,
  audioState,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onPreviousParagraph,
  onNextParagraph,
  onRepeatParagraph,
  onSendToAiAssistant,
  onOpenProfile,
  onAnnounce,
}: SmartScannerWorkspaceProps) {
  const { user, getFreshToken } = useAuth();
  const accentBtn = mode === 'audio' ? 'audio' : 'primary';

  const [serviceStatus, setServiceStatus] = useState<ScannerServiceStatusResponse | null>(null);
  const [category, setCategory] = useState<ScanCaptureCategory>('textbook_page');
  const [language, setLanguage] = useState<AiLanguage>(
    prefs.speechLanguage === 'hi-IN' ? 'hi' : 'en'
  );
  const [subjectId, setSubjectId] = useState<string>(subjects[0]?.id || '');
  const [chapterId, setChapterId] = useState<string>('');
  const [scanTitle, setScanTitle] = useState<string>('');

  // Camera state (never starts automatically; tracks strictly stopped on close/unmount/capture)
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [retakeTargetId, setRetakeTargetId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Pages state
  const [pages, setPages] = useState<ScannedPageItem[]>([]);
  const [activePageId, setActivePageId] = useState<string>('');
  const [editingOriginalView, setEditingOriginalView] = useState<'corrected' | 'original'>('corrected');

  // OCR & Visual Solver execution
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgressLabel, setOcrProgressLabel] = useState<string>('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [studentSolveQuestion, setStudentSolveQuestion] = useState('');
  const [solveBusy, setSolveBusy] = useState(false);
  const [visualSolution, setVisualSolution] = useState<ScanVisualSolveResponse | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);

  // Saved Scans Library
  const [savedScans, setSavedScans] = useState<SavedScanDocument[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [savingScan, setSavingScan] = useState(false);
  const [submitForReview, setSubmitForReview] = useState(false);
  const [activeSavedScanId, setActiveSavedScanId] = useState<string>('');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [librarySubjectFilter, setLibrarySubjectFilter] = useState('');
  const [renamingScanId, setRenamingScanId] = useState<string>('');
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [copiedCombined, setCopiedCombined] = useState(false);

  const selectedBoard = boards.find((b) => b.id === selectedBoardId);
  const activeSubject = subjects.find((s) => s.id === subjectId);
  const filteredChapters = useMemo(
    () => chapters.filter((c) => !subjectId || c.subjectId === subjectId),
    [chapters, subjectId]
  );
  const activeChapter = filteredChapters.find((c) => c.id === chapterId);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? pages[0] ?? null,
    [pages, activePageId]
  );

  const combinedText = useMemo(() => {
    const ocrResults = pages
      .map((p) => p.ocrResult)
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
    return combineScannedPagesText(ocrResults);
  }, [pages]);

  const filteredSavedScans = useMemo(
    () =>
      filterSavedScans(savedScans, {
        query: libraryQuery,
        subjectId: librarySubjectFilter || undefined,
      }),
    [savedScans, libraryQuery, librarySubjectFilter]
  );

  const loadScannerCapabilities = useCallback(async () => {
    try {
      const status = await fetchScannerServiceStatus();
      setServiceStatus(status);
    } catch {
      // Non-blocking
    }
  }, []);

  const loadSavedScans = useCallback(async () => {
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      setSavedScans([]);
      return;
    }
    setLoadingSaved(true);
    try {
      const res = await fetchStudentSavedScans(token);
      setSavedScans(res.scans);
    } catch {
      // Ignore transient error
    } finally {
      setLoadingSaved(false);
    }
  }, [getFreshToken]);

  useEffect(() => {
    void loadScannerCapabilities();
    void loadSavedScans();
  }, [loadScannerCapabilities, loadSavedScans, user]);

  // Guaranteed camera stream cleanup on unmount
  useEffect(() => {
    return () => {
      stopCameraStream(streamRef.current);
      streamRef.current = null;
      ocrAbortRef.current?.abort();
    };
  }, []);

  const closeCamera = useCallback(() => {
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setRetakeTargetId(null);
  }, []);

  const handleOpenCamera = async (replacePageId?: string) => {
    setCameraError(null);
    setRetakeTargetId(replacePageId ?? null);
    try {
      const stream = await startRearCameraStream();
      streamRef.current = stream;
      setCameraOpen(true);
      onAnnounce('Camera preview opened. Position the study page steadily and press Capture Page.', 'navigation');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to start camera.';
      setCameraError(msg);
      onAnnounce(msg, 'critical');
    }
  };

  const addOrReplacePageFromDataUrl = useCallback(
    async (rawDataUrl: string, replaceId?: string | null) => {
      const baseTransform: ScanImageTransform = {
        ...DEFAULT_IMAGE_TRANSFORM,
        cropRect: { ...DEFAULT_IMAGE_TRANSFORM.cropRect },
      };
      const processed = await transformScanImage(rawDataUrl, baseTransform);

      setPages((prev) => {
        if (replaceId) {
          return prev.map((p) =>
            p.id === replaceId
              ? {
                  ...p,
                  category,
                  originalDataUrl: rawDataUrl,
                  processedDataUrl: processed.processedDataUrl,
                  mimeType: processed.mimeType,
                  width: processed.width,
                  height: processed.height,
                  transform: baseTransform,
                  qualityReport: processed.qualityReport,
                  ocrResult: undefined,
                }
              : p
          );
        }
        const nextId = `pg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const nextItem: ScannedPageItem = {
          id: nextId,
          pageNumber: prev.length + 1,
          category,
          originalDataUrl: rawDataUrl,
          processedDataUrl: processed.processedDataUrl,
          mimeType: processed.mimeType,
          width: processed.width,
          height: processed.height,
          transform: baseTransform,
          qualityReport: processed.qualityReport,
        };
        setActivePageId(nextId);
        return [...prev, nextItem];
      });

      onAnnounce(
        `Page captured (${processed.qualityReport.overallStatus} quality). ${processed.qualityReport.summary}`,
        'navigation'
      );
    },
    [category, onAnnounce]
  );

  const handleCaptureCameraFrame = async () => {
    if (!videoRef.current) return;
    try {
      const { dataUrl } = captureVideoFrameToDataUrl(videoRef.current);
      const targetId = retakeTargetId;
      closeCamera();
      await addOrReplacePageFromDataUrl(dataUrl, targetId);
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Capture failed.');
    }
  };

  const handleUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setOcrError(null);
    for (const file of files.slice(0, 10)) {
      try {
        const dataUrl = await readImageFileAsDataUrl(file);
        await addOrReplacePageFromDataUrl(dataUrl, null);
      } catch (err: unknown) {
        setOcrError(
          err instanceof Error ? err.message : `Unable to load image "${file.name}".`
        );
      }
    }
  };

  const applyTransformToActivePage = async (nextTransform: ScanImageTransform) => {
    if (!activePage) return;
    try {
      const processed = await transformScanImage(activePage.originalDataUrl, nextTransform);
      setPages((prev) =>
        prev.map((p) =>
          p.id === activePage.id
            ? {
                ...p,
                transform: nextTransform,
                processedDataUrl: processed.processedDataUrl,
                mimeType: processed.mimeType,
                width: processed.width,
                height: processed.height,
                qualityReport: processed.qualityReport,
              }
            : p
        )
      );
    } catch (err: unknown) {
      setOcrError(err instanceof Error ? err.message : 'Unable to apply image adjustment.');
    }
  };

  const handleMovePage = (pageId: string, delta: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy.map((pg, i) => ({
        ...pg,
        pageNumber: i + 1,
        ocrResult: pg.ocrResult ? { ...pg.ocrResult, pageNumber: i + 1 } : undefined,
      }));
    });
  };

  const handleRemovePage = (pageId: string) => {
    setPages((prev) => {
      const next = prev
        .filter((p) => p.id !== pageId)
        .map((pg, i) => ({
          ...pg,
          pageNumber: i + 1,
          ocrResult: pg.ocrResult ? { ...pg.ocrResult, pageNumber: i + 1 } : undefined,
        }));
      if (activePageId === pageId) {
        setActivePageId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const runOcrForPages = async (onlyPageId?: string) => {
    if (pages.length === 0) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      onAnnounce('Please sign in to your Student Account before running OCR.', 'critical');
      onOpenProfile();
      return;
    }

    const targets = onlyPageId
      ? pages.filter((p) => p.id === onlyPageId)
      : pages.filter((p) => !p.ocrResult || p.ocrResult.status === 'failed');

    if (targets.length === 0) {
      setStatusMessage('All captured pages already have OCR output. Re-run a page individually if needed.');
      return;
    }

    const abortController = new AbortController();
    ocrAbortRef.current = abortController;
    setOcrBusy(true);
    setOcrError(null);
    setStatusMessage('');

    try {
      for (let i = 0; i < targets.length; i += 1) {
        if (abortController.signal.aborted) break;
        const target = targets[i];
        setOcrProgressLabel(`Extracting Page ${target.pageNumber} (${i + 1} of ${targets.length})...`);
        const { mimeType, base64 } = extractBase64Parts(target.processedDataUrl);

        try {
          const res = await runScannerPageOcr(
            token,
            {
              imageBase64: base64,
              mimeType,
              pageNumber: target.pageNumber,
              category: target.category,
              language,
              boardName: selectedBoard?.name || selectedBoard?.code,
              classLevel: selectedClass,
              subjectName: activeSubject?.name,
              chapterTitle: activeChapter?.title,
            },
            abortController.signal
          );

          setPages((prev) =>
            prev.map((pg) => (pg.id === target.id ? { ...pg, ocrResult: res.pageResult } : pg))
          );
        } catch (err: unknown) {
          if (err instanceof Error && err.name === 'AbortError') break;
          const msg = err instanceof Error ? err.message : 'OCR failed on this page.';
          setPages((prev) =>
            prev.map((pg) =>
              pg.id === target.id
                ? {
                    ...pg,
                    ocrResult: {
                      pageNumber: pg.pageNumber,
                      status: 'failed',
                      readable: false,
                      detectedLanguage: language === 'hi' ? 'Hindi' : 'English',
                      contentKind: 'mixed',
                      confidenceScore: 0,
                      originalExtractedText: pg.ocrResult?.originalExtractedText ?? '',
                      correctedText: pg.ocrResult?.correctedText ?? '',
                      accessibleImageDescription: '',
                      diagramComponents: [],
                      diagramRelationships: [],
                      formulasAndEquations: [],
                      stepByStepSolution: [],
                      examImportantPoints: [],
                      errorMessage: msg,
                      spokenScript: msg,
                    },
                  }
                : pg
            )
          );
          setOcrError(`Page ${target.pageNumber}: ${msg}`);
        }
      }
      onAnnounce('OCR processing finished. Review extracted text and image descriptions.', 'navigation');
    } finally {
      setOcrBusy(false);
      setOcrProgressLabel('');
      ocrAbortRef.current = null;
    }
  };

  const handleCancelOcr = () => {
    ocrAbortRef.current?.abort();
    setOcrBusy(false);
    setOcrProgressLabel('');
    onAnnounce('Stopped remaining OCR pages. Earlier pages were preserved.', 'playback');
  };

  const handleUpdateCorrectedText = (pageId: string, nextText: string) => {
    setPages((prev) =>
      prev.map((pg) => {
        if (pg.id !== pageId) return pg;
        const base = pg.ocrResult ?? {
          pageNumber: pg.pageNumber,
          status: 'completed' as const,
          readable: true,
          detectedLanguage: language === 'hi' ? 'Hindi' : 'English',
          contentKind: 'mixed' as const,
          confidenceScore: 100,
          originalExtractedText: '',
          correctedText: nextText,
          accessibleImageDescription: '',
          diagramComponents: [],
          diagramRelationships: [],
          formulasAndEquations: [],
          stepByStepSolution: [],
          examImportantPoints: [],
          spokenScript: '',
        };
        const updatedOcr = { ...base, correctedText: nextText, readable: nextText.trim().length > 0 };
        updatedOcr.spokenScript = buildAccessibleScanSpeechScript(updatedOcr, language);
        return { ...pg, ocrResult: updatedOcr };
      })
    );
  };

  const handleSolveWithAi = async () => {
    if (pages.length === 0) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      onAnnounce('Please sign in to solve or explain scanned questions with AI.', 'critical');
      onOpenProfile();
      return;
    }

    setSolveBusy(true);
    setOcrError(null);
    try {
      const payloadImages = pages.slice(0, 4).map((pg) => {
        const { mimeType, base64 } = extractBase64Parts(pg.processedDataUrl);
        return {
          imageBase64: base64,
          mimeType,
          pageNumber: pg.pageNumber,
        };
      });

      const res = await solveScannedQuestion(token, {
        images: payloadImages,
        correctedOcrText: combinedText.combinedCorrectedText,
        studentQuestion: studentSolveQuestion.trim() || undefined,
        language,
        boardId: selectedBoardId,
        boardName: selectedBoard?.name || selectedBoard?.code,
        classLevel: selectedClass,
        subjectId: activeSubject?.id,
        subjectName: activeSubject?.name,
        chapterId: activeChapter?.id,
        chapterTitle: activeChapter?.title,
      });

      setVisualSolution(res.solution);
      onAnnounce(
        `AI visual explanation ready for ${res.solution.inferredSubject}.`,
        'navigation'
      );
      if (prefs.ttsEnabled && prefs.aiVoiceRepliesEnabled && prefs.autoSpeakAiReplies) {
        const spokenSolution = res.solution.accessibleSpokenSummary || res.solution.answerMarkdown;
        const solTrackId = activePage
          ? `scan-solution-${activePage.id}`
          : `scan-solution-${Date.now()}`;
        handleSpeakText(solTrackId, `Solution: ${res.solution.inferredSubject}`, spokenSolution);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to generate visual explanation.';
      setOcrError(msg);
      onAnnounce(msg, 'critical');
    } finally {
      setSolveBusy(false);
    }
  };

  const handleSaveScanToLibrary = async () => {
    if (pages.length === 0) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      onAnnounce('Sign in to save scanned pages privately to your VidyaSetu library.', 'critical');
      onOpenProfile();
      return;
    }

    setSavingScan(true);
    setOcrError(null);
    try {
      const savedPages: SavedScanPageRecord[] = pages.map((pg) => ({
        pageNumber: pg.pageNumber,
        category: pg.category,
        imageDataUrl: pg.processedDataUrl,
        mimeType: pg.mimeType,
        ocrStatus: pg.ocrResult?.status ?? 'pending',
        detectedLanguage: pg.ocrResult?.detectedLanguage ?? (language === 'hi' ? 'Hindi' : 'English'),
        contentKind: pg.ocrResult?.contentKind ?? 'mixed',
        confidenceScore: pg.ocrResult?.confidenceScore ?? 0,
        originalExtractedText: pg.ocrResult?.originalExtractedText ?? '',
        correctedText: pg.ocrResult?.correctedText ?? '',
        accessibleImageDescription: pg.ocrResult?.accessibleImageDescription ?? '',
        diagramComponents: pg.ocrResult?.diagramComponents ?? [],
        diagramRelationships: pg.ocrResult?.diagramRelationships ?? [],
        formulasAndEquations: pg.ocrResult?.formulasAndEquations ?? [],
        stepByStepSolution: pg.ocrResult?.stepByStepSolution ?? [],
        finalAnswer: pg.ocrResult?.finalAnswer,
        examImportantPoints: pg.ocrResult?.examImportantPoints ?? [],
        limitationsNote: pg.ocrResult?.limitationsNote,
        spokenScript:
          pg.ocrResult?.spokenScript ??
          (pg.ocrResult ? buildAccessibleScanSpeechScript(pg.ocrResult, language) : ''),
      }));

      const titleToSave =
        scanTitle.trim() ||
        `${activeSubject?.name || visualSolution?.inferredSubject || 'Study Scan'} · ${
          pages.length
        } ${pages.length === 1 ? 'Page' : 'Pages'}`;

      const res = await saveStudentScan(token, {
        id: activeSavedScanId || undefined,
        title: titleToSave,
        boardId: selectedBoardId,
        boardName: selectedBoard?.name || selectedBoard?.code,
        classLevel: selectedClass,
        streamId: selectedStreamId,
        subjectId: activeSubject?.id,
        subjectName: activeSubject?.name || visualSolution?.inferredSubject,
        chapterId: activeChapter?.id,
        chapterTitle: activeChapter?.title || visualSolution?.inferredChapter,
        language,
        combinedOriginalText: combinedText.combinedOriginalText,
        combinedCorrectedText: combinedText.combinedCorrectedText,
        aiExplanationMarkdown: visualSolution?.answerMarkdown,
        aiSpokenSummary: visualSolution?.accessibleSpokenSummary,
        inferredSubject: visualSolution?.inferredSubject,
        inferredChapter: visualSolution?.inferredChapter,
        pages: savedPages,
        submitForReview,
      });

      setActiveSavedScanId(res.scan.id);
      setScanTitle(res.scan.title);
      setSavedScans((prev) => [res.scan, ...prev.filter((s) => s.id !== res.scan.id)]);
      setStatusMessage(
        submitForReview
          ? 'Saved privately and submitted for optional Admin OCR verification.'
          : 'Saved privately to your personal Scans Library.'
      );
      onAnnounce('Scan saved to your private Scans Library.', 'navigation');
    } catch (err: unknown) {
      setOcrError(err instanceof Error ? err.message : 'Failed to save scan.');
    } finally {
      setSavingScan(false);
    }
  };

  const handleLoadSavedScan = (scan: SavedScanDocument) => {
    setActiveSavedScanId(scan.id);
    setScanTitle(scan.title);
    if (scan.subjectId) setSubjectId(scan.subjectId);
    if (scan.chapterId) setChapterId(scan.chapterId);
    setLanguage(scan.language);
    setSubmitForReview(scan.reviewStatus !== 'private');

    const loadedPages: ScannedPageItem[] = scan.pages.map((pg) => ({
      id: `loaded-${scan.id}-${pg.pageNumber}`,
      pageNumber: pg.pageNumber,
      category: pg.category,
      originalDataUrl: pg.imageDataUrl,
      processedDataUrl: pg.imageDataUrl,
      mimeType:
        pg.mimeType === 'image/png'
          ? 'image/png'
          : pg.mimeType === 'image/webp'
          ? 'image/webp'
          : 'image/jpeg',
      width: 1000,
      height: 1300,
      transform: { ...DEFAULT_IMAGE_TRANSFORM, cropRect: { ...DEFAULT_IMAGE_TRANSFORM.cropRect } },
      qualityReport: {
        overallStatus: 'good',
        recommendedProceed: true,
        issues: [],
        summary: 'Loaded from your saved scan library.',
      },
      ocrResult: {
        pageNumber: pg.pageNumber,
        status: pg.ocrStatus,
        readable: pg.ocrStatus !== 'unreadable' && pg.ocrStatus !== 'failed',
        detectedLanguage: pg.detectedLanguage,
        contentKind: pg.contentKind,
        confidenceScore: pg.confidenceScore,
        originalExtractedText: pg.originalExtractedText,
        correctedText: pg.correctedText,
        accessibleImageDescription: pg.accessibleImageDescription,
        diagramComponents: pg.diagramComponents,
        diagramRelationships: pg.diagramRelationships,
        formulasAndEquations: pg.formulasAndEquations,
        stepByStepSolution: pg.stepByStepSolution,
        finalAnswer: pg.finalAnswer,
        examImportantPoints: pg.examImportantPoints,
        limitationsNote: pg.limitationsNote,
        spokenScript: pg.spokenScript,
      },
    }));

    setPages(loadedPages);
    setActivePageId(loadedPages[0]?.id ?? '');
    if (scan.aiExplanationMarkdown) {
      setVisualSolution({
        readable: true,
        inferredSubject: scan.inferredSubject || scan.subjectName || 'Subject',
        inferredChapter: scan.inferredChapter || scan.chapterTitle || 'Chapter',
        questionType: 'other',
        observedFromImage: [],
        ambiguousSymbols: [],
        stepByStepSolution: [],
        finalAnswer: '',
        accessibleSpokenSummary: scan.aiSpokenSummary || scan.aiExplanationMarkdown,
        answerMarkdown: scan.aiExplanationMarkdown,
        contentLabel: 'AI Visual Study Explanation (Cross-check with Verified Board Textbook)',
        generatedAt: scan.updatedAt,
      });
    } else {
      setVisualSolution(null);
    }
    onAnnounce(`Loaded saved scan "${scan.title}".`, 'navigation');
  };

  const handleRenameScan = async (scanId: string) => {
    if (!renameDraft.trim()) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      const res = await updateStudentSavedScan(token, scanId, { title: renameDraft.trim() });
      setSavedScans((prev) => prev.map((s) => (s.id === scanId ? res.scan : s)));
      setRenamingScanId('');
      setRenameDraft('');
      onAnnounce(`Renamed saved scan to ${res.scan.title}.`, 'navigation');
    } catch {
      setOcrError('Unable to rename saved scan.');
    }
  };

  const handleDeleteSavedScan = async (scanId: string) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await deleteStudentSavedScan(token, scanId);
      setSavedScans((prev) => prev.filter((s) => s.id !== scanId));
      if (activeSavedScanId === scanId) setActiveSavedScanId('');
      setDeleteConfirmId('');
      onAnnounce('Deleted saved scan.', 'navigation');
    } catch {
      setOcrError('Unable to delete saved scan.');
    }
  };

  const handleSpeakText = (trackId: string, title: string, script: string) => {
    if (!script.trim()) return;
    if (!prefs.ttsEnabled) {
      onAnnounce('Text-to-Speech is turned OFF in Settings.', 'playback');
      return;
    }
    const segs = prepareSpeechSegments(script, {
      title,
      preferredLang: language === 'hi' ? 'hi-IN' : 'en-IN',
      mode: prefs.readingPreference,
    });
    onStartAudio(trackId, title, script, undefined, 'ocr', segs);
  };

  const isSpeakingScanner =
    audioState.status === 'playing' && audioState.activeTrackId?.startsWith('scan-');
  const isPausedScanner =
    audioState.status === 'paused' && audioState.activeTrackId?.startsWith('scan-');

  return (
    <div className="space-y-6">
      {/* Header & Academic Context */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-blue-700 dark:text-teal-400">
              Smart Camera Scanner &amp; Multilingual Visual Learning · {selectedBoard?.code ?? 'CBSE'} · Class {selectedClass}
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Camera className="w-6 h-6 text-blue-700 dark:text-teal-400" aria-hidden="true" />
              <span>Scan Textbook Pages, Handwritten Notes, Math, Chemistry &amp; Diagrams</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Camera access starts only when you click Open Camera and stops immediately after capture. Hindi Devanagari, English, math formulas, and blind-accessible diagram descriptions are supported.
            </p>
          </div>
          {!user && (
            <Button variant={accentBtn} onClick={onOpenProfile}>
              Sign In to Run OCR &amp; Save Scans
            </Button>
          )}
        </div>

        {serviceStatus && !serviceStatus.configured && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Live Smart OCR and visual AI explanation require <strong>GROQ_API_KEY</strong> (or fallback AI key) in server environment variables. You can still capture, crop, rotate, inspect image quality, type/edit text manually, and manage your Saved Scans Library.
            </span>
          </div>
        )}

        {/* Capture Type, Language & Subject Context */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="scan-category" className="block font-semibold mb-1">
              Scan Material Type
            </label>
            <select
              id="scan-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ScanCaptureCategory)}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {Object.entries(SCAN_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="scan-language" className="block font-semibold mb-1">
              Preferred OCR / Explanation Language
            </label>
            <select
              id="scan-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value === 'hi' ? 'hi' : 'en')}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="en">English (supports Bilingual Hindi/English)</option>
              <option value="hi">Hindi (हिन्दी देवनागरी + Bilingual)</option>
            </select>
          </div>

          <div>
            <label htmlFor="scan-subject" className="block font-semibold mb-1">
              Subject Context (Optional)
            </label>
            <select
              id="scan-subject"
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId('');
              }}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Auto-Detect Subject</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="scan-chapter" className="block font-semibold mb-1">
              Chapter Context (Optional)
            </label>
            <select
              id="scan-chapter"
              value={chapterId}
              onChange={(e) => setChapterId(e.target.value)}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Auto-Detect Chapter</option>
              {filteredChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Ch {ch.chapterNumber}: {ch.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Capture & Upload Controls */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {!cameraOpen ? (
            <Button
              variant={accentBtn}
              disabled={!isCameraCaptureSupported()}
              onClick={() => void handleOpenCamera()}
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              <span>{pages.length > 0 ? 'Add Page via Camera' : 'Open Camera'}</span>
            </Button>
          ) : (
            <Button variant="secondary" onClick={closeCamera}>
              <CameraOff className="w-4 h-4" aria-hidden="true" />
              <span>Close Camera</span>
            </Button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="sr-only"
            id="scanner-image-upload"
            onChange={(e) => void handleUploadFiles(e)}
          />
          <Button
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload Image(s) from Device</span>
          </Button>

          {pages.length > 0 && (
            <>
              <Button
                variant={accentBtn}
                disabled={ocrBusy}
                onClick={() => void runOcrForPages()}
              >
                {ocrBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{ocrBusy ? ocrProgressLabel : `Extract Text (OCR ${pages.length} Page${pages.length > 1 ? 's' : ''})`}</span>
              </Button>
              {ocrBusy && (
                <Button variant="secondary" onClick={handleCancelOcr}>
                  <Square className="w-4 h-4" aria-hidden="true" />
                  <span>Stop OCR</span>
                </Button>
              )}
            </>
          )}
        </div>

        {cameraError && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300 font-medium">
            {cameraError}
          </p>
        )}
        {ocrError && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300 font-medium">
            {ocrError}
          </p>
        )}
        {statusMessage && (
          <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            {statusMessage}
          </p>
        )}
      </SurfacePanel>

      {/* Live Camera Preview (shown ONLY when explicitly activated) */}
      {cameraOpen && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              {retakeTargetId ? 'Retake Selected Page' : 'Live Camera Scanner Preview'}
            </h3>
            <div className="flex items-center gap-2">
              <Button variant={accentBtn} onClick={() => void handleCaptureCameraFrame()}>
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>Capture Page</span>
              </Button>
              <Button variant="secondary" onClick={closeCamera}>
                Cancel Camera
              </Button>
            </div>
          </div>
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 max-h-[460px] flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              aria-label="Live camera preview for capturing a study page"
              className="w-full max-h-[440px] object-contain"
            />
          </div>
        </SurfacePanel>
      )}

      {/* Multi-Page Queue & Accessible Crop/Rotate/Enhance Review */}
      {pages.length === 0 ? (
        <SurfacePanel highContrast={highContrast}>
          <EmptyState
            icon={<Camera className="w-5 h-5" />}
            readinessLabel="Ready to Capture or Upload"
            title="No Pages Scanned Yet"
            description="Open the camera or upload a photo of a textbook page, handwritten notes, math equation, chemistry reaction, or biology/physics diagram to extract text, hear accessible descriptions, and solve questions."
          />
        </SurfacePanel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Page Queue + Edit Studio */}
          <SurfacePanel highContrast={highContrast} className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Captured Pages ({pages.length})
              </h3>
              <Button
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                <FilePlus2 className="w-4 h-4" aria-hidden="true" />
                <span>Add Page</span>
              </Button>
            </div>

            <div className="space-y-2">
              {pages.map((pg, idx) => {
                const selected = pg.id === activePage?.id;
                return (
                  <div
                    key={pg.id}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${
                      selected
                        ? 'border-blue-600 dark:border-teal-400 bg-blue-50/70 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePageId(pg.id)}
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <img
                        src={pg.processedDataUrl}
                        alt={`Thumbnail for scanned page ${pg.pageNumber}`}
                        className="w-12 h-14 object-cover rounded border border-slate-300 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          Page {pg.pageNumber} · {SCAN_CATEGORY_LABELS[pg.category]}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Quality: {pg.qualityReport.overallStatus.toUpperCase()} · OCR:{' '}
                          {pg.ocrResult ? `${pg.ocrResult.status} (${pg.ocrResult.confidenceScore}%)` : 'Not run yet'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMovePage(pg.id, -1)}
                        aria-label={`Move page ${pg.pageNumber} earlier`}
                        className="min-h-9 min-w-9 inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => handleMovePage(pg.id, 1)}
                        aria-label={`Move page ${pg.pageNumber} later`}
                        className="min-h-9 min-w-9 inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePage(pg.id)}
                        aria-label={`Remove page ${pg.pageNumber}`}
                        className="min-h-9 min-w-9 inline-flex items-center justify-center rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activePage && (
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Page {activePage.pageNumber} Preview &amp; Quality Check
                  </p>
                  <div className="flex gap-1.5">
                    {isCameraCaptureSupported() && (
                      <Button
                        variant="secondary"
                        onClick={() => void handleOpenCamera(activePage.id)}
                      >
                        Retake
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      disabled={ocrBusy}
                      onClick={() => void runOcrForPages(activePage.id)}
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Run OCR This Page</span>
                    </Button>
                  </div>
                </div>

                {/* Processed Page Preview */}
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-2 flex justify-center">
                  <img
                    src={activePage.processedDataUrl}
                    alt={`Processed scanned page ${activePage.pageNumber}`}
                    className="max-h-72 object-contain rounded"
                  />
                </div>

                {/* Pre-OCR Quality Feedback */}
                <div
                  role="status"
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    activePage.qualityReport.overallStatus === 'good'
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                      : activePage.qualityReport.overallStatus === 'fair'
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                      : 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                  }`}
                >
                  <p className="font-bold">
                    Pre-OCR Quality Check: {activePage.qualityReport.overallStatus.toUpperCase()}
                  </p>
                  <p>{activePage.qualityReport.summary}</p>
                  {activePage.qualityReport.issues.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1">
                      {activePage.qualityReport.issues.map((iss, idx) => (
                        <li key={`${iss.code}-${idx}`}>
                          <strong>{iss.message}</strong> {iss.guidance}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Rotate & Enhance & Accessible Crop */}
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void applyTransformToActivePage({
                          ...activePage.transform,
                          rotationDeg: (((activePage.transform.rotationDeg + 270) % 360) as 0 | 90 | 180 | 270),
                        })
                      }
                      aria-label="Rotate left 90 degrees"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>-90°</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void applyTransformToActivePage({
                          ...activePage.transform,
                          rotationDeg: (((activePage.transform.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                        })
                      }
                      aria-label="Rotate right 90 degrees"
                    >
                      <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>+90°</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void applyTransformToActivePage({
                          ...DEFAULT_IMAGE_TRANSFORM,
                          cropRect: { ...DEFAULT_IMAGE_TRANSFORM.cropRect },
                        })
                      }
                    >
                      Reset Edits
                    </Button>
                  </div>

                  {/* Quick Accessible Crop Presets */}
                  <div className="space-y-1.5">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Crop Frame Presets</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {CROP_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            void applyTransformToActivePage({
                              ...activePage.transform,
                              cropRect: { ...preset.rect },
                            })
                          }
                          className="min-h-9 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Brightness & Contrast */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="scan-brightness" className="block font-medium mb-1">
                        Brightness: {activePage.transform.brightness}%
                      </label>
                      <input
                        id="scan-brightness"
                        type="range"
                        min={60}
                        max={145}
                        value={activePage.transform.brightness}
                        onChange={(e) =>
                          void applyTransformToActivePage({
                            ...activePage.transform,
                            brightness: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label htmlFor="scan-contrast" className="block font-medium mb-1">
                        Contrast: {activePage.transform.contrast}%
                      </label>
                      <input
                        id="scan-contrast"
                        type="range"
                        min={60}
                        max={150}
                        value={activePage.transform.contrast}
                        onChange={(e) =>
                          void applyTransformToActivePage({
                            ...activePage.transform,
                            contrast: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </SurfacePanel>

          {/* Right Column: OCR Output Review, Blind Accessibility Audio & AI Solver */}
          <SurfacePanel highContrast={highContrast} className="lg:col-span-7 space-y-5">
            {activePage && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                      Page {activePage.pageNumber} OCR Review &amp; Visual Accessibility
                    </h3>
                    {activePage.ocrResult && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Status: <strong>{activePage.ocrResult.status}</strong> · Language:{' '}
                        <strong>{activePage.ocrResult.detectedLanguage}</strong> · Confidence:{' '}
                        <strong>{activePage.ocrResult.confidenceScore}%</strong> · Kind:{' '}
                        <strong>{activePage.ocrResult.contentKind.replace(/_/g, ' ')}</strong>
                      </p>
                    )}
                  </div>

                  {/* Audio Playback Controls using single centralized audio manager */}
                  {activePage.ocrResult && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isSpeakingScanner && !isPausedScanner ? (
                        <Button
                          variant={accentBtn}
                          onClick={() =>
                            handleSpeakText(
                              `scan-page-${activePage.id}`,
                              `Scanned Page ${activePage.pageNumber}`,
                              activePage.ocrResult!.spokenScript ||
                                activePage.ocrResult!.correctedText
                            )
                          }
                        >
                          <Volume2 className="w-4 h-4" aria-hidden="true" />
                          <span>Read Page &amp; Diagram Aloud</span>
                        </Button>
                      ) : (
                        <>
                          {isSpeakingScanner ? (
                            <Button variant="secondary" onClick={onPauseAudio}>
                              <Pause className="w-4 h-4" aria-hidden="true" />
                              <span>Pause</span>
                            </Button>
                          ) : (
                            <Button
                              variant={accentBtn}
                              onClick={() =>
                                onResumeAudio
                                  ? onResumeAudio()
                                  : handleSpeakText(
                                      `scan-page-${activePage.id}`,
                                      `Scanned Page ${activePage.pageNumber}`,
                                      activePage.ocrResult!.spokenScript
                                    )
                              }
                            >
                              <Play className="w-4 h-4" aria-hidden="true" />
                              <span>Resume</span>
                            </Button>
                          )}
                          {onPreviousParagraph && (
                            <Button variant="secondary" onClick={onPreviousParagraph}>
                              Prev Section
                            </Button>
                          )}
                          {onNextParagraph && (
                            <Button variant="secondary" onClick={onNextParagraph}>
                              Next Section
                            </Button>
                          )}
                          {onRepeatParagraph && (
                            <Button variant="secondary" onClick={onRepeatParagraph}>
                              Repeat
                            </Button>
                          )}
                          <Button variant="secondary" onClick={onStopAudio}>
                            <Square className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Stop</span>
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Unreadable or partial warning */}
                {activePage.ocrResult && !activePage.ocrResult.readable && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-900 dark:text-red-200 space-y-1"
                  >
                    <p className="font-bold">Page Not Clearly Readable</p>
                    <p>
                      {activePage.ocrResult.unreadableReason ||
                        activePage.ocrResult.errorMessage ||
                        'The text or symbols could not be extracted reliably. Retake the photo with clearer focus or type the text manually below.'}
                    </p>
                  </div>
                )}

                {activePage.ocrResult?.limitationsNote && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                    <strong>OCR Clarity Note:</strong> {activePage.ocrResult.limitationsNote}
                  </div>
                )}

                {/* Original vs Editable Corrected Text Tabs (never overwrites original) */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-2" role="tablist" aria-label="OCR text comparison">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editingOriginalView === 'corrected'}
                        onClick={() => setEditingOriginalView('corrected')}
                        className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          editingOriginalView === 'corrected'
                            ? 'bg-blue-700 text-white dark:bg-teal-400 dark:text-slate-950'
                            : 'border border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        Corrected Text (Editable)
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editingOriginalView === 'original'}
                        onClick={() => setEditingOriginalView('original')}
                        className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          editingOriginalView === 'original'
                            ? 'bg-blue-700 text-white dark:bg-teal-400 dark:text-slate-950'
                            : 'border border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        Original Extracted Text (Preserved)
                      </button>
                    </div>
                  </div>

                  {editingOriginalView === 'corrected' ? (
                    <div>
                      <label htmlFor="scanner-corrected-text" className="sr-only">
                        Editable corrected text for page {activePage.pageNumber}
                      </label>
                      <textarea
                        id="scanner-corrected-text"
                        rows={7}
                        value={activePage.ocrResult?.correctedText ?? ''}
                        onChange={(e) => handleUpdateCorrectedText(activePage.id, e.target.value)}
                        placeholder="Extracted text appears here after running OCR. You can also type or fix any handwritten words without losing the original OCR record."
                        className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm leading-relaxed"
                      />
                    </div>
                  ) : (
                    <pre className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs whitespace-pre-wrap max-h-56 overflow-y-auto">
                      {activePage.ocrResult?.originalExtractedText ||
                        'No original OCR text extracted yet for this page.'}
                    </pre>
                  )}
                </div>

                {/* Blind & Low-Vision Accessible Image & Diagram Breakdown */}
                {activePage.ocrResult && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs bg-slate-50/70 dark:bg-slate-900/40">
                    <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      Accessible Visual &amp; Diagram Description
                    </h4>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {activePage.ocrResult.accessibleImageDescription ||
                        'Run OCR to generate a structured blind-accessible image description.'}
                    </p>
                    {activePage.ocrResult.diagramComponents.length > 0 && (
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Labels &amp; Components:
                        </p>
                        <ul className="list-disc pl-5 text-slate-700 dark:text-slate-300">
                          {activePage.ocrResult.diagramComponents.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activePage.ocrResult.diagramRelationships.length > 0 && (
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Spatial Relationships &amp; Flow:
                        </p>
                        <ul className="list-disc pl-5 text-slate-700 dark:text-slate-300">
                          {activePage.ocrResult.diagramRelationships.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activePage.ocrResult.formulasAndEquations.length > 0 && (
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Formulas &amp; Equations Detected:
                        </p>
                        <ul className="list-disc pl-5 font-mono text-slate-800 dark:text-slate-200">
                          {activePage.ocrResult.formulasAndEquations.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Combined Multi-Page Output + Direct Study Actions */}
                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Combined Multi-Page Text ({combinedText.completedPages}/{pages.length} readable)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        disabled={!combinedText.combinedCorrectedText}
                        onClick={async () => {
                          await navigator.clipboard
                            ?.writeText(combinedText.combinedCorrectedText)
                            .catch(() => {});
                          setCopiedCombined(true);
                          setTimeout(() => setCopiedCombined(false), 1800);
                        }}
                      >
                        {copiedCombined ? (
                          <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedCombined ? 'Copied' : 'Copy Combined Text'}</span>
                      </Button>
                      {prefs.ttsEnabled && (
                        audioState.activeTrackId === 'scan-combined-all' && isSpeakingScanner ? (
                          <>
                            <Button variant="secondary" onClick={onPauseAudio}>
                              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Pause</span>
                            </Button>
                            <Button variant="secondary" onClick={onStopAudio}>
                              <Square className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Stop</span>
                            </Button>
                          </>
                        ) : audioState.activeTrackId === 'scan-combined-all' && isPausedScanner && onResumeAudio ? (
                          <>
                            <Button variant="audio" onClick={onResumeAudio}>
                              <Play className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Resume</span>
                            </Button>
                            <Button variant="secondary" onClick={onStopAudio}>
                              <Square className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Stop</span>
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            disabled={!combinedText.combinedCorrectedText}
                            onClick={() =>
                              handleSpeakText(
                                'scan-combined-all',
                                scanTitle || 'Combined Scanned Document',
                                combinedText.combinedCorrectedText
                              )
                            }
                          >
                            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Read All Pages Aloud</span>
                          </Button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Send to AI Teacher / Notes Generator / Practice Generator */}
                  {onSendToAiAssistant && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        disabled={!combinedText.combinedCorrectedText && pages.length === 0}
                        onClick={() =>
                          onSendToAiAssistant({
                            toolMode: 'doubt_solver',
                            title: scanTitle || 'Scanned Doubt',
                            materialText: combinedText.combinedCorrectedText,
                            subjectId: activeSubject?.id,
                            chapterId: activeChapter?.id,
                          })
                        }
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ask AI Teacher</span>
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={!combinedText.combinedCorrectedText}
                        onClick={() =>
                          onSendToAiAssistant({
                            toolMode: 'notes_generator',
                            title: scanTitle || 'Scanned Study Notes',
                            materialText: combinedText.combinedCorrectedText,
                            subjectId: activeSubject?.id,
                            chapterId: activeChapter?.id,
                          })
                        }
                      >
                        <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Create Study Notes</span>
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={!combinedText.combinedCorrectedText}
                        onClick={() =>
                          onSendToAiAssistant({
                            toolMode: 'practice_generator',
                            title: scanTitle || 'Practice From Scan',
                            materialText: combinedText.combinedCorrectedText,
                            subjectId: activeSubject?.id,
                            chapterId: activeChapter?.id,
                          })
                        }
                      >
                        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Generate Practice Questions</span>
                      </Button>
                    </div>
                  )}
                </div>

                {/* Deep AI Question Solver & Visual Explanation */}
                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Solve Question or Explain Diagram / Math / Chemistry Step-by-Step
                  </h4>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={studentSolveQuestion}
                      onChange={(e) => setStudentSolveQuestion(e.target.value)}
                      placeholder="Optional prompt: e.g. Solve question 4 step by step or explain the diagram labels"
                      aria-label="Optional question for scanned page"
                      className="flex-1 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <Button
                      variant={accentBtn}
                      disabled={solveBusy}
                      onClick={() => void handleSolveWithAi()}
                    >
                      {solveBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{solveBusy ? 'Solving...' : 'Explain & Solve'}</span>
                    </Button>
                  </div>

                  {visualSolution && (
                    <div className="rounded-xl border border-blue-200 dark:border-teal-800 bg-blue-50/50 dark:bg-teal-950/20 p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-teal-400">
                            {visualSolution.contentLabel}
                          </span>
                          <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            {visualSolution.inferredSubject} · {visualSolution.inferredChapter}
                          </p>
                        </div>
                        {prefs.ttsEnabled && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {audioState.activeTrackId === `scan-solution-${activePage.id}` && isSpeakingScanner ? (
                              <>
                                <Button variant="secondary" onClick={onPauseAudio}>
                                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Pause</span>
                                </Button>
                                <Button
                                  variant="secondary"
                                  onClick={() =>
                                    handleSpeakText(
                                      `scan-solution-${activePage.id}`,
                                      `Solution: ${visualSolution.inferredSubject}`,
                                      visualSolution.accessibleSpokenSummary || visualSolution.answerMarkdown
                                    )
                                  }
                                >
                                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Replay</span>
                                </Button>
                                <Button variant="secondary" onClick={onStopAudio}>
                                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Stop</span>
                                </Button>
                                <span className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                                  Playing
                                </span>
                              </>
                            ) : audioState.activeTrackId === `scan-solution-${activePage.id}` &&
                              isPausedScanner &&
                              onResumeAudio ? (
                              <>
                                <Button variant="audio" onClick={onResumeAudio}>
                                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Resume</span>
                                </Button>
                                <Button variant="secondary" onClick={onStopAudio}>
                                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Stop</span>
                                </Button>
                                <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                                  Paused
                                </span>
                              </>
                            ) : (
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  handleSpeakText(
                                    `scan-solution-${activePage.id}`,
                                    `Solution: ${visualSolution.inferredSubject}`,
                                    visualSolution.accessibleSpokenSummary || visualSolution.answerMarkdown
                                  )
                                }
                              >
                                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Listen to Solution</span>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>

                      {visualSolution.ambiguousSymbols.length > 0 && (
                        <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-amber-900 dark:text-amber-200">
                          <strong>Unclear Symbols Noted (Not Guessed):</strong>{' '}
                          {visualSolution.ambiguousSymbols.join('; ')}
                        </div>
                      )}

                      {visualSolution.observedFromImage.length > 0 && (
                        <div>
                          <p className="font-semibold">Observed Directly From Image:</p>
                          <ul className="list-disc pl-5">
                            {visualSolution.observedFromImage.map((obs, idx) => (
                              <li key={idx}>{obs}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-slate-200">
                        {visualSolution.answerMarkdown}
                      </div>

                      {visualSolution.finalAnswer && (
                        <p className="font-bold text-slate-900 dark:text-slate-50">
                          Final Answer: {visualSolution.finalAnswer}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Save to Private Scans Library */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Save to Your Private Scans Library
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="scan-save-title" className="block font-semibold mb-1">
                        Scan Title
                      </label>
                      <input
                        id="scan-save-title"
                        type="text"
                        value={scanTitle}
                        onChange={(e) => setScanTitle(e.target.value)}
                        placeholder="e.g. Ch 3 Ohm's Law Handwritten Notes"
                        className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <label className="flex items-center gap-2.5 pt-6 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={submitForReview}
                        onChange={(e) => setSubmitForReview(e.target.checked)}
                        className="w-4 h-4"
                      />
                      <span>Also submit for optional Admin OCR verification</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant={accentBtn}
                      disabled={savingScan}
                      onClick={() => void handleSaveScanToLibrary()}
                    >
                      <Save className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {savingScan
                          ? 'Saving...'
                          : activeSavedScanId
                          ? 'Update Saved Scan'
                          : 'Save Scan Privately'}
                      </span>
                    </Button>
                  </div>
                </div>
              </>
            )}
          </SurfacePanel>
        </div>
      )}

      {/* Private Saved Scans Library */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-blue-700 dark:text-teal-400" aria-hidden="true" />
              <span>My Saved Scans Library ({savedScans.length})</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Scans are private to your account. Search by subject, English/Hindi words, or reopen any scan anytime.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void loadSavedScans()} disabled={loadingSaved}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="sm:col-span-2 relative">
            <label htmlFor="saved-scans-search" className="sr-only">
              Search saved scans
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-3.5"
              aria-hidden="true"
            />
            <input
              id="saved-scans-search"
              type="search"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
              placeholder="Search saved scans in English or Hindi (title, OCR text, formula)..."
              className="w-full min-h-11 pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label htmlFor="saved-scans-subject" className="sr-only">
              Filter saved scans by subject
            </label>
            <select
              id="saved-scans-subject"
              value={librarySubjectFilter}
              onChange={(e) => setLibrarySubjectFilter(e.target.value)}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Subjects</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!user ? (
          <EmptyState
            icon={<FolderOpen className="w-5 h-5" />}
            readinessLabel="Account Required"
            title="Sign In to Access Your Saved Scans"
            description="Your captured pages, corrected OCR text, and visual explanations stay strictly private to your verified student account."
            actionLabel="Sign In"
            onAction={onOpenProfile}
          />
        ) : filteredSavedScans.length === 0 ? (
          <EmptyState
            icon={<FolderOpen className="w-5 h-5" />}
            readinessLabel="Private Library"
            title="No Saved Scans Match"
            description="Capture or upload pages above and save them to build your searchable personal archive."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredSavedScans.map((scan) => (
              <div
                key={scan.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {scan.pages[0]?.imageDataUrl && (
                      <img
                        src={scan.pages[0].imageDataUrl}
                        alt={`First page thumbnail of ${scan.title}`}
                        className="w-14 h-16 object-cover rounded border border-slate-300 dark:border-slate-700 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {scan.title}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        Class {scan.classLevel} · {scan.subjectName || scan.inferredSubject || 'General'} ·{' '}
                        {scan.pages.length} {scan.pages.length === 1 ? 'page' : 'pages'}
                      </p>
                      <p className="text-[11px] font-mono text-blue-700 dark:text-teal-400">
                        Review Status: {scan.reviewStatus.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                </div>

                {renamingScanId === scan.id && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      aria-label="New scan title"
                      className="flex-1 min-h-9 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <Button variant={accentBtn} onClick={() => void handleRenameScan(scan.id)}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save</span>
                    </Button>
                    <Button variant="secondary" onClick={() => setRenamingScanId('')}>
                      Cancel
                    </Button>
                  </div>
                )}

                <p className="text-slate-700 dark:text-slate-300 line-clamp-3 whitespace-pre-wrap">
                  {scan.combinedCorrectedText || scan.combinedOriginalText || 'No OCR text saved.'}
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button variant={accentBtn} onClick={() => handleLoadSavedScan(scan)}>
                    Open &amp; Review
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!scan.combinedCorrectedText && !scan.aiSpokenSummary}
                    onClick={() =>
                      handleSpeakText(
                        `scan-lib-${scan.id}`,
                        scan.title,
                        scan.aiSpokenSummary || scan.combinedCorrectedText
                      )
                    }
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Listen</span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setRenamingScanId(scan.id);
                      setRenameDraft(scan.title);
                    }}
                  >
                    Rename
                  </Button>
                  {deleteConfirmId === scan.id ? (
                    <>
                      <Button variant="primary" onClick={() => void handleDeleteSavedScan(scan.id)}>
                        Confirm Delete
                      </Button>
                      <Button variant="secondary" onClick={() => setDeleteConfirmId('')}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button variant="secondary" onClick={() => setDeleteConfirmId(scan.id)}>
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
