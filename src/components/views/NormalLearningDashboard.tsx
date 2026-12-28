import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  FileText,
  Headphones,
  History,
  RefreshCw,
  Repeat,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { StudyMaterialHub } from '../student/StudyMaterialHub.tsx';
import { SubjectYearPyqBank } from '../student/SubjectYearPyqBank.tsx';
import {
  DesktopSidebarAdSlot,
  ExplorePageAdSlot,
  HomeBottomAdSlot,
  HomeFeedAdSlot,
} from '../ads/AdManager.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  createStudentBookmark,
  deleteStudentBookmark,
  fetchBoards,
  fetchCurriculumContent,
  fetchPyqRecords,
  fetchStreams,
  fetchStudentBookmarks,
  fetchStudentHistory,
  recordStudentHistoryEvent,
  saveStudentProgress,
  type CurriculumContentResponse,
  type PyqRecordsResponse,
} from '../../services/apiClient.ts';
import {
  emitQuotaExceededEvent,
  fetchRemoteContentVersions,
  formatQuotaErrorMessage,
  getCachedData,
  isQuotaExceededError,
  setCachedData,
} from '../../services/firestoreCache.ts';
import { enqueueCoalescedWrite } from '../../services/writeBatcher.ts';
import type { SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import { formatCurriculumBreadcrumb } from '../../shared/domain/curriculum.ts';
import { computeReadingProgressPercent } from '../../shared/domain/studyMaterials.ts';
import type {
  AccessibilityPreferences,
  AudioSourceType,
  StudentSectionId,
} from '../../shared/types/accessibility.ts';
import type {
  AcademicStream,
  ClassLevel,
  EducationBoard,
  OcrPageExtraction,
  OcrProcessingStatus,
  PdfDocument,
  PyqQuestion,
  StudyNote,
} from '../../shared/types/academic.ts';
import type {
  BookmarkResourceType,
  LearningActivityEvent,
  LearningActivityType,
  RichStudentBookmark,
} from '../../shared/types/student.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import type { AppViewRoute } from '../layout/TopBar.tsx';
import { AiStudyAssistant } from '../student/AiStudyAssistant.tsx';
import { NotesReader } from '../student/NotesReader.tsx';
import { NotificationCenterHub } from '../student/NotificationCenterHub.tsx';
import { PdfReaderModal } from '../student/PdfReaderModal.tsx';
import { PracticeTestsSection, type TestsDashboardTab } from '../student/PracticeTestsSection.tsx';
import { SettingsPanel } from '../student/SettingsPanel.tsx';
import { SmartScannerWorkspace } from '../student/SmartScannerWorkspace.tsx';
import { StudentProfilePanel, type ProfileWorkspaceTab } from '../student/StudentProfilePanel.tsx';
import { StudentSectionNav } from '../student/StudentSectionNav.tsx';
import { StudentVideoHub } from '../student/VideoLearning/StudentVideoHub.tsx';
import type { NotificationActionTarget } from '../../shared/types/notifications.ts';

interface NormalLearningDashboardProps {
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  activeSection: StudentSectionId;
  initialProfileTab?: ProfileWorkspaceTab;
  initialPracticeTab?: TestsDashboardTab;
  audioState: CoordinatedAudioState;
  onSelectClass: (level: ClassLevel) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectStream: (streamId: string) => void;
  onSelectSection: (section: StudentSectionId) => void;
  onUpdatePrefs: (next: AccessibilityPreferences) => void;
  onStartAudio: (
    id: string,
    title?: string,
    text?: string,
    audioUrl?: string,
    sourceType?: AudioSourceType,
    segments?: SpeechSegment[],
    startSegmentIndex?: number
  ) => void;
  onPauseAudio: () => void;
  onResumeAudio?: () => void;
  onStopAudio: () => void;
  onSeekAudio?: (seconds: number) => void;
  onVolumeChange?: (volume: number) => void;
  onRepeatParagraph?: () => void;
  onPreviousParagraph?: () => void;
  onNextParagraph?: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onNavigate: (view: AppViewRoute) => void;
  onExamRunningChange?: (running: boolean) => void;
}

export function NormalLearningDashboard({
  prefs,
  highContrast,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  activeSection,
  initialProfileTab,
  initialPracticeTab,
  audioState,
  onSelectClass,
  onSelectBoard,
  onSelectStream,
  onSelectSection,
  onUpdatePrefs,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onSeekAudio: _onSeekAudio,
  onVolumeChange: _onVolumeChange,
  onRepeatParagraph,
  onPreviousParagraph,
  onNextParagraph,
  onAnnounce,
  onNavigate: _onNavigate,
  onExamRunningChange,
}: NormalLearningDashboardProps) {
  const { user, idToken, getFreshToken } = useAuth();
  const [boards, setBoards] = useState<EducationBoard[]>([]);
  const [streams, setStreams] = useState<AcademicStream[]>([]);
  const [contentState, setContentState] = useState<CurriculumContentResponse | null>(null);
  const [pyqState, setPyqState] = useState<PyqRecordsResponse | null>(null);
  const [bookmarks, setBookmarks] = useState<RichStudentBookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewPdf, setPreviewPdf] = useState<{
    assetId: string;
    title: string;
    extractedOcrText?: string;
    ocrPages?: OcrPageExtraction[];
    ocrStatus?: OcrProcessingStatus;
    allowDownload?: boolean;
    initialPage?: number;
    subjectId?: string;
    chapterId?: string;
  } | null>(null);
  const [quickAiOpen, setQuickAiOpen] = useState(false);
  const [aiSubjectId, setAiSubjectId] = useState<string>('');
  const [aiChapterId, setAiChapterId] = useState<string>('');
  const [aiMaterialContext, setAiMaterialContext] = useState<{
    title: string;
    text: string;
    toolMode?: 'chat' | 'concept_explainer' | 'notes_generator' | 'question_explainer' | 'doubt_solver' | 'practice_generator';
  } | null>(null);
  const [aiQuestionContext, setAiQuestionContext] = useState<PyqQuestion | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [expandedChapterId, setExpandedChapterId] = useState<string | null>(null);
  const [completedChapterIds, setCompletedChapterIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedSubjectId(null);
    setExpandedChapterId(null);
  }, [selectedBoardId, selectedClass, selectedStreamId]);

  useEffect(() => {
    let active = true;
    fetchBoards()
      .then((data) => {
        if (!active) return;
        setBoards(data.boards);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load boards.');
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-select the first published board if the default board (e.g. board-cbse) does not exist
  useEffect(() => {
    if (boards.length > 0 && !boards.some((b) => b.id === selectedBoardId)) {
      onSelectBoard(boards[0].id);
    }
  }, [boards, selectedBoardId, onSelectBoard]);

  useEffect(() => {
    let active = true;
    setError(null);
    const manualRefresh = refreshNonce > 0;

    const cacheKeyContent = `curriculum_${selectedBoardId}_${selectedClass}_${selectedStreamId || 'default'}`;
    const cacheKeyPyq = `pyq_${selectedBoardId}_${selectedClass}_${selectedStreamId || 'default'}`;

    // Paint cached data immediately so UI feels instant
    const staleLocalContent = selectedStreamId
      ? getCachedData<CurriculumContentResponse>(cacheKeyContent, { allowStale: true })
      : null;
    const staleLocalPyq = selectedStreamId
      ? getCachedData<PyqRecordsResponse>(cacheKeyPyq, { allowStale: true })
      : null;
    if (staleLocalContent && !manualRefresh) {
      setContentState(staleLocalContent);
      if (staleLocalPyq) setPyqState(staleLocalPyq);
    }

    setLoading(!staleLocalContent || manualRefresh);

    fetchRemoteContentVersions(manualRefresh)
      .then(async (versions) => {
        if (!active) return null;

        if (!manualRefresh && selectedStreamId) {
          const freshContent = getCachedData<CurriculumContentResponse>(cacheKeyContent, {
            expectedVersion: versions?.curriculumVersion,
          });
          const freshPyq = getCachedData<PyqRecordsResponse>(cacheKeyPyq, {
            expectedVersion: versions?.pyqVersion,
          });
          if (freshContent && freshPyq) {
            setContentState(freshContent);
            setPyqState(freshPyq);
            setLoading(false);
            return null;
          }
        }

        const streamRes = await fetchStreams(selectedBoardId, selectedClass);
        if (!active) return null;
        setStreams(streamRes.streams);
        const matchingStream = streamRes.streams.find((s) => s.id === selectedStreamId);
        const nextStreamId = matchingStream?.id ?? streamRes.streams[0]?.id ?? '';
        if (nextStreamId && nextStreamId !== selectedStreamId) {
          onSelectStream(nextStreamId);
          return null;
        }
        const [contentRes, pyqRes] = await Promise.all([
          fetchCurriculumContent(selectedBoardId, selectedClass, nextStreamId),
          fetchPyqRecords(selectedBoardId, selectedClass, nextStreamId),
        ]);
        return { contentRes, pyqRes, versions };
      })
      .then((results) => {
        if (!active || !results) return;
        setContentState(results.contentRes);
        setPyqState(results.pyqRes);
        setCachedData(cacheKeyContent, results.contentRes, results.versions?.curriculumVersion);
        setCachedData(cacheKeyPyq, results.pyqRes, results.versions?.pyqVersion);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isQuotaExceededError(err)) {
          const fallbackContent = getCachedData<CurriculumContentResponse>(cacheKeyContent, {
            allowStale: true,
          });
          const fallbackPyq = getCachedData<PyqRecordsResponse>(cacheKeyPyq, {
            allowStale: true,
          });
          const usingCache = Boolean(fallbackContent);
          if (fallbackContent) {
            setContentState(fallbackContent);
            if (fallbackPyq) setPyqState(fallbackPyq);
          }
          const msg = formatQuotaErrorMessage(err, usingCache);
          emitQuotaExceededEvent({ source: 'study_hub', usingCache, message: msg });
          setError(msg);
          return;
        }
        setError(formatQuotaErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedBoardId, selectedClass, selectedStreamId, onSelectStream, refreshNonce]);

  const selectedBoard = boards.find((b) => b.id === selectedBoardId);
  const selectedStream = streams.find((s) => s.id === selectedStreamId) ?? streams[0];

  const boardLabel = selectedBoard
    ? /[a-zA-Z]/.test(selectedBoard.code || '')
      ? selectedBoard.code
      : selectedBoard.name
    : 'Board';
  const breadcrumb = formatCurriculumBreadcrumb({
    boardName: boardLabel,
    classLevel: selectedClass,
    streamName: selectedStream?.name ?? 'Stream',
  });

  const publishedSubjects = contentState?.subjects ?? [];
  const publishedChapters = contentState?.chapters ?? [];
  const publishedTopics = contentState?.topics ?? [];
  const publishedNotes = contentState?.notes ?? [];
  const publishedPdfDocuments: PdfDocument[] = contentState?.pdfDocuments ?? [];
  const publishedAudio = contentState?.audioLessons ?? [];
  const verifiedPyqs = pyqState?.questions ?? [];
  const verifiedPapers = pyqState?.papers ?? [];

  useEffect(() => {
    let active = true;
    if (!user) {
      setBookmarks([]);
      setCompletedChapterIds([]);
      return;
    }
    getFreshToken()
      .then((tok) =>
        tok
          ? Promise.all([
              fetchStudentBookmarks(tok),
              fetchStudentHistory(tok).catch(() => ({ events: [] as LearningActivityEvent[] })),
            ])
          : null
      )
      .then((res) => {
        if (!active || !res) return;
        setBookmarks(res[0].bookmarks);
        const completed = Array.from(
          new Set(
            res[1].events
              .filter(
                (ev) =>
                  ev.chapterId &&
                  (ev.activityType === 'chapter_completed' || (ev.completed && ev.progressPercent === 100))
              )
              .map((ev) => ev.chapterId)
          )
        );
        setCompletedChapterIds(completed);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, getFreshToken]);

  const logNormalActivity = (params: {
    activityType: LearningActivityType;
    resourceId: string;
    title: string;
    subjectId?: string;
    chapterId?: string;
    pageNumber?: number;
    durationSeconds?: number | null;
    durationDeltaSeconds?: number | null;
    completed?: boolean;
    progressPercent?: number | null;
  }) => {
    if (!user) return;
    const subName = publishedSubjects.find((s) => s.id === params.subjectId)?.name;
    const ch = publishedChapters.find((c) => c.id === params.chapterId);
    const payload = {
      mode: 'normal' as const,
      activityType: params.activityType,
      resourceId: params.resourceId,
      title: params.title,
      subjectId: params.subjectId ?? '',
      subjectName: subName,
      chapterId: params.chapterId ?? '',
      chapterTitle: ch ? `Ch ${ch.chapterNumber}: ${ch.title}` : undefined,
      durationSeconds: params.durationSeconds,
      durationDeltaSeconds: params.durationDeltaSeconds,
      pageNumber: params.pageNumber,
      completed: params.completed,
      progressPercent: params.progressPercent,
    };
    enqueueCoalescedWrite({
      key: `history:${params.activityType}:${params.resourceId}`,
      payload,
      debounceMs: 25_000,
      execute: async () => {
        const tok = await getFreshToken();
        if (!tok) return;
        await recordStudentHistoryEvent(tok, payload);
      },
    });
  };

  const handleOpenNotePdf = (note: StudyNote) => {
    if (!note.documentAssetId) return;
    setPreviewPdf({
      assetId: note.documentAssetId,
      title: note.title,
      extractedOcrText: note.contentMarkdown,
      allowDownload: true,
      subjectId: note.subjectId,
      chapterId: note.chapterId,
    });
    logNormalActivity({
      activityType: 'pdf_viewed',
      resourceId: note.documentAssetId,
      title: note.title,
      subjectId: note.subjectId,
      chapterId: note.chapterId,
      pageNumber: 1,
    });
  };

  const handleToggleBookmark = async (
    resourceType: BookmarkResourceType,
    resourceId: string,
    title: string,
    subjectId: string,
    chapterId: string,
    extra?: { pageNumber?: number; snippet?: string }
  ) => {
    const token = await getFreshToken();
    if (!token) {
      onAnnounce('Sign in from Profile to save cloud bookmarks.', 'navigation');
      onSelectSection('profile');
      return;
    }
    const existing = bookmarks.find(
      (b) =>
        b.resourceType === resourceType &&
        b.resourceId === resourceId &&
        (resourceType !== 'pdf_page' || b.pageNumber === extra?.pageNumber)
    );
    if (existing) {
      await deleteStudentBookmark(token, existing.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      onAnnounce(`Removed bookmark for ${title}.`, 'navigation');
    } else {
      const subName = publishedSubjects.find((s) => s.id === subjectId)?.name;
      const ch = publishedChapters.find((c) => c.id === chapterId);
      const res = await createStudentBookmark(token, {
        resourceType,
        resourceId,
        title,
        subjectId,
        chapterId,
        pageNumber: extra?.pageNumber,
        snippet: extra?.snippet,
        subjectName: subName,
        chapterTitle: ch ? `Ch ${ch.chapterNumber}: ${ch.title}` : undefined,
      });
      setBookmarks((prev) => [res.bookmark, ...prev.filter((b) => b.id !== res.bookmark.id)]);
      onAnnounce(
        res.duplicatePrevented ? `${title} is already bookmarked.` : `Bookmarked ${title}.`,
        'navigation'
      );
    }
  };

  const handleOpenBookmarkTarget = (bm: RichStudentBookmark) => {
    if (bm.resourceType === 'pdf' || bm.resourceType === 'pdf_page' || bm.resourceType === 'paper') {
      const matchedDoc = publishedPdfDocuments.find(
        (d) => d.pdfAssetId === bm.resourceId || d.id === bm.resourceId
      );
      const matchedPaper = verifiedPapers.find(
        (p) => p.pdfAssetId === bm.resourceId || p.id === bm.resourceId
      );
      if (matchedDoc) {
        setPreviewPdf({
          assetId: matchedDoc.pdfAssetId,
          title: matchedDoc.title,
          extractedOcrText: matchedDoc.extractedText,
          ocrPages: matchedDoc.ocrPages,
          ocrStatus: matchedDoc.ocrStatus,
          allowDownload: matchedDoc.allowDownload,
          initialPage: bm.pageNumber ?? 1,
          subjectId: matchedDoc.subjectId,
          chapterId: matchedDoc.chapterId ?? undefined,
        });
        return;
      }
      if (matchedPaper) {
        setPreviewPdf({
          assetId: matchedPaper.pdfAssetId,
          title: matchedPaper.title,
          initialPage: bm.pageNumber ?? 1,
          subjectId: matchedPaper.subjectId,
        });
        return;
      }
      if (bm.resourceId) {
        setPreviewPdf({
          assetId: bm.resourceId,
          title: bm.title,
          initialPage: bm.pageNumber ?? 1,
          subjectId: bm.subjectId,
          chapterId: bm.chapterId,
        });
        return;
      }
    }
    if (bm.resourceType === 'pyq') {
      onSelectSection('pyq');
      return;
    }
    if (bm.resourceType === 'chapter' || bm.resourceType === 'topic') {
      onSelectSection('subjects');
      return;
    }
    if (bm.resourceType === 'ai_explanation' || bm.resourceType === 'explanation') {
      if (bm.snippet) {
        setAiMaterialContext({ title: bm.title, text: bm.snippet });
      }
      onSelectSection('ai_teacher');
      return;
    }
    onSelectSection('notes');
  };

  const handleResumeActivity = (ev: LearningActivityEvent) => {
    if (ev.activityType === 'pdf_viewed') {
      const matchedDoc = publishedPdfDocuments.find(
        (d) => d.pdfAssetId === ev.resourceId || d.id === ev.resourceId
      );
      if (matchedDoc) {
        setPreviewPdf({
          assetId: matchedDoc.pdfAssetId,
          title: matchedDoc.title,
          extractedOcrText: matchedDoc.extractedText,
          ocrPages: matchedDoc.ocrPages,
          ocrStatus: matchedDoc.ocrStatus,
          allowDownload: matchedDoc.allowDownload,
          initialPage: ev.pageNumber ?? 1,
          subjectId: matchedDoc.subjectId,
          chapterId: matchedDoc.chapterId ?? undefined,
        });
        return;
      }
      onSelectSection('notes');
      return;
    }
    if (ev.activityType === 'pyq_attempted') {
      onSelectSection('pyq');
      return;
    }
    if (ev.activityType === 'test_completed') {
      onSelectSection('practice');
      return;
    }
    if (ev.activityType === 'chapter_studied' || ev.activityType === 'chapter_completed') {
      onSelectSection('subjects');
      return;
    }
    onSelectSection('notes');
  };

  const handleListenWithProgress = (
    trackId: string,
    title: string,
    text: string,
    subjectId: string,
    chapterId: string,
    audioUrl?: string,
    sourceType: AudioSourceType = 'note',
    segments?: SpeechSegment[],
    startSegmentIndex?: number
  ) => {
    onStartAudio(trackId, title, text, audioUrl, sourceType, segments, startSegmentIndex);
    logNormalActivity({
      activityType: sourceType === 'pyq' ? 'pyq_attempted' : 'audio_played',
      resourceId: trackId,
      title,
      subjectId,
      chapterId,
    });
    if (user && subjectId && chapterId) {
      getFreshToken()
        .then((tok) =>
          tok
            ? saveStudentProgress(tok, {
                subjectId,
                chapterId,
                lastModeUsed: 'normal',
                completedNotesCount: 1,
              })
            : null
        )
        .catch(() => {});
    }
  };

  const suppressWorkspaceAds =
    Boolean(previewPdf) || (activeSection === 'profile' && !user);

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8 pb-28 sm:pb-24 space-y-4 sm:space-y-6">
      {previewPdf && (
        <PdfReaderModal
          assetId={previewPdf.assetId}
          title={previewPdf.title}
          extractedOcrText={previewPdf.extractedOcrText}
          ocrPages={previewPdf.ocrPages}
          ocrStatus={previewPdf.ocrStatus}
          allowDownload={previewPdf.allowDownload}
          initialPage={previewPdf.initialPage}
          token={idToken}
          boardId={selectedBoardId}
          classLevel={selectedClass}
          streamId={selectedStreamId}
          subjectId={previewPdf.subjectId}
          chapterId={previewPdf.chapterId}
          bookmarkedPages={bookmarks
            .filter(
              (b) =>
                b.resourceType === 'pdf_page' &&
                b.resourceId === previewPdf.assetId &&
                typeof b.pageNumber === 'number'
            )
            .map((b) => b.pageNumber!)}
          onBookmarkPage={(pageNumber) =>
            void handleToggleBookmark(
              'pdf_page',
              previewPdf.assetId,
              `${previewPdf.title} (Page ${pageNumber})`,
              previewPdf.subjectId ?? '',
              previewPdf.chapterId ?? '',
              { pageNumber }
            )
          }
          onStudyProgress={(info) => {
            logNormalActivity({
              activityType: 'pdf_viewed',
              resourceId: previewPdf.assetId,
              title: previewPdf.title,
              subjectId: previewPdf.subjectId,
              chapterId: previewPdf.chapterId,
              pageNumber: info.pageNumber,
              durationDeltaSeconds: info.durationDeltaSeconds,
              progressPercent: computeReadingProgressPercent(info.pageNumber, info.totalPages),
              completed: info.completed,
            });
            if (info.completed && user && previewPdf.subjectId && previewPdf.chapterId) {
              getFreshToken()
                .then((tok) =>
                  tok
                    ? saveStudentProgress(tok, {
                        subjectId: previewPdf.subjectId!,
                        chapterId: previewPdf.chapterId!,
                        lastModeUsed: 'normal',
                        completedNotesCount: 1,
                      })
                    : null
                )
                .catch(() => {});
            }
          }}
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          activeAudioId={audioState.activeTrackId}
          onStartAudio={(id, title, text, audioUrl, segs) =>
            onStartAudio(id, title, text, audioUrl, 'pdf', segs)
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onRepeatParagraph={onRepeatParagraph}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onClose={() => setPreviewPdf(null)}
        />
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 truncate">
            Study Hub
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
            {breadcrumb}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshNonce((n) => n + 1)}
            aria-label="Refresh study content"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('classes')}
            className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Class {selectedClass} · Change
          </button>
        </div>
      </div>

      <StudentSectionNav
        activeSection={activeSection}
        onSelectSection={(sec) => {
          onSelectSection(sec);
          onAnnounce(`Opened ${sec} section.`, 'navigation');
        }}
        accentTone="blue"
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <div className="flex items-start gap-6">
        <div className="flex-1 min-w-0 space-y-6">

      {/* HOME */}
      {activeSection === 'home' && (
        <div className="space-y-6">
          <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="welcome-heading" className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <h2 id="welcome-heading" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                  Welcome to your study space
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Your notes, 5-year previous year questions, and progress stay synchronized across
                  Normal Mode and Audio Mode.
                </p>
              </div>
              <Button variant="secondary" onClick={() => onSelectSection('classes')}>
                <span>Change Class or Board</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-5">
              <div className="py-2 sm:py-0 sm:pr-4 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Selected Class</p>
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  Class {selectedClass}
                </p>
              </div>
              <div className="py-2 sm:py-0 sm:px-4 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Selected Board</p>
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {selectedBoard?.code ?? 'CBSE'} · {selectedBoard?.region ?? 'National'}
                </p>
              </div>
              <div className="py-2 sm:py-0 sm:pl-4 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Selected Stream</p>
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {selectedStream?.name ?? 'General'}
                </p>
              </div>
            </div>
          </SurfacePanel>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="continue-heading" className="lg:col-span-7 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <p className="text-xs font-mono text-blue-700 dark:text-blue-400">Continue Learning</p>
                <h2 id="continue-heading" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {publishedNotes[0]?.title ?? 'Accessibility Reading Format & Notes Orientation'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {publishedNotes.length > 0
                    ? `${publishedNotes.length} published study notes and ${publishedAudio.length} audio lessons are ready for your selected stream.`
                    : 'Explore how structured notes, readable formulas, and diagram descriptions work in distraction-free mode.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" onClick={() => onSelectSection('notes')}>
                  <span>Open Reading Workspace</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
                <Button variant="secondary" onClick={() => onSelectSection('pyq')}>
                  <span>PYQ Access</span>
                </Button>
              </div>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="progress-heading" className="lg:col-span-5 space-y-4">
              <h2 id="progress-heading" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Curriculum Summary
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="text-slate-600 dark:text-slate-300">Published Subjects</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {publishedSubjects.length}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="text-slate-600 dark:text-slate-300">Published Notes</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {publishedNotes.length}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="text-slate-600 dark:text-slate-300">Audio Lessons</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {publishedAudio.length}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">Verified PYQ Papers</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {pyqState?.verifiedPaperCount ?? 0}
                  </span>
                </div>
              </div>
            </SurfacePanel>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="dash-subjects-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="dash-subjects-heading" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Subjects
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectSection('subjects')}
                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Open Subjects
                </button>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {publishedSubjects.length} published subjects for {selectedBoard?.code ?? 'selected board'} Class {selectedClass}.
              </p>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="dash-recent-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="dash-recent-heading" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Recent Lessons &amp; Saved Notes
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectSection('videos')}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Watch Videos
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSection('notes')}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Open Notes
                  </button>
                </div>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {publishedNotes.length > 0
                  ? `Latest: ${publishedNotes[0].title}`
                  : 'Open Video Lessons or Notes to start studying.'}
              </p>
            </SurfacePanel>
          </div>
          <HomeFeedAdSlot />
          <HomeBottomAdSlot />
        </div>
      )}

      {/* CLASSES */}
      {activeSection === 'classes' && (
        <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="classes-config-heading" className="space-y-6">
          <div className="space-y-1">
            <h2 id="classes-config-heading" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              Class, Education Board &amp; Stream Selection
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              VidyaSetu supports Class 10 and Class 12 across configurable state and national boards.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end">
            <div className="md:col-span-4 space-y-2">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Select Class
              </span>
              <div
                role="group"
                aria-label="Select Class"
                className="grid grid-cols-2 gap-1 p-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
              >
                {([10, 12] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      onSelectClass(lvl);
                      onAnnounce(`Switched to Class ${lvl}.`, 'navigation');
                    }}
                    aria-pressed={selectedClass === lvl}
                    className={`min-h-11 px-4 py-2 rounded-md text-sm font-semibold whitespace-nowrap cursor-pointer ${
                      selectedClass === lvl
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    Class {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4 space-y-2">
              <label
                htmlFor="normal-board-select"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Education Board
              </label>
              <select
                id="normal-board-select"
                value={selectedBoardId}
                onChange={(e) => {
                  onSelectBoard(e.target.value);
                  onAnnounce('Education board updated.', 'navigation');
                }}
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.code} — {board.region}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4 space-y-2">
              <label
                htmlFor="normal-stream-select"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Academic Stream / Category
              </label>
              <select
                id="normal-stream-select"
                value={selectedStream?.id ?? selectedStreamId}
                onChange={(e) => {
                  const chosen = streams.find((s) => s.id === e.target.value);
                  onSelectStream(e.target.value);
                  onAnnounce(`Selected stream ${chosen?.name ?? ''}.`, 'navigation');
                }}
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                {streams.map((stream) => (
                  <option key={stream.id} value={stream.id}>
                    {stream.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stream scope: {selectedStream?.description ?? 'Configurable per board.'}
          </p>
        </SurfacePanel>
      )}

      {/* CENTRAL STUDY MATERIAL HUB */}
      {activeSection === 'study_material' && (
        <StudyMaterialHub
          mode="normal"
          prefs={prefs}
          highContrast={highContrast}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          topics={publishedTopics}
          notes={publishedNotes}
          pdfDocuments={publishedPdfDocuments}
          audioLessons={publishedAudio}
          mediaAssets={contentState?.mediaAssets ?? []}
          pyqs={verifiedPyqs}
          bookmarks={bookmarks}
          onOpenPdf={(doc) => {
            setPreviewPdf({
              assetId: doc.assetId,
              title: doc.title,
              subjectId: doc.subjectId,
              chapterId: doc.chapterId,
              initialPage: doc.pageNumber ?? 1,
            });
            logNormalActivity({
              activityType: 'pdf_viewed',
              resourceId: doc.assetId,
              title: doc.title,
              subjectId: doc.subjectId,
              chapterId: doc.chapterId,
              pageNumber: doc.pageNumber ?? 1,
            });
          }}
          onOpenNote={(note) => {
            setSelectedNoteId(note.id);
            logNormalActivity({
              activityType: 'note_opened',
              resourceId: note.id,
              title: note.title,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
            });
            onSelectSection('notes');
            onAnnounce(`Opened note: ${note.title}`, 'navigation');
          }}
          onOpenPyq={() => onSelectSection('pyq')}
          onOpenPractice={() => onSelectSection('practice')}
          onStartAudio={onStartAudio}
          onToggleBookmark={(resType, resId, title, subId, chId, page, snippet) =>
            void handleToggleBookmark(resType as any, resId, title, subId, chId ?? '', { pageNumber: page, snippet })
          }
          onAnnounce={onAnnounce}
        />
      )}

      {/* VIDEO LESSONS & PLAYLISTS */}
      {activeSection === 'videos' && (
        <StudentVideoHub
          selectedClass={selectedClass}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          authToken={idToken}
          defaultAutoplayNext={prefs.autoNextLesson}
          savedVideoIds={bookmarks
            .filter((b) => b.resourceType === 'video')
            .map((b) => b.resourceId)}
          onToggleSaveVideo={(video) =>
            void handleToggleBookmark(
              'video',
              video.id,
              video.title,
              video.subjectId,
              video.chapterId
            )
          }
          onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
        />
      )}

      {/* SUBJECTS (INTERACTIVE ANDROID-FRIENDLY DRILL-DOWN) */}
      {activeSection === 'subjects' && (() => {
        const activeSubject = selectedSubjectId
          ? publishedSubjects.find((s) => s.id === selectedSubjectId) ?? null
          : null;

        return (
          <div className="space-y-4">
            {loading ? (
              <div className="space-y-3 py-2" aria-busy="true">
                <div className="h-20 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-20 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-20 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ) : publishedSubjects.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="w-5 h-5" />}
                readinessLabel="Subjects Published: 0"
                title="No subjects published for this stream yet"
                description="Published subjects for your selected board, class, and stream will appear here."
                actionLabel="Change Class or Board"
                onAction={() => onSelectSection('classes')}
              />
            ) : !activeSubject ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                    Your Subjects ({publishedSubjects.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSelectSection('notes')}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    All Notes
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {publishedSubjects.map((sub) => {
                    const chCount = publishedChapters.filter((c) => c.subjectId === sub.id).length;
                    const noteCount = publishedNotes.filter((n) => n.subjectId === sub.id).length;
                    const pdfCount = publishedPdfDocuments.filter((p) => p.subjectId === sub.id).length;
                    const audioCount = publishedAudio.filter((a) => a.subjectId === sub.id).length;
                    const metaParts: string[] = [`${chCount} ${chCount === 1 ? 'chapter' : 'chapters'}`];
                    if (noteCount + pdfCount > 0) metaParts.push(`${noteCount + pdfCount} notes/PDFs`);
                    if (audioCount > 0) metaParts.push(`${audioCount} audio`);

                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setSelectedSubjectId(sub.id);
                          setExpandedChapterId(null);
                          onAnnounce(`Opened ${sub.name}.`, 'navigation');
                        }}
                        className="w-full text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-3.5 hover:border-blue-500 dark:hover:border-blue-400 transition-colors cursor-pointer active:scale-[0.99] min-h-[76px]"
                      >
                        {sub.iconAssetId ? (
                          <img
                            src={`/api/files/${encodeURIComponent(sub.iconAssetId)}`}
                            alt={`${sub.name} icon`}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                            <BookOpen className="w-5 h-5" aria-hidden="true" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                            {sub.name}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {sub.code} · {sub.medium}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums truncate">
                            {metaParts.join(' · ')}
                          </p>
                        </div>
                        <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (() => {
              const subChapters = publishedChapters.filter((c) => c.subjectId === activeSubject.id);
              const subNotes = publishedNotes.filter((n) => n.subjectId === activeSubject.id);
              const subPdfs = publishedPdfDocuments.filter((p) => p.subjectId === activeSubject.id);
              const subAudio = publishedAudio.filter((a) => a.subjectId === activeSubject.id);

              const chapterIdSet = new Set(subChapters.map((c) => c.id));
              const generalNotes = subNotes.filter((n) => !n.chapterId || !chapterIdSet.has(n.chapterId));
              const generalPdfs = subPdfs.filter((p) => !p.chapterId || !chapterIdSet.has(p.chapterId));
              const generalAudio = subAudio.filter((a) => !a.chapterId || !chapterIdSet.has(a.chapterId));
              const hasGeneralResources =
                generalNotes.length > 0 || generalPdfs.length > 0 || generalAudio.length > 0;

              return (
                <div className="space-y-4">
                  {/* Subject Header Card */}
                  <SurfacePanel highContrast={highContrast} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSubjectId(null);
                            setExpandedChapterId(null);
                            onAnnounce('Returned to all subjects.', 'navigation');
                          }}
                          aria-label="Back to all subjects"
                          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                        >
                          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <div className="min-w-0">
                          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 truncate">
                            {activeSubject.name}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {activeSubject.code} · {subChapters.length} chapters · {subPdfs.length + subNotes.length} files
                          </p>
                        </div>
                      </div>
                    </div>

                    {activeSubject.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {activeSubject.description}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        variant="primary"
                        onClick={() => {
                          setAiSubjectId(activeSubject.id);
                          setAiChapterId('');
                          setAiMaterialContext({
                            title: activeSubject.name,
                            text: activeSubject.description || `${activeSubject.name} (${activeSubject.code})`,
                          });
                          setAiQuestionContext(null);
                          onSelectSection('ai_teacher');
                        }}
                      >
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>Ask AI Teacher</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => onSelectSection('pyq')}
                      >
                        <History className="w-4 h-4" aria-hidden="true" />
                        <span>Subject PYQs</span>
                      </Button>
                    </div>
                  </SurfacePanel>

                  {/* Chapters Accordion List */}
                  <div className="space-y-2.5">
                    <h3 className="font-display text-sm font-bold text-slate-800 dark:text-slate-200 px-0.5">
                      Chapters ({subChapters.length})
                    </h3>

                    {subChapters.length === 0 ? (
                      <SurfacePanel highContrast={highContrast} className="p-4 text-xs text-slate-600 dark:text-slate-300">
                        No chapters added yet for {activeSubject.name}. Any uploaded PDFs, notes, or audio appear below.
                      </SurfacePanel>
                    ) : (
                      subChapters.map((ch) => {
                        const isOpen = expandedChapterId === ch.id;
                        const chTopics = publishedTopics.filter((t) => t.chapterId === ch.id);
                        const chNotes = subNotes.filter((n) => n.chapterId === ch.id);
                        const chPdfs = subPdfs.filter((p) => p.chapterId === ch.id);
                        const chAudio = subAudio.filter((a) => a.chapterId === ch.id);
                        const isBookmarked = bookmarks.some(
                          (b) => b.resourceType === 'chapter' && b.resourceId === ch.id
                        );
                        const itemCount = chNotes.length + chPdfs.length + chAudio.length;

                        return (
                          <div
                            key={ch.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpen = !isOpen;
                                setExpandedChapterId(nextOpen ? ch.id : null);
                                if (nextOpen) {
                                  logNormalActivity({
                                    activityType: 'chapter_studied',
                                    resourceId: ch.id,
                                    title: `Ch ${ch.chapterNumber}: ${ch.title}`,
                                    subjectId: activeSubject.id,
                                    chapterId: ch.id,
                                  });
                                }
                                onAnnounce(
                                  `${isOpen ? 'Collapsed' : 'Expanded'} Chapter ${ch.chapterNumber}: ${ch.title}.`,
                                  'navigation'
                                );
                              }}
                              aria-expanded={isOpen}
                              className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                                  Ch {ch.chapterNumber}: {ch.title}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {chTopics.length} topics · {itemCount} {itemCount === 1 ? 'resource' : 'resources'}
                                </p>
                              </div>
                              {isOpen ? (
                                <ChevronDown className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
                              )}
                            </button>

                            {isOpen && (
                              <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3.5 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
                                {chTopics.length > 0 && (
                                  <div className="space-y-1">
                                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                      Topics
                                    </p>
                                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc list-inside">
                                      {chTopics.map((topic) => (
                                        <li key={topic.id}>{topic.title}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}

                                {chPdfs.length > 0 && (
                                  <div className="space-y-2">
                                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                      PDF Documents ({chPdfs.length})
                                    </p>
                                    {chPdfs.map((doc) => (
                                      <div
                                        key={doc.id}
                                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                            {doc.title}
                                          </p>
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                            {doc.pageCount} pages · {doc.language}
                                          </p>
                                        </div>
                                        <Button
                                          variant="secondary"
                                          onClick={() => {
                                            setPreviewPdf({
                                              assetId: doc.pdfAssetId,
                                              title: doc.title,
                                              extractedOcrText: doc.extractedText,
                                              ocrPages: doc.ocrPages,
                                              ocrStatus: doc.ocrStatus,
                                              allowDownload: doc.allowDownload,
                                              subjectId: doc.subjectId,
                                              chapterId: doc.chapterId ?? undefined,
                                            });
                                            logNormalActivity({
                                              activityType: 'pdf_viewed',
                                              resourceId: doc.pdfAssetId,
                                              title: doc.title,
                                              subjectId: doc.subjectId,
                                              chapterId: doc.chapterId ?? undefined,
                                              pageNumber: 1,
                                            });
                                          }}
                                        >
                                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>Open</span>
                                        </Button>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {chNotes.length > 0 && (
                                  <div className="space-y-2">
                                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                      Study Notes ({chNotes.length})
                                    </p>
                                    {chNotes.map((note) => (
                                      <div
                                        key={note.id}
                                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                            {note.title}
                                          </p>
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {(note.contentType ?? 'note').replace(/_/g, ' ')}
                                          </p>
                                        </div>
                                        <Button
                                          variant="secondary"
                                          onClick={() => {
                                            if (note.documentAssetId) {
                                              handleOpenNotePdf(note);
                                            } else {
                                              setSelectedNoteId(note.id);
                                              onSelectSection('notes');
                                            }
                                          }}
                                        >
                                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>{note.documentAssetId ? 'Open' : 'Read'}</span>
                                        </Button>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {chAudio.length > 0 && (
                                  <div className="flex flex-wrap gap-2">
                                    {chAudio.map((aud) => (
                                      <Button
                                        key={aud.id}
                                        variant="audio"
                                        onClick={() =>
                                          handleListenWithProgress(
                                            aud.id,
                                            aud.title,
                                            aud.transcriptText,
                                            activeSubject.id,
                                            ch.id,
                                            aud.audioAssetId
                                              ? `/api/files/${encodeURIComponent(aud.audioAssetId)}`
                                              : undefined,
                                            'audio_lesson'
                                          )
                                        }
                                      >
                                        <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>{aud.title}</span>
                                      </Button>
                                    ))}
                                  </div>
                                )}

                                {chNotes.length === 0 && chPdfs.length === 0 && chAudio.length === 0 && (
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    No notes, PDFs, or audio uploaded for this chapter yet.
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAiSubjectId(activeSubject.id);
                                      setAiChapterId(ch.id);
                                      setAiMaterialContext({
                                        title: `Ch ${ch.chapterNumber}: ${ch.title}`,
                                        text: `${activeSubject.name} — Chapter ${ch.chapterNumber}: ${ch.title}`,
                                      });
                                      setAiQuestionContext(null);
                                      onSelectSection('ai_teacher');
                                    }}
                                    className="min-h-10 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Explain Chapter</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!user) {
                                        onAnnounce('Sign in from Profile to track chapter completion.', 'navigation');
                                        onSelectSection('profile');
                                        return;
                                      }
                                      if (!completedChapterIds.includes(ch.id)) {
                                        setCompletedChapterIds((prev) => [...prev, ch.id]);
                                      }
                                      logNormalActivity({
                                        activityType: 'chapter_completed',
                                        resourceId: ch.id,
                                        title: `Ch ${ch.chapterNumber}: ${ch.title}`,
                                        subjectId: activeSubject.id,
                                        chapterId: ch.id,
                                        progressPercent: 100,
                                        completed: true,
                                      });
                                      getFreshToken()
                                        .then((tok) =>
                                          tok
                                            ? saveStudentProgress(tok, {
                                                subjectId: activeSubject.id,
                                                chapterId: ch.id,
                                                lastModeUsed: 'normal',
                                                completedNotesCount: 1,
                                              })
                                            : null
                                        )
                                        .catch(() => {});
                                      onAnnounce(`Marked Chapter ${ch.chapterNumber}: ${ch.title} completed.`, 'navigation');
                                    }}
                                    className={`min-h-10 px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                      completedChapterIds.includes(ch.id)
                                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{completedChapterIds.includes(ch.id) ? 'Completed' : 'Mark Complete'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleBookmark(
                                        'chapter',
                                        ch.id,
                                        `Ch ${ch.chapterNumber}: ${ch.title}`,
                                        activeSubject.id,
                                        ch.id
                                      )
                                    }
                                    className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{isBookmarked ? 'Saved' : 'Save'}</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* General Subject-Level Resources */}
                  {hasGeneralResources && (
                    <div className="space-y-2.5">
                      <h3 className="font-display text-sm font-bold text-slate-800 dark:text-slate-200 px-0.5">
                        More Resources ({generalPdfs.length + generalNotes.length + generalAudio.length})
                      </h3>
                      <div className="space-y-2">
                        {generalPdfs.map((doc) => (
                          <div
                            key={doc.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {doc.title}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                PDF · {doc.pageCount} pages
                              </p>
                            </div>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setPreviewPdf({
                                  assetId: doc.pdfAssetId,
                                  title: doc.title,
                                  extractedOcrText: doc.extractedText,
                                  ocrPages: doc.ocrPages,
                                  ocrStatus: doc.ocrStatus,
                                  allowDownload: doc.allowDownload,
                                  subjectId: doc.subjectId,
                                });
                                logNormalActivity({
                                  activityType: 'pdf_viewed',
                                  resourceId: doc.pdfAssetId,
                                  title: doc.title,
                                  subjectId: doc.subjectId,
                                  pageNumber: 1,
                                });
                              }}
                            >
                              <Eye className="w-4 h-4" aria-hidden="true" />
                              <span>Open</span>
                            </Button>
                          </div>
                        ))}
                        {generalNotes.map((note) => (
                          <div
                            key={note.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {note.title}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Note · {(note.contentType ?? 'note').replace(/_/g, ' ')}
                              </p>
                            </div>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                if (note.documentAssetId) {
                                  handleOpenNotePdf(note);
                                } else {
                                  setSelectedNoteId(note.id);
                                  onSelectSection('notes');
                                }
                              }}
                            >
                              <FileText className="w-4 h-4" aria-hidden="true" />
                              <span>{note.documentAssetId ? 'Open' : 'Read'}</span>
                            </Button>
                          </div>
                        ))}
                        {generalAudio.map((aud) => (
                          <Button
                            key={aud.id}
                            variant="audio"
                            onClick={() =>
                              handleListenWithProgress(
                                aud.id,
                                aud.title,
                                aud.transcriptText,
                                activeSubject.id,
                                '',
                                aud.audioAssetId
                                  ? `/api/files/${encodeURIComponent(aud.audioAssetId)}`
                                  : undefined,
                                'audio_lesson'
                              )
                            }
                          >
                            <Headphones className="w-4 h-4" aria-hidden="true" />
                            <span>{aud.title}</span>
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
            <ExplorePageAdSlot />
          </div>
        );
      })()}

      {/* NOTES & PDF DOCUMENTS */}
      {activeSection === 'notes' && (
        <div className="space-y-6">
          {publishedPdfDocuments.length > 0 && (
            <SurfacePanel highContrast={highContrast} className="space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Published PDF Study Documents ({publishedPdfDocuments.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {publishedPdfDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {doc.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {doc.pageCount} page(s) · {doc.language} · OCR: {doc.ocrStatus}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setPreviewPdf({
                            assetId: doc.pdfAssetId,
                            title: doc.title,
                            extractedOcrText: doc.extractedText,
                            ocrPages: doc.ocrPages,
                            ocrStatus: doc.ocrStatus,
                            allowDownload: doc.allowDownload,
                            subjectId: doc.subjectId,
                            chapterId: doc.chapterId ?? undefined,
                          });
                          logNormalActivity({
                            activityType: 'pdf_viewed',
                            resourceId: doc.pdfAssetId,
                            title: doc.title,
                            subjectId: doc.subjectId,
                            chapterId: doc.chapterId ?? undefined,
                            pageNumber: 1,
                          });
                        }}
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Open PDF</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void handleToggleBookmark(
                            'pdf',
                            doc.pdfAssetId,
                            doc.title,
                            doc.subjectId,
                            doc.chapterId ?? ''
                          )
                        }
                      >
                        <Bookmark className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {bookmarks.some(
                            (b) => b.resourceType === 'pdf' && b.resourceId === doc.pdfAssetId
                          )
                            ? 'Bookmarked'
                            : 'Bookmark'}
                        </span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setAiSubjectId(doc.subjectId);
                          setAiChapterId(doc.chapterId ?? '');
                          setAiMaterialContext({
                            title: doc.title,
                            text: doc.extractedText || doc.title,
                          });
                          setAiQuestionContext(null);
                          setQuickAiOpen(true);
                          onAnnounce(`Opened AI Teacher for ${doc.title} while keeping your PDF position.`, 'navigation');
                        }}
                      >
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>Ask AI</span>
                      </Button>
                      {prefs.ttsEnabled && doc.extractedText?.trim() && (
                        <Button
                          variant="audio"
                          onClick={() =>
                            handleListenWithProgress(
                              `pdf-doc-${doc.id}`,
                              doc.title,
                              doc.extractedText,
                              doc.subjectId,
                              doc.chapterId ?? '',
                              undefined,
                              'pdf'
                            )
                          }
                        >
                          <Headphones className="w-4 h-4" aria-hidden="true" />
                          <span>Listen</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </SurfacePanel>
          )}

          <NotesReader
            highContrast={highContrast}
            ttsEnabled={prefs.ttsEnabled}
            audioStatus={audioState.status}
            activeAudioId={audioState.activeTrackId}
            currentSegmentIndex={audioState.currentSegmentIndex}
            totalSegments={audioState.totalSegments}
            publishedNotes={publishedNotes}
            chapters={publishedChapters}
            subjects={publishedSubjects}
            initialNoteId={selectedNoteId}
            bookmarkedNoteIds={bookmarks.filter((b) => b.resourceType === 'note').map((b) => b.resourceId)}
            onToggleNoteBookmark={(note) =>
              void handleToggleBookmark('note', note.id, note.title, note.subjectId, note.chapterId)
            }
            onNoteViewed={(note) =>
              logNormalActivity({
                activityType: 'note_opened',
                resourceId: note.id,
                title: note.title,
                subjectId: note.subjectId,
                chapterId: note.chapterId,
              })
            }
            onPreviewPdf={handleOpenNotePdf}
            onAskAi={(note) => {
              setAiSubjectId(note.subjectId);
              setAiChapterId(note.chapterId);
              setAiMaterialContext({
                title: note.title,
                text: note.contentMarkdown || note.title,
              });
              setAiQuestionContext(null);
              setQuickAiOpen(true);
              onAnnounce(`Opened AI Teacher for note ${note.title}.`, 'navigation');
            }}
            onStartAudio={(id, title, text, segs, startIdx) => {
              const matched = publishedNotes.find((n) => `note-${n.id}` === id);
              handleListenWithProgress(
                id,
                title,
                text,
                matched?.subjectId ?? '',
                matched?.chapterId ?? '',
                undefined,
                'note',
                segs,
                startIdx
              );
            }}
            onPauseAudio={onPauseAudio}
            onResumeAudio={onResumeAudio}
            onStopAudio={onStopAudio}
            onRepeatParagraph={onRepeatParagraph}
            onPreviousParagraph={onPreviousParagraph}
            onNextParagraph={onNextParagraph}
            onAnnounce={onAnnounce}
          />
        </div>
      )}

      {/* PYQ BANK (SUBJECT -> YEAR -> PYQ) */}
      {activeSection === 'pyq' && (
        <SubjectYearPyqBank
          highContrast={highContrast}
          mode="normal"
          ttsEnabled={prefs.ttsEnabled}
          boardId={selectedBoardId}
          classLevel={selectedClass}
          subjects={publishedSubjects}
          pyqState={pyqState}
          pdfDocuments={publishedPdfDocuments}
          mediaAssets={contentState?.mediaAssets ?? []}
          notes={publishedNotes}
          bookmarks={bookmarks}
          onOpenPdf={(doc) => {
            setPreviewPdf({
              assetId: doc.assetId,
              title: doc.title,
              extractedOcrText: doc.extractedOcrText,
              subjectId: doc.subjectId,
              chapterId: doc.chapterId,
              initialPage: 1,
            });
            logNormalActivity({
              activityType: 'pdf_viewed',
              resourceId: doc.assetId,
              title: doc.title,
              subjectId: doc.subjectId,
              chapterId: doc.chapterId,
              pageNumber: 1,
            });
          }}
          onPreviewAsset={(asset) => {
            if (asset.kind === 'pdf') {
              setPreviewPdf({
                assetId: asset.id,
                title: asset.title || asset.fileName,
                subjectId: asset.subjectId,
                chapterId: asset.chapterId,
                initialPage: 1,
              });
              logNormalActivity({
                activityType: 'pdf_viewed',
                resourceId: asset.id,
                title: asset.title || asset.fileName,
                subjectId: asset.subjectId,
                chapterId: asset.chapterId,
                pageNumber: 1,
              });
            }
          }}
          onOpenNote={(note) => {
            setSelectedNoteId(note.id);
            logNormalActivity({
              activityType: 'note_opened',
              resourceId: note.id,
              title: note.title,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
            });
            onSelectSection('notes');
            onAnnounce(`Opened note: ${note.title}`, 'navigation');
          }}
          onAskAiQuestion={(q) => {
            setAiSubjectId(q.subjectId);
            setAiChapterId(q.chapterId);
            setAiMaterialContext(null);
            setAiQuestionContext(q);
            setQuickAiOpen(true);
            onAnnounce(`Opened AI Teacher to explain ${q.examYear} PYQ.`, 'navigation');
          }}
          onAskAiMaterial={(title, text, subjectId, chapterId) => {
            setAiSubjectId(subjectId ?? '');
            setAiChapterId(chapterId ?? '');
            setAiMaterialContext({ title, text });
            setAiQuestionContext(null);
            setQuickAiOpen(true);
            onAnnounce(`Opened AI Teacher for ${title}.`, 'navigation');
          }}
          onToggleBookmark={(resType, resId, title, subId, chId) =>
            void handleToggleBookmark(resType as any, resId, title, subId, chId ?? '')
          }
          onStartAudio={(id, title, text, audioUrl, sourceType) =>
            handleListenWithProgress(
              id,
              title,
              text ?? title,
              '',
              '',
              audioUrl,
              sourceType ?? 'pyq'
            )
          }
          onAnnounce={onAnnounce}
        />
      )}

      {/* PRACTICE */}
      {activeSection === 'practice' && (
        <PracticeTestsSection
          highContrast={highContrast}
          mode="normal"
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          tests={contentState?.mockTests ?? []}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          topics={publishedTopics}
          boards={boards}
          streams={streams}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          initialTab={initialPracticeTab}
          speechRecognitionEnabled={prefs.speechRecognitionEnabled}
          onStartAudio={(id, title, text) => onStartAudio(id, title, text)}
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onOpenProfile={() => onSelectSection('profile')}
          onAnnounce={onAnnounce}
          onExamRunningChange={onExamRunningChange}
        />
      )}

      {/* SMART CAMERA SCANNER */}
      {activeSection === 'scanner' && (
        <SmartScannerWorkspace
          mode="normal"
          prefs={prefs}
          highContrast={highContrast}
          boards={boards}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          notes={publishedNotes}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          audioState={audioState}
          onStartAudio={(id, title, text, audioUrl, sourceType, segments) =>
            onStartAudio(id, title, text, audioUrl, sourceType ?? 'ocr', segments)
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onRepeatParagraph={onRepeatParagraph}
          onSendToAiAssistant={(payload) => {
            setAiSubjectId(payload.subjectId ?? '');
            setAiChapterId(payload.chapterId ?? '');
            setAiQuestionContext(null);
            setAiMaterialContext({
              title: payload.title,
              text: payload.materialText,
              toolMode: payload.toolMode,
            });
            onSelectSection('ai_teacher');
            onAnnounce('Opened AI Study Assistant with scanned material.', 'navigation');
          }}
          onOpenProfile={() => onSelectSection('profile')}
          onAnnounce={onAnnounce}
        />
      )}

      {/* AI TEACHER DEDICATED SECTION */}
      {activeSection === 'ai_teacher' && (
        <AiStudyAssistant
          mode="normal"
          prefs={prefs}
          highContrast={highContrast}
          boards={boards}
          streams={streams}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          topics={publishedTopics}
          notes={publishedNotes}
          pdfDocuments={publishedPdfDocuments}
          pyqs={verifiedPyqs}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          initialSubjectId={aiSubjectId}
          initialChapterId={aiChapterId}
          initialMaterialContext={aiMaterialContext}
          initialQuestionContext={aiQuestionContext}
          audioState={audioState}
          onSelectBoard={onSelectBoard}
          onSelectClass={onSelectClass}
          onSelectStream={onSelectStream}
          onStartAudio={(id, title, text, audioUrl, sourceType, segments) =>
            onStartAudio(id, title, text, audioUrl, sourceType ?? 'explanation', segments)
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onOpenProfile={() => onSelectSection('profile')}
          onAnnounce={onAnnounce}
        />
      )}

      {/* CONTEXT-PRESERVING QUICK AI TEACHER PANEL (keeps current note/PDF/PYQ position) */}
      {quickAiOpen && activeSection !== 'ai_teacher' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Contextual AI Study Assistant"
          className="fixed inset-0 z-40 bg-black/50 flex justify-end"
        >
          <div className="w-full max-w-4xl h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                  In-Context AI Teacher (Your current reading position is preserved)
                </p>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                  {aiQuestionContext
                    ? `Explain ${aiQuestionContext.examYear} PYQ`
                    : aiMaterialContext?.title || 'AI Study Assistant'}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuickAiOpen(false);
                    onSelectSection('ai_teacher');
                  }}
                >
                  Open Full Tab
                </Button>
                <button
                  type="button"
                  onClick={() => setQuickAiOpen(false)}
                  aria-label="Close contextual AI Teacher and return to study position"
                  className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <AiStudyAssistant
              mode="normal"
              prefs={prefs}
              highContrast={highContrast}
              boards={boards}
              streams={streams}
              subjects={publishedSubjects}
              chapters={publishedChapters}
              topics={publishedTopics}
              notes={publishedNotes}
              pdfDocuments={publishedPdfDocuments}
              pyqs={verifiedPyqs}
              selectedBoardId={selectedBoardId}
              selectedClass={selectedClass}
              selectedStreamId={selectedStreamId}
              initialSubjectId={aiSubjectId}
              initialChapterId={aiChapterId}
              initialMaterialContext={aiMaterialContext}
              initialQuestionContext={aiQuestionContext}
              audioState={audioState}
              onSelectBoard={onSelectBoard}
              onSelectClass={onSelectClass}
              onSelectStream={onSelectStream}
              onStartAudio={(id, title, text, audioUrl, sourceType, segments) =>
                onStartAudio(id, title, text, audioUrl, sourceType ?? 'explanation', segments)
              }
              onPauseAudio={onPauseAudio}
              onResumeAudio={onResumeAudio}
              onStopAudio={onStopAudio}
              onOpenProfile={() => {
                setQuickAiOpen(false);
                onSelectSection('profile');
              }}
              onAnnounce={onAnnounce}
            />
          </div>
        </div>
      )}

      {/* PROFILE */}
      {activeSection === 'profile' && (
        <StudentProfilePanel
          highContrast={highContrast}
          currentMode="normal"
          selectedClass={selectedClass}
          selectedBoardId={selectedBoardId}
          selectedStreamId={selectedStreamId}
          boards={boards}
          streams={streams}
          subjects={publishedSubjects}
          chapters={publishedChapters}
          initialTab={initialProfileTab}
          onSyncClass={onSelectClass}
          onSyncBoard={onSelectBoard}
          onSyncStream={onSelectStream}
          onSyncLanguage={(lang) =>
            onUpdatePrefs({
              ...prefs,
              speechLanguage: lang === 'hi' ? 'hi-IN' : 'en-IN',
            })
          }
          onOpenBookmarkTarget={handleOpenBookmarkTarget}
          onResumeActivity={handleResumeActivity}
          onAnnounce={onAnnounce}
        />
      )}

      {/* NOTIFICATIONS, EXAM ALERTS & SMART REMINDERS */}
      {activeSection === 'notifications' && (
        <NotificationCenterHub
          highContrast={highContrast}
          mode="normal"
          language={prefs.speechLanguage}
          onSelectSection={onSelectSection}
          onOpenActionTarget={(target: NotificationActionTarget) => {
            if (target.type === 'open_pdf' && target.resourceId) {
              const matchedDoc = publishedPdfDocuments.find(
                (d) => d.id === target.resourceId || d.pdfAssetId === target.resourceId
              );
              if (matchedDoc) {
                setPreviewPdf({
                  assetId: matchedDoc.pdfAssetId,
                  title: matchedDoc.title,
                  extractedOcrText: matchedDoc.extractedText,
                  ocrPages: matchedDoc.ocrPages,
                  ocrStatus: matchedDoc.ocrStatus,
                  allowDownload: matchedDoc.allowDownload,
                  subjectId: matchedDoc.subjectId,
                  chapterId: matchedDoc.chapterId ?? undefined,
                });
                return;
              }
            }
            if (target.subjectId) {
              setAiSubjectId(target.subjectId);
            }
            if (target.chapterId) {
              setAiChapterId(target.chapterId);
            }
            if (target.section) {
              onSelectSection(target.section);
            }
          }}
          onAnnounce={onAnnounce}
        />
      )}

      {/* SETTINGS */}
      {activeSection === 'settings' && (
        <SettingsPanel
          prefs={prefs}
          highContrast={highContrast}
          onUpdatePrefs={onUpdatePrefs}
          onAnnounce={onAnnounce}
        />
      )}
        </div>
        {!suppressWorkspaceAds && <DesktopSidebarAdSlot />}
      </div>
    </div>
  );
}
