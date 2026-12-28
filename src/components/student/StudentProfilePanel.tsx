import {
  AlertCircle,
  Award,
  Bell,
  Bookmark,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Coins,
  Download,
  Edit3,
  ExternalLink,
  Flame,
  GraduationCap,
  History,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Moon,
  Phone,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { updateProfile } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { auth } from '../../firebase.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  createStudentBookmark,
  createStudentStudyPlan,
  deactivateStudentAccount,
  deleteStudentAccountData,
  deleteStudentBookmark,
  deleteStudentStudyPlan,
  exportStudentData,
  fetchBoards,
  fetchCurriculumContent,
  fetchPublicAppSettings,
  fetchStreams,
  fetchStudentDashboard,
  fetchStudentStudyPlans,
  fetchStudentTestAttempts,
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
import type { StudentNotificationPreferences } from '../../shared/types/notifications.ts';
import { createDefaultNotificationPreferences } from '../../shared/domain/notifications.ts';
import { DEFAULT_STUDENT_PRIVACY_SETTINGS } from '../../shared/types/student.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import { DailyRewardsSection } from './DailyRewardsSection.tsx';
import { AdminPanel } from '../views/AdminPanel.tsx';

type AuthFormMode = 'login' | 'register' | 'reset';

export type ProfileWorkspaceTab =
  | 'dashboard'
  | 'profile'
  | 'academics'
  | 'history'
  | 'bookmarks'
  | 'achievements'
  | 'rewards'
  | 'settings'
  | 'privacy'
  | 'admin';

const BOOKMARK_TYPE_LABELS: Record<BookmarkResourceType, string> = {
  note: 'Study Note',
  pdf: 'PDF Document',
  pdf_page: 'PDF Page',
  chapter: 'Chapter',
  topic: 'Topic',
  pyq: 'PYQ',
  paper: 'Question Paper',
  audio: 'Audio Lesson',
  video: 'Video Lesson',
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

function formatStudyDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '0 min';
  if (seconds <= 0) return '0 min';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  if (mins > 0) return `${mins} min`;
  return `${seconds}s`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Resizes and center-crops an uploaded image to a square JPEG data URL (~15-25KB)
 */
async function processAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = Math.min(img.width, img.height);
        const targetSize = 256;
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas rendering failed'));
          return;
        }
        const startX = (img.width - size) / 2;
        const startY = (img.height - size) / 2;
        ctx.drawImage(img, startX, startY, size, size, 0, 0, targetSize, targetSize);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 120_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        }
        if (dataUrl.length > 120_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.52);
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Failed to load image file'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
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
    adminProfile,
    adminChecked,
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

  // Active workspace tab
  const [activeTab, setActiveTab] = useState<ProfileWorkspaceTab>(initialTab ?? 'dashboard');
  const [adminTabInitialized, setAdminTabInitialized] = useState(initialTab === 'admin');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (activeTab === 'admin') {
      setAdminTabInitialized(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'admin' && adminChecked && !adminProfile) {
      setActiveTab('dashboard');
    }
  }, [activeTab, adminChecked, adminProfile]);

  // Auth form states (when unauthenticated)
  const [authTab, setAuthTab] = useState<AuthFormMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [selfRegAllowed, setSelfRegAllowed] = useState(true);

  // Live student dashboard state
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [metrics, setMetrics] = useState<StudentDashboardMetrics | null>(null);
  const [achievements, setAchievements] = useState<StudentAchievement[]>([]);
  const [history, setHistory] = useState<LearningActivityEvent[]>([]);
  const [bookmarks, setBookmarks] = useState<RichStudentBookmark[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);

  // Profile Editor state
  const [boards, setBoards] = useState<EducationBoard[]>(initialBoards);
  const [editFullName, setEditFullName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAcademicSession, setEditAcademicSession] = useState('2025-2026');
  const [editMedium, setEditMedium] = useState<'hindi' | 'english'>('hindi');
  const [editTargetExam, setEditTargetExam] = useState('');
  const [editClassLevel, setEditClassLevel] = useState<ClassLevel>(selectedClass);
  const [editBoardId, setEditBoardId] = useState<string>(selectedBoardId);
  const [editStreamId, setEditStreamId] = useState<string>(
    sanitizeStreamForClass(selectedClass, selectedStreamId)
  );
  const [editStreams, setEditStreams] = useState<AcademicStream[]>(initialStreams);
  const [editSubjectsCatalog, setEditSubjectsCatalog] = useState<Subject[]>(initialSubjects);
  const [editSelectedSubjectIds, setEditSelectedSubjectIds] = useState<string[]>([]);
  const [editPreferredLanguage, setEditPreferredLanguage] =
    useState<PreferredStudyLanguage>('hi');
  const [editPreferredMode, setEditPreferredMode] = useState<LearningMode>(currentMode);

  // Settings & Preferences
  const [privacySettings, setPrivacySettings] = useState<StudentPrivacySettings>(
    DEFAULT_STUDENT_PRIVACY_SETTINGS
  );
  const [notifPrefs, setNotifPrefs] = useState<StudentNotificationPreferences>(
    createDefaultNotificationPreferences()
  );

  // Photo management & Camera capture modal states
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const [photoActionBusy, setPhotoActionBusy] = useState(false);

  // History filters
  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | LearningMode>('all');
  const [historySubjectFilter, setHistorySubjectFilter] = useState<string>('all');
  const [historyChapterFilter, setHistoryChapterFilter] = useState<string>('all');
  const [historyDateFrom, setHistoryDateFrom] = useState<string>('');
  const [historyDateTo, setHistoryDateTo] = useState<string>('');

  // Bookmark filters
  const [bookmarkSearch, setBookmarkSearch] = useState<string>('');
  const [bookmarkTypeFilter, setBookmarkTypeFilter] = useState<'all' | BookmarkResourceType>('all');
  const [bookmarkSubjectFilter, setBookmarkSubjectFilter] = useState<string>('all');
  const [quickBookmarkChapterId, setQuickBookmarkChapterId] = useState<string>('');

  // Study plan inputs
  const [planTitle, setPlanTitle] = useState('');
  const [planDate, setPlanDate] = useState('');

  // Modals & Confirmation dialogs
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);

  // Action status / feedback
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Load app settings
  useEffect(() => {
    fetchPublicAppSettings()
      .then((res) => setSelfRegAllowed(res.settings.allowStudentSelfRegistration))
      .catch(() => {});
  }, []);

  // Sync boards
  useEffect(() => {
    if (initialBoards.length > 0) {
      setBoards(initialBoards);
    } else {
      fetchBoards()
        .then((res) => setBoards(res.boards))
        .catch(() => {});
    }
  }, [initialBoards]);

  // Populate editor form from current student profile
  const hydrateEditorFromProfile = useCallback(
    (prof: NonNullable<typeof studentProfile>) => {
      setEditFullName(prof.fullName || '');
      setEditUsername(prof.username || '');
      setEditDob(prof.dateOfBirth || '');
      setEditPhone(prof.phoneNumber || '');
      setEditAcademicSession(prof.academicSession || '2025-2026');
      setEditMedium(prof.mediumOfEducation === 'english' ? 'english' : 'hindi');
      setEditTargetExam(prof.targetExam || '');
      const lvl: ClassLevel = Number(prof.classLevel) === 10 ? 10 : 12;
      setEditClassLevel(lvl);
      setEditBoardId(prof.boardId || selectedBoardId);
      setEditStreamId(sanitizeStreamForClass(lvl, prof.streamId || ''));
      setEditSelectedSubjectIds(prof.selectedSubjectIds ?? []);
      setEditPreferredLanguage(prof.preferredLanguage ?? 'hi');
      setEditPreferredMode(prof.preferredMode ?? currentMode);
      setPrivacySettings(prof.privacySettings ?? DEFAULT_STUDENT_PRIVACY_SETTINGS);
      if (prof.notificationPreferences) {
        setNotifPrefs(prof.notificationPreferences);
      }
    },
    [currentMode, selectedBoardId]
  );

  useEffect(() => {
    if (studentProfile) {
      hydrateEditorFromProfile(studentProfile);
    }
  }, [studentProfile, hydrateEditorFromProfile]);

  // Refresh all authenticated dashboard data
  const refreshAllStudentData = useCallback(async () => {
    if (!user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    setLoadingDashboard(true);
    try {
      const [dash, plansRes] = await Promise.all([
        fetchStudentDashboard(token),
        fetchStudentStudyPlans(token).catch(() => ({ plans: [] as StudyPlanItem[] })),
      ]);
      const resolvedAttempts = Array.isArray(dash.attempts)
        ? dash.attempts
        : await fetchStudentTestAttempts(token)
            .then((r) => r.attempts)
            .catch(() => [] as TestAttempt[]);
      setStudentProfile(dash.profile);
      hydrateEditorFromProfile(dash.profile);
      setMetrics(dash.metrics);
      setAchievements(dash.achievements);
      setHistory(dash.history);
      setBookmarks(dash.bookmarks);
      setStudyPlans(plansRes.plans);
      setAttempts(resolvedAttempts);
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

  // Fetch streams & curriculum subjects when board or class changes in editor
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

  // Subject and chapter lookup helpers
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

  // Filters for learning history and bookmarks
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

  // Real statistics calculations
  const totalTestsAttempted = useMemo(() => {
    return Math.max(metrics?.testsCompleted ?? 0, attempts.length);
  }, [metrics?.testsCompleted, attempts.length]);

  const averageTestScore = useMemo(() => {
    if (attempts.length === 0) return null;
    const totalPercentage = attempts.reduce((acc, a) => acc + (a.percentage || 0), 0);
    return Math.round(totalPercentage / attempts.length);
  }, [attempts]);

  const totalChaptersPublished = useMemo(() => {
    return metrics?.subjectProgress?.reduce((acc, s) => acc + s.totalPublishedChapters, 0) || 0;
  }, [metrics?.subjectProgress]);

  const overallProgressPercentage = useMemo(() => {
    if (!metrics) return 0;
    const completed = metrics.chaptersCompleted || 0;
    const denominator = totalChaptersPublished > 0 ? Math.max(totalChaptersPublished, completed) : completed;
    return denominator > 0 ? Math.min(100, Math.round((completed / denominator) * 100)) : 0;
  }, [metrics, totalChaptersPublished]);

  // User identity metadata (respect explicit null removal when studentProfile is loaded)
  const activePhotoUrl = studentProfile
    ? (studentProfile.photoUrl ?? null)
    : (user?.photoURL ?? null);
  const displayName = studentProfile?.fullName || user?.displayName || 'विद्यार्थी';
  const usernameDisplay = studentProfile?.username ? `@${studentProfile.username}` : user?.email ? `@${user.email.split('@')[0]}` : null;
  const uniqueStudentId = `VS-${(user?.uid ?? 'STUDENT').slice(0, 8).toUpperCase()}`;
  const activeClassLevel: ClassLevel = studentProfile?.classLevel ?? selectedClass;
  const activeBoard = boards.find((b) => b.id === (studentProfile?.boardId ?? selectedBoardId));
  const activeBoardName = activeBoard?.code || activeBoard?.name || 'CBSE';
  const activeStreamName =
    activeClassLevel === 12 && studentProfile?.streamId
      ? editStreams.find((s) => s.id === studentProfile.streamId)?.name ?? 'Science'
      : null;

  // -------------------------------------------------------------------------
  // PHOTO UPLOAD & CAMERA WORKFLOW
  // -------------------------------------------------------------------------

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setPhotoActionBusy(true);
      const dataUrl = await processAvatarImage(file);
      setPreviewPhotoUrl(dataUrl);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read image file.');
    } finally {
      setPhotoActionBusy(false);
      if (e.target) e.target.value = '';
    }
  };

  const startWebcamCapture = async () => {
    setErrorMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 400 }, height: { ideal: 400 } },
      });
      setCameraStream(stream);
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: unknown) {
      // If direct webcam fails or blocked, trigger native camera file input
      if (cameraInputRef.current) {
        cameraInputRef.current.click();
      } else {
        setErrorMessage('Camera access was not permitted. You can choose a photo using Upload Photo.');
      }
    }
  };

  const stopWebcamCapture = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
    }
    setCameraActive(false);
  };

  const captureWebcamSnapshot = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const size = Math.min(video.videoWidth, video.videoHeight) || 256;
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const startX = (video.videoWidth - size) / 2;
    const startY = (video.videoHeight - size) / 2;
    ctx.drawImage(video, startX, startY, size, size, 0, 0, 256, 256);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopWebcamCapture();
    setPreviewPhotoUrl(dataUrl);
  };

  const handleSavePreviewPhoto = async () => {
    if (!previewPhotoUrl) return;
    const token = await getFreshToken();
    if (!token) return;
    setPhotoActionBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await updateStudentProfile(token, { photoUrl: previewPhotoUrl });
      setStudentProfile(res.profile);
      if (auth.currentUser && /^https?:\/\//i.test(previewPhotoUrl)) {
        await updateProfile(auth.currentUser, { photoURL: previewPhotoUrl }).catch(() => {});
      }
      setPreviewPhotoUrl(null);
      setStatusMessage('प्रोफ़ाइल फ़ोटो सफलतापूर्वक अपडेट हो गई!');
      onAnnounce('Profile picture updated successfully.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile picture.');
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setPhotoActionBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await updateStudentProfile(token, { photoUrl: null });
      setStudentProfile(res.profile);
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { photoURL: '' }).catch(() => {});
      }
      setStatusMessage('प्रोफ़ाइल फ़ोटो हटा दी गई है।');
      onAnnounce('Profile photo removed.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove profile picture.');
    } finally {
      setPhotoActionBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // PROFILE & ACADEMIC SAVING
  // -------------------------------------------------------------------------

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
        fullName: editFullName.trim() || studentProfile?.fullName || 'विद्यार्थी',
        username: editUsername.trim(),
        dateOfBirth: editDob,
        phoneNumber: editPhone.trim(),
        academicSession: editAcademicSession.trim(),
        mediumOfEducation: editMedium,
        targetExam: editTargetExam.trim(),
        classLevel: editClassLevel,
        boardId: editBoardId,
        streamId: sanitizedStream,
        preferredMode: editPreferredMode,
        preferredLanguage: editPreferredLanguage,
        selectedSubjectIds: editSelectedSubjectIds,
        notificationPreferences: notifPrefs,
      });

      setStudentProfile(res.profile);
      if (auth.currentUser && editFullName.trim()) {
        await updateProfile(auth.currentUser, { displayName: editFullName.trim() }).catch(() => {});
      }

      onSyncClass(res.profile.classLevel);
      onSyncBoard(res.profile.boardId);
      if (res.profile.streamId) {
        onSyncStream(res.profile.streamId);
      }
      onSyncLanguage?.(res.profile.preferredLanguage);

      setStatusMessage('छात्र प्रोफ़ाइल और शैक्षणिक जानकारी सफलतापूर्वक सहेजी गई!');
      onAnnounce('Student profile and academic information saved successfully.', 'navigation');
      setActiveTab('dashboard');
      await refreshAllStudentData();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToWorkspace = () => {
    if (!studentProfile) return;
    onSyncClass(studentProfile.classLevel);
    onSyncBoard(studentProfile.boardId);
    if (studentProfile.streamId) onSyncStream(studentProfile.streamId);
    onSyncLanguage?.(studentProfile.preferredLanguage);
    setStatusMessage('कक्षा, बोर्ड और विषय आपके मुख्य लर्निंग वर्कस्पेस से सिंक हो गए हैं!');
    onAnnounce('Academic details synchronized with main workspace.', 'navigation');
  };

  const handleSaveNotificationPrefs = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await updateStudentProfile(token, {
        notificationPreferences: notifPrefs,
      });
      setStudentProfile(res.profile);
      setStatusMessage('अधिसूचना प्राथमिकताएं सफलतापूर्वक सहेजी गईं!');
      onAnnounce('Notification preferences saved.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save notification preferences.');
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
      const res = await updateStudentProfile(token, { privacySettings });
      setStudentProfile(res.profile);
      setStatusMessage('गोपनीयता सेटिंग्स सफलतापूर्वक अपडेट की गईं!');
      onAnnounce('Privacy settings saved.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      await resendVerificationEmail();
      setStatusMessage('सत्यापन ईमेल भेज दिया गया है। कृपया अपना इनबॉक्स जांचें।');
      onAnnounce('Verification email resent.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to send verification email.');
    }
  };

  const handlePasswordReset = async () => {
    if (!user?.email) return;
    try {
      await sendPasswordReset(user.email);
      setStatusMessage(`पासवर्ड रीसेट लिंक आपके ईमेल (${user.email}) पर भेज दिया गया है।`);
      onAnnounce('Password reset email sent.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to send password reset email.');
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
      setStatusMessage('आपका संपूर्ण शैक्षणिक डेटा डाउनलोड हो गया है।');
      onAnnounce('Learning data exported successfully.', 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to export data.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeactivateAccount = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    try {
      await deactivateStudentAccount(token);
      setDeactivateModalOpen(false);
      setStatusMessage('खाता अस्थायी रूप से निष्क्रिय कर दिया गया है।');
      await logout();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to deactivate account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmationText !== 'DELETE') {
      setErrorMessage('कृपया पुष्टि के लिए "DELETE" टाइप करें।');
      return;
    }
    const token = await getFreshToken();
    if (!token) return;
    setSaving(true);
    try {
      await deleteStudentAccountData(token);
      setDeleteAccountModalOpen(false);
      if (auth.currentUser) {
        await auth.currentUser.delete().catch(() => {});
      }
      await logout();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBookmark = async (id: string, title: string) => {
    const token = await getFreshToken();
    if (!token) return;
    try {
      await deleteStudentBookmark(token, id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
      setStatusMessage(`"${title}" बुकमार्क से हटा दिया गया।`);
      onAnnounce(`Removed bookmark ${title}.`, 'navigation');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove bookmark.');
    }
  };

  // Workspace tab descriptors
  const workspaceTabs: Array<{
    id: ProfileWorkspaceTab;
    label: string;
    icon: typeof User;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'डैशबोर्ड और प्रगति', icon: ClipboardCheck },
    { id: 'profile', label: 'प्रोफ़ाइल संपादन', icon: Edit3 },
    { id: 'academics', label: 'शैक्षणिक प्रोफ़ाइल', icon: GraduationCap },
    { id: 'bookmarks', label: 'सहेजी गई सामग्री', icon: Bookmark, badge: bookmarks.length },
    { id: 'history', label: 'सीखने का इतिहास', icon: History, badge: history.length },
    { id: 'achievements', label: 'उपलब्धियां', icon: Award, badge: earnedAchievementsCount },
    { id: 'rewards', label: 'कॉइन्स व रिवॉर्ड्स', icon: Coins },
    { id: 'settings', label: 'प्राथमिकताएं व सेटिंग्स', icon: Bell },
    { id: 'privacy', label: 'खाता और सुरक्षा', icon: Shield },
    ...(adminProfile
      ? [{ id: 'admin' as const, label: 'Admin Panel', icon: ShieldCheck }]
      : []),
  ];

  return (
    <div className="space-y-6 pb-12">
      {/* Hidden file inputs for Camera & Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileSelect}
        aria-hidden="true"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={handleFileSelect}
        aria-hidden="true"
      />

      {/* =====================================================================
          1. HEADER SECTION (With Avatar, Name, Student ID, Verification & Quick Actions)
          ===================================================================== */}
      <SurfacePanel
        highContrast={highContrast}
        className="space-y-4 p-4 sm:p-6 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800 bg-gradient-to-b from-blue-50/70 via-white to-white dark:from-slate-900 dark:via-slate-900 dark:to-slate-950"
      >
        <div className="flex flex-col items-center text-center md:flex-row md:items-center md:text-left md:justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          {/* Avatar + Student Identity */}
          <div className="flex flex-col items-center md:flex-row md:items-center gap-3 md:gap-4 min-w-0 w-full md:w-auto">
            <div className="relative group shrink-0">
              {activePhotoUrl ? (
                <img
                  src={activePhotoUrl}
                  alt={`${displayName} profile`}
                  className="w-20 h-20 sm:w-22 sm:h-22 rounded-full object-cover ring-4 ring-white dark:ring-slate-900 border border-indigo-400/50 dark:border-indigo-400/40 shadow-md"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div
                  className="w-20 h-20 sm:w-22 sm:h-22 rounded-full bg-gradient-to-tr from-blue-600 via-indigo-600 to-purple-700 text-white font-display font-extrabold text-2xl flex items-center justify-center shadow-md ring-4 ring-white dark:ring-slate-900"
                  aria-hidden="true"
                >
                  {user ? getInitials(displayName) : <User className="w-9 h-9" />}
                </div>
              )}

              {/* Camera / Remove Photo badges cleanly placed on opposite corners */}
              {user && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (fileInputRef.current) fileInputRef.current.click();
                    }}
                    title="फोटो अपलोड करें"
                    aria-label="Upload profile picture"
                    className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-md border-2 border-white dark:border-slate-900 cursor-pointer transition-transform active:scale-95"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {activePhotoUrl && (
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      title="फोटो हटाएं"
                      aria-label="Remove profile picture"
                      className="absolute -bottom-0.5 -left-0.5 w-8 h-8 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-md border-2 border-white dark:border-slate-900 cursor-pointer transition-transform active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="space-y-1.5 min-w-0 w-full md:w-auto">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 leading-snug max-w-full break-words">
                  {user ? displayName : 'विद्यार्थी प्रोफ़ाइल'}
                </h1>
              </div>

              {user ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {usernameDisplay && (
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                        {usernameDisplay}
                      </span>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      ID: {uniqueStudentId}
                    </span>
                    {user.emailVerified ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>सत्यापित खाता</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                        title="सत्यापन ईमेल पुनः भेजें"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>असत्यापित · ईमेल भेजें</span>
                      </button>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    कक्षा {activeClassLevel} ({activeBoardName})
                    {activeStreamName ? ` · ${activeStreamName}` : ''}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  सामान्य और ऑडियो लर्निंग मोड के लिए साझा छात्र प्रोफ़ाइल।
                </p>
              )}
            </div>
          </div>

          {/* Balanced Action Buttons (3-col strip on mobile, inline on desktop) */}
          {user && (
            <div className="grid grid-cols-3 gap-2 w-full md:w-auto md:flex md:items-center md:shrink-0 pt-1 md:pt-0">
              <Button
                variant={activeTab === 'profile' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setActiveTab('profile')}
                className="min-h-11 px-2.5 sm:px-3.5 text-xs justify-center whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">संपादित</span>
                <span className="hidden sm:inline">प्रोफ़ाइल संपादित करें</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSyncToWorkspace}
                title="वर्तमान कक्षा और बोर्ड को लर्निंग वर्कस्पेस से सिंक करें"
                className="min-h-11 px-2.5 sm:px-3.5 text-xs justify-center whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">सिंक</span>
                <span className="hidden sm:inline">वर्कस्पेस सिंक</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSignOutModalOpen(true)}
                disabled={authBusy}
                className="min-h-11 px-2.5 sm:px-3.5 text-xs justify-center whitespace-nowrap text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>लॉग आउट</span>
              </Button>
            </div>
          )}
        </div>

        {/* Global Feedback & Error alerts */}
        {(studentError || errorMessage) && (
          <div
            role="alert"
            className="rounded-2xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-2"
          >
            <span>{errorMessage ?? studentError}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-red-600 hover:text-red-900"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2"
          >
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-emerald-600 hover:text-emerald-900"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* =====================================================================
            UNAUTHENTICATED VIEW (Login / Register / Forgot Password)
            ===================================================================== */}
        {!user && (
          <div className="space-y-5 pt-2">
            <div
              role="tablist"
              aria-label="Student authentication options"
              className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => setAuthTab('login')}
                className={`min-h-11 px-2 sm:px-4 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors ${
                  authTab === 'login'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800'
                }`}
              >
                <LogIn className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
                <span>लॉग इन</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => setAuthTab('register')}
                className={`min-h-11 px-2 sm:px-4 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors ${
                  authTab === 'register'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
                <span>नया खाता</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'reset'}
                onClick={() => setAuthTab('reset')}
                className={`min-h-11 px-2 sm:px-4 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors ${
                  authTab === 'reset'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
                <span className="sm:hidden">रीसेट</span>
                <span className="hidden sm:inline">पासवर्ड भूल गए?</span>
              </button>
            </div>

            <form onSubmit={async (e) => {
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
                  setStatusMessage('खाता बन गया! सत्यापन के लिए अपना ईमेल इनबॉक्स देखें।');
                } else {
                  await sendPasswordReset(email);
                  setStatusMessage('पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है।');
                }
              } catch (err: unknown) {
                setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
              }
            }} className="max-w-md space-y-4">
              {authTab === 'register' && (
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    पूरा नाम (Full Name) *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder="उदा. कुलदीप शर्मा"
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ईमेल पता (Email) *
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>

              {authTab !== 'reset' && (
                <div>
                  <label htmlFor="auth-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    पासवर्ड (Password) *
                  </label>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                  />
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                <Button type="submit" variant="primary" disabled={authBusy}>
                  {authTab === 'login'
                    ? 'लॉग इन करें'
                    : authTab === 'register'
                    ? 'खाता बनाएं'
                    : 'रीसेट लिंक भेजें'}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await signInWithGoogle('student');
                      onAnnounce('Signed in with Google.', 'navigation');
                    } catch (err: unknown) {
                      setErrorMessage(err instanceof Error ? err.message : 'Google sign-in failed.');
                    }
                  }}
                  disabled={authBusy}
                >
                  <span>Google से साइन इन करें</span>
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            TAB NAVIGATION BAR (When Authenticated)
            ===================================================================== */}
        {user && (
          <div className="relative -mx-1 px-1">
            <div
              role="tablist"
              aria-label="Profile navigation sections"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5 no-scrollbar scroll-smooth snap-x"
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
                      setErrorMessage(null);
                      setStatusMessage(null);
                    }}
                    className={`min-h-11 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 transition-colors shrink-0 snap-start ${
                      selected
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800/60 hover:bg-slate-200/80 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t.label}</span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded-full leading-none ${
                          selected
                            ? 'bg-white/95 text-blue-700 dark:bg-slate-950 dark:text-blue-300'
                            : 'bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none md:hidden absolute right-1 top-0 bottom-1 w-6 bg-gradient-to-l from-white dark:from-slate-950 to-transparent"
            />
          </div>
        )}
      </SurfacePanel>

      {/* =====================================================================
          TAB 1: DASHBOARD & LEARNING STATISTICS
          ===================================================================== */}
      {user && activeTab === 'dashboard' && (
        <div className="space-y-4">
          {/* Unified Compact Progress Summary Card */}
          <SurfacePanel highContrast={highContrast} className="p-4 sm:p-5 rounded-3xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                    <span>कुल प्रगति</span>
                  </span>
                  <span className="font-display text-lg sm:text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                    {overallProgressPercentage}%
                  </span>
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-blue-600 to-indigo-600 h-full rounded-full transition-all"
                    style={{ width: `${overallProgressPercentage}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 3-Column Core Metrics Strip (compact, zero box clutter) */}
            <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 pt-1 text-center">
              <div className="px-1.5 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <Award className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">टेस्ट स्कोर</span>
                </div>
                <p className="font-display text-base sm:text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                  {averageTestScore !== null ? `${averageTestScore}%` : '—'}
                </p>
              </div>
              <div className="px-1.5 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">समय</span>
                </div>
                <p className="font-display text-base sm:text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                  {formatStudyDuration(metrics?.totalStudyTimeSeconds)}
                </p>
              </div>
              <div className="px-1.5 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">स्ट्रीक</span>
                </div>
                <p className="font-display text-base sm:text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                  {metrics?.learningStreakDays ? `${metrics.learningStreakDays} दिन` : '0 दिन'}
                </p>
              </div>
            </div>

            {/* 4-Column Activity Micro-Strip */}
            <div className="grid grid-cols-4 divide-x divide-slate-200/80 dark:divide-slate-800 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 py-2.5 text-center">
              <div className="px-1">
                <p className="font-display text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics?.chaptersCompleted ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">अध्याय</p>
              </div>
              <div className="px-1">
                <p className="font-display text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {totalTestsAttempted}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">टेस्ट</p>
              </div>
              <div className="px-1">
                <p className="font-display text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics?.pyqsAttempted ?? 0}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">PYQs</p>
              </div>
              <div className="px-1">
                <p className="font-display text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {bookmarks.length}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">बुकमार्क</p>
              </div>
            </div>
          </SurfacePanel>

          {/* Subject-Wise Progress Breakdown */}
          <SurfacePanel highContrast={highContrast} className="space-y-4 p-5 rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>विषयवार अध्ययन प्रगति (Subject-Wise Progress)</span>
              </h2>
              <span className="text-xs text-slate-500">
                {metrics?.subjectProgress?.length ?? 0} विषय
              </span>
            </div>

            {(!metrics?.subjectProgress || metrics.subjectProgress.length === 0) ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                अभी कोई विषय प्रकाशित नहीं है या आपने पढ़ाई शुरू नहीं की है।
              </p>
            ) : (
              <div className="space-y-3">
                {metrics.subjectProgress.map((sp) => {
                  const percent = sp.percentage ?? 0;
                  return (
                    <div
                      key={sp.subjectId}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {sp.subjectName}
                        </span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {percent}% ({sp.chaptersCompleted}/{sp.totalPublishedChapters} अध्याय)
                        </span>
                      </div>
                      <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-blue-600 h-full rounded-full"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                        <span>{sp.notesViewed} नोट्स देखे गए</span>
                        <span>{sp.pyqsAttempted} PYQs हल किए</span>
                        <span>{sp.audioLessonsCompleted} ऑडियो सुने</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfacePanel>
        </div>
      )}

      {/* =====================================================================
          TAB 2: COMPLETE EDIT PROFILE SCREEN
          ===================================================================== */}
      {user && activeTab === 'profile' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6 p-5 sm:p-6 rounded-3xl">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-blue-600" />
              <span>छात्र प्रोफ़ाइल संपादन (Edit Student Profile)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              अपनी व्यक्तिगत जानकारी, कक्षा, बोर्ड, विषय और अध्ययन प्राथमिकताएं अपडेट करें।
            </p>
          </div>

          {/* Profile Picture Actions Card */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-4">
            <div className="relative shrink-0">
              {activePhotoUrl ? (
                <img
                  src={activePhotoUrl}
                  alt={displayName}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-indigo-400 shadow"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-extrabold text-2xl flex items-center justify-center">
                  {getInitials(displayName)}
                </div>
              )}
            </div>
            <div className="space-y-1.5 text-center sm:text-left min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">प्रोफ़ाइल फ़ोटो</p>
              <p className="text-xs text-slate-500">
                फ़ोन या कंप्यूटर से नई फोटो चुनें या कैमरे से तुरंत खींचें।
              </p>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={photoActionBusy}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>फोटो अपलोड करें</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={startWebcamCapture}
                  disabled={photoActionBusy}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>कैमरे से लें</span>
                </Button>
                {activePhotoUrl && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleRemovePhoto}
                    disabled={photoActionBusy}
                    className="text-red-600 dark:text-red-400 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>हटाएं</span>
                  </Button>
                )}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveFullProfile} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="edit-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  पूरा नाम (Full Name) *
                </label>
                <input
                  id="edit-name"
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  placeholder="अपना नाम दर्ज करें"
                  className="w-full min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>

              <div>
                <label htmlFor="edit-user" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  यूज़रनेम (Username / Handle)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3 text-slate-400 text-xs font-bold">@</span>
                  <input
                    id="edit-user"
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                    placeholder="username"
                    className="w-full min-h-11 pl-8 pr-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  जन्म तिथि (Date of Birth)
                </label>
                <input
                  id="edit-dob"
                  type="date"
                  value={editDob}
                  onChange={(e) => setEditDob(e.target.value)}
                  className="w-full min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>

              <div>
                <label htmlFor="edit-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  फ़ोन नंबर (Phone Number)
                </label>
                <input
                  id="edit-phone"
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>

              <div>
                <label htmlFor="edit-board" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  शिक्षा बोर्ड (Education Board) *
                </label>
                <select
                  id="edit-board"
                  value={editBoardId}
                  onChange={(e) => setEditBoardId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-class" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  कक्षा (Class Level) *
                </label>
                <select
                  id="edit-class"
                  value={editClassLevel}
                  onChange={(e) => setEditClassLevel(Number(e.target.value) === 10 ? 10 : 12)}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value={10}>कक्षा 10 (Class 10 - Secondary)</option>
                  <option value={12}>कक्षा 12 (Class 12 - Senior Secondary)</option>
                </select>
              </div>

              {editClassLevel === 12 && (
                <div>
                  <label htmlFor="edit-stream" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    स्ट्रीम (Academic Stream) *
                  </label>
                  <select
                    id="edit-stream"
                    value={editStreamId}
                    onChange={(e) => setEditStreamId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    {editStreams.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="edit-medium" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  शिक्षा का माध्यम (Medium of Education)
                </label>
                <select
                  id="edit-medium"
                  value={editMedium}
                  onChange={(e) => setEditMedium(e.target.value === 'english' ? 'english' : 'hindi')}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="hindi">हिन्दी माध्यम (Hindi Medium)</option>
                  <option value="english">English Medium</option>
                </select>
              </div>

              <div>
                <label htmlFor="edit-target" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  लक्ष्य परीक्षा (Target Examination)
                </label>
                <input
                  id="edit-target"
                  type="text"
                  value={editTargetExam}
                  onChange={(e) => setEditTargetExam(e.target.value)}
                  placeholder="उदा. CBSE 2026 / State Board / JEE / NEET"
                  className="w-full min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>

              <div>
                <label htmlFor="edit-session" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  शैक्षणिक सत्र (Academic Session)
                </label>
                <input
                  id="edit-session"
                  type="text"
                  value={editAcademicSession}
                  onChange={(e) => setEditAcademicSession(e.target.value)}
                  placeholder="2025-2026"
                  className="w-full min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs shadow-inner"
                />
              </div>
            </div>

            {/* Subjects Selection */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                  चुने हुए विषय (Enrolled Subjects)
                </label>
                <span className="text-[11px] text-slate-500">
                  {editSelectedSubjectIds.length} विषय चयनित
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {editSubjectsCatalog.map((subj) => {
                  const isChecked = editSelectedSubjectIds.includes(subj.id);
                  return (
                    <button
                      type="button"
                      key={subj.id}
                      onClick={() => {
                        setEditSelectedSubjectIds((prev) =>
                          isChecked ? prev.filter((id) => id !== subj.id) : [...prev, subj.id]
                        );
                      }}
                      className={`min-h-10 px-3 py-2 rounded-xl border text-left text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                        isChecked
                          ? 'border-blue-600 bg-blue-50/80 text-blue-900 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-100'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>{subj.name}</span>
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Form Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setActiveTab('dashboard')}
                disabled={saving}
              >
                <span>रद्द करें (Cancel)</span>
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'सहेज रहे हैं...' : 'बदलाव सहेजें (Save Changes)'}</span>
              </Button>
            </div>
          </form>
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 3: DEDICATED ACADEMIC INFORMATION SECTION
          ===================================================================== */}
      {user && activeTab === 'academics' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6 p-5 sm:p-6 rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-indigo-600" />
                <span>शैक्षणिक प्रोफ़ाइल (Academic Profile)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                आपकी वर्तमान कक्षा, शिक्षा बोर्ड, विषय और आगामी लक्ष्य परीक्षा।
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setActiveTab('profile')}>
                <Edit3 className="w-3.5 h-3.5" />
                <span>संपादित करें</span>
              </Button>
              <Button variant="primary" size="sm" onClick={handleSyncToWorkspace}>
                <RotateCw className="w-3.5 h-3.5" />
                <span>वर्कस्पेस सिंक करें</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500 font-medium">शिक्षा बोर्ड (Board)</span>
              <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {activeBoard?.name || activeBoardName}
              </p>
              <span className="text-[11px] text-blue-600 dark:text-blue-400 font-semibold">
                कोड: {activeBoardName}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500 font-medium">कक्षा (Class Level)</span>
              <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                कक्षा {activeClassLevel}
              </p>
              <span className="text-[11px] text-slate-500">
                {activeClassLevel === 10 ? 'माध्यमिक (Secondary)' : 'उच्च माध्यमिक (Sr. Secondary)'}
              </span>
            </div>

            {activeStreamName && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 font-medium">स्ट्रीम (Academic Stream)</span>
                <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {activeStreamName}
                </p>
                <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
                  Class 12 Specialized
                </span>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500 font-medium">शिक्षा का माध्यम</span>
              <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {studentProfile?.mediumOfEducation === 'english' ? 'English Medium' : 'हिन्दी माध्यम'}
              </p>
              <span className="text-[11px] text-slate-500">अध्ययन सामग्री व स्पष्टीकरण</span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500 font-medium">लक्ष्य परीक्षा (Target Exam)</span>
              <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {studentProfile?.targetExam || 'बोर्ड परीक्षाएं 2026'}
              </p>
              <span className="text-[11px] text-slate-500">वार्षिक परीक्षा लक्ष्य</span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500 font-medium">शैक्षणिक सत्र (Session)</span>
              <p className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {studentProfile?.academicSession || '2025-2026'}
              </p>
              <span className="text-[11px] text-slate-500">सक्रिय शैक्षणिक वर्ष</span>
            </div>
          </div>

          {/* Subjects Card */}
          <div className="space-y-3 pt-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              आपके चयनित विषय ({studentProfile?.selectedSubjectIds?.length || 0})
            </h3>
            {(!studentProfile?.selectedSubjectIds || studentProfile.selectedSubjectIds.length === 0) ? (
              <p className="text-xs text-slate-500 py-3">
                आपने अभी तक कोई विषय विशेष रूप से नहीं चुना है। सभी प्रकाशित विषय उपलब्ध हैं।
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {studentProfile.selectedSubjectIds.map((sid) => (
                  <span
                    key={sid}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-900 dark:text-blue-200"
                  >
                    <span>{subjectLookup.get(sid) || sid}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 4: SAVED CONTENT (Bookmarks)
          ===================================================================== */}
      {user && activeTab === 'bookmarks' && (
        <SurfacePanel highContrast={highContrast} className="space-y-5 p-5 sm:p-6 rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <Bookmark className="w-5 h-5 text-sky-600" />
                <span>सहेजी गई सामग्री (Saved &amp; Bookmarked Content)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                आपके द्वारा सहेजे गए नोट्स, PDF पेज, PYQs और अध्याय।
              </p>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
              कुल {bookmarks.length} सहेजे गए
            </span>
          </div>

          {/* Search & Filter pills */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="search"
                value={bookmarkSearch}
                onChange={(e) => setBookmarkSearch(e.target.value)}
                placeholder="बुकमार्क खोजें..."
                className="w-full min-h-10 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {(['all', 'note', 'pdf', 'pyq', 'chapter'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setBookmarkTypeFilter(kind)}
                  className={`min-h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    bookmarkTypeFilter === kind
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {kind === 'all'
                    ? 'सभी'
                    : kind === 'note'
                    ? 'नोट्स'
                    : kind === 'pdf'
                    ? 'PDFs'
                    : kind === 'pyq'
                    ? 'PYQs'
                    : 'अध्याय'}
                </button>
              ))}
            </div>
          </div>

          {filteredBookmarks.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Bookmark className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                कोई सहेजी गई सामग्री नहीं मिली
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                नोट्स पढ़ते समय या PYQ हल करते समय बुकमार्क आइकन दबाकर सामग्री को यहां सहेजें।
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredBookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2 flex flex-col justify-between"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300">
                        {BOOKMARK_TYPE_LABELS[bm.resourceType] || bm.resourceType}
                      </span>
                      {bm.pageNumber && (
                        <span className="text-[11px] font-mono text-slate-500">
                          पेज {bm.pageNumber}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                      {bm.title}
                    </h3>
                    {bm.snippet && (
                      <p className="text-xs text-slate-500 line-clamp-2">{bm.snippet}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onOpenBookmarkTarget?.(bm)}
                      className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>खोलें (Open)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBookmark(bm.id, bm.title)}
                      className="text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer p-1"
                      title="बुकमार्क हटाएं"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 5: UNIFIED LEARNING HISTORY
          ===================================================================== */}
      {user && activeTab === 'history' && (
        <SurfacePanel highContrast={highContrast} className="space-y-5 p-5 sm:p-6 rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <History className="w-5 h-5 text-emerald-600" />
                <span>सीखने का इतिहास (Unified Learning History)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                सामान्य और ऑडियो मोड में पढ़ी गई सामग्री, टेस्ट और PYQ गतिविधि।
              </p>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              कुल {history.length} गतिविधियां
            </span>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <History className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                अभी कोई गतिविधि दर्ज नहीं है
              </p>
              <p className="text-xs text-slate-500">
                जब आप नोट्स पढ़ेंगे, ऑडियो सुनेंगे या टेस्ट देंगे, तो वे यहां दिखाई देंगे।
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.2 rounded ${
                          ev.mode === 'audio'
                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                        }`}
                      >
                        {ev.mode === 'audio' ? 'Audio Mode' : 'Normal Mode'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {ACTIVITY_TYPE_LABELS[ev.activityType] || ev.activityType}
                      </span>
                    </div>
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {ev.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(ev.timestamp).toLocaleString()}
                      {ev.durationSeconds ? ` • ${Math.round(ev.durationSeconds / 60)} मिनट` : ''}
                    </p>
                  </div>

                  {onResumeActivity && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onResumeActivity(ev)}
                      className="shrink-0"
                    >
                      <span>फिर से देखें</span>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 6: ACHIEVEMENTS & MILESTONES
          ===================================================================== */}
      {user && activeTab === 'achievements' && (
        <SurfacePanel highContrast={highContrast} className="space-y-5 p-5 sm:p-6 rounded-3xl">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-500" />
              <span>उपलब्धियां और माइलस्टोन (Achievements &amp; Milestones)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              अपनी निरंतर पढ़ाई और टेस्ट पूर्णता से बैज अनलॉक करें।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {achievements.map((a) => (
              <div
                key={a.id}
                className={`p-4 rounded-2xl border transition-all ${
                  a.earned
                    ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-80'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      a.earned
                        ? 'bg-amber-500 text-white shadow-md'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        {a.title}
                      </h3>
                      {a.earned && (
                        <span className="text-[10px] font-bold text-amber-800 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.2 rounded-full">
                          Unlocked
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{a.description}</p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 pt-1">
                      <span>{a.criteriaLabel}</span>
                      <span>
                        {a.currentValue}/{a.targetValue}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 6B: DAILY COINS & REWARDS
          ===================================================================== */}
      {user && activeTab === 'rewards' && (
        <DailyRewardsSection highContrast={highContrast} onAnnounce={onAnnounce} />
      )}

      {/* =====================================================================
          TAB 7: NOTIFICATION & APP PREFERENCES
          ===================================================================== */}
      {user && activeTab === 'settings' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6 p-5 sm:p-6 rounded-3xl">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Bell className="w-5 h-5 text-blue-600" />
              <span>अधिसूचना व ऐप सेटिंग्स (Preferences &amp; Settings)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              अध्ययन रिमाइंडर, सूचनाएं और सुरक्षा प्राथमिकताएं प्रबंधित करें।
            </p>
          </div>

          <div className="space-y-4">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              अध्ययन अधिसूचनाएं (Study Notifications)
            </h3>
            <div className="space-y-2.5">
              {[
                {
                  key: 'studyRemindersEnabled' as const,
                  title: 'दैनिक अध्ययन रिमाइंडर (Daily Study Reminders)',
                  desc: 'आपके स्टडी प्लान और रिवीजन समय पर सूचना भेजें।',
                },
                {
                  key: 'newStudyMaterialEnabled' as const,
                  title: 'नए नोट्स व सामग्री अलर्ट (New Notes & PDFs)',
                  desc: 'जब एडमिन नया अध्याय या PDF प्रकाशित करे।',
                },
                {
                  key: 'examAlertsEnabled' as const,
                  title: 'नए PYQ प्रश्न व परीक्षा अलर्ट (PYQs & Exam Alerts)',
                  desc: 'कक्षा और बोर्ड के लिए नए पिछले वर्षों के प्रश्न व परीक्षा अलर्ट।',
                },
                {
                  key: 'testAnnouncementsEnabled' as const,
                  title: 'मॉक टेस्ट और परीक्षा सूचनाएं (Mock Tests)',
                  desc: 'नए टेस्ट जारी होने और आगामी परीक्षा तिथियों के अलर्ट।',
                },
                {
                  key: 'adminAnnouncementsEnabled' as const,
                  title: 'महत्वपूर्ण घोषणाएं (Important Announcements)',
                  desc: 'बोर्ड अपडेट, अवकाश और परीक्षा समय सारणी।',
                },
                {
                  key: 'soundEnabled' as const,
                  title: 'सामान्य ऐप ध्वनियाँ व सूचनाएं (App Sound Alerts)',
                  desc: 'ऑडियो मार्गदर्शन, ऑडियो नोटिफिकेशन और उपलब्धि अलर्ट।',
                },
              ].map((item) => {
                const checked = Boolean(notifPrefs[item.key]);
                return (
                  <div
                    key={item.key}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setNotifPrefs((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                      className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                        checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                      aria-label={`Toggle ${item.title}`}
                    >
                      <span
                        className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform ${
                          checked ? 'left-7' : 'left-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="pt-2">
              <Button variant="primary" size="sm" onClick={handleSaveNotificationPrefs} disabled={saving}>
                <Save className="w-3.5 h-3.5" />
                <span>अधिसूचना प्राथमिकताएं सहेजें</span>
              </Button>
            </div>
          </div>

          {/* Password Reset */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              पासवर्ड और लॉगिन सुरक्षा
            </h3>
            <p className="text-xs text-slate-500">
              अपना पासवर्ड बदलने के लिए नीचे दिए गए बटन से सुरक्षित पासवर्ड रीसेट ईमेल प्राप्त करें।
            </p>
            <Button variant="secondary" size="sm" onClick={handlePasswordReset}>
              <KeyRound className="w-3.5 h-3.5" />
              <span>पासवर्ड रीसेट ईमेल भेजें</span>
            </Button>
          </div>
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 8: ACCOUNT INFORMATION, PRIVACY & DATA SECURITY
          ===================================================================== */}
      {user && activeTab === 'privacy' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6 p-5 sm:p-6 rounded-3xl">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Shield className="w-5 h-5 text-indigo-600" />
              <span>खाता जानकारी और गोपनीयता (Account &amp; Privacy)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              आपका पंजीकृत खाता विवरण, सक्रिय सत्र, डेटा डाउनलोड और गोपनीयता नियंत्रण।
            </p>
          </div>

          {/* Account Details Card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500">पंजीकृत ईमेल</span>
              <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {user.email || 'उपलब्ध नहीं'}
              </p>
              <span className="text-[11px] text-emerald-600 font-semibold">
                {user.emailVerified ? 'सत्यापित ईमेल' : 'सत्यापन आवश्यक'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500">अद्वितीय छात्र पहचान (Student ID)</span>
              <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {uniqueStudentId}
              </p>
              <span className="text-[11px] text-slate-500">
                खाता निर्माण:{' '}
                {user.metadata.creationTime
                  ? new Date(user.metadata.creationTime).toLocaleDateString()
                  : 'उपलब्ध नहीं'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500">लॉगिन प्रदाता (Auth Provider)</span>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {user.providerData[0]?.providerId === 'google.com'
                  ? 'Google Account'
                  : 'Email & Password'}
              </p>
              <span className="text-[11px] text-slate-500">Firebase सुरक्षित प्रमाणीकरण</span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-xs text-slate-500">सक्रिय डिवाइस सत्र (Active Session)</span>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {typeof navigator !== 'undefined' ? navigator.userAgent.split(') ')[0] + ')' : 'Current Device'}
              </p>
              <span className="text-[11px] text-emerald-600 font-semibold">
                सुरक्षित SSL सत्र सक्रिय
              </span>
            </div>
          </div>

          {/* Privacy Visibility Toggles */}
          <div className="space-y-4 pt-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              डेटा गोपनीयता सेटिंग्स (Privacy Visibility)
            </h3>
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    प्रोफ़ाइल दृश्यता (Profile Visibility)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    आपकी प्रोफ़ाइल केवल आपके लिए निजी रहेगी या केवल शिक्षक/एडमिन देख सकेंगे।
                  </p>
                </div>
                <select
                  value={privacySettings.profileVisibility}
                  onChange={(e) =>
                    setPrivacySettings((prev) => ({
                      ...prev,
                      profileVisibility: e.target.value as StudentPrivacyVisibility,
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="private">निजी (Private)</option>
                  <option value="admins_only">केवल शिक्षक/एडमिन</option>
                </select>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    अध्ययन गतिविधि दृश्यता (Learning Activity Visibility)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    आपकी टेस्ट और चैप्टर रिपोर्ट को शिक्षक मॉनिटर कर सकते हैं।
                  </p>
                </div>
                <select
                  value={privacySettings.learningActivityVisibility}
                  onChange={(e) =>
                    setPrivacySettings((prev) => ({
                      ...prev,
                      learningActivityVisibility: e.target.value as StudentPrivacyVisibility,
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="admins_only">केवल शिक्षक/एडमिन</option>
                  <option value="private">निजी (Private)</option>
                </select>
              </div>
            </div>
            <Button variant="primary" size="sm" onClick={handleSavePrivacy} disabled={saving}>
              <Save className="w-3.5 h-3.5" />
              <span>गोपनीयता सेटिंग्स सहेजें</span>
            </Button>
          </div>

          {/* Export Data */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              डेटा डाउनलोड (Data Portability)
            </h3>
            <p className="text-xs text-slate-500">
              अपना संपूर्ण शैक्षणिक रिकॉर्ड, सहेजे गए बुकमार्क और टेस्ट अटेम्प्ट JSON प्रारूप में डाउनलोड करें।
            </p>
            <Button variant="secondary" size="sm" onClick={handleExportStudentData} disabled={exporting}>
              <Download className="w-3.5 h-3.5" />
              <span>{exporting ? 'तैयार कर रहे हैं...' : 'मेरा डेटा डाउनलोड करें (JSON)'}</span>
            </Button>
          </div>

          {/* Danger Zone: Deactivate & Delete */}
          <div className="pt-4 border-t border-red-200 dark:border-red-950 space-y-3">
            <h3 className="font-display text-sm font-bold text-red-700 dark:text-red-400">
              खाता प्रबंधन (Account Management)
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDeactivateModalOpen(true)}
                className="text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800"
              >
                <span>खाता निष्क्रिय करें (Deactivate)</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDeleteConfirmationText('');
                  setDeleteAccountModalOpen(true);
                }}
                className="text-red-700 dark:text-red-400 border-red-300 dark:border-red-900"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>खाता व डेटा हटाएं (Delete Account)</span>
              </Button>
            </div>
          </div>
        </SurfacePanel>
      )}

      {/* =====================================================================
          TAB 10: ADMIN PANEL (Verified Administrators Only — stays mounted after first open)
          ===================================================================== */}
      {user && adminProfile && (adminTabInitialized || activeTab === 'admin') && (
        <div className={activeTab === 'admin' ? '' : 'hidden'}>
          <SurfacePanel highContrast={highContrast} className="p-3.5 sm:p-5 rounded-3xl">
            <AdminPanel
              embedded
              highContrast={highContrast}
              onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
              onReturnStudent={() => setActiveTab('dashboard')}
            />
          </SurfacePanel>
        </div>
      )}

      {/* =====================================================================
          PHOTO PREVIEW BEFORE SAVING MODAL
          ===================================================================== */}
      {previewPhotoUrl && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full space-y-5 shadow-2xl text-center">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              प्रोफ़ाइल फ़ोटो का पूर्वावलोकन (Preview Photo)
            </h3>
            <div className="flex justify-center">
              <img
                src={previewPhotoUrl}
                alt="Preview"
                className="w-36 h-36 rounded-full object-cover border-4 border-blue-600 shadow-lg"
              />
            </div>
            <p className="text-xs text-slate-500">
              क्या आप इस तस्वीर को अपनी प्रोफ़ाइल फ़ोटो के रूप में सहेजना चाहते हैं?
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPreviewPhotoUrl(null)}
                disabled={photoActionBusy}
              >
                <span>रद्द करें</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSavePreviewPhoto}
                disabled={photoActionBusy}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{photoActionBusy ? 'सहेज रहे हैं...' : 'फ़ोटो सहेजें'}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CAMERA VIEWFINDER MODAL
          ===================================================================== */}
      {cameraActive && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-600" />
                <span>कैमरे से फ़ोटो लें (Camera Snapshot)</span>
              </h3>
              <button
                type="button"
                onClick={stopWebcamCapture}
                className="text-slate-500 hover:text-slate-700 p-1"
                aria-label="Close camera"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative rounded-2xl overflow-hidden bg-black aspect-square flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <Button variant="secondary" size="sm" onClick={stopWebcamCapture}>
                <span>रद्द करें</span>
              </Button>
              <Button variant="primary" size="sm" onClick={captureWebcamSnapshot}>
                <Camera className="w-3.5 h-3.5" />
                <span>फ़ोटो कैप्चर करें</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SIGN OUT CONFIRMATION MODAL
          ===================================================================== */}
      {signOutModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-center">
            <LogOut className="w-10 h-10 text-red-600 mx-auto" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              क्या आप साइन आउट करना चाहते हैं?
            </h3>
            <p className="text-xs text-slate-500">
              साइन आउट करने के बाद दोबारा लॉगिन करके अपनी प्रगति और नोट्स तक पहुंच सकते हैं।
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setSignOutModalOpen(false)}>
                <span>रद्द करें</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  setSignOutModalOpen(false);
                  await logout();
                }}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                <span>हां, साइन आउट करें</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          DEACTIVATE ACCOUNT MODAL
          ===================================================================== */}
      {deactivateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-center">
            <AlertCircle className="w-10 h-10 text-amber-600 mx-auto" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              खाता निष्क्रिय करें?
            </h3>
            <p className="text-xs text-slate-500">
              आपका खाता निष्क्रिय हो जाएगा। आप जब चाहें दोबारा लॉगिन करके इसे सक्रिय कर सकते हैं।
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setDeactivateModalOpen(false)}>
                <span>रद्द करें</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleDeactivateAccount}
                className="bg-amber-600 hover:bg-amber-700 text-white"
                disabled={saving}
              >
                <span>निष्क्रिय करें</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          DELETE ACCOUNT CONFIRMATION MODAL (Type DELETE)
          ===================================================================== */}
      {deleteAccountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-600">
              <Trash2 className="w-6 h-6 shrink-0" />
              <h3 className="font-display text-base font-bold">
                खाता और सभी डेटा हमेशा के लिए हटाएं?
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              चेतावनी: यह क्रिया अपरिवर्तनीय है। आपकी सभी अध्ययन प्रगति, टेस्ट परिणाम, बुकमार्क और व्यक्तिगत डेटा हमेशा के लिए हटा दिए जाएंगे।
            </p>
            <div className="space-y-1">
              <label htmlFor="confirm-del-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                पुष्टि के लिए <strong>DELETE</strong> लिखें:
              </label>
              <input
                id="confirm-del-input"
                type="text"
                value={deleteConfirmationText}
                onChange={(e) => setDeleteConfirmationText(e.target.value)}
                placeholder="DELETE"
                className="w-full min-h-10 px-3 rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setDeleteAccountModalOpen(false)}>
                <span>रद्द करें</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleDeleteAccount}
                disabled={deleteConfirmationText !== 'DELETE' || saving}
                className="bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
              >
                <span>स्थायी रूप से हटाएं</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
