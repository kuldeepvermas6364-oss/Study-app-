import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Eye,
  Headphones,
  History,
  Repeat,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { StudyMaterialHub } from '../student/StudyMaterialHub.tsx';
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
  recordStudentHistoryEvent,
  saveStudentProgress,
  type CurriculumContentResponse,
  type PyqRecordsResponse,
} from '../../services/apiClient.ts';
import type { SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import { formatCurriculumBreadcrumb } from '../../shared/domain/curriculum.ts';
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

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchStreams(selectedBoardId, selectedClass)
      .then((streamRes) => {
        if (!active) return;
        setStreams(streamRes.streams);
        const matchingStream = streamRes.streams.find((s) => s.id === selectedStreamId);
        const nextStreamId = matchingStream?.id ?? streamRes.streams[0]?.id ?? '';
        if (nextStreamId && nextStreamId !== selectedStreamId) {
          onSelectStream(nextStreamId);
        }
        return Promise.all([
          fetchCurriculumContent(selectedBoardId, selectedClass, nextStreamId),
          fetchPyqRecords(selectedBoardId, selectedClass),
        ]);
      })
      .then((results) => {
        if (!active || !results) return;
        setContentState(results[0]);
        setPyqState(results[1]);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load curriculum workspace.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedBoardId, selectedClass, selectedStreamId, onSelectStream]);

  const selectedBoard = boards.find((b) => b.id === selectedBoardId);
  const selectedStream = streams.find((s) => s.id === selectedStreamId) ?? streams[0];

  const breadcrumb = formatCurriculumBreadcrumb({
    boardName: selectedBoard?.code ?? 'CBSE',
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
      return;
    }
    getFreshToken()
      .then((tok) => (tok ? fetchStudentBookmarks(tok) : null))
      .then((res) => {
        if (active && res) setBookmarks(res.bookmarks);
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
    completed?: boolean;
    progressPercent?: number | null;
  }) => {
    if (!user) return;
    const subName = publishedSubjects.find((s) => s.id === params.subjectId)?.name;
    const ch = publishedChapters.find((c) => c.id === params.chapterId);
    getFreshToken()
      .then((tok) =>
        tok
          ? recordStudentHistoryEvent(tok, {
              mode: 'normal',
              activityType: params.activityType,
              resourceId: params.resourceId,
              title: params.title,
              subjectId: params.subjectId ?? '',
              subjectName: subName,
              chapterId: params.chapterId ?? '',
              chapterTitle: ch ? `Ch ${ch.chapterNumber}: ${ch.title}` : undefined,
              pageNumber: params.pageNumber,
              completed: params.completed,
              progressPercent: params.progressPercent,
            })
          : null
      )
      .catch(() => {});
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

      <div className="space-y-1">
        <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
          Normal Learning Mode · {breadcrumb}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
          Class 10 &amp; 12 Student Learning Dashboard
        </h1>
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
          }}
          onOpenNote={(note) => {
            setSelectedNoteId(note.id);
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

      {/* SUBJECTS */}
      {activeSection === 'subjects' && (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          {loading ? (
            <div className="space-y-2 py-4" aria-busy="true">
              <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : publishedSubjects.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              readinessLabel="Subjects Published: 0"
              title="No subjects published for this stream yet"
              description="Subjects, chapters, and topics are dynamically configured and published by administrators. Published subjects for your selected board and stream will appear here."
              actionLabel="Change Class or Board"
              onAction={() => onSelectSection('classes')}
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                  Published Subjects ({publishedSubjects.length})
                </h2>
                <Button variant="secondary" onClick={() => onSelectSection('notes')}>
                  Open Notes
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {publishedSubjects.map((sub) => {
                  const subChapters = publishedChapters.filter((c) => c.subjectId === sub.id);
                  const subAudio = publishedAudio.filter((a) => a.subjectId === sub.id);
                  return (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {sub.iconAssetId && (
                            <img
                              src={`/api/files/${encodeURIComponent(sub.iconAssetId)}`}
                              alt={`${sub.name} icon`}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                            />
                          )}
                          <div>
                            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                              {sub.code} · {sub.medium}
                            </p>
                            <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                              {sub.name}
                            </h3>
                          </div>
                        </div>
                      </div>
                      {sub.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{sub.description}</p>
                      )}
                      {subChapters.length > 0 && (
                        <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Chapters ({subChapters.length})
                          </p>
                          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                            {subChapters.map((ch) => {
                              const topicsCount = publishedTopics.filter(
                                (t) => t.chapterId === ch.id
                              ).length;
                              const isBookmarked = bookmarks.some(
                                (b) => b.resourceType === 'chapter' && b.resourceId === ch.id
                              );
                              return (
                                <li key={ch.id} className="flex items-center justify-between gap-2">
                                  <span>
                                    Ch {ch.chapterNumber}: {ch.title}
                                    {topicsCount > 0 ? ` (${topicsCount} topics)` : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleBookmark(
                                        'chapter',
                                        ch.id,
                                        `Ch ${ch.chapterNumber}: ${ch.title}`,
                                        sub.id,
                                        ch.id
                                      )
                                    }
                                    className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                                  >
                                    {isBookmarked ? 'Bookmarked' : 'Bookmark'}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      {subAudio.length > 0 && (
                        <div className="pt-2 flex flex-wrap gap-2">
                          {subAudio.map((aud) => (
                            <Button
                              key={aud.id}
                              variant="audio"
                              onClick={() =>
                                onStartAudio(
                                  aud.id,
                                  aud.title,
                                  aud.transcriptText,
                                  aud.audioAssetId ? `/api/files/${encodeURIComponent(aud.audioAssetId)}` : undefined
                                )
                              }
                            >
                              <Headphones className="w-4 h-4" aria-hidden="true" />
                              <span>Listen: {aud.title}</span>
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <ExplorePageAdSlot />
        </SurfacePanel>
      )}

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

      {/* PYQ */}
      {activeSection === 'pyq' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6">
          <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 pb-4 text-center sm:text-left">
            <div className="pr-2 sm:pr-4 space-y-0.5">
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Cat 01</p>
              <p className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-tight">
                Exact Repeats
              </p>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {pyqState?.repeatedClusters.exactRepeat.length ?? 0} clusters
              </p>
            </div>
            <div className="px-2 sm:px-4 space-y-0.5">
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Cat 02</p>
              <p className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-tight">
                Similar Wording
              </p>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {pyqState?.repeatedClusters.similarWording.length ?? 0} clusters
              </p>
            </div>
            <div className="pl-2 sm:pl-4 space-y-0.5">
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Cat 03</p>
              <p className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-tight">
                Repeated Concepts
              </p>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {pyqState?.repeatedClusters.repeatedConcept.length ?? 0} clusters
              </p>
            </div>
          </div>

          {verifiedPapers.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Verified Board Question Papers ({verifiedPapers.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {verifiedPapers.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{p.title}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Year: {p.examYear} · {p.language}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => setPreviewPdf({ assetId: p.pdfAssetId, title: p.title })}
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>Open PDF</span>
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {verifiedPyqs.length > 0 ? (
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Verified Previous Year Questions ({verifiedPyqs.length})
              </h2>
              <div className="space-y-2.5">
                {verifiedPyqs.map((q) => (
                  <div
                    key={q.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3.5 sm:p-4 space-y-2.5"
                  >
                    <p className="text-xs font-mono text-blue-700 dark:text-blue-400 tabular-nums">
                      {q.examYear} · {q.marks} Marks · {q.difficulty}
                    </p>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                      {q.questionText}
                    </p>
                    {q.answerText && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        <strong>Answer:</strong> {q.answerText}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleBookmark(
                            'pyq',
                            q.id,
                            `PYQ (${q.examYear}): ${q.questionText.slice(0, 80)}`,
                            q.subjectId,
                            q.chapterId
                          )
                        }
                        className="min-h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {bookmarks.some((b) => b.resourceType === 'pyq' && b.resourceId === q.id)
                            ? 'Bookmarked'
                            : 'Bookmark'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAiSubjectId(q.subjectId);
                          setAiChapterId(q.chapterId);
                          setAiMaterialContext(null);
                          setAiQuestionContext(q);
                          setQuickAiOpen(true);
                          onAnnounce(`Opened AI Teacher to explain ${q.examYear} PYQ.`, 'navigation');
                        }}
                        className="min-h-10 px-3 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 inline-flex items-center whitespace-nowrap cursor-pointer"
                      >
                        Explain with AI
                      </button>
                      {prefs.ttsEnabled && (
                        <button
                          type="button"
                          onClick={() =>
                            handleListenWithProgress(
                              `pyq-${q.id}`,
                              `PYQ ${q.examYear}`,
                              `Question (${q.examYear}, ${q.marks} marks): ${q.questionText}. Answer: ${q.answerText}`,
                              q.subjectId,
                              q.chapterId
                            )
                          }
                          className="min-h-10 px-3 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 inline-flex items-center whitespace-nowrap cursor-pointer"
                        >
                          Listen
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <EmptyState
                icon={<History className="w-5 h-5" />}
                readinessLabel={`Verified Papers: ${pyqState?.verifiedPaperCount ?? 0} · Window: 5 Years`}
                title="5-Year Verified PYQ Archive Empty"
                description="No fabricated exam papers or frequencies are shown. Verified previous year questions published by administrators appear here."
              />
              <EmptyState
                icon={<Repeat className="w-5 h-5" />}
                readinessLabel="Strict Repetition Separation Enforced"
                title="Repeated Question Analysis Standby"
                description="Exact repeats, similar-wording questions, and repeated concepts remain separated in dedicated records and require verified paper evidence."
              />
            </div>
          )}
        </SurfacePanel>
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
