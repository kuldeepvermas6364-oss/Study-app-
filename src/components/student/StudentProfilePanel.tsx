import {
  Award,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Coins,
  Download,
  ExternalLink,
  Flame,
  History,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Plus,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Square,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  createStudentBookmark,
  createStudentStudyPlan,
  deleteStudentBookmark,
  deleteStudentStudyPlan,
  exportStudentData,
  fetchBoards,
  fetchCurriculumContent,
  fetchPublicAppSettings,
  fetchStreams,
  fetchStudentDashboard,
  updateStudentProfile,
  updateStudentStudyPlan,
} from '../../services/apiClient.ts';
import {
  ALLOWED_BOOKMARK_TYPES,
  filterAndDeduplicateBookmarks,
  filterLearningHistory,
  sanitizeStreamForClass,
} from '../../shared/domain/studentAnalytics.ts';
import type {
  AcademicStream,
  Chapter,
  ClassLevel,
  EducationBoard,
  LearningMode,
  StudyPlanItem,
  Subject,
  TestAttempt,
} from '../../shared/types/academic.ts';
import type {
  BookmarkResourceType,
  LearningActivityEvent,
  LearningActivityType,
  PreferredStudyLanguage,
  RichStudentBookmark,
  StudentAchievement,
  StudentDashboardMetrics,
  StudentPrivacySettings,
  StudentPrivacyVisibility,
} from '../../shared/types/student.ts';
import { DEFAULT_STUDENT_PRIVACY_SETTINGS } from '../../shared/types/student.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import { ProfileFooterAdSlot } from '../ads/AdManager.tsx';
import { DailyRewardsSection } from './DailyRewardsSection.tsx';

type AuthFormMode = 'login' | 'register' | 'reset';
export type ProfileWorkspaceTab =
  | 'dashboard'
  | 'profile'
  | 'rewards'
  | 'history'
  | 'bookmarks'
  | 'achievements'
  | 'privacy';

const BOOKMARK_TYPE_LABELS: Record<BookmarkResourceType, string> = {
  note: 'Study Note',
  pdf: 'PDF Document',
  pdf_page: 'PDF Page',
  chapter: 'Chapter',
  topic: 'Topic',
  pyq: 'PYQ',
  paper: 'Question Paper',
  audio: 'Audio Lesson',
  explanation: 'Explanation',
  ai_explanation: 'AI Explanation',
};

const ACTIVITY_TYPE_LABELS: Record<LearningActivityType, string> = {
  note_opened: 'Note Opened',
  pdf_viewed: 'PDF Viewed',
  chapter_studied: 'Chapter Studied',
  chapter_completed: 'Chapter Completed',
  pyq_attempted: 'PYQ Attempted',
  test_completed: 'Test Completed',
  audio_played: 'Audio Played',
  audio_completed: 'Audio Completed',
  voice_reading: 'Voice Reading',
};

function formatStudyDuration(seconds: number | null): string {
  if (seconds === null) return 'Unavailable';
  if (seconds <= 0) return '0 min';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins} min`;
  return `${seconds}s`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface StudentProfilePanelProps {
  highContrast: boolean;
  currentMode: LearningMode;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  boards?: EducationBoard[];
  streams?: AcademicStream[];
  subjects?: Subject[];
  chapters?: Chapter[];
  onSyncClass: (lvl: ClassLevel) => void;
  onSyncBoard: (boardId: string) => void;
  onSyncStream: (streamId: string) => void;
  onSyncLanguage?: (lang: PreferredStudyLanguage) => void;
  onOpenBookmarkTarget?: (bm: RichStudentBookmark) => void;
  onResumeActivity?: (event: LearningActivityEvent) => void;
  initialTab?: ProfileWorkspaceTab;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

export function StudentProfilePanel({
  highContrast,
  currentMode,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  boards: initialBoards = [],
  streams: initialStreams = [],
  subjects: initialSubjects = [],
  chapters: initialChapters = [],
  onSyncClass,
  onSyncBoard,
  onSyncStream,
  onSyncLanguage,
  onOpenBookmarkTarget,
  onResumeActivity,
  initialTab,
  onAnnounce,
}: StudentProfilePanelProps) {
  const {
    user,
    authBusy,
    studentProfile,
    studentError,
    signInWithGoogle,
    loginWithEmail,
    registerStudentWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    logout,
    getFreshToken,
    setStudentProfile,
  } = useAuth();

  const [authTab, setAuthTab] = useState<AuthFormMode>('login');
  const [fullNameInput, setFullNameInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selfRegAllowed, setSelfRegAllowed] = useState(true);

  const [activeTab, setActiveTab] = useState<ProfileWorkspaceTab>(initialTab ?? 'dashboard');
  const [loadingDashboard, setLoadingDashboard] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Dashboard & unified analytics state
  const [metrics, setMetrics] = useState<StudentDashboardMetrics | null>(null);
  const [achievements, setAchievements] = useState<StudentAchievement[]>([]);
  const [history, setHistory] = useState<LearningActivityEvent[]>([]);
  const [bookmarks, setBookmarks] = useState<RichStudentBookmark[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);

  // Curriculum options for profile editor
  const [boards, setBoards] = useState<EducationBoard[]>(initialBoards);
  const [editFullName, setEditFullName] = useState('');
  const [editClassLevel, setEditClassLevel] = useState<ClassLevel>(selectedClass);
  const [editBoardId, setEditBoardId] = useState<string>(selectedBoardId);
  const [editStreamId, setEditStreamId] = useState<string>(
    sanitizeStreamForClass(selectedClass, selectedStreamId)
  );
  const [editStreams, setEditStreams] = useState<AcademicStream[]>(initialStreams);
  const [editSubjectsCatalog, setEditSubjectsCatalog] = useState<Subject[]>(initialSubjects);
  const [editSelectedSubjectIds, setEditSelectedSubjectIds] = useState<string[]>([]);
  const [editPreferredLanguage, setEditPreferredLanguage] =
    useState<PreferredStudyLanguage>('en');
  const [editPreferredMode, setEditPreferredMode] = useState<LearningMode>(currentMode);

  // Privacy controls
  const [privacySettings, setPrivacySettings] = useState<StudentPrivacySettings>(
    DEFAULT_STUDENT_PRIVACY_SETTINGS
  );

  // History filters
  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | LearningMode>('all');
  const [historySubjectFilter, setHistorySubjectFilter] = useState<string>('all');
  const [historyChapterFilter, setHistoryChapterFilter] = useState<string>('all');
  const [historyDateFrom, setHistoryDateFrom] = useState<string>('');
  const [historyDateTo, setHistoryDateTo] = useState<string>('');

  // Bookmark filters & custom chapter bookmark helper
  const [bookmarkSearch, setBookmarkSearch] = useState<string>('');
  const [bookmarkTypeFilter, setBookmarkTypeFilter] = useState<'all' | BookmarkResourceType>('all');
  const [bookmarkSubjectFilter, setBookmarkSubjectFilter] = useState<string>('all');
  const [quickBookmarkChapterId, setQuickBookmarkChapterId] = useState<string>('');

  // Study Plan composer
  const [planTitle, setPlanTitle] = useState('');
  const [planDate, setPlanDate] = useState('');

  // Action feedback
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchPublicAppSettings()
      .then((res) => setSelfRegAllowed(res.settings.allowStudentSelfRegistration))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialBoards.length > 0) {
      setBoards(initialBoards);
    } else {
      fetchBoards()
        .then((res) => setBoards(res.boards))
        .catch(() => {});
    }
  }, [initialBoards]);

  const hydrateEditorFromProfile = useCallback(
    (prof: NonNullable<typeof studentProfile>) => {
      setEditFullName(prof.fullName || '');
      const lvl: ClassLevel = Number(prof.classLevel) === 10 ? 10 : 12;
      setEditClassLevel(lvl);
      setEditBoardId(prof.boardId || selectedBoardId);
      setEditStreamId(sanitizeStreamForClass(lvl, prof.streamId || ''));
      setEditSelectedSubjectIds(prof.selectedSubjectIds ?? []);
      setEditPreferredLanguage(prof.preferredLanguage ?? 'en');
      setEditPreferredMode(prof.preferredMode ?? currentMode);
      setPrivacySettings(prof.privacySettings ?? DEFAULT_STUDENT_PRIVACY_SETTINGS);
    },
    [currentMode, selectedBoardId]
  );

  useEffect(() => {
    if (studentProfile) {
      hydrateEditorFromProfile(studentProfile);
    }
  }, [studentProfile, hydrateEditorFromProfile]);

  const refreshAllStudentData = useCallback(async () => {
    if (!user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    setLoadingDashboard(true);
    try {
      const { fetchStudentStudyPlans, fetchStudentTestAttempts } = await import(
        '../../services/apiClient.ts'
      );
      const [dash, plansRes, attemptsRes] = await Promise.all([
        fetchStudentDashboard(token),
        fetchStudentStudyPlans(token).catch(() => ({ plans: [] as StudyPlanItem[] })),
        fetchStudentTestAttempts(token).catch(() => ({ attempts: [] as TestAttempt[] })),
      ]);
      setStudentProfile(dash.profile);
      hydrateEditorFromProfile(dash.profile);
      setMetrics(dash.metrics);
      setAchievements(dash.achievements);
      setHistory(dash.history);
      setBookmarks(dash.bookmarks);
      setStudyPlans(plansRes.plans);
      setAttempts(attemptsRes.attempts);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load student dashboard.');
    } finally {
      setLoadingDashboard(false);
    }
  }, [user, getFreshToken, setStudentProfile, hydrateEditorFromProfile]);

  useEffect(() => {
    if (!user) {
      setMetrics(null);
      setAchievements([]);
      setHistory([]);
      setBookmarks([]);
      setStudyPlans([]);
      setAttempts([]);
      return;
    }
    void refreshAllStudentData();
  }, [user, refreshAllStudentData]);

  // Keep streams & subjects catalog synced for the student's chosen class/board in the editor
  useEffect(() => {
    let active = true;
    if (!editBoardId) return;
    fetchStreams(editBoardId, editClassLevel)
      .then((res) => {
        if (!active) return;
        setEditStreams(res.streams);
        const safeStream =
          editClassLevel === 10
            ? ''
            : res.streams.find((s) => s.id === editStreamId)?.id ?? res.streams[0]?.id ?? '';
        if (editClassLevel === 12 && safeStream && safeStream !== editStreamId) {
          setEditStreamId(safeStream);
        }
        return fetchCurriculumContent(
          editBoardId,
          editClassLevel,
          editClassLevel === 10 ? res.streams[0]?.id ?? '' : safeStream
        );
      })
      .then((curr) => {
        if (!active || !curr) return;
        setEditSubjectsCatalog(curr.subjects);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [editBoardId, editClassLevel, editStreamId]);

  const subjectLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of initialSubjects) map.set(s.id, s.name);
    for (const s of editSubjectsCatalog) map.set(s.id, s.name);
    for (const sp of metrics?.subjectProgress ?? []) map.set(sp.subjectId, sp.subjectName);
    return map;
  }, [initialSubjects, editSubjectsCatalog, metrics]);

  const chapterLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of initialChapters) map.set(c.id, `Ch ${c.chapterNumber}: ${c.title}`);
    for (const ev of history) {
      if (ev.chapterId && ev.chapterTitle) map.set(ev.chapterId, ev.chapterTitle);
    }
    return map;
  }, [initialChapters, history]);

  const filteredHistory = useMemo(
    () =>
      filterLearningHistory(history, {
        mode: historyModeFilter,
        subjectId: historySubjectFilter,
        chapterId: historyChapterFilter,
        dateFrom: historyDateFrom,
        dateTo: historyDateTo,
      }),
    [history, historyModeFilter, historySubjectFilter, historyChapterFilter, historyDateFrom, historyDateTo]
  );

  const filteredBookmarks = useMemo(
    () =>
      filterAndDeduplicateBookmarks(bookmarks, {
        search: bookmarkSearch,
        resourceType: bookmarkTypeFilter,
        subjectId: bookmarkSubjectFilter,
      }),
    [bookmarks, bookmarkSearch, bookmarkTypeFilter, bookmarkSubjectFilter]
  );

  const earnedAchievementsCount = useMemo(
    () => achievements.filter((a) => a.earned).length,
    [achievements]
  );

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInWithGoogle('student');
      onAnnounce('Signed in to your unified student profile.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (authTab === 'login') {
        await loginWithEmail(email, password, 'student');
        onAnnounce('Signed in to your student account.', 'navigation');
      } else if (authTab === 'register') {
        if (!selfRegAllowed) {
          setErrorMessage('New student self-registration is currently disabled by administrator.');
          return;
        }
        await registerStudentWithEmail({
          fullName: fullNameInput,
          email,
          password,
          classLevel: selectedClass,
          boardId: selectedBoardId,
          streamId: sanitizeStreamForClass(selectedClass, selectedStreamId),
          preferredMode: currentMode,
        });
        setStatusMessage('Student account created! Check your email inbox for verification link.');
        onAnnounce('Student account created and signed in.', 'navigation');
      } else {
        await sendPasswordReset(email);
        setStatusMessage('Password reset email sent. Check your inbox and spam folder.');
        onAnnounce('Password reset email sent.', 'navigation');
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleSaveFullProfile = async (e: FormEvent) => {
    e.preventDefault();
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const sanitizedStream =
        editClassLevel === 10 ? '' : sanitizeStreamForClass(editClassLevel, editStreamId);
      const res = await updateStudentProfile(token, {
        fullName: editFullName.trim() || studentProfile?.fullName || 'Student',
        classLevel: editClassLevel,
        boardId: editBoardId,
        streamId: sanitizedStream,
        preferredMode: editPreferredMode,
        preferredLanguage: editPreferredLanguage,
        selectedSubjectIds: editSelectedSubjectIds,
      });
      setStudentProfile(res.profile);
      onSyncClass(res.profile.classLevel);
      onSyncBoard(res.profile.boardId);
      if (res.profile.streamId) {
        onSyncStream(res.profile.streamId);
      }
      onSyncLanguage?.(res.profile.preferredLanguage);
      setStatusMessage('Saved student profile, academic class, subjects, and language preferences.');
      onAnnounce('Student profile and academic preferences saved.', 'navigation');
      await refreshAllStudentData();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrivacy = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await updateStudentProfile(token, {
        privacySettings,
      });
      setStudentProfile(res.profile);
      setStatusMessage('Updated your student privacy settings.');
      onAnnounce('Student privacy settings saved.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportStudentData = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setExporting(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const bundle = await exportStudentData(token);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const dayStamp = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `vidyasetu-student-data-${dayStamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setStatusMessage('Downloaded your private JSON learning data export.');
      onAnnounce('Student learning data JSON export downloaded.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to export student data.');
    } finally {
      setExporting(false);
    }
  };

  const handleToggleSubjectSelection = (subjectId: string) => {
    setEditSelectedSubjectIds((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  };

  const handleAddStudyPlan = async (e: FormEvent) => {
    e.preventDefault();
    if (planTitle.trim().length < 2) return;
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await createStudentStudyPlan(token, {
        title: planTitle.trim(),
        targetDate: planDate,
        preferredMode: currentMode,
      });
      setStudyPlans((prev) => [res.plan, ...prev]);
      setPlanTitle('');
      setPlanDate('');
      onAnnounce('Added item to your study plan.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to add study plan item.');
    }
  };

  const handleTogglePlan = async (plan: StudyPlanItem) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await updateStudentStudyPlan(token, plan.id, !plan.completed);
      setStudyPlans((prev) => prev.map((p) => (p.id === plan.id ? res.plan : p)));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update study plan.');
    }
  };

  const handleDeletePlan = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      await deleteStudentStudyPlan(token, id);
      setStudyPlans((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete study plan.');
    }
  };

  const handleRemoveBookmark = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      await deleteStudentBookmark(token, id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
      setStatusMessage('Removed bookmark from your saved library.');
      onAnnounce('Removed bookmark.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove bookmark.');
    }
  };

  const handleQuickBookmarkChapter = async () => {
    if (!quickBookmarkChapterId) return;
    const ch = initialChapters.find((c) => c.id === quickBookmarkChapterId);
    if (!ch) return;
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await createStudentBookmark(token, {
        resourceType: 'chapter',
        resourceId: ch.id,
        title: `Chapter ${ch.chapterNumber}: ${ch.title}`,
        subjectId: ch.subjectId,
        chapterId: ch.id,
        subjectName: subjectLookup.get(ch.subjectId),
        chapterTitle: `Ch ${ch.chapterNumber}: ${ch.title}`,
      });
      setBookmarks((prev) => [res.bookmark, ...prev.filter((b) => b.id !== res.bookmark.id)]);
      setQuickBookmarkChapterId('');
      setStatusMessage(
        res.duplicatePrevented
          ? 'This chapter is already saved in your bookmarks.'
          : `Saved Chapter ${ch.chapterNumber}: ${ch.title} to your bookmarks.`
      );
      onAnnounce(`Bookmarked Chapter ${ch.chapterNumber}: ${ch.title}.`, 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save bookmark.');
    }
  };

  const activePhotoUrl = studentProfile?.photoUrl || user?.photoURL || null;
  const displayName = studentProfile?.fullName || user?.displayName || 'Student';
  const activeClassLevel: ClassLevel = studentProfile?.classLevel ?? selectedClass;
  const activeBoardName =
    boards.find((b) => b.id === (studentProfile?.boardId ?? selectedBoardId))?.code ?? 'Board';

  const workspaceTabs: Array<{
    id: ProfileWorkspaceTab;
    label: string;
    icon: typeof User;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Progress Dashboard', icon: ClipboardCheck },
    { id: 'profile', label: 'Profile & Subjects', icon: SlidersHorizontal },
    { id: 'rewards', label: 'Rewards & Coins', icon: Coins },
    { id: 'history', label: 'Learning History', icon: History, badge: history.length },
    { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark, badge: bookmarks.length },
    {
      id: 'achievements',
      label: 'Achievements',
      icon: Award,
      badge: earnedAchievementsCount,
    },
    { id: 'privacy', label: 'Privacy & Data', icon: Shield },
  ];

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3.5">
            {user && activePhotoUrl ? (
              <img
                src={activePhotoUrl}
                alt={`${displayName} profile`}
                className="w-12 h-12 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div
                className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-950 border border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-display font-bold text-sm flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                {user ? getInitials(displayName) : <User className="w-5 h-5" />}
              </div>
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {user ? displayName : 'Unified Student Account & Progress'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {user
                  ? `Class ${activeClassLevel} · ${activeBoardName}${
                      activeClassLevel === 12 && studentProfile?.streamId
                        ? ` · ${
                            editStreams.find((s) => s.id === studentProfile.streamId)?.name ??
                            'Class 12 Stream'
                          }`
                        : ''
                    } · ${(studentProfile?.preferredLanguage ?? 'en') === 'hi' ? 'हिन्दी' : 'English'} · ${
                      studentProfile?.preferredMode ?? currentMode
                    } mode`
                  : 'One shared student account across Normal Learning Mode and Audio Learning Mode (Class 10 & Class 12).'}
              </p>
            </div>
          </div>

          {user && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => void refreshAllStudentData()} disabled={loadingDashboard}>
                <span>{loadingDashboard ? 'Refreshing...' : 'Refresh Stats'}</span>
              </Button>
              <Button variant="secondary" onClick={() => void logout()} disabled={authBusy}>
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </div>
          )}
        </div>

        {(studentError || errorMessage) && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {errorMessage ?? studentError}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200"
          >
            {statusMessage}
          </div>
        )}

        {!user ? (
          <div className="space-y-5">
            <div
              role="tablist"
              aria-label="Student authentication options"
              className="inline-flex flex-wrap rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => {
                  setAuthTab('login');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'login'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Student Login</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => {
                  setAuthTab('register');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'register'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Student Account</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'reset'}
                onClick={() => {
                  setAuthTab('reset');
                  setErrorMessage(null);
                  setStatusMessage(null);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                  authTab === 'reset'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Password</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleAuthSubmit(e)}
              className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
            >
              {authTab === 'register' && (
                <div className="md:col-span-2 space-y-1">
                  <label
                    htmlFor="student-fullname"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Student Full Name
                  </label>
                  <input
                    id="student-fullname"
                    type="text"
                    required
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder="e.g. Ananya Sharma"
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className={`${authTab === 'reset' ? 'md:col-span-2' : ''} space-y-1`}>
                <label
                  htmlFor="student-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <input
                  id="student-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              {authTab !== 'reset' && (
                <div className="space-y-1">
                  <label
                    htmlFor="student-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <input
                    id="student-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="md:col-span-2 flex flex-wrap items-center gap-3 pt-1">
                <Button type="submit" variant="primary" disabled={authBusy}>
                  {authTab === 'login' ? (
                    <>
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Signing In...' : 'Sign In with Email'}</span>
                    </>
                  ) : authTab === 'register' ? (
                    <>
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Creating Account...' : 'Create Student Account'}</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      <span>{authBusy ? 'Sending...' : 'Send Password Reset Email'}</span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleGoogleSignIn()}
                  disabled={authBusy}
                >
                  <span>Continue with Google</span>
                </Button>
              </div>
            </form>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Student accounts sync your Class 10 / Class 12 selection, learning history, bookmarks, study plan, achievements, and practice test scores. Admin accounts are never registered publicly.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {!user.emailVerified && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <span>Your email is not verified yet. Verify your inbox to secure your account.</span>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void resendVerificationEmail()
                      .then(() => setStatusMessage('Verification email sent.'))
                      .catch((e: unknown) =>
                        setErrorMessage(e instanceof Error ? e.message : 'Unable to send email.')
                      )
                  }
                >
                  Resend Verification Email
                </Button>
              </div>
            )}

            <div
              role="tablist"
              aria-label="Student profile and progress sections"
              className="flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 pt-4"
            >
              {workspaceTabs.map((t) => {
                const Icon = t.icon;
                const selected = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveTab(t.id);
                      onAnnounce(`Opened ${t.label} tab.`, 'navigation');
                    }}
                    className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-2 border ${
                      selected
                        ? 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 dark:border-blue-500'
                        : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.label}</span>
                    {typeof t.badge === 'number' && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          selected
                            ? 'bg-white/20 text-white dark:bg-slate-900/20 dark:text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </SurfacePanel>

      {/* TAB 1: PERSONALIZED PROGRESS DASHBOARD */}
      {user && activeTab === 'dashboard' && (
        <div className="space-y-6" role="tabpanel" aria-label="Progress Dashboard">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Real Study Progress Overview
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Every figure below is computed from your real study activity across Normal and Audio modes. Unavailable legacy metrics are labeled honestly.
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  if (!studentProfile) return;
                  onSyncClass(studentProfile.classLevel);
                  onSyncBoard(studentProfile.boardId);
                  if (studentProfile.streamId) onSyncStream(studentProfile.streamId);
                  onSyncLanguage?.(studentProfile.preferredLanguage);
                  onAnnounce('Applied saved cloud profile settings to current workspace.', 'navigation');
                }}
                disabled={!studentProfile}
              >
                Sync Workspace to Cloud Profile
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Chapters Completed</p>
                <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics?.chaptersCompleted ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {metrics?.chaptersInProgress ?? 0} in progress
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Notes &amp; PDFs Viewed</p>
                <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics?.notesAndPdfsViewed ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {metrics?.pyqsAttempted ?? 0} PYQs attempted
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Tests &amp; Mock Exams</p>
                <p className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics?.testsCompleted ?? attempts.length}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {metrics?.mockExamsCompleted ?? 0} full mock exams
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Answer Accuracy</p>
                {metrics && metrics.correctAnswersCount !== null ? (
                  <>
                    <p className="font-display text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {metrics.correctAnswersCount} correct
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {metrics.incorrectAnswersCount ?? 0} incorrect
                      {metrics.answersUnavailableCount > 0
                        ? ` · ${metrics.answersUnavailableCount} legacy unavailable`
                        : ''}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-display text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Unavailable
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {metrics?.answersUnavailableCount
                        ? `${metrics.answersUnavailableCount} attempt(s) lack breakdown`
                        : 'Complete a graded test'}
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-3">
                <Clock className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tracked Study Time</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {metrics
                      ? metrics.totalStudyTimeSeconds === null
                        ? 'No timed sessions recorded yet'
                        : formatStudyDuration(metrics.totalStudyTimeSeconds)
                      : 'Unavailable'}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-3">
                <Flame className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Learning Streak (Honest)</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {metrics && metrics.learningStreakDays !== null
                      ? `${metrics.learningStreakDays} consecutive day${
                          metrics.learningStreakDays === 1 ? '' : 's'
                        }`
                      : 'No dated study activity yet'}
                  </p>
                </div>
              </div>
            </div>
          </SurfacePanel>

          {/* Continue Unfinished Lessons (explicit user click — never autoplays) */}
          <SurfacePanel highContrast={highContrast} className="space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Continue Unfinished Lessons
            </h3>
            {!metrics || metrics.unfinishedItems.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No unfinished lessons in your queue yet. Any note, chapter, or audio lesson you open stays ready to resume here without auto-playing.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {metrics.unfinishedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.mode === 'audio' ? 'Audio Mode' : 'Normal Mode'} ·{' '}
                        {ACTIVITY_TYPE_LABELS[item.activityType]}
                        {typeof item.progressPercent === 'number'
                          ? ` · ${item.progressPercent}%`
                          : ''}
                      </p>
                    </div>
                    {onResumeActivity && (
                      <Button variant="secondary" onClick={() => onResumeActivity(item)}>
                        Resume
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SurfacePanel>

          {/* Subject-Wise Progress */}
          <SurfacePanel highContrast={highContrast} className="space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Subject-Wise Progress
              </h3>
            </div>
            {!metrics || metrics.subjectProgress.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Subject breakdown will appear here as published subjects are studied or tracked.
              </p>
            ) : (
              <div className="space-y-3">
                {metrics.subjectProgress.map((sp) => (
                  <div
                    key={sp.subjectId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sp.subjectName}
                      </span>
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {sp.hasCurriculumData
                          ? `${sp.chaptersCompleted}/${sp.totalPublishedChapters} chapters completed (${
                              sp.percentage ?? 0
                            }%)`
                          : `${sp.chaptersCompleted} completed · ${sp.chaptersInProgress} in progress`}
                      </span>
                    </div>
                    {sp.percentage !== null && (
                      <div
                        role="progressbar"
                        aria-label={`${sp.subjectName} completion`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={sp.percentage}
                        className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                      >
                        <div
                          className="h-full bg-blue-700 dark:bg-blue-400"
                          style={{ width: `${sp.percentage}%` }}
                        />
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Notes/PDFs viewed: {sp.notesViewed} · PYQs attempted: {sp.pyqsAttempted} · Audio lessons completed: {sp.audioLessonsCompleted}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SurfacePanel>

          {/* Study Plan & Recent Practice Scores */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SurfacePanel highContrast={highContrast} className="space-y-4">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Personal Study Plan ({studyPlans.length})
                </h3>
              </div>

              <form onSubmit={(e) => void handleAddStudyPlan(e)} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={planTitle}
                  onChange={(e) => setPlanTitle(e.target.value)}
                  placeholder="e.g. Revise Electrostatics Ch 1"
                  aria-label="Study goal title"
                  className="flex-1 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="date"
                  value={planDate}
                  onChange={(e) => setPlanDate(e.target.value)}
                  aria-label="Target study date"
                  className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <Button type="submit" variant="primary">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add Goal</span>
                </Button>
              </form>

              {studyPlans.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add study targets for your upcoming chapters or board revision schedule.
                </p>
              ) : (
                <ul className="space-y-2">
                  {studyPlans.map((plan) => (
                    <li
                      key={plan.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => void handleTogglePlan(plan)}
                        className="flex items-center gap-2 text-left cursor-pointer"
                      >
                        {plan.completed ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        )}
                        <span
                          className={
                            plan.completed
                              ? 'line-through text-slate-400'
                              : 'font-medium text-slate-900 dark:text-slate-100'
                          }
                        >
                          {plan.title}
                          {plan.targetDate ? ` (${plan.targetDate})` : ''}
                        </span>
                      </button>
                      <Button
                        variant="secondary"
                        onClick={() => void handleDeletePlan(plan.id)}
                        aria-label={`Delete study goal ${plan.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Recent Learning Activity &amp; Scores
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Full History
                </button>
              </div>

              {metrics && metrics.recentActivity.length > 0 ? (
                <ul className="space-y-2 text-xs">
                  {metrics.recentActivity.slice(0, 5).map((ev) => (
                    <li
                      key={ev.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {ev.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ev.mode === 'audio' ? 'Audio Mode' : 'Normal Mode'} ·{' '}
                          {ACTIVITY_TYPE_LABELS[ev.activityType]} ·{' '}
                          {new Date(ev.timestamp).toLocaleDateString()}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Your recent notes, PDFs, audio lessons, PYQs, and tests appear here automatically.
                </p>
              )}

              {attempts.length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Recent Practice &amp; Mock Exam Scores</span>
                  </p>
                  {attempts.slice(0, 4).map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300"
                    >
                      <span className="truncate">{att.testTitle}</span>
                      <span className="font-mono font-semibold">
                        {att.score}/{att.totalMarks} ({att.percentage}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SurfacePanel>
          </div>
        </div>
      )}

      {/* TAB 2: COMPLETE STUDENT PROFILE & SUBJECT SELECTION */}
      {user && activeTab === 'profile' && (
        <div role="tabpanel" aria-labelledby="edit-profile-heading">
          <SurfacePanel
            highContrast={highContrast}
            className="space-y-5"
            ariaLabelledBy="edit-profile-heading"
          >
          <div className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3
              id="edit-profile-heading"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Edit Student Profile, Class, Subjects &amp; Preferences
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Class 10 students do not select Class 12 streams. When Class 12 is selected, you can choose Science, Arts/Humanities, Commerce, Music, or any administrator-configured stream.
            </p>
          </div>

          <form onSubmit={(e) => void handleSaveFullProfile(e)} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-fullname"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Student Full Name
                </label>
                <input
                  id="profile-edit-fullname"
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Account Email
                </span>
                <p className="min-h-11 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 font-mono text-xs text-slate-700 dark:text-slate-300 break-all">
                  {user.email}
                </p>
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Class Level
                </span>
                <div
                  role="group"
                  aria-label="Profile Class Level"
                  className="grid grid-cols-2 gap-1 p-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
                >
                  {([10, 12] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        setEditClassLevel(lvl);
                        if (lvl === 10) setEditStreamId('');
                      }}
                      aria-pressed={editClassLevel === lvl}
                      className={`min-h-10 px-3 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                        editClassLevel === lvl
                          ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      Class {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-board"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Education Board
                </label>
                <select
                  id="profile-edit-board"
                  value={editBoardId}
                  onChange={(e) => setEditBoardId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Strictly show Class 12 Stream ONLY when Class 12 is selected */}
              {editClassLevel === 12 && (
                <div className="space-y-1">
                  <label
                    htmlFor="profile-edit-stream"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Class 12 Academic Stream
                  </label>
                  <select
                    id="profile-edit-stream"
                    value={editStreamId}
                    onChange={(e) => setEditStreamId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {editStreams.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-language"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Preferred Study Language
                </label>
                <select
                  id="profile-edit-language"
                  value={editPreferredLanguage}
                  onChange={(e) =>
                    setEditPreferredLanguage(e.target.value === 'hi' ? 'hi' : 'en')
                  }
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="en">English</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-mode"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Preferred Learning Mode
                </label>
                <select
                  id="profile-edit-mode"
                  value={editPreferredMode}
                  onChange={(e) =>
                    setEditPreferredMode(e.target.value === 'audio' ? 'audio' : 'normal')
                  }
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="normal">Normal Learning Mode</option>
                  <option value="audio">Audio Learning Mode</option>
                </select>
              </div>
            </div>

            {/* Selected Subjects */}
            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Selected Subjects ({editSelectedSubjectIds.length} chosen)
              </p>
              {editSubjectsCatalog.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No published subjects found yet for this Class and Board selection. Once administrators publish subjects, you can personalize them here.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {editSubjectsCatalog.map((sub) => {
                    const checked = editSelectedSubjectIds.includes(sub.id);
                    return (
                      <label
                        key={sub.id}
                        className={`min-h-11 px-3 py-2 rounded-lg border text-xs flex items-center gap-2 cursor-pointer ${
                          checked
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-400 font-semibold text-slate-900 dark:text-slate-100'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleSubjectSelection(sub.id)}
                          className="w-4 h-4 accent-blue-700"
                        />
                        <span className="truncate">
                          {sub.name} ({sub.code})
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" variant="primary" disabled={saving}>
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Saving Profile...' : 'Save Profile & Academic Preferences'}</span>
              </Button>
            </div>
          </form>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 2B: DAILY REDEEM COINS & REWARDED ADS */}
      {user && activeTab === 'rewards' && (
        <DailyRewardsSection highContrast={highContrast} onAnnounce={onAnnounce} />
      )}

      {/* TAB 3: UNIFIED NORMAL + AUDIO LEARNING HISTORY */}
      {user && activeTab === 'history' && (
        <div role="tabpanel" aria-labelledby="learning-history-heading">
          <SurfacePanel
            highContrast={highContrast}
            className="space-y-4"
            ariaLabelledBy="learning-history-heading"
          >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="learning-history-heading"
                className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Unified Learning History ({filteredHistory.length})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Tracks your study sessions across both Normal Mode and Audio Mode. Resume any item explicitly when ready.
              </p>
            </div>
            {(historyModeFilter !== 'all' ||
              historySubjectFilter !== 'all' ||
              historyChapterFilter !== 'all' ||
              historyDateFrom ||
              historyDateTo) && (
              <Button
                variant="secondary"
                onClick={() => {
                  setHistoryModeFilter('all');
                  setHistorySubjectFilter('all');
                  setHistoryChapterFilter('all');
                  setHistoryDateFrom('');
                  setHistoryDateTo('');
                }}
              >
                Reset Filters
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="hist-mode-filter" className="block text-[11px] font-semibold mb-1">
                Learning Mode
              </label>
              <select
                id="hist-mode-filter"
                value={historyModeFilter}
                onChange={(e) =>
                  setHistoryModeFilter(e.target.value as 'all' | LearningMode)
                }
                className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Modes</option>
                <option value="normal">Normal Mode</option>
                <option value="audio">Audio Mode</option>
              </select>
            </div>

            <div>
              <label htmlFor="hist-subject-filter" className="block text-[11px] font-semibold mb-1">
                Subject
              </label>
              <select
                id="hist-subject-filter"
                value={historySubjectFilter}
                onChange={(e) => setHistorySubjectFilter(e.target.value)}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Subjects</option>
                {Array.from(subjectLookup.entries()).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hist-chapter-filter" className="block text-[11px] font-semibold mb-1">
                Chapter
              </label>
              <select
                id="hist-chapter-filter"
                value={historyChapterFilter}
                onChange={(e) => setHistoryChapterFilter(e.target.value)}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Chapters</option>
                {Array.from(chapterLookup.entries()).map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hist-date-from" className="block text-[11px] font-semibold mb-1">
                From Date
              </label>
              <input
                id="hist-date-from"
                type="date"
                value={historyDateFrom}
                onChange={(e) => setHistoryDateFrom(e.target.value)}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label htmlFor="hist-date-to" className="block text-[11px] font-semibold mb-1">
                To Date
              </label>
              <input
                id="hist-date-to"
                type="date"
                value={historyDateTo}
                onChange={(e) => setHistoryDateTo(e.target.value)}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              readinessLabel="Unified Normal + Audio Log"
              title="No Learning History Matches"
              description="As you read notes, open PDFs, play audio lessons, attempt PYQs, or complete tests, every session appears here across both modes."
            />
          ) : (
            <ul className="space-y-2.5">
              {filteredHistory.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${
                          ev.mode === 'audio'
                            ? 'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                            : 'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                        }`}
                      >
                        {ev.mode}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ACTIVITY_TYPE_LABELS[ev.activityType]}
                      </span>
                      {ev.completed && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Completed
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {ev.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.subjectName || subjectLookup.get(ev.subjectId) || 'General'}
                      {ev.chapterTitle || chapterLookup.get(ev.chapterId)
                        ? ` · ${ev.chapterTitle || chapterLookup.get(ev.chapterId)}`
                        : ''}
                      {typeof ev.pageNumber === 'number' ? ` · Page ${ev.pageNumber}` : ''}
                      {typeof ev.durationSeconds === 'number' && ev.durationSeconds > 0
                        ? ` · ${formatStudyDuration(ev.durationSeconds)}`
                        : ''}
                      {' · '}
                      {new Date(ev.timestamp).toLocaleString()}
                    </p>
                  </div>

                  {onResumeActivity && (
                    <Button variant="secondary" onClick={() => onResumeActivity(ev)}>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{ev.completed ? 'Review' : 'Resume'}</span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          </SurfacePanel>
        </div>
      )}

      {/* TAB 4: SMART BOOKMARKS & SAVED CONTENT */}
      {user && activeTab === 'bookmarks' && (
        <div role="tabpanel" aria-labelledby="smart-bookmarks-heading">
          <SurfacePanel
            highContrast={highContrast}
            className="space-y-4"
            ariaLabelledBy="smart-bookmarks-heading"
          >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="smart-bookmarks-heading"
                className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Smart Bookmarks &amp; Saved Content ({filteredBookmarks.length})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Save notes, PDFs, exact PDF pages, chapters, PYQs, audio lessons, and AI explanations across Normal and Audio modes.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="bm-search-input" className="sr-only">
                Search saved bookmarks
              </label>
              <input
                id="bm-search-input"
                type="search"
                value={bookmarkSearch}
                onChange={(e) => setBookmarkSearch(e.target.value)}
                placeholder="Search title, subject, snippet..."
                className="w-full min-h-11 pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label htmlFor="bm-type-filter" className="sr-only">
                Filter bookmarks by content type
              </label>
              <select
                id="bm-type-filter"
                value={bookmarkTypeFilter}
                onChange={(e) =>
                  setBookmarkTypeFilter(e.target.value as 'all' | BookmarkResourceType)
                }
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Content Types</option>
                {ALLOWED_BOOKMARK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {BOOKMARK_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bm-subject-filter" className="sr-only">
                Filter bookmarks by subject
              </label>
              <select
                id="bm-subject-filter"
                value={bookmarkSubjectFilter}
                onChange={(e) => setBookmarkSubjectFilter(e.target.value)}
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Subjects</option>
                {Array.from(subjectLookup.entries()).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {initialChapters.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
              <select
                aria-label="Quick bookmark a published chapter"
                value={quickBookmarkChapterId}
                onChange={(e) => setQuickBookmarkChapterId(e.target.value)}
                className="flex-1 min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Quick-save a chapter to bookmarks...</option>
                {initialChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {subjectLookup.get(ch.subjectId) ?? 'Subject'} · Ch {ch.chapterNumber}:{' '}
                    {ch.title}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                disabled={!quickBookmarkChapterId}
                onClick={() => void handleQuickBookmarkChapter()}
              >
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Chapter</span>
              </Button>
            </div>
          )}

          {filteredBookmarks.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="w-5 h-5" />}
              readinessLabel="Cloud Bookmarks"
              title="No Saved Bookmarks Found"
              description="Bookmark study notes, PDFs, specific PDF pages, chapters, PYQs, audio lessons, or AI Teacher explanations to jump straight back to them anytime."
            />
          ) : (
            <ul className="space-y-2.5">
              {filteredBookmarks.map((bm) => (
                <li
                  key={bm.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 text-[10px] font-mono uppercase">
                        {BOOKMARK_TYPE_LABELS[bm.resourceType] ?? bm.resourceType}
                      </span>
                      {typeof bm.pageNumber === 'number' && (
                        <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                          Page {bm.pageNumber}
                        </span>
                      )}
                      {(bm.subjectName || subjectLookup.get(bm.subjectId)) && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {bm.subjectName || subjectLookup.get(bm.subjectId)}
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {bm.title}
                    </p>
                    {bm.snippet && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {bm.snippet}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenBookmarkTarget && (
                      <Button variant="secondary" onClick={() => onOpenBookmarkTarget(bm)}>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Open</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      onClick={() => void handleRemoveBookmark(bm.id)}
                      aria-label={`Remove bookmark ${bm.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          </SurfacePanel>
        </div>
      )}

      {/* TAB 5: POSITIVE ACHIEVEMENTS & MILESTONES */}
      {user && activeTab === 'achievements' && (
        <div role="tabpanel" aria-labelledby="achievements-heading">
          <SurfacePanel
            highContrast={highContrast}
            className="space-y-4"
            ariaLabelledBy="achievements-heading"
          >
          <div className="space-y-1">
            <h3
              id="achievements-heading"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Learning Milestones ({earnedAchievementsCount} / {achievements.length} Earned)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Stress-free recognition earned strictly from your real completed chapters, PYQs, audio lessons, and tests. No public leaderboards, comparisons, or penalties.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {achievements.map((ach) => {
              const pct =
                ach.targetValue > 0
                  ? Math.min(100, Math.round((ach.currentValue / ach.targetValue) * 100))
                  : 0;
              return (
                <div
                  key={ach.id}
                  className={`rounded-xl border p-4 space-y-2.5 ${
                    ach.earned
                      ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        {ach.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {ach.description}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase shrink-0 ${
                        ach.earned
                          ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-500 dark:text-slate-950'
                          : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {ach.earned ? 'Earned' : 'In Progress'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                      <span>{ach.criteriaLabel}</span>
                      <span className="font-mono">
                        {ach.currentValue} / {ach.targetValue}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={ach.title}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                    >
                      <div
                        className={`h-full ${
                          ach.earned
                            ? 'bg-emerald-600 dark:bg-emerald-400'
                            : 'bg-blue-600 dark:bg-blue-400'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {ach.earned && ach.earnedAt && (
                    <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300">
                      Unlocked on {new Date(ach.earnedAt).toLocaleDateString()}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 6: PRIVACY & DATA CONTROLS */}
      {user && activeTab === 'privacy' && (
        <div className="space-y-6" role="tabpanel" aria-label="Privacy and Data Controls">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Privacy &amp; Visibility Settings
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Your personal learning profile is always private from other students. Choose whether authorized educators/admins can include your aggregate learning activity in classroom summaries.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label htmlFor="priv-profile-vis" className="block text-xs font-semibold">
                  Profile Visibility
                </label>
                <select
                  id="priv-profile-vis"
                  value={privacySettings.profileVisibility}
                  onChange={(e) =>
                    setPrivacySettings((p) => ({
                      ...p,
                      profileVisibility: e.target.value as StudentPrivacyVisibility,
                    }))
                  }
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="private">Private (Only Me)</option>
                  <option value="admins_only">Authorized Admins &amp; Teachers Only</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="priv-activity-vis" className="block text-xs font-semibold">
                  Learning Activity Visibility
                </label>
                <select
                  id="priv-activity-vis"
                  value={privacySettings.learningActivityVisibility}
                  onChange={(e) =>
                    setPrivacySettings((p) => ({
                      ...p,
                      learningActivityVisibility: e.target.value as StudentPrivacyVisibility,
                    }))
                  }
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="admins_only">Include in Aggregate Reports</option>
                  <option value="private">Private (Exclude Activity Events)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="priv-achievement-vis" className="block text-xs font-semibold">
                  Achievement Visibility
                </label>
                <select
                  id="priv-achievement-vis"
                  value={privacySettings.achievementVisibility}
                  onChange={(e) =>
                    setPrivacySettings((p) => ({
                      ...p,
                      achievementVisibility: e.target.value as StudentPrivacyVisibility,
                    }))
                  }
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="private">Private (Only Me)</option>
                  <option value="admins_only">Authorized Admins &amp; Teachers Only</option>
                </select>
              </div>
            </div>

            <Button variant="primary" onClick={() => void handleSavePrivacy()} disabled={saving}>
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Privacy Preferences'}</span>
            </Button>
          </SurfacePanel>

          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Account Data Export &amp; Retention Notice
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Download a private JSON copy containing your student profile, bookmarks, study plans, unified learning history, achievements, and test attempts. Only your verified student account can access this export.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                onClick={() => void handleExportStudentData()}
                disabled={exporting}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{exporting ? 'Preparing Export...' : 'Download My Learning Data (JSON)'}</span>
              </Button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Your learning records are never automatically deleted or reset. Permanent deletion of the underlying authentication identity is managed explicitly through Firebase Authentication re-authentication or administrative support.
            </p>
          </SurfacePanel>
        </div>
      )}

      {user && <ProfileFooterAdSlot isAuthenticated={Boolean(user)} />}
    </div>
  );
}
