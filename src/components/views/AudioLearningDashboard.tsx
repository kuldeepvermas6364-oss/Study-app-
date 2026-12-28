import {
  AlertTriangle,
  Bell,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  FileText,
  Headphones,
  HelpCircle,
  History,
  Layers,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  createStudentBookmark,
  createStudentStudyPlan,
  deleteStudentBookmark,
  deleteStudentStudyPlan,
  fetchBoards,
  fetchCurriculumContent,
  fetchPublishedTestQuestions,
  fetchPyqRecords,
  fetchStreams,
  fetchStudentBookmarks,
  fetchStudentHistory,
  fetchStudentProgress,
  fetchStudentStudyPlans,
  fetchStudentTestAttempts,
  recordStudentHistoryEvent,
  saveStudentProgress,
  updateStudentStudyPlan,
  type CurriculumContentResponse,
  type PyqRecordsResponse,
} from '../../services/apiClient.ts';
import { enqueueCoalescedWrite } from '../../services/writeBatcher.ts';
import {
  getAudioResumePosition,
  listCachedOfflineStudyTexts,
  type CachedStudyTextEntry,
} from '../../services/audioPlaybackController.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from '../../services/voiceRecognitionBridge.ts';
import {
  ALLOWED_PLAYBACK_SPEEDS,
  clampAudioVolume,
  clampPlaybackSpeed,
  setVoiceNavigationEnabled,
} from '../../shared/domain/accessibility.ts';
import {
  getActiveTrack,
  type AudioTrackDescriptor,
  type CoordinatedAudioState,
} from '../../shared/domain/audioManager.ts';
import type { SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import { computeReadingProgressPercent } from '../../shared/domain/studyMaterials.ts';
import {
  parseVoiceCommand,
  SUPPORTED_VOICE_COMMAND_EXAMPLES,
  type VoiceCommandContext,
} from '../../shared/domain/voiceCommands.ts';
import type {
  AcademicStream,
  ClassLevel,
  EducationBoard,
  OcrPageExtraction,
  OcrProcessingStatus,
  StudentProgressRecord,
  StudyPlanItem,
  TestAttempt,
  TestQuestion,
} from '../../shared/types/academic.ts';
import type {
  AccessibilityPreferences,
  AudioDashboardTab,
  AudioSourceType,
  ParsedVoiceCommand,
  PlaybackSpeed,
  StudentSectionId,
} from '../../shared/types/accessibility.ts';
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
import { AudioPdfStudyView } from '../student/AudioPdfStudyView.tsx';
import { NotesReader } from '../student/NotesReader.tsx';
import { PdfReaderModal } from '../student/PdfReaderModal.tsx';
import { PracticeTestsSection } from '../student/PracticeTestsSection.tsx';
import { SettingsPanel } from '../student/SettingsPanel.tsx';
import { NotificationCenterHub } from '../student/NotificationCenterHub.tsx';
import { SmartScannerWorkspace } from '../student/SmartScannerWorkspace.tsx';
import { StudentProfilePanel } from '../student/StudentProfilePanel.tsx';
import { StudentVideoHub } from '../student/VideoLearning/StudentVideoHub.tsx';
import { SubjectYearPyqBank } from '../student/SubjectYearPyqBank.tsx';
import { ProfileFooterAdSlot } from '../ads/AdManager.tsx';

interface AudioNavEntry {
  id: AudioDashboardTab;
  label: string;
}

const AUDIO_NAV_ITEMS: readonly AudioNavEntry[] = [
  { id: 'continue', label: 'Continue Learning' },
  { id: 'subjects', label: 'Browse Subjects' },
  { id: 'chapters', label: 'Browse Chapters' },
  { id: 'notes', label: 'Listen to Notes' },
  { id: 'pdfs', label: 'Listen to PDFs' },
  { id: 'audio_lessons', label: 'Audio Lessons' },
  { id: 'videos', label: 'Video Lessons' },
  { id: 'pyq', label: 'Previous Year Questions' },
  { id: 'practice', label: 'Practice Questions' },
  { id: 'tests', label: 'Tests' },
  { id: 'scanner', label: 'Smart Scanner' },
  { id: 'ai_teacher', label: 'AI Study Assistant' },
  { id: 'planner', label: 'Study Planner' },
  { id: 'bookmarks', label: 'Bookmarks' },
  { id: 'history', label: 'Learning History' },
  { id: 'notifications', label: 'Notifications & Alerts' },
  { id: 'settings', label: 'Audio Settings' },
] as const;

function mapSectionToAudioTab(section: StudentSectionId): AudioDashboardTab {
  switch (section) {
    case 'subjects':
      return 'subjects';
    case 'videos':
      return 'videos';
    case 'notes':
      return 'notes';
    case 'pyq':
      return 'pyq';
    case 'practice':
      return 'tests';
    case 'scanner':
      return 'scanner';
    case 'ai_teacher':
      return 'ai_teacher';
    case 'notifications':
      return 'notifications';
    case 'settings':
      return 'settings';
    default:
      return 'continue';
  }
}

function mapAudioTabToVoiceContext(tab: AudioDashboardTab): VoiceCommandContext {
  if (tab === 'pdfs') return 'pdf';
  if (tab === 'chapters') return 'chapters';
  if (tab === 'notes') return 'notes';
  if (tab === 'pyq') return 'pyq';
  if (tab === 'practice') return 'practice';
  if (tab === 'tests') return 'tests';
  if (tab === 'scanner') return 'scanner';
  if (tab === 'ai_teacher') return 'ai_teacher';
  if (tab === 'notifications') return 'notifications';
  if (tab === 'subjects') return 'subjects';
  if (tab === 'audio_lessons') return 'audio_lessons';
  if (tab === 'planner') return 'planner';
  if (tab === 'bookmarks') return 'bookmarks';
  if (tab === 'history') return 'history';
  if (tab === 'settings') return 'settings';
  return 'home';
}

interface AudioLearningDashboardProps {
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  activeSection: StudentSectionId;
  audioState: CoordinatedAudioState;
  onSelectClass: (level: ClassLevel) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectStream: (streamId: string) => void;
  onSelectSection: (section: StudentSectionId) => void;
  onUpdatePrefs: (next: AccessibilityPreferences) => void;
  onReplaceQueue: (tracks: AudioTrackDescriptor[]) => void;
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
  onResumeAudio: () => void;
  onStopAudio: () => void;
  onSeekAudio?: (seconds: number) => void;
  onVolumeChange?: (volume: number) => void;
  onRepeatAudio: () => void;
  onNextAudio: () => void;
  onPreviousAudio: () => void;
  onPreviousParagraph: () => void;
  onNextParagraph: () => void;
  onRepeatParagraph: () => void;
  onStartVoiceListening: () => void;
  onStopVoiceListening: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onNavigate: (view: AppViewRoute) => void;
  onExamRunningChange?: (running: boolean) => void;
}

export function AudioLearningDashboard({
  prefs,
  highContrast,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  activeSection,
  audioState,
  onSelectClass,
  onSelectBoard,
  onSelectStream,
  onSelectSection,
  onUpdatePrefs,
  onReplaceQueue,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onSeekAudio,
  onVolumeChange,
  onRepeatAudio,
  onNextAudio,
  onPreviousAudio,
  onPreviousParagraph,
  onNextParagraph,
  onRepeatParagraph,
  onStartVoiceListening,
  onStopVoiceListening,
  onAnnounce,
  onExamRunningChange,
}: AudioLearningDashboardProps) {
  const { user, idToken, getFreshToken } = useAuth();

  const [audioTab, setAudioTab] = useState<AudioDashboardTab>(() =>
    mapSectionToAudioTab(activeSection)
  );
  const [tabHistory, setTabHistory] = useState<AudioDashboardTab[]>([]);
  const [showProfileView, setShowProfileView] = useState(activeSection === 'profile');

  const [boards, setBoards] = useState<EducationBoard[]>([]);
  const [streams, setStreams] = useState<AcademicStream[]>([]);
  const [contentState, setContentState] = useState<CurriculumContentResponse | null>(null);
  const [pyqState, setPyqState] = useState<PyqRecordsResponse | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [cachedTexts, setCachedTexts] = useState<CachedStudyTextEntry[]>(() =>
    listCachedOfflineStudyTexts()
  );

  // Student cloud data (unified single student account)
  const [progressRecords, setProgressRecords] = useState<StudentProgressRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<RichStudentBookmark[]>([]);
  const [historyEvents, setHistoryEvents] = useState<LearningActivityEvent[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalDate, setNewGoalDate] = useState('');

  // Context-specific active item indices
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [selectedChapterIdx, setSelectedChapterIdx] = useState(0);
  const [activePdfPage, setActivePdfPage] = useState(1);
  const [activePyqIdx, setActivePyqIdx] = useState(0);
  const [practiceTestId, setPracticeTestId] = useState<string>('');
  const [practiceQuestions, setPracticeQuestions] = useState<TestQuestion[]>([]);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [practiceSelectedOption, setPracticeSelectedOption] = useState<number | null>(null);

  // PDF visual + audio modal
  const [pdfModalTarget, setPdfModalTarget] = useState<{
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

  // Voice commands & confirmation state
  const [commandInput, setCommandInput] = useState('');
  const [lastCommandResult, setLastCommandResult] = useState<ParsedVoiceCommand | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    actionKey: 'delete_bookmark' | 'delete_plan';
    itemId: string;
    label: string;
  } | null>(null);
  const [micPermissionMessage, setMicPermissionMessage] = useState<string>(
    'Microphone is off. Listening starts ONLY when you press Start Listening.'
  );
  const [scannerAiHandoff, setScannerAiHandoff] = useState<{
    title: string;
    text: string;
    toolMode?: 'chat' | 'concept_explainer' | 'notes_generator' | 'question_explainer' | 'doubt_solver' | 'practice_generator';
  } | null>(null);

  const navigateAudioTab = useCallback(
    (nextTab: AudioDashboardTab, pushHistory = true) => {
      setShowProfileView(false);
      setAudioTab((curr) => {
        if (pushHistory && curr !== nextTab) {
          setTabHistory((h) => [...h.slice(-10), curr]);
        }
        return nextTab;
      });
    },
    []
  );

  // Clean up speech recognition if component unmounts or voice nav is turned off
  useEffect(() => {
    if (!prefs.voiceNavigationEnabled) {
      stopExplicitVoiceRecognition();
    }
    return () => {
      stopExplicitVoiceRecognition();
    };
  }, [prefs.voiceNavigationEnabled]);

  useEffect(() => {
    fetchBoards()
      .then((res) => setBoards(res.boards))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (boards.length > 0 && !boards.some((b) => b.id === selectedBoardId)) {
      onSelectBoard(boards[0].id);
    }
  }, [boards, selectedBoardId, onSelectBoard]);

  useEffect(() => {
    let active = true;
    setNetworkError(null);

    fetchStreams(selectedBoardId, selectedClass)
      .then((streamRes) => {
        if (!active) return;
        setStreams(streamRes.streams);
        const match = streamRes.streams.find((s) => s.id === selectedStreamId);
        const nextStream = match?.id ?? streamRes.streams[0]?.id ?? '';
        if (nextStream && nextStream !== selectedStreamId) {
          onSelectStream(nextStream);
        }
        return Promise.all([
          fetchCurriculumContent(selectedBoardId, selectedClass, nextStream),
          fetchPyqRecords(selectedBoardId, selectedClass),
        ]);
      })
      .then((results) => {
        if (!active || !results) return;
        const [curr, pyq] = results;
        setContentState(curr);
        setPyqState(pyq);

        const dynamicTracks: AudioTrackDescriptor[] = [
          ...curr.audioLessons.map((a) => {
            const sub = curr.subjects.find((s) => s.id === a.subjectId);
            const ch = curr.chapters.find((c) => c.id === a.chapterId);
            return {
              id: a.id,
              title: a.title,
              sourceType: 'audio_lesson' as const,
              subjectLabel: sub?.name ?? 'Curriculum Audio',
              chapterLabel: ch ? `Chapter ${ch.chapterNumber}: ${ch.title}` : 'Audio Lesson',
              topicLabel: a.languageCode,
              textContent: a.transcriptText || a.description || a.title,
              audioUrl: a.audioAssetId ? `/api/files/${encodeURIComponent(a.audioAssetId)}` : undefined,
              estimatedDurationSeconds: a.durationSeconds || 90,
            };
          }),
          ...curr.notes
            .filter((n) => Boolean(n.contentMarkdown?.trim()))
            .map((n) => {
              const sub = curr.subjects.find((s) => s.id === n.subjectId);
              const ch = curr.chapters.find((c) => c.id === n.chapterId);
              return {
                id: `note-${n.id}`,
                title: `Note: ${n.title}`,
                sourceType: 'note' as const,
                subjectLabel: sub?.name ?? 'Study Note',
                chapterLabel: ch ? `Chapter ${ch.chapterNumber}: ${ch.title}` : 'Chapter Note',
                topicLabel: n.language ?? 'English',
                textContent: `${n.title}. ${n.contentMarkdown}`,
                estimatedDurationSeconds: Math.max(
                  30,
                  Math.round(n.contentMarkdown.split(/\s+/).length / 2.2)
                ),
              };
            }),
          ...(curr.mediaAssets ?? [])
            .filter(
              (m) =>
                m.kind === 'audio' &&
                !curr.audioLessons.some((a) => a.audioAssetId === m.id)
            )
            .map((m) => {
              const sub = curr.subjects.find((s) => s.id === m.subjectId);
              const ch = curr.chapters.find((c) => c.id === m.chapterId);
              return {
                id: m.id,
                title: m.title || m.fileName,
                sourceType: 'audio_lesson' as const,
                subjectLabel: sub?.name ?? 'Media Audio',
                chapterLabel: ch ? `Chapter ${ch.chapterNumber}: ${ch.title}` : 'Published Audio',
                topicLabel: m.accessLevel === 'authenticated' ? 'Authenticated Audio' : 'Public Audio',
                textContent: m.title || m.fileName,
                audioUrl: m.deliveryUrl,
                estimatedDurationSeconds: 120,
              };
            }),
        ];
        if (dynamicTracks.length > 0) {
          onReplaceQueue(dynamicTracks);
        }
      })
      .catch(() => {
        if (active) {
          setNetworkError(
            'Unable to reach the curriculum server right now. Previously cached study texts remain available below.'
          );
          setCachedTexts(listCachedOfflineStudyTexts());
        }
      });

    return () => {
      active = false;
    };
  }, [selectedBoardId, selectedClass, selectedStreamId, onSelectStream, onReplaceQueue]);

  // Load unified student cloud records
  useEffect(() => {
    let active = true;
    if (!user) {
      setProgressRecords([]);
      setBookmarks([]);
      setHistoryEvents([]);
      setStudyPlans([]);
      setAttempts([]);
      return;
    }
    getFreshToken()
      .then((tok) =>
        tok
          ? Promise.all([
              fetchStudentProgress(tok).catch(() => ({ progress: [] as StudentProgressRecord[] })),
              fetchStudentBookmarks(tok).catch(() => ({ bookmarks: [] as RichStudentBookmark[] })),
              fetchStudentStudyPlans(tok).catch(() => ({ plans: [] as StudyPlanItem[] })),
              fetchStudentTestAttempts(tok).catch(() => ({ attempts: [] as TestAttempt[] })),
              fetchStudentHistory(tok).catch(() => ({ events: [] as LearningActivityEvent[] })),
            ])
          : null
      )
      .then((res) => {
        if (!active || !res) return;
        setProgressRecords(res[0].progress);
        setBookmarks(res[1].bookmarks);
        setStudyPlans(res[2].plans);
        setAttempts(res[3].attempts);
        setHistoryEvents(res[4].events);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [user, getFreshToken]);

  const subjects = useMemo(() => contentState?.subjects ?? [], [contentState?.subjects]);
  const chapters = useMemo(() => contentState?.chapters ?? [], [contentState?.chapters]);
  const notes = contentState?.notes ?? [];
  const pdfDocuments = contentState?.pdfDocuments ?? [];
  const pdfNotes = contentState?.pdfs ?? [];
  const audioLessons = contentState?.audioLessons ?? [];
  const mockTests = useMemo(() => contentState?.mockTests ?? [], [contentState?.mockTests]);
  const pyqs = pyqState?.questions ?? [];

  const filteredChapters = useMemo(() => {
    if (!selectedSubjectId) return chapters;
    return chapters.filter((c) => c.subjectId === selectedSubjectId);
  }, [chapters, selectedSubjectId]);

  const activeChapter = filteredChapters[selectedChapterIdx] ?? filteredChapters[0] ?? null;
  const activePyq = pyqs[activePyqIdx] ?? null;

  // Load practice questions for selected practice test (strip-safe public endpoint)
  useEffect(() => {
    if (!practiceTestId && mockTests.length > 0) {
      setPracticeTestId(mockTests[0].id);
      return;
    }
    if (!practiceTestId) {
      setPracticeQuestions((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    let active = true;
    fetchPublishedTestQuestions(practiceTestId)
      .then((res) => {
        if (!active) return;
        setPracticeQuestions(res.questions);
        setPracticeIdx(0);
        setPracticeSelectedOption(null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [practiceTestId, mockTests]);

  const activePracticeQ = practiceQuestions[practiceIdx] ?? null;

  const trackAndStartAudio = useCallback(
    (
      id: string,
      title: string,
      text: string,
      audioUrl?: string,
      sourceType: AudioSourceType = 'note',
      subjectId = '',
      chapterId = '',
      segments?: SpeechSegment[],
      startSegmentIndex?: number
    ) => {
      onStartAudio(id, title, text, audioUrl, sourceType, segments, startSegmentIndex);
      setCachedTexts(listCachedOfflineStudyTexts());
      if (user) {
        const subName = subjects.find((s) => s.id === subjectId)?.name;
        const ch = chapters.find((c) => c.id === chapterId);
        getFreshToken()
          .then((tok) => {
            if (!tok) return null;
            const calls: Promise<unknown>[] = [
              recordStudentHistoryEvent(tok, {
                mode: 'audio',
                activityType: sourceType === 'pdf' ? 'voice_reading' : 'audio_played',
                resourceId: id,
                title,
                subjectId,
                subjectName: subName,
                chapterId,
                chapterTitle: ch ? `Ch ${ch.chapterNumber}: ${ch.title}` : undefined,
              }).then((r) => {
                setHistoryEvents((prev) => [r.event, ...prev.filter((e) => e.id !== r.event.id)]);
              }),
            ];
            if (subjectId && chapterId) {
              calls.push(
                saveStudentProgress(tok, {
                  subjectId,
                  chapterId,
                  lastModeUsed: 'audio',
                  completedNotesCount: 1,
                })
              );
            }
            return Promise.all(calls);
          })
          .catch(() => {});
      }
    },
    [onStartAudio, user, getFreshToken, subjects, chapters]
  );

  const handleToggleAudioBookmark = useCallback(
    async (
      resourceType: BookmarkResourceType,
      resourceId: string,
      title: string,
      subjectId = '',
      chapterId = '',
      extra?: { pageNumber?: number; snippet?: string }
    ) => {
      const tok = await getFreshToken().catch(() => null);
      if (!tok) {
        setShowProfileView(true);
        onAnnounce('Sign in from Student Account to save bookmarks.', 'navigation');
        return;
      }
      const existing = bookmarks.find(
        (b) =>
          b.resourceType === resourceType &&
          b.resourceId === resourceId &&
          (resourceType !== 'pdf_page' || b.pageNumber === extra?.pageNumber)
      );
      if (existing) {
        await deleteStudentBookmark(tok, existing.id);
        setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
        onAnnounce(`Removed bookmark ${title}.`, 'navigation');
      } else {
        const subName = subjects.find((s) => s.id === subjectId)?.name;
        const ch = chapters.find((c) => c.id === chapterId);
        const res = await createStudentBookmark(tok, {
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
        onAnnounce(`Saved bookmark: ${title}.`, 'navigation');
      }
    },
    [getFreshToken, bookmarks, subjects, chapters, onAnnounce]
  );

  const logAudioActivity = useCallback(
    (params: {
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
      const subName = subjects.find((s) => s.id === params.subjectId)?.name;
      const ch = chapters.find((c) => c.id === params.chapterId);
      const payload = {
        mode: 'audio' as const,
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
        key: `audio-history:${params.activityType}:${params.resourceId}`,
        payload,
        debounceMs: 30_000,
        execute: async () => {
          const tok = await getFreshToken().catch(() => null);
          if (!tok) return;
          const r = await recordStudentHistoryEvent(tok, payload);
          setHistoryEvents((prev) => [r.event, ...prev.filter((e) => e.id !== r.event.id)]);
        },
      });
    },
    [user, getFreshToken, subjects, chapters]
  );

  const handleOpenBookmarkInAudioMode = useCallback(
    (bm: RichStudentBookmark) => {
      setShowProfileView(false);
      if (bm.resourceType === 'pdf' || bm.resourceType === 'pdf_page' || bm.resourceType === 'paper') {
        const doc = pdfDocuments.find((d) => d.pdfAssetId === bm.resourceId || d.id === bm.resourceId);
        if (doc) {
          setPdfModalTarget({
            assetId: doc.pdfAssetId,
            title: doc.title,
            extractedOcrText: doc.extractedText,
            ocrPages: doc.ocrPages,
            ocrStatus: doc.ocrStatus,
            allowDownload: doc.allowDownload,
            initialPage: bm.pageNumber ?? 1,
            subjectId: doc.subjectId,
            chapterId: doc.chapterId ?? undefined,
          });
          onAnnounce(`Opened ${bm.title} in PDF reader.`, 'navigation');
          return;
        }
        navigateAudioTab('pdfs');
        return;
      }
      if (bm.resourceType === 'pyq') {
        navigateAudioTab('pyq');
        return;
      }
      if (bm.resourceType === 'audio') {
        navigateAudioTab('audio_lessons');
        return;
      }
      if (bm.resourceType === 'chapter' || bm.resourceType === 'topic') {
        navigateAudioTab('chapters');
        return;
      }
      if (bm.resourceType === 'ai_explanation' || bm.resourceType === 'explanation') {
        navigateAudioTab('ai_teacher');
        return;
      }
      navigateAudioTab('notes');
    },
    [pdfDocuments, navigateAudioTab, onAnnounce]
  );

  const handleResumeActivityInAudioMode = useCallback(
    (ev: LearningActivityEvent) => {
      setShowProfileView(false);
      if (ev.activityType === 'pdf_viewed' || ev.activityType === 'voice_reading') {
        navigateAudioTab('pdfs');
        onAnnounce(`Opened PDFs to resume ${ev.title}. Press Play when ready.`, 'navigation');
        return;
      }
      if (ev.activityType === 'pyq_attempted') {
        navigateAudioTab('pyq');
        return;
      }
      if (ev.activityType === 'test_completed') {
        navigateAudioTab('tests');
        return;
      }
      if (ev.activityType === 'chapter_studied' || ev.activityType === 'chapter_completed') {
        navigateAudioTab('chapters');
        return;
      }
      if (ev.activityType === 'audio_played' || ev.activityType === 'audio_completed') {
        navigateAudioTab('audio_lessons');
        return;
      }
      navigateAudioTab('notes');
    },
    [navigateAudioTab, onAnnounce]
  );

  const activeTrack = getActiveTrack(audioState);
  const progressPct =
    audioState.totalSegments > 0
      ? Math.min(
          100,
          Math.round(((audioState.currentSegmentIndex + 1) / audioState.totalSegments) * 100)
        )
      : activeTrack && activeTrack.estimatedDurationSeconds > 0
      ? Math.min(
          100,
          Math.round((audioState.positionSeconds / activeTrack.estimatedDurationSeconds) * 100)
        )
      : 0;

  const handleToggleVoiceNav = () => {
    const nextEnabled = !prefs.voiceNavigationEnabled;
    if (!nextEnabled) {
      stopExplicitVoiceRecognition();
      onStopVoiceListening();
      setMicPermissionMessage(
        'Voice navigation turned OFF. Microphone is released. OS screen readers (TalkBack/VoiceOver) remain fully active.'
      );
    } else {
      setMicPermissionMessage(
        'Voice navigation is ON. Press Start Listening whenever you want to speak a command.'
      );
    }
    onUpdatePrefs(setVoiceNavigationEnabled(prefs, nextEnabled));
    onAnnounce(
      nextEnabled
        ? 'Built-in voice navigation turned ON. OS screen reader compatibility remains active.'
        : 'Built-in voice navigation turned OFF. Android TalkBack and screen reader support remain fully active.',
      'navigation'
    );
  };

  const handleSpeedChange = useCallback(
    (speed: PlaybackSpeed) => {
      const clamped = clampPlaybackSpeed(speed);
      onUpdatePrefs({ ...prefs, readingSpeed: clamped });
      onAnnounce(`Reading speed set to ${clamped}x.`, 'playback');
    },
    [prefs, onUpdatePrefs, onAnnounce]
  );

  const handleConfirmPendingAction = useCallback(async () => {
    if (!pendingConfirm) return;
    const tok = await getFreshToken().catch(() => null);
    if (!tok) {
      setPendingConfirm(null);
      onAnnounce('Sign in to manage cloud bookmarks or study plans.', 'critical');
      return;
    }
    if (pendingConfirm.actionKey === 'delete_bookmark') {
      await deleteStudentBookmark(tok, pendingConfirm.itemId).catch(() => {});
      setBookmarks((prev) => prev.filter((b) => b.id !== pendingConfirm.itemId));
      onAnnounce(`Deleted bookmark ${pendingConfirm.label}.`, 'navigation');
    } else if (pendingConfirm.actionKey === 'delete_plan') {
      await deleteStudentStudyPlan(tok, pendingConfirm.itemId).catch(() => {});
      setStudyPlans((prev) => prev.filter((p) => p.id !== pendingConfirm.itemId));
      onAnnounce(`Deleted study plan task ${pendingConfirm.label}.`, 'navigation');
    }
    setPendingConfirm(null);
  }, [pendingConfirm, getFreshToken, onAnnounce]);

  const handleReadCurrentView = useCallback(() => {
    if (audioTab === 'continue') {
      if (activeTrack) {
        onStartAudio(
          activeTrack.id,
          activeTrack.title,
          activeTrack.textContent,
          activeTrack.audioUrl,
          activeTrack.sourceType ?? 'audio_lesson'
        );
      } else {
        onAnnounce('No active study item is queued yet.', 'playback');
      }
      return;
    }

    if (audioTab === 'subjects') {
      if (subjects.length === 0) {
        onAnnounce('No subjects are published for this stream yet.', 'playback');
        return;
      }
      const summary = subjects.map((s, idx) => `Subject ${idx + 1}: ${s.name}. ${s.description ?? ''}`).join('\n\n');
      onStartAudio('subjects-summary', `Class ${selectedClass} Subjects`, summary, undefined, 'note');
      return;
    }

    if (audioTab === 'chapters' && activeChapter) {
      const chapterNotes = notes.filter((n) => n.chapterId === activeChapter.id);
      const body =
        chapterNotes.length > 0
          ? chapterNotes.map((n) => `${n.title}. ${n.contentMarkdown}`).join('\n\n')
          : activeChapter.summary || activeChapter.description || activeChapter.title;
      trackAndStartAudio(
        `chapter-${activeChapter.id}`,
        `Chapter ${activeChapter.chapterNumber}: ${activeChapter.title}`,
        `Chapter ${activeChapter.chapterNumber}: ${activeChapter.title}. ${body}`,
        undefined,
        'note',
        activeChapter.subjectId,
        activeChapter.id
      );
      return;
    }

    if (audioTab === 'pyq' && activePyq) {
      onStartAudio(
        `pyq-${activePyq.id}`,
        `PYQ ${activePyq.examYear}`,
        `Previous Year Question, ${activePyq.examYear}, ${activePyq.marks} marks. ${activePyq.questionText}`,
        undefined,
        'pyq'
      );
      return;
    }

    if (audioTab === 'practice' && activePracticeQ) {
      const opts = activePracticeQ.options
        .map((opt, idx) => `Option ${String.fromCharCode(65 + idx)}: ${opt}`)
        .join('. ');
      onStartAudio(
        `practice-${activePracticeQ.id}`,
        `Practice Question ${practiceIdx + 1}`,
        `Question ${practiceIdx + 1} of ${practiceQuestions.length}. ${activePracticeQ.displayQuestionText ?? activePracticeQ.questionText}. ${opts}`,
        undefined,
        'question'
      );
      return;
    }

    if (audioTab === 'planner') {
      if (studyPlans.length === 0) {
        onAnnounce('Your Study Planner has no tasks yet.', 'playback');
        return;
      }
      const summary = studyPlans
        .map(
          (p, i) =>
            `Task ${i + 1}: ${p.title}. Status: ${p.completed ? 'Completed' : 'Pending'}${
              p.targetDate ? `, Target date ${p.targetDate}` : ''
            }.`
        )
        .join('\n\n');
      onStartAudio('study-planner-summary', 'Study Planner Tasks', summary, undefined, 'study_planner');
      return;
    }

    if (audioTab === 'history') {
      const summary = `Learning Progress Summary for Class ${selectedClass}. Completed chapter progress entries: ${progressRecords.length}. Saved bookmarks: ${bookmarks.length}. Completed tests: ${attempts.length}.`;
      onStartAudio('learning-history-summary', 'Learning Progress Summary', summary, undefined, 'progress_summary');
      return;
    }

    if (audioTab === 'scanner') {
      if (activeTrack && activeTrack.id.startsWith('scan-')) {
        onStartAudio(
          activeTrack.id,
          activeTrack.title,
          activeTrack.textContent,
          activeTrack.audioUrl,
          'ocr'
        );
      } else {
        onAnnounce(
          'Smart Scanner is open. Capture or upload a page and run OCR, then press Read Page & Diagram Aloud.',
          'playback'
        );
      }
      return;
    }

    if (audioTab === 'ai_teacher') {
      if (activeTrack && activeTrack.id.startsWith('ai-msg-')) {
        onStartAudio(
          activeTrack.id,
          activeTrack.title,
          activeTrack.textContent,
          activeTrack.audioUrl,
          'explanation'
        );
      } else {
        onAnnounce(
          'AI Study Assistant is open. Enter a question or press Ask by Voice, then press Read Aloud on the teacher response.',
          'playback'
        );
      }
      return;
    }

    if (activeTrack) {
      onStartAudio(
        activeTrack.id,
        activeTrack.title,
        activeTrack.textContent,
        activeTrack.audioUrl,
        activeTrack.sourceType ?? 'note'
      );
    }
  }, [
    audioTab,
    activeTrack,
    subjects,
    selectedClass,
    activeChapter,
    notes,
    activePyq,
    activePracticeQ,
    practiceIdx,
    practiceQuestions.length,
    studyPlans,
    progressRecords.length,
    bookmarks.length,
    attempts.length,
    onStartAudio,
    onAnnounce,
    trackAndStartAudio,
  ]);

  const executeCommandText = useCallback(
    (rawCommand: string) => {
      const context = mapAudioTabToVoiceContext(audioTab);
      const parsed = parseVoiceCommand(rawCommand, context);
      let spokenResult = parsed.spokenFeedback;

      if (parsed.intent === 'CONFIRM_ACTION') {
        if (parsed.requiresConfirmation) {
          // User must explicitly click or say "Confirm" next for destructive actions
          onAnnounce(parsed.confirmationPrompt ?? parsed.spokenFeedback, 'critical');
        } else if (pendingConfirm) {
          void handleConfirmPendingAction();
          spokenResult = `Confirmed and removed ${pendingConfirm.label}.`;
        }
      } else if (parsed.intent === 'CANCEL_ACTION') {
        setPendingConfirm(null);
      } else if (parsed.intent === 'OPEN_CLASS' && parsed.targetClassLevel) {
        onSelectClass(parsed.targetClassLevel);
      } else if (parsed.intent === 'OPEN_AUDIO_TAB' && parsed.targetAudioTab) {
        navigateAudioTab(parsed.targetAudioTab);
      } else if (parsed.intent === 'OPEN_SECTION') {
        if (parsed.targetAudioTab) {
          navigateAudioTab(parsed.targetAudioTab);
        } else if (parsed.targetSection) {
          navigateAudioTab(mapSectionToAudioTab(parsed.targetSection));
        }
      } else if (parsed.intent === 'OPEN_SUBJECT' && parsed.targetSubjectName) {
        const match = subjects.find((s) =>
          s.name.toLowerCase().includes(parsed.targetSubjectName!.toLowerCase())
        );
        if (match) {
          setSelectedSubjectId(match.id);
          setSelectedChapterIdx(0);
          navigateAudioTab('chapters');
          spokenResult = `Opened ${match.name} chapters.`;
        } else {
          navigateAudioTab('subjects');
          spokenResult = `Subject "${parsed.targetSubjectName}" was not found in Class ${selectedClass}. Opened Subjects list.`;
        }
      } else if (parsed.intent === 'READ_CHAPTER' && parsed.targetChapterNumber) {
        const idx = filteredChapters.findIndex(
          (c) => c.chapterNumber === parsed.targetChapterNumber
        );
        if (idx >= 0) {
          setSelectedChapterIdx(idx);
          navigateAudioTab('chapters');
          const ch = filteredChapters[idx];
          const chNotes = notes.filter((n) => n.chapterId === ch.id);
          const body =
            chNotes.length > 0
              ? chNotes.map((n) => `${n.title}. ${n.contentMarkdown}`).join('\n\n')
              : ch.summary || ch.description || ch.title;
          trackAndStartAudio(
            `chapter-${ch.id}`,
            `Chapter ${ch.chapterNumber}: ${ch.title}`,
            `Chapter ${ch.chapterNumber}: ${ch.title}. ${body}`,
            undefined,
            'note',
            ch.subjectId,
            ch.id
          );
          spokenResult = `Reading Chapter ${ch.chapterNumber}: ${ch.title}.`;
        } else {
          spokenResult = `Chapter ${parsed.targetChapterNumber} is not available in the selected subject.`;
        }
      } else if (parsed.intent === 'NEXT_CHAPTER') {
        if (filteredChapters.length > 0) {
          const nextIdx = Math.min(filteredChapters.length - 1, selectedChapterIdx + 1);
          setSelectedChapterIdx(nextIdx);
          navigateAudioTab('chapters');
          spokenResult = `Opened Chapter ${filteredChapters[nextIdx].chapterNumber}: ${filteredChapters[nextIdx].title}.`;
        }
      } else if (parsed.intent === 'PREVIOUS_CHAPTER') {
        if (filteredChapters.length > 0) {
          const prevIdx = Math.max(0, selectedChapterIdx - 1);
          setSelectedChapterIdx(prevIdx);
          navigateAudioTab('chapters');
          spokenResult = `Returned to Chapter ${filteredChapters[prevIdx].chapterNumber}: ${filteredChapters[prevIdx].title}.`;
        }
      } else if (parsed.intent === 'START_READING') {
        handleReadCurrentView();
      } else if (parsed.intent === 'PAUSE_READING') {
        onPauseAudio();
      } else if (parsed.intent === 'RESUME_READING') {
        onResumeAudio();
      } else if (parsed.intent === 'STOP_READING') {
        onStopAudio();
      } else if (parsed.intent === 'REPEAT_QUESTION') {
        if (audioState.totalSegments > 1) {
          onRepeatParagraph();
        } else {
          onRepeatAudio();
        }
      } else if (parsed.intent === 'NEXT_PAGE') {
        navigateAudioTab('pdfs');
        setActivePdfPage((p) => p + 1);
      } else if (parsed.intent === 'PREVIOUS_PAGE') {
        navigateAudioTab('pdfs');
        setActivePdfPage((p) => Math.max(1, p - 1));
      } else if (parsed.intent === 'NEXT_QUESTION') {
        if (audioTab === 'pyq' && pyqs.length > 0) {
          const nextP = Math.min(pyqs.length - 1, activePyqIdx + 1);
          setActivePyqIdx(nextP);
          spokenResult = `Moved to PYQ ${nextP + 1} of ${pyqs.length}.`;
        } else if (audioTab === 'practice' && practiceQuestions.length > 0) {
          const nextQ = Math.min(practiceQuestions.length - 1, practiceIdx + 1);
          setPracticeIdx(nextQ);
          setPracticeSelectedOption(null);
          spokenResult = `Moved to practice question ${nextQ + 1} of ${practiceQuestions.length}.`;
        } else if (audioState.totalSegments > 1 && audioState.status === 'playing') {
          onNextParagraph();
        } else {
          onNextAudio();
        }
      } else if (parsed.intent === 'PREVIOUS_ITEM') {
        if (audioTab === 'pyq' && pyqs.length > 0) {
          const prevP = Math.max(0, activePyqIdx - 1);
          setActivePyqIdx(prevP);
          spokenResult = `Moved to PYQ ${prevP + 1} of ${pyqs.length}.`;
        } else if (audioTab === 'practice' && practiceQuestions.length > 0) {
          const prevQ = Math.max(0, practiceIdx - 1);
          setPracticeIdx(prevQ);
          setPracticeSelectedOption(null);
          spokenResult = `Moved to practice question ${prevQ + 1} of ${practiceQuestions.length}.`;
        } else if (audioState.totalSegments > 1 && audioState.status === 'playing') {
          onPreviousParagraph();
        } else {
          onPreviousAudio();
        }
      } else if (parsed.intent === 'READ_ANSWER') {
        if (audioTab === 'pyq' && activePyq) {
          const ans = activePyq.answerText || activePyq.explanationText || 'No written answer text is stored.';
          onStartAudio(`pyq-ans-${activePyq.id}`, `Answer for PYQ ${activePyq.examYear}`, ans, undefined, 'explanation');
          spokenResult = 'Reading PYQ answer.';
        } else {
          spokenResult = parsed.spokenFeedback;
        }
      } else if (parsed.intent === 'CHANGE_SPEED') {
        if (parsed.targetSpeed) {
          handleSpeedChange(parsed.targetSpeed);
          spokenResult = `Reading speed set to ${parsed.targetSpeed}x.`;
        } else {
          const curIdx = ALLOWED_PLAYBACK_SPEEDS.indexOf(prefs.readingSpeed);
          const nextIdx =
            parsed.speedDelta === 'faster'
              ? Math.min(ALLOWED_PLAYBACK_SPEEDS.length - 1, curIdx + 1)
              : Math.max(0, curIdx - 1);
          const nextSpeed = ALLOWED_PLAYBACK_SPEEDS[nextIdx];
          handleSpeedChange(nextSpeed);
          spokenResult = `Reading speed changed to ${nextSpeed}x.`;
        }
      } else if (parsed.intent === 'SELECT_ANSWER' && typeof parsed.targetOptionIndex === 'number') {
        if (activePracticeQ && parsed.targetOptionIndex < activePracticeQ.options.length) {
          setPracticeSelectedOption(parsed.targetOptionIndex);
          spokenResult = `Selected Option ${String.fromCharCode(65 + parsed.targetOptionIndex)}: ${
            activePracticeQ.options[parsed.targetOptionIndex]
          }`;
        }
      } else if (parsed.intent === 'GO_BACK') {
        setTabHistory((prev) => {
          if (prev.length === 0) {
            navigateAudioTab('continue', false);
            return [];
          }
          const last = prev[prev.length - 1];
          navigateAudioTab(last, false);
          return prev.slice(0, -1);
        });
      }

      setLastCommandResult({ ...parsed, spokenFeedback: spokenResult });
      onStopVoiceListening();
      onAnnounce(spokenResult, 'playback');
    },
    [
      audioTab,
      pendingConfirm,
      handleConfirmPendingAction,
      onSelectClass,
      navigateAudioTab,
      subjects,
      selectedClass,
      filteredChapters,
      notes,
      trackAndStartAudio,
      selectedChapterIdx,
      handleReadCurrentView,
      onPauseAudio,
      onResumeAudio,
      onStopAudio,
      audioState.totalSegments,
      audioState.status,
      onRepeatParagraph,
      onRepeatAudio,
      pyqs.length,
      activePyqIdx,
      practiceQuestions.length,
      practiceIdx,
      onNextParagraph,
      onNextAudio,
      onPreviousParagraph,
      onPreviousAudio,
      activePyq,
      onStartAudio,
      prefs.readingSpeed,
      handleSpeedChange,
      activePracticeQ,
      onStopVoiceListening,
      onAnnounce,
    ]
  );

  const handleExplicitMicRequest = async () => {
    if (!prefs.voiceNavigationEnabled) return;
    if (audioState.voiceListeningState === 'listening') {
      stopExplicitVoiceRecognition();
      onStopVoiceListening();
      setMicPermissionMessage('Stopped listening. Microphone released.');
      onAnnounce('Stopped voice command listening.', 'playback');
      return;
    }

    onStartVoiceListening();
    await startExplicitVoiceRecognition({
      language: prefs.speechLanguage,
      onStatusChange: (msg) => {
        setMicPermissionMessage(msg);
        onAnnounce(msg, 'playback');
      },
      onResult: (transcript) => {
        setMicPermissionMessage(`Heard: "${transcript}". Microphone stopped.`);
        executeCommandText(transcript);
      },
      onError: (errMsg) => {
        onStopVoiceListening();
        setMicPermissionMessage(errMsg);
        onAnnounce(errMsg, 'critical');
      },
      onEnd: () => {
        onStopVoiceListening();
      },
    });
  };

  const handleCommandSubmit = (e: FormEvent) => {
    e.preventDefault();
    executeCommandText(commandInput);
    setCommandInput('');
  };

  const handleAddStudyGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (newGoalTitle.trim().length < 2) return;
    const tok = await getFreshToken().catch(() => null);
    if (!tok) {
      setShowProfileView(true);
      onAnnounce('Sign in from Account Profile to save Study Planner goals.', 'navigation');
      return;
    }
    try {
      const res = await createStudentStudyPlan(tok, {
        title: newGoalTitle.trim(),
        targetDate: newGoalDate,
        preferredMode: 'audio',
      });
      setStudyPlans((prev) => [res.plan, ...prev]);
      setNewGoalTitle('');
      setNewGoalDate('');
      onAnnounce(`Added study goal: ${res.plan.title}.`, 'navigation');
    } catch {
      onAnnounce('Unable to save study goal.', 'critical');
    }
  };

  const activeContextBanner = `Audio Learning Mode · Class ${selectedClass} · Quiet Learning: ${
    prefs.quietLearningMode ? 'ON' : 'OFF'
  }`;

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8 pb-28 sm:pb-24 space-y-4 sm:space-y-6">
      {pdfModalTarget && (
        <PdfReaderModal
          assetId={pdfModalTarget.assetId}
          title={pdfModalTarget.title}
          extractedOcrText={pdfModalTarget.extractedOcrText}
          ocrPages={pdfModalTarget.ocrPages}
          ocrStatus={pdfModalTarget.ocrStatus}
          allowDownload={pdfModalTarget.allowDownload}
          initialPage={pdfModalTarget.initialPage}
          token={idToken}
          bookmarkedPages={bookmarks
            .filter(
              (b) =>
                b.resourceType === 'pdf_page' &&
                b.resourceId === pdfModalTarget.assetId &&
                typeof b.pageNumber === 'number'
            )
            .map((b) => b.pageNumber!)}
          onBookmarkPage={(pageNum) =>
            void handleToggleAudioBookmark(
              'pdf_page',
              pdfModalTarget.assetId,
              `${pdfModalTarget.title} (Page ${pageNum})`,
              pdfModalTarget.subjectId ?? '',
              pdfModalTarget.chapterId ?? '',
              { pageNumber: pageNum }
            )
          }
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          activeAudioId={audioState.activeTrackId}
          onPageChange={(p) => setActivePdfPage(p)}
          onStudyProgress={(info) => {
            logAudioActivity({
              activityType: 'pdf_viewed',
              resourceId: pdfModalTarget.assetId,
              title: pdfModalTarget.title,
              subjectId: pdfModalTarget.subjectId,
              chapterId: pdfModalTarget.chapterId,
              pageNumber: info.pageNumber,
              durationDeltaSeconds: info.durationDeltaSeconds,
              progressPercent: computeReadingProgressPercent(info.pageNumber, info.totalPages),
              completed: info.completed,
            });
          }}
          onStartAudio={(id, title, text, audioUrl, segs) =>
            trackAndStartAudio(id, title, text, audioUrl, 'pdf', pdfModalTarget.subjectId ?? '', pdfModalTarget.chapterId ?? '', segs)
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onRepeatParagraph={onRepeatParagraph}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onClose={() => setPdfModalTarget(null)}
        />
      )}

      {/* Header + Unified Account & Class Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-mono text-teal-700 dark:text-teal-400">{activeContextBanner}</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            Class 10 &amp; 12 Audio Learning &amp; Voice Navigation
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([10, 12] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                onSelectClass(lvl);
                onAnnounce(`Switched to Class ${lvl}.`, 'navigation');
              }}
              aria-pressed={selectedClass === lvl}
              className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                selectedClass === lvl
                  ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              Class {lvl}
            </button>
          ))}

          {boards.length > 0 && (
            <select
              aria-label="Select Education Board"
              value={selectedBoardId}
              onChange={(e) => onSelectBoard(e.target.value)}
              className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}
                </option>
              ))}
            </select>
          )}

          {streams.length > 0 && (
            <select
              aria-label="Select Academic Stream"
              value={selectedStreamId}
              onChange={(e) => onSelectStream(e.target.value)}
              className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {streams.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          <Button
            variant={showProfileView ? 'audio' : 'secondary'}
            onClick={() => {
              setShowProfileView((v) => !v);
              onAnnounce('Toggled Unified Student Account Profile.', 'navigation');
            }}
          >
            <User className="w-4 h-4" aria-hidden="true" />
            <span>{user ? 'Student Account' : 'Sign In'}</span>
          </Button>
        </div>
      </div>

      {networkError && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{networkError}</span>
        </div>
      )}

      {/* Pending Confirmation Prompt */}
      {pendingConfirm && (
        <SurfacePanel
          highContrast={highContrast}
          as="section"
          ariaLabelledBy="confirm-voice-action-heading"
          className="border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 space-y-3"
        >
          <h2 id="confirm-voice-action-heading" className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Confirm Deletion: {pendingConfirm.label}
          </h2>
          <p className="text-xs text-slate-700 dark:text-slate-300">
            Say &ldquo;Confirm&rdquo; or press Confirm Delete below to permanently remove this saved item.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void handleConfirmPendingAction()}>
              Confirm Delete
            </Button>
            <Button variant="secondary" onClick={() => setPendingConfirm(null)}>
              Cancel
            </Button>
          </div>
        </SurfacePanel>
      )}

      {/* Accessible Text-Labeled 13-Destination Navigation */}
      <nav
        aria-label="Audio Learning navigation menu"
        className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-4"
      >
        {AUDIO_NAV_ITEMS.map((item) => {
          const isActive = !showProfileView && audioTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                navigateAudioTab(item.id);
                if (
                  item.id === 'subjects' ||
                  item.id === 'notes' ||
                  item.id === 'pyq' ||
                  item.id === 'scanner' ||
                  item.id === 'ai_teacher' ||
                  item.id === 'settings'
                ) {
                  onSelectSection(item.id);
                } else if (item.id === 'tests') {
                  onSelectSection('practice');
                }
                onAnnounce(`Opened ${item.label}.`, 'navigation');
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Single Coordinated Audio Player Dock */}
      <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="audio-player-heading" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
              Single Active Audio Stream · Source: {audioState.activeSourceType.replace('_', ' ')} · Auto-Next:{' '}
              {prefs.autoNextLesson ? 'ON' : 'OFF'}
            </p>
            <h2 id="audio-player-heading" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              {activeTrack?.title ?? 'No Audio Item Selected'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {activeTrack?.subjectLabel ?? 'Audio Mode'} · {activeTrack?.chapterLabel ?? 'Ready'}
              {audioState.totalSegments > 0
                ? ` · Segment ${audioState.currentSegmentIndex + 1} of ${audioState.totalSegments} (${audioState.currentSegmentLabel})`
                : ''}
            </p>
            {audioState.activeVoiceNotice && (
              <p className="text-xs text-slate-600 dark:text-slate-400" role="status">
                {audioState.activeVoiceNotice}
              </p>
            )}
            {audioState.lastError && (
              <p className="text-xs text-red-700 dark:text-red-300 font-medium" role="alert">
                {audioState.lastError}
              </p>
            )}
          </div>
          <Headphones className="w-6 h-6 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Playback State: <strong className="capitalize">{audioState.status}</strong>
              {activeTrack && getAudioResumePosition(activeTrack.id)?.positionSeconds ? (
                <span className="ml-2 text-[11px] font-mono text-teal-700 dark:text-teal-300">
                  (Resume saved at {Math.floor(getAudioResumePosition(activeTrack.id)!.positionSeconds)}s)
                </span>
              ) : null}
            </span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Reading Progress: {progressPct}% · {Math.floor(audioState.positionSeconds)}s
              {audioState.durationSeconds > 0 ? ` / ${Math.floor(audioState.durationSeconds)}s` : ' elapsed'}
            </span>
          </div>

          {audioState.durationSeconds > 0 && activeTrack?.audioUrl && onSeekAudio ? (
            <div className="flex items-center gap-3">
              <label htmlFor="audio-dock-seek" className="text-[11px] font-mono text-slate-600 dark:text-slate-300 shrink-0">
                Seek
              </label>
              <input
                id="audio-dock-seek"
                type="range"
                min={0}
                max={Math.max(1, Math.floor(audioState.durationSeconds))}
                value={Math.min(Math.floor(audioState.positionSeconds), Math.max(1, Math.floor(audioState.durationSeconds)))}
                onChange={(e) => onSeekAudio(Number(e.target.value))}
                aria-label="Seek audio lesson timeline"
                className="w-full accent-teal-600 cursor-pointer"
              />
            </div>
          ) : (
            <div
              role="progressbar"
              aria-label="Audio lesson reading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
              className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
            >
              <div
                className="h-full bg-teal-700 dark:bg-teal-400 transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <Button variant="secondary" onClick={onPreviousAudio} aria-label="Previous track">
            <SkipBack className="w-4 h-4" aria-hidden="true" />
            <span>Prev Track</span>
          </Button>

          {audioState.status === 'playing' ? (
            <Button variant="audio" onClick={onPauseAudio} aria-label="Pause reading">
              <Pause className="w-4 h-4" aria-hidden="true" />
              <span>Pause Reading</span>
            </Button>
          ) : audioState.status === 'paused' ? (
            <Button variant="audio" onClick={onResumeAudio} aria-label="Resume reading">
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>Resume Reading</span>
            </Button>
          ) : (
            <Button
              variant="audio"
              onClick={handleReadCurrentView}
              aria-label="Play reading for active view"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>Play Reading</span>
            </Button>
          )}

          <Button variant="secondary" onClick={onRepeatAudio} aria-label="Repeat from beginning">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Repeat</span>
          </Button>

          <Button variant="secondary" onClick={onStopAudio} aria-label="Stop reading">
            <Square className="w-4 h-4" aria-hidden="true" />
            <span>Stop Reading</span>
          </Button>

          <Button
            variant="secondary"
            onClick={onPreviousParagraph}
            disabled={audioState.totalSegments <= 1}
            aria-label="Previous paragraph"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span>Prev Para</span>
          </Button>

          <Button
            variant="secondary"
            onClick={onNextParagraph}
            disabled={audioState.totalSegments <= 1}
            aria-label="Next paragraph"
          >
            <span>Next Para</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Button>

          <Button variant="secondary" onClick={onNextAudio} aria-label="Next track">
            <span>Next Track</span>
            <SkipForward className="w-4 h-4" aria-hidden="true" />
          </Button>

          <Button variant="secondary" onClick={() => navigateAudioTab('settings')} aria-label="Open Audio Settings">
            <Settings className="w-4 h-4" aria-hidden="true" />
            <span>Audio Settings</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Speech Speed ({prefs.readingSpeed}x) · Language: {prefs.speechLanguage === 'hi-IN' ? 'Hindi (hi-IN)' : 'English (en-IN)'}
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="audio-dock-volume" className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Vol {clampAudioVolume(prefs.audioVolume)}%</span>
              </label>
              <input
                id="audio-dock-volume"
                type="range"
                min={0}
                max={100}
                step={5}
                value={clampAudioVolume(prefs.audioVolume)}
                onChange={(e) => onVolumeChange?.(Number(e.target.value))}
                aria-label="Audio playback volume"
                className="w-24 accent-teal-600 cursor-pointer"
              />
            </div>
          </div>
          <div role="group" aria-label="Audio playback speed options" className="flex flex-wrap gap-1.5">
            {ALLOWED_PLAYBACK_SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => handleSpeedChange(spd)}
                aria-pressed={prefs.readingSpeed === spd}
                className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-mono tabular-nums cursor-pointer ${
                  prefs.readingSpeed === spd
                    ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </SurfacePanel>

      {/* ACTIVE VIEW CONTENT */}
      {showProfileView ? (
        <StudentProfilePanel
          highContrast={highContrast}
          currentMode="audio"
          selectedClass={selectedClass}
          selectedBoardId={selectedBoardId}
          selectedStreamId={selectedStreamId}
          boards={boards}
          streams={streams}
          subjects={subjects}
          chapters={chapters}
          onSyncClass={onSelectClass}
          onSyncBoard={onSelectBoard}
          onSyncStream={onSelectStream}
          onSyncLanguage={(lang) =>
            onUpdatePrefs({
              ...prefs,
              speechLanguage: lang === 'hi' ? 'hi-IN' : 'en-IN',
            })
          }
          onOpenBookmarkTarget={handleOpenBookmarkInAudioMode}
          onResumeActivity={handleResumeActivityInAudioMode}
          onAnnounce={onAnnounce}
        />
      ) : audioTab === 'continue' ? (
        <div className="space-y-6">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                  Continue Learning — Class {selectedClass}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {subjects.length} subjects · {chapters.length} chapters · {notes.length} notes ·{' '}
                  {pdfDocuments.length + pdfNotes.length} PDFs · {audioLessons.length} audio lessons
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="audio" onClick={handleReadCurrentView}>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Read This Page</span>
                </Button>
                <Button variant="secondary" onClick={() => navigateAudioTab('subjects')}>
                  Browse Subjects
                </Button>
                <Button variant="secondary" onClick={() => navigateAudioTab('pdfs')}>
                  Listen to PDFs
                </Button>
              </div>
            </div>

            {cachedTexts.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Recently Cached Study Texts (Available Offline for Speech Synthesis)
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {cachedTexts.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onStartAudio(item.id, item.title, item.textContent, undefined, 'note')
                      }
                      className="min-h-12 text-left rounded-lg border border-slate-200 dark:border-slate-800 p-3 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Cached {new Date(item.cachedAt).toLocaleDateString()} · Click to listen
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </SurfacePanel>

          {/* Voice Command Control & Explicit Recognition Console */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="voice-nav-policy-heading" className="lg:col-span-5 space-y-4">
              <h2
                id="voice-nav-policy-heading"
                className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                Explicit Voice Command Control
              </h2>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Microphone listening starts strictly on demand, never listens secretly, and turning
                off in-app Voice Navigation never disables TalkBack or VoiceOver.
              </p>
              <p className="text-xs font-mono text-slate-700 dark:text-slate-300">
                Voice Navigation: {prefs.voiceNavigationEnabled ? 'ON' : 'OFF'} · Mic:{' '}
                {audioState.voiceListeningState.toUpperCase()} · Speech API:{' '}
                {isSpeechRecognitionSupported() ? 'Available' : 'Keyboard Fallback'}
              </p>

              <div className="flex flex-col gap-2.5 pt-1">
                <Button
                  variant={prefs.voiceNavigationEnabled ? 'audio' : 'secondary'}
                  onClick={handleToggleVoiceNav}
                  aria-pressed={prefs.voiceNavigationEnabled}
                  fullWidth
                >
                  {prefs.voiceNavigationEnabled ? (
                    <>
                      <Mic className="w-4 h-4" aria-hidden="true" />
                      <span>Disable Voice Commands</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4" aria-hidden="true" />
                      <span>Enable Voice Commands</span>
                    </>
                  )}
                </Button>

                <Button
                  variant="secondary"
                  disabled={!prefs.voiceNavigationEnabled}
                  onClick={() => void handleExplicitMicRequest()}
                  aria-pressed={audioState.voiceListeningState === 'listening'}
                  fullWidth
                >
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {audioState.voiceListeningState === 'listening'
                      ? 'Stop Listening (Release Microphone)'
                      : 'Start Listening (Microphone Permission)'}
                  </span>
                </Button>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-300" role="status">
                {micPermissionMessage}
              </p>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="voice-commands-heading" className="lg:col-span-7 space-y-4">
              <div className="space-y-1">
                <h2 id="voice-commands-heading" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Voice &amp; Keyboard Command Console
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Context-aware commands adapt automatically to PDFs, notes, chapters, PYQs, or practice questions.
                </p>
              </div>

              <form onSubmit={handleCommandSubmit} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label
                    htmlFor="voice-command-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Voice or keyboard command input
                  </label>
                  <input
                    id="voice-command-input"
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder='Try "Open PDFs", "Read Chapter 1", or "Increase Speed"'
                    disabled={!prefs.voiceNavigationEnabled}
                    className="w-full min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  />
                </div>
                <Button type="submit" variant="audio" disabled={!prefs.voiceNavigationEnabled}>
                  Execute Command
                </Button>
              </form>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Accessible One-Tap Voice Actions
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  {SUPPORTED_VOICE_COMMAND_EXAMPLES.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => executeCommandText(cmd)}
                      className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      &ldquo;{cmd}&rdquo;
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1">
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">Command Readout</p>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100" role="status">
                  {lastCommandResult
                    ? `${lastCommandResult.intent}: ${lastCommandResult.spokenFeedback}`
                    : 'Ready. Speak or select an accessible command above.'}
                </p>
              </div>
            </SurfacePanel>
          </div>
        </div>
      ) : audioTab === 'subjects' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Browse Subjects ({subjects.length})
          </h2>
          {subjects.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              readinessLabel="Subjects Published: 0"
              title="No Subjects Published Yet"
              description="Published subjects for your board, class, and stream appear here automatically."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
                      {sub.code} · {sub.medium}
                    </p>
                    <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                      {sub.name}
                    </h3>
                    {sub.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        {sub.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="audio"
                      onClick={() => {
                        setSelectedSubjectId(sub.id);
                        setSelectedChapterIdx(0);
                        navigateAudioTab('chapters');
                        onAnnounce(`Opened chapters for ${sub.name}.`, 'navigation');
                      }}
                    >
                      Open Chapters
                    </Button>
                    {prefs.ttsEnabled && (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          onStartAudio(
                            `sub-${sub.id}`,
                            sub.name,
                            `${sub.name}, ${sub.medium} medium. ${sub.description ?? ''}`,
                            undefined,
                            'note'
                          )
                        }
                      >
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                        <span>Listen Overview</span>
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      ) : audioTab === 'chapters' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Browse Chapters ({filteredChapters.length})
              </h2>
            </div>
            <select
              aria-label="Filter chapters by subject"
              value={selectedSubjectId}
              onChange={(e) => {
                setSelectedSubjectId(e.target.value);
                setSelectedChapterIdx(0);
              }}
              className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">All Published Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {filteredChapters.length === 0 || !activeChapter ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              readinessLabel="Chapters: 0 Published"
              title="No Chapters Found"
              description="Published chapters for the selected subject appear here."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {filteredChapters.map((ch, idx) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSelectedChapterIdx(idx);
                      onAnnounce(`Selected Chapter ${ch.chapterNumber}: ${ch.title}.`, 'navigation');
                    }}
                    aria-pressed={idx === selectedChapterIdx}
                    className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                      idx === selectedChapterIdx
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    Ch {ch.chapterNumber}: {ch.title}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Chapter {activeChapter.chapterNumber}: {activeChapter.title}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  {activeChapter.summary || activeChapter.description || 'Chapter syllabus content ready.'}
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button variant="audio" onClick={handleReadCurrentView}>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>Listen to Chapter</span>
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={selectedChapterIdx === 0}
                    onClick={() => setSelectedChapterIdx((i) => Math.max(0, i - 1))}
                  >
                    Previous Chapter
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={selectedChapterIdx >= filteredChapters.length - 1}
                    onClick={() => setSelectedChapterIdx((i) => Math.min(filteredChapters.length - 1, i + 1))}
                  >
                    Next Chapter
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SurfacePanel>
      ) : audioTab === 'notes' ? (
        <NotesReader
          highContrast={highContrast}
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          activeAudioId={audioState.activeTrackId}
          currentSegmentIndex={audioState.currentSegmentIndex}
          totalSegments={audioState.totalSegments}
          publishedNotes={notes}
          chapters={chapters}
          subjects={subjects}
          onNoteViewed={(note) =>
            logAudioActivity({
              activityType: 'note_opened',
              resourceId: note.id,
              title: note.title,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
            })
          }
          onPreviewPdf={(note) => {
            if (!note.documentAssetId) return;
            setPdfModalTarget({
              assetId: note.documentAssetId,
              title: note.title,
              extractedOcrText: note.contentMarkdown,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
            });
            logAudioActivity({
              activityType: 'pdf_viewed',
              resourceId: note.documentAssetId,
              title: note.title,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
              pageNumber: 1,
            });
          }}
          onStartAudio={(id, title, text, segs, startIdx) => {
            const matched = notes.find((n) => `note-${n.id}` === id);
            trackAndStartAudio(
              id,
              title,
              text,
              undefined,
              'note',
              matched?.subjectId ?? '',
              matched?.chapterId ?? '',
              segs,
              startIdx
            );
          }}
          onPauseAudio={onPauseAudio}
          onStopAudio={onStopAudio}
          onRepeatParagraph={onRepeatParagraph}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onAnnounce={onAnnounce}
        />
      ) : audioTab === 'pdfs' ? (
        <AudioPdfStudyView
          highContrast={highContrast}
          ttsEnabled={prefs.ttsEnabled}
          speechLang={prefs.speechLanguage}
          pdfDocuments={pdfDocuments}
          pdfNotes={pdfNotes}
          subjects={subjects}
          chapters={chapters}
          audioStatus={audioState.status}
          activeAudioId={audioState.activeTrackId}
          currentSegmentIndex={audioState.currentSegmentIndex}
          activePdfPage={activePdfPage}
          onSelectPdfPage={setActivePdfPage}
          onOpenVisualPdfModal={(target) => setPdfModalTarget(target)}
          onStartAudio={(id, title, text, audioUrl, segs, startIdx) =>
            trackAndStartAudio(id, title, text, audioUrl, 'pdf', '', '', segs, startIdx)
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onRepeatParagraph={onRepeatParagraph}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onAnnounce={onAnnounce}
        />
      ) : audioTab === 'videos' ? (
        <StudentVideoHub
          selectedClass={selectedClass}
          subjects={subjects}
          chapters={chapters}
          authToken={idToken}
          defaultAutoplayNext={prefs.autoNextLesson}
          savedVideoIds={bookmarks
            .filter((b) => b.resourceType === 'video')
            .map((b) => b.resourceId)}
          onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
        />
      ) : audioTab === 'audio_lessons' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Audio Lessons &amp; Spoken Tracks ({audioState.queue.length})
          </h2>
          {audioState.queue.length === 0 ? (
            <EmptyState
              icon={<Headphones className="w-5 h-5" />}
              readinessLabel="Audio Lessons: 0 Published"
              title="No Audio Lessons Published Yet"
              description="Audio lessons and study transcripts published for this stream will appear here."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {audioState.queue.map((track) => {
                const selected = audioState.activeTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() =>
                      trackAndStartAudio(
                        track.id,
                        track.title,
                        track.textContent,
                        track.audioUrl,
                        track.sourceType ?? 'audio_lesson'
                      )
                    }
                    className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                      selected
                        ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-400'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {track.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      {track.subjectLabel} · {track.chapterLabel}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </SurfacePanel>
      ) : audioTab === 'pyq' ? (
        <SubjectYearPyqBank
          highContrast={highContrast}
          mode="audio"
          ttsEnabled={prefs.ttsEnabled}
          boardId={selectedBoardId}
          classLevel={selectedClass}
          subjects={subjects}
          pyqState={pyqState}
          pdfDocuments={pdfDocuments}
          mediaAssets={contentState?.mediaAssets ?? []}
          notes={notes}
          bookmarks={bookmarks}
          onOpenPdf={(doc) => {
            setPdfModalTarget({
              assetId: doc.assetId,
              title: doc.title,
              extractedOcrText: doc.extractedOcrText,
              subjectId: doc.subjectId,
              chapterId: doc.chapterId,
              initialPage: 1,
            });
            logAudioActivity({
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
              setPdfModalTarget({
                assetId: asset.id,
                title: asset.title || asset.fileName,
                subjectId: asset.subjectId,
                chapterId: asset.chapterId,
                initialPage: 1,
              });
              logAudioActivity({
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
            logAudioActivity({
              activityType: 'note_opened',
              resourceId: note.id,
              title: note.title,
              subjectId: note.subjectId,
              chapterId: note.chapterId,
            });
            navigateAudioTab('notes');
          }}
          onAskAiQuestion={(q) => {
            setScannerAiHandoff({
              title: `PYQ (${q.examYear}) Question`,
              text: `Question: ${q.questionText}\nVerified Answer: ${q.answerText || 'None'}\nExplanation: ${q.explanationText || 'None'}`,
            });
            navigateAudioTab('ai_teacher');
          }}
          onAskAiMaterial={(title, text) => {
            setScannerAiHandoff({
              title,
              text,
            });
            navigateAudioTab('ai_teacher');
          }}
          onToggleBookmark={(resType, resId, title, subId, chId) =>
            void handleToggleAudioBookmark(resType as any, resId, title, subId, chId ?? '')
          }
          onStartAudio={(id, title, text, audioUrl, sourceType) =>
            trackAndStartAudio(
              id,
              title,
              text ?? title,
              audioUrl,
              sourceType ?? 'pyq',
              '',
              ''
            )
          }
          onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
        />
      ) : audioTab === 'practice' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Spoken Practice Questions
              </h2>
            </div>
            {mockTests.length > 0 && (
              <select
                aria-label="Select question bank for spoken practice"
                value={practiceTestId}
                onChange={(e) => setPracticeTestId(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {mockTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!activePracticeQ ? (
            <EmptyState
              icon={<ClipboardList className="w-5 h-5" />}
              readinessLabel="Practice Questions: 0 Loaded"
              title="No Practice Questions Available"
              description="Published tests with questions appear here for interactive spoken practice, or open Tests to attempt timed mock exams."
              actionLabel="Open Full Tests"
              onAction={() => navigateAudioTab('tests')}
            />
          ) : (
            <div className="space-y-4">
              <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
                Question {practiceIdx + 1} of {practiceQuestions.length} · {activePracticeQ.marks} Mark(s)
              </p>
              <p className="text-base font-medium text-slate-900 dark:text-slate-100">
                {activePracticeQ.displayQuestionText ?? activePracticeQ.questionText}
              </p>

              <div className="space-y-2">
                {activePracticeQ.options.map((opt, idx) => {
                  const chosen = practiceSelectedOption === idx;
                  return (
                    <button
                      key={`${activePracticeQ.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        setPracticeSelectedOption(idx);
                        onAnnounce(`Selected Option ${String.fromCharCode(65 + idx)}: ${opt}`, 'navigation');
                      }}
                      aria-pressed={chosen}
                      className={`w-full min-h-11 text-left px-4 py-2.5 rounded-lg border text-sm cursor-pointer ${
                        chosen
                          ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:border-teal-400 font-semibold'
                          : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <strong>{String.fromCharCode(65 + idx)}.</strong> {opt}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button variant="audio" onClick={handleReadCurrentView}>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Read Question &amp; Options</span>
                </Button>
                <Button
                  variant="secondary"
                  disabled={practiceIdx === 0}
                  onClick={() => {
                    setPracticeIdx((i) => Math.max(0, i - 1));
                    setPracticeSelectedOption(null);
                  }}
                >
                  Previous Question
                </Button>
                <Button
                  variant="secondary"
                  disabled={practiceIdx >= practiceQuestions.length - 1}
                  onClick={() => {
                    setPracticeIdx((i) => Math.min(practiceQuestions.length - 1, i + 1));
                    setPracticeSelectedOption(null);
                  }}
                >
                  Next Question
                </Button>
                <Button variant="secondary" onClick={() => navigateAudioTab('tests')}>
                  Attempt Timed Test
                </Button>
              </div>
            </div>
          )}
        </SurfacePanel>
      ) : audioTab === 'tests' ? (
        <PracticeTestsSection
          highContrast={highContrast}
          mode="audio"
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          tests={mockTests}
          subjects={subjects}
          chapters={chapters}
          topics={contentState?.topics ?? []}
          boards={boards}
          streams={streams}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          speechRecognitionEnabled={prefs.speechRecognitionEnabled}
          onStartAudio={(id, title, text) => onStartAudio(id, title, text, undefined, 'question')}
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onOpenProfile={() => setShowProfileView(true)}
          onAnnounce={onAnnounce}
          onExamRunningChange={onExamRunningChange}
        />
      ) : audioTab === 'scanner' ? (
        <SmartScannerWorkspace
          mode="audio"
          prefs={prefs}
          highContrast={highContrast}
          boards={boards}
          subjects={subjects}
          chapters={chapters}
          notes={notes}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          audioState={audioState}
          onStartAudio={(id, title, text, audioUrl, sourceType, segments) =>
            trackAndStartAudio(
              id,
              title ?? 'Scanned Document',
              text ?? '',
              audioUrl,
              sourceType ?? 'ocr',
              selectedSubjectId,
              activeChapter?.id ?? '',
              segments
            )
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onPreviousParagraph={onPreviousParagraph}
          onNextParagraph={onNextParagraph}
          onRepeatParagraph={onRepeatParagraph}
          onSendToAiAssistant={(payload) => {
            setScannerAiHandoff({
              title: payload.title,
              text: payload.materialText,
              toolMode: payload.toolMode,
            });
            navigateAudioTab('ai_teacher');
            onAnnounce('Sent scanned text to AI Study Assistant.', 'navigation');
          }}
          onOpenProfile={() => setShowProfileView(true)}
          onAnnounce={onAnnounce}
        />
      ) : audioTab === 'ai_teacher' ? (
        <AiStudyAssistant
          mode="audio"
          prefs={prefs}
          highContrast={highContrast}
          boards={boards}
          streams={streams}
          subjects={subjects}
          chapters={chapters}
          topics={contentState?.topics ?? []}
          notes={notes}
          pdfDocuments={pdfDocuments}
          pyqs={pyqs}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          initialSubjectId={selectedSubjectId}
          initialChapterId={activeChapter?.id}
          initialMaterialContext={scannerAiHandoff}
          audioState={audioState}
          onSelectBoard={onSelectBoard}
          onSelectClass={onSelectClass}
          onSelectStream={onSelectStream}
          onStartAudio={(id, title, text, audioUrl, sourceType, segments) =>
            trackAndStartAudio(
              id,
              title ?? 'AI Teacher Response',
              text ?? '',
              audioUrl,
              sourceType ?? 'explanation',
              selectedSubjectId,
              activeChapter?.id ?? '',
              segments
            )
          }
          onPauseAudio={onPauseAudio}
          onResumeAudio={onResumeAudio}
          onStopAudio={onStopAudio}
          onOpenProfile={() => setShowProfileView(true)}
          onAnnounce={onAnnounce}
        />
      ) : audioTab === 'planner' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Study Planner ({studyPlans.length})
              </h2>
            </div>
            <Button variant="audio" onClick={handleReadCurrentView} disabled={studyPlans.length === 0}>
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Listen to Study Planner Tasks</span>
            </Button>
          </div>

          <form onSubmit={(e) => void handleAddStudyGoal(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newGoalTitle}
              onChange={(e) => setNewGoalTitle(e.target.value)}
              placeholder="e.g. Listen to Electrostatics Chapter 1 notes"
              aria-label="New study planner goal"
              className="flex-1 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <input
              type="date"
              value={newGoalDate}
              onChange={(e) => setNewGoalDate(e.target.value)}
              aria-label="Target completion date"
              className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <Button type="submit" variant="primary">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add Goal</span>
            </Button>
          </form>

          {studyPlans.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-5 h-5" />}
              readinessLabel="Study Planner"
              title={user ? 'No Study Planner Tasks Yet' : 'Sign In to Sync Study Planner'}
              description={
                user
                  ? 'Add daily audio revision tasks above. Your study planner syncs with Normal Learning Mode.'
                  : 'Use the unified Student Account sign-in so your planner tasks stay synced across devices.'
              }
            />
          ) : (
            <ul className="space-y-2">
              {studyPlans.map((plan) => (
                <li
                  key={plan.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      const tok = await getFreshToken().catch(() => null);
                      if (!tok) return;
                      const res = await updateStudentStudyPlan(tok, plan.id, !plan.completed);
                      setStudyPlans((prev) => prev.map((p) => (p.id === plan.id ? res.plan : p)));
                    }}
                    className="flex items-center gap-2 text-left cursor-pointer"
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${plan.completed ? 'text-emerald-600' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className={plan.completed ? 'line-through text-slate-400' : 'font-medium text-slate-900 dark:text-slate-100'}>
                      {plan.title}
                      {plan.targetDate ? ` (${plan.targetDate})` : ''}
                    </span>
                  </button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setPendingConfirm({
                        actionKey: 'delete_plan',
                        itemId: plan.id,
                        label: plan.title,
                      })
                    }
                    aria-label={`Delete study goal ${plan.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SurfacePanel>
      ) : audioTab === 'bookmarks' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Saved Bookmarks ({bookmarks.length})
            </h2>
          </div>

          {bookmarks.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="w-5 h-5" />}
              readinessLabel="Bookmarks Synced"
              title={user ? 'No Saved Bookmarks Yet' : 'Sign In to Access Saved Bookmarks'}
              description="Bookmarks from Notes, PDFs, PDF pages, Chapters, PYQs, and AI explanations sync across Normal and Audio modes."
            />
          ) : (
            <ul className="space-y-2.5">
              {bookmarks.map((bm) => (
                <li
                  key={bm.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {bm.title}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 uppercase">
                      {bm.resourceType}
                      {typeof bm.pageNumber === 'number' ? ` · Page ${bm.pageNumber}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => handleOpenBookmarkInAudioMode(bm)}
                    >
                      <span>Open</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        onStartAudio(
                          `bm-${bm.id}`,
                          bm.title,
                          bm.snippet ? `${bm.title}. ${bm.snippet}` : bm.title,
                          undefined,
                          'note'
                        )
                      }
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Listen</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setPendingConfirm({
                          actionKey: 'delete_bookmark',
                          itemId: bm.id,
                          label: bm.title,
                        })
                      }
                      aria-label={`Delete bookmark ${bm.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SurfacePanel>
      ) : audioTab === 'history' ? (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Compass className="w-5 h-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Learning History &amp; Progress Summary
              </h2>
            </div>
            <Button variant="audio" onClick={handleReadCurrentView}>
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Listen to Progress Summary</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Chapters Tracked</p>
              <p className="font-display text-xl font-bold tabular-nums">{progressRecords.length}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Tests Completed</p>
              <p className="font-display text-xl font-bold tabular-nums">{attempts.length}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Activity Events (Normal + Audio)</p>
              <p className="font-display text-xl font-bold tabular-nums">{historyEvents.length}</p>
            </div>
          </div>

          {historyEvents.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Unified Activity (Normal + Audio)
              </h3>
              {historyEvents.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{ev.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.mode === 'audio' ? 'Audio Mode' : 'Normal Mode'} · {ev.activityType.replace(/_/g, ' ')} ·{' '}
                      {new Date(ev.timestamp).toLocaleDateString()}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => handleResumeActivityInAudioMode(ev)}>
                    Open
                  </Button>
                </div>
              ))}
            </div>
          )}

          {attempts.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Test History
              </h3>
              {attempts.slice(0, 8).map((att) => (
                <div
                  key={att.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">{att.testTitle}</span>
                  <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                    {att.score}/{att.totalMarks} ({att.percentage}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      ) : audioTab === 'notifications' ? (
        <NotificationCenterHub
          highContrast={highContrast}
          mode="audio"
          language={prefs.speechLanguage}
          onSelectSection={(sec) => {
            if (sec === 'settings') {
              navigateAudioTab('settings');
            } else {
              navigateAudioTab(mapSectionToAudioTab(sec));
            }
          }}
          onOpenActionTarget={(target) => {
            if (target.audioTab) {
              navigateAudioTab(target.audioTab);
            } else if (target.section) {
              navigateAudioTab(mapSectionToAudioTab(target.section));
            }
          }}
          onAnnounce={onAnnounce}
        />
      ) : (
        <SettingsPanel
          prefs={prefs}
          highContrast={highContrast}
          onUpdatePrefs={onUpdatePrefs}
          onAnnounce={onAnnounce}
        />
      )}

      {!showProfileView && audioTab !== 'tests' && Boolean(user) && (
        <ProfileFooterAdSlot isAuthenticated={Boolean(user)} />
      )}
    </div>
  );
}
