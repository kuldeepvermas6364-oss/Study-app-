import {
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isPlainLeftClick } from '../../shared/domain/seo.ts';
import { SEO_LANDING_PAGES } from '../../shared/domain/seoLandingPages.ts';
import {
  createStudentStudyPlan,
  fetchBoards,
  fetchCurriculumContent,
  fetchPlatformHealth,
  fetchPublicExamAlerts,
  fetchStreams,
  fetchStudentDashboard,
  fetchStudentNotificationsBundle,
  fetchStudentStudyPlans,
  fetchStudentTestAttempts,
  updateStudentStudyPlan,
  type CurriculumContentResponse,
  type PlatformHealthResponse,
} from '../../services/apiClient.ts';
import {
  computeHomeProgressSummary,
  extractStudentFirstName,
  formatUpcomingStudyPlanDate,
  selectNextUpcomingStudyPlan,
} from '../../shared/domain/homeDashboard.ts';
import type {
  AcademicStream,
  ClassLevel,
  EducationBoard,
  StudyPlanItem,
} from '../../shared/types/academic.ts';
import type { StudentSectionId } from '../../shared/types/accessibility.ts';
import type { ExamAlertView } from '../../shared/types/notifications.ts';
import type { StudentDashboardMetrics } from '../../shared/types/student.ts';
import { SurfacePanel } from '../design-system/Card.tsx';
import { HomeBottomAdSlot, HomeFeedAdSlot } from '../ads/AdManager.tsx';
import type { AppViewRoute } from '../layout/TopBar.tsx';
import type { TestsDashboardTab } from '../student/PracticeTestsSection.tsx';
import type { ProfileWorkspaceTab } from '../student/StudentProfilePanel.tsx';

export interface WorkspaceNavigationOptions {
  profileTab?: ProfileWorkspaceTab;
  practiceTab?: TestsDashboardTab;
}

interface LandingPageProps {
  highContrast: boolean;
  isVerifiedAdmin?: boolean;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  onSelectClass: (lvl: ClassLevel) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectStream: (streamId: string) => void;
  onNavigate: (view: AppViewRoute) => void;
  onNavigatePath?: (path: string) => void;
  onOpenStudentWorkspace: (
    mode: 'normal' | 'audio',
    section: StudentSectionId,
    options?: WorkspaceNavigationOptions
  ) => void;
}

const MOTIVATIONAL_QUOTES: readonly string[] = [
  'मेहनत आज की, सफलता कल की !',
  'हर छोटा कदम बड़ी जीत की नींव है !',
  'नियमित अभ्यास ही सफलता की कुंजी है !',
];

export function LandingPage({
  highContrast,
  isVerifiedAdmin,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  onSelectClass,
  onSelectBoard,
  onSelectStream,
  onNavigate,
  onNavigatePath,
  onOpenStudentWorkspace,
}: LandingPageProps) {
  const { user, studentProfile, getFreshToken } = useAuth();
  const [heroSearchInput, setHeroSearchInput] = useState('');

  const navigateSeoPath = useCallback(
    (path: string) => {
      if (onNavigatePath) {
        onNavigatePath(path);
        return;
      }
      if (typeof window !== 'undefined') {
        window.location.href = path;
      }
    },
    [onNavigatePath]
  );

  const handleSeoAnchorClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, path: string) => {
      if (!isPlainLeftClick(event)) return;
      event.preventDefault();
      navigateSeoPath(path);
    },
    [navigateSeoPath]
  );

  const handleHeroSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const q = heroSearchInput.trim();
    if (!q) {
      navigateSeoPath('/search');
      return;
    }
    navigateSeoPath(`/search?q=${encodeURIComponent(q)}`);
  };

  const [boards, setBoards] = useState<EducationBoard[]>([]);
  const [streams, setStreams] = useState<AcademicStream[]>([]);
  const [curriculum, setCurriculum] = useState<CurriculumContentResponse | null>(null);
  const [metrics, setMetrics] = useState<StudentDashboardMetrics | null>(null);
  const [testsFallbackCount, setTestsFallbackCount] = useState(0);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [publicExamAlerts, setPublicExamAlerts] = useState<ExamAlertView[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [loadingStudentData, setLoadingStudentData] = useState(false);

  const [health, setHealth] = useState<PlatformHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  // Interactive modals (Search & Study Reminders / Class Switcher)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [classSwitcherOpen, setClassSwitcherOpen] = useState(false);

  // New study plan inline composer inside Reminders Drawer
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanDate, setNewPlanDate] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [planFeedback, setPlanFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchBoards()
      .then((res) => {
        if (active) setBoards(res.boards);
      })
      .catch(() => {});
    fetchPlatformHealth()
      .then((res) => {
        if (active) {
          setHealth(res);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : 'Backend unavailable');
        }
      });
    fetchPublicExamAlerts()
      .then((res) => {
        if (active) setPublicExamAlerts(res.alerts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (boards.length > 0 && !boards.some((b) => b.id === selectedBoardId)) {
      onSelectBoard(boards[0].id);
    }
  }, [boards, selectedBoardId, onSelectBoard]);

  useEffect(() => {
    let active = true;
    fetchStreams(selectedBoardId, selectedClass)
      .then((res) => {
        if (!active) return;
        setStreams(res.streams);
        const matched = res.streams.find((s) => s.id === selectedStreamId)?.id ?? res.streams[0]?.id ?? '';
        return fetchCurriculumContent(selectedBoardId, selectedClass, matched);
      })
      .then((curr) => {
        if (active && curr) setCurriculum(curr);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedBoardId, selectedClass, selectedStreamId]);

  const loadAuthenticatedOverview = useCallback(async () => {
    if (!user) {
      setMetrics(null);
      setTestsFallbackCount(0);
      setStudyPlans([]);
      return;
    }
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    setLoadingStudentData(true);
    try {
      const [dash, plansRes, attemptsRes, notifRes] = await Promise.all([
        fetchStudentDashboard(token).catch(() => null),
        fetchStudentStudyPlans(token).catch(() => ({ plans: [] as StudyPlanItem[] })),
        fetchStudentTestAttempts(token).catch(() => ({ attempts: [] })),
        fetchStudentNotificationsBundle(token).catch(() => null),
      ]);
      if (dash) setMetrics(dash.metrics);
      setStudyPlans(plansRes.plans);
      setTestsFallbackCount(attemptsRes.attempts.length);
      if (notifRes) {
        setUnreadNotificationsCount(notifRes.unreadCount);
        setPublicExamAlerts(notifRes.examAlerts);
      }
    } finally {
      setLoadingStudentData(false);
    }
  }, [user, getFreshToken]);

  useEffect(() => {
    void loadAuthenticatedOverview();
  }, [loadAuthenticatedOverview]);

  const selectedBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId),
    [boards, selectedBoardId]
  );

  const selectedStream = useMemo(
    () => streams.find((s) => s.id === selectedStreamId) ?? streams[0],
    [streams, selectedStreamId]
  );

  const firstName = extractStudentFirstName(studentProfile?.fullName ?? user?.displayName);
  const progressSummary = useMemo(
    () =>
      computeHomeProgressSummary({
        metrics,
        totalPublishedChapters: curriculum?.chapters.length ?? 0,
        fallbackTestsCount: testsFallbackCount,
      }),
    [metrics, curriculum?.chapters.length, testsFallbackCount]
  );

  const { nextPlan, pendingCount } = useMemo(
    () => selectNextUpcomingStudyPlan(studyPlans),
    [studyPlans]
  );
  const nextPlanBadge = useMemo(
    () => formatUpcomingStudyPlanDate(nextPlan?.targetDate),
    [nextPlan?.targetDate]
  );

  const searchableItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const subjects = (curriculum?.subjects ?? []).map((s) => ({
      id: `sub-${s.id}`,
      kind: 'Subject',
      title: s.name,
      subtitle: `${s.code} · Class ${selectedClass}`,
      onOpen: () => {
        setSearchOpen(false);
        onOpenStudentWorkspace('normal', 'subjects');
      },
    }));
    const notes = (curriculum?.notes ?? []).map((n) => ({
      id: `note-${n.id}`,
      kind: 'Note',
      title: n.title,
      subtitle: `${n.language} · Published Note`,
      onOpen: () => {
        setSearchOpen(false);
        onOpenStudentWorkspace('normal', 'notes');
      },
    }));
    const pdfs = (curriculum?.pdfDocuments ?? []).map((p) => ({
      id: `pdf-${p.id}`,
      kind: 'PDF',
      title: p.title,
      subtitle: `${p.pageCount} pages · ${p.language}`,
      onOpen: () => {
        setSearchOpen(false);
        onOpenStudentWorkspace('normal', 'notes');
      },
    }));
    const tests = (curriculum?.mockTests ?? []).map((t) => ({
      id: `test-${t.id}`,
      kind: 'Mock Test',
      title: t.title,
      subtitle: `${t.durationMinutes} min · ${t.totalMarks} marks`,
      onOpen: () => {
        setSearchOpen(false);
        onOpenStudentWorkspace('normal', 'practice', { practiceTab: 'available' });
      },
    }));
    const all = [...subjects, ...notes, ...pdfs, ...tests];
    if (!q) return all.slice(0, 8);
    return all
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.kind.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [curriculum, searchQuery, selectedClass, onOpenStudentWorkspace]);

  const handleTogglePlanComplete = async (plan: StudyPlanItem) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      onOpenStudentWorkspace('normal', 'profile', { profileTab: 'dashboard' });
      return;
    }
    setPlanBusy(true);
    try {
      const res = await updateStudentStudyPlan(token, plan.id, !plan.completed);
      setStudyPlans((prev) => prev.map((p) => (p.id === plan.id ? res.plan : p)));
    } finally {
      setPlanBusy(false);
    }
  };

  const handleCreateStudyPlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPlanTitle.trim()) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      setPlanFeedback('स्टडी प्लान सहेजने के लिए कृपया छात्र खाते में साइन इन करें।');
      return;
    }
    setPlanBusy(true);
    setPlanFeedback(null);
    try {
      const res = await createStudentStudyPlan(token, {
        title: newPlanTitle.trim(),
        targetDate: newPlanDate || undefined,
        preferredMode: 'normal',
      });
      setStudyPlans((prev) => [res.plan, ...prev]);
      setNewPlanTitle('');
      setNewPlanDate('');
      setPlanFeedback('नया स्टडी प्लान जुड़ गया है।');
    } catch (err: unknown) {
      setPlanFeedback(err instanceof Error ? err.message : 'Unable to save study plan.');
    } finally {
      setPlanBusy(false);
    }
  };

  // Ring geometry for Circular SVG Progress Ring
  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (progressSummary.overallPercent / 100) * ringCircumference;

  const highContrastCardBorder = highContrast
    ? 'border-2 border-slate-900 dark:border-white'
    : 'border border-slate-200/90 dark:border-slate-800';

  return (
    <div className="min-h-screen bg-gradient-to-b from-sky-100/80 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 pb-20 md:pb-12">
      {/* Main Centered Container (Full responsive desktop width & mobile edge rhythm) */}
      <div className="max-w-5xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-5 space-y-3.5 sm:space-y-5">
        {/* 1. BRAND HEADER BAR */}
        <header
          aria-label="VidyaSetu Quick Actions Bar"
          className={`rounded-2xl sm:rounded-3xl bg-gradient-to-r from-sky-50/95 via-white to-indigo-50/95 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/70 px-3 py-2.5 sm:px-6 sm:py-4 shadow-sm flex items-center justify-between gap-2 sm:gap-3 ${highContrastCardBorder}`}
        >
          {/* Logo + Tagline */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div
              className="w-10 h-10 sm:w-14 sm:h-14 shrink-0 flex items-center justify-center"
              aria-hidden="true"
            >
              <svg viewBox="0 0 64 64" className="w-full h-full">
                {/* Rising Star rays */}
                <path
                  d="M47 10l2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7L47 10z"
                  fill="#FACC15"
                />
                <path
                  d="M16 14l4 4M22 10l1 5M11 20l5 1"
                  stroke="#F59E0B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                {/* Learner Silhouette */}
                <circle cx="32" cy="21" r="5" fill="#1E3A8A" />
                <path
                  d="M21 23c4 5 8 7 11 7s7-2 13-11c-2.5 9-6.5 14-10 17v8h-6v-8c-3.5-3-6.5-7-8-13z"
                  fill="#1D4ED8"
                />
                {/* Open Book */}
                <path
                  d="M8 38c8-2 17 0 24 6 7-6 16-8 24-6l3 16c-9-3-18-1-27 4-9-5-18-7-27-4l3-16z"
                  fill="#2563EB"
                />
                <path
                  d="M11 36c7-1.5 15 0.5 21 5.5 6-5 14-7 21-5.5l1.5 11.5c-7.5-2-15.5 0-22.5 4.5-7-4.5-15-6.5-22.5-4.5L11 36z"
                  fill="#F8FAFC"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-blue-900 via-indigo-700 to-violet-700 dark:from-sky-300 dark:via-blue-300 dark:to-violet-300 bg-clip-text text-transparent">
                  VidyaSetu
                </span>
              </div>
              <div className="relative inline-block">
                <p className="text-[10px] sm:text-xs font-semibold italic text-indigo-800 dark:text-indigo-200 tracking-wide whitespace-nowrap">
                  Learn • Practice • Excel
                </p>
                <svg
                  viewBox="0 0 120 8"
                  className="w-full h-1.5 -mt-0.5 text-amber-400"
                  aria-hidden="true"
                >
                  <path
                    d="M4 6 Q60 1 116 4"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    fill="none"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Right Quick Action Circular Icon Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search study notes, subjects, and tests"
              className="w-11 h-11 rounded-full bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 shadow-sm hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <Search className="w-5 h-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setRemindersOpen(true)}
              aria-label={
                unreadNotificationsCount + pendingCount > 0
                  ? `Open notifications and study reminders (${unreadNotificationsCount + pendingCount} pending)`
                  : 'Open notifications, exam alerts, and study planner'
              }
              className="relative w-11 h-11 rounded-full bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 shadow-sm hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {unreadNotificationsCount + pendingCount + publicExamAlerts.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow">
                  {unreadNotificationsCount + pendingCount || publicExamAlerts.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenStudentWorkspace('normal', 'ai_teacher')}
              aria-label="Open AI Study Assistant"
              className="w-11 h-11 rounded-full bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 shadow-sm hover:bg-sky-50 dark:hover:bg-slate-700 text-indigo-800 dark:text-indigo-200 inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* 1B. PROMINENT TOP SEARCH BAR (Visible Above The Fold + Trending Non-Brand UP Board Links) */}
        <section
          aria-label="Quick search for UP Board PYQs, model papers, and notes"
          className={`rounded-2xl bg-white dark:bg-slate-900 p-3 sm:p-4 shadow-sm space-y-2.5 ${highContrastCardBorder}`}
        >
          <form onSubmit={handleHeroSearchSubmit} role="search" className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search
                className="w-5 h-5 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={heroSearchInput}
                onChange={(e) => setHeroSearchInput(e.target.value)}
                placeholder="Search e.g. PYQ 2025 UP Board Hindi Medium, 12th Physics, Model Paper 2026..."
                aria-label="Search UP Board PYQ, model papers, and notes"
                className="w-full min-h-12 pl-11 pr-4 rounded-xl border-2 border-blue-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              className="min-h-12 px-5 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              <span>Search Papers</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs">
            <span className="font-semibold text-slate-500 dark:text-slate-400">Trending:</span>
            {SEO_LANDING_PAGES.slice(0, 6).map((p) => (
              <a
                key={p.path}
                href={p.path}
                onClick={(e) => handleSeoAnchorClick(e, p.path)}
                className="font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                {p.navLabel}
              </a>
            ))}
          </div>
        </section>

        {/* 2. STUDENT WELCOME BANNER */}
        <section
          aria-labelledby="welcome-banner-heading"
          className={`rounded-2xl sm:rounded-3xl bg-gradient-to-r from-sky-50 via-blue-50/90 to-indigo-100/90 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/60 p-3.5 sm:p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-3 sm:gap-4 ${highContrastCardBorder}`}
        >
          <div className="flex items-center gap-3.5 sm:gap-4">
            {/* Avatar + Edit Trigger */}
            <div className="relative shrink-0">
              {user && studentProfile?.photoUrl ? (
                <img
                  src={studentProfile.photoUrl}
                  alt={`${firstName} profile avatar`}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-4 border-white dark:border-slate-800 shadow-md"
                />
              ) : (
                <div
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-b from-sky-200 to-blue-300 dark:from-sky-800 dark:to-indigo-900 border-4 border-white dark:border-slate-800 shadow-md overflow-hidden flex items-end justify-center"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 80 80" className="w-full h-full">
                    {/* Shirt + Tie */}
                    <path d="M16 80c2-14 11-22 24-22s22 8 24 22H16z" fill="#F8FAFC" />
                    <path d="M37 59h6l2 17-5 4-5-4 2-17z" fill="#2563EB" />
                    {/* Neck & Face */}
                    <rect x="34" y="47" width="12" height="12" rx="5" fill="#FDBA74" />
                    <circle cx="40" cy="34" r="15" fill="#FED7AA" />
                    {/* Hair */}
                    <path
                      d="M24 33c0-11 7-18 16-18s16 7 16 17c-3-5-7-8-14-8-6 0-12 3-18 9z"
                      fill="#1E293B"
                    />
                    {/* Eyes & Smile */}
                    <circle cx="34.5" cy="34" r="1.8" fill="#0F172A" />
                    <circle cx="45.5" cy="34" r="1.8" fill="#0F172A" />
                    <path
                      d="M35 41c2.5 2.5 7.5 2.5 10 0"
                      stroke="#9A3412"
                      strokeWidth="2"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </svg>
                </div>
              )}

              <button
                type="button"
                onClick={() => onOpenStudentWorkspace('normal', 'profile', { profileTab: 'profile' })}
                aria-label="Edit student profile"
                className="absolute -bottom-1 -right-1 w-8 h-8 min-h-8 min-w-8 rounded-full bg-blue-600 hover:bg-blue-700 text-white border-2 border-white dark:border-slate-900 shadow inline-flex items-center justify-center cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Greeting Text + Interactive Class Selector Capsule */}
            <div className="space-y-1 min-w-0">
              <h1
                id="welcome-banner-heading"
                className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 leading-tight"
              >
                <span>
                  नमस्ते, {firstName}! <span aria-hidden="true">👋</span>
                </span>
                <span className="block text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                  VidyaSetu — Class 10 &amp; 12 NCERT Notes, PYQs &amp; Audio Learning
                </span>
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setClassSwitcherOpen((v) => !v)}
                  aria-expanded={classSwitcherOpen}
                  className="min-h-8 px-3 py-1 rounded-full bg-blue-900 hover:bg-blue-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>
                    Class {selectedClass} · {selectedStream?.name ?? (selectedClass === 10 ? 'Foundation' : 'Science')}
                  </span>
                  <span className="text-[10px] opacity-85" aria-hidden="true">
                    ▾
                  </span>
                </button>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {selectedBoard?.code ?? 'CBSE'}
                </span>
              </div>
              <p className="text-xs sm:text-sm italic font-medium text-slate-700 dark:text-slate-300">
                Your Learning Partner Always...
              </p>
            </div>
          </div>

          {/* Right Quote Callout */}
          <div className="md:text-right border-t md:border-t-0 md:border-l border-indigo-200/70 dark:border-slate-700 pt-3 md:pt-0 md:pl-5 shrink-0">
            <p className="font-display text-sm sm:text-base font-bold text-indigo-900 dark:text-indigo-200 leading-snug">
              “ {MOTIVATIONAL_QUOTES[0]} ”
            </p>
            <div className="mt-1 flex md:justify-end">
              <span className="inline-block w-24 h-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500" />
            </div>
          </div>
        </section>

        {/* Inline Quick Class / Board / Stream Selector Drawer when clicked */}
        {classSwitcherOpen && (
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Quick Class, Board &amp; Stream Switcher
              </h2>
              <button
                type="button"
                onClick={() => setClassSwitcherOpen(false)}
                aria-label="Close class switcher"
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Class</span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950">
                  {([10, 12] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => onSelectClass(lvl)}
                      className={`min-h-10 rounded-md text-xs font-semibold cursor-pointer ${
                        selectedClass === lvl
                          ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Class {lvl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor="home-board-select" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Education Board
                </label>
                <select
                  id="home-board-select"
                  value={selectedBoardId}
                  onChange={(e) => onSelectBoard(e.target.value)}
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.region}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="home-stream-select" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Stream
                </label>
                <select
                  id="home-stream-select"
                  value={selectedStream?.id ?? selectedStreamId}
                  onChange={(e) => onSelectStream(e.target.value)}
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                >
                  {streams.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </SurfacePanel>
        )}

        {/* 3. PRIMARY 6-CARD FEATURE GRID (3 cols on >=360px & desktop, 2 cols on tiny <360px) */}
        <section aria-label="Primary Learning Features">
          <div className="grid grid-cols-2 min-[360px]:grid-cols-3 gap-2 sm:gap-4">
            {/* Tile 1: Normal Learning */}
            <button
              type="button"
              onClick={() => onOpenStudentWorkspace('normal', 'home')}
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-sky-500 via-blue-600 to-blue-700 dark:from-sky-600 dark:via-blue-700 dark:to-blue-900 p-2.5 sm:p-5 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                {/* Crisp Open Book Illustration */}
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  <path
                    d="M6 10c8-2 17 0 26 6 9-6 18-8 26-6v28c-9-2-18 0-26 6-8-6-17-8-26-6V10z"
                    fill="#1E40AF"
                    opacity="0.35"
                  />
                  <path
                    d="M8 8c8-2 16 0 24 6 8-6 16-8 24-6v26c-8-2-16 0-24 6-8-6-16-8-24-6V8z"
                    fill="#FFFFFF"
                  />
                  <path d="M32 14v26" stroke="#93C5FD" strokeWidth="2.5" />
                </svg>
                <div className="space-y-0.5">
                  <span className="block font-display text-sm sm:text-lg font-bold leading-tight">
                    Normal Learning
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-medium text-white/95 leading-tight">
                  पढ़ाई शुरू करें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-blue-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Tile 2: PYQ & Smart Search */}
            <button
              type="button"
              onClick={() => onNavigate('search')}
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-violet-400 via-purple-600 to-indigo-700 dark:from-violet-600 dark:via-purple-700 dark:to-indigo-900 p-2.5 sm:p-5 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  <circle cx="28" cy="22" r="13" stroke="#FFFFFF" strokeWidth="4.5" fill="none" />
                  <line x1="38" y1="31" x2="50" y2="42" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
                </svg>
                <div>
                  <span className="block font-display text-sm sm:text-lg font-bold leading-tight">
                    PYQ &amp; Search
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-medium text-white/95 leading-tight">
                  पेपर और प्रश्न खोजें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-purple-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Tile 3: AI Study Assistant */}
            <button
              type="button"
              onClick={() => onOpenStudentWorkspace('normal', 'ai_teacher')}
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-emerald-500 via-green-600 to-emerald-800 dark:from-emerald-600 dark:via-green-700 dark:to-emerald-950 p-2.5 sm:p-5 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                {/* Friendly Robot Teacher SVG */}
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  <line x1="32" y1="4" x2="32" y2="11" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="32" cy="4" r="3" fill="#FFFFFF" />
                  <rect x="10" y="21" width="6" height="11" rx="3" fill="#0F172A" />
                  <rect x="48" y="21" width="6" height="11" rx="3" fill="#0F172A" />
                  <rect x="14" y="10" width="36" height="30" rx="14" fill="#FFFFFF" />
                  <rect x="20" y="17" width="24" height="15" rx="7" fill="#0F172A" />
                  <circle cx="27" cy="24" r="2.3" fill="#38BDF8" />
                  <circle cx="37" cy="24" r="2.3" fill="#38BDF8" />
                  <path d="M29 28.5c1.8 1.5 4.2 1.5 6 0" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" fill="none" />
                </svg>
                <div>
                  <span className="block font-display text-sm sm:text-lg font-bold leading-tight">
                    AI Study Assistant
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-medium text-white/95 leading-tight">
                  AI से पूछें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-emerald-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Tile 4: Scan & Learn (High-Contrast Dark Ink on Warm Amber-Gold matching reference) */}
            <button
              type="button"
              onClick={() => onOpenStudentWorkspace('normal', 'scanner')}
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 dark:from-amber-400 dark:via-amber-500 dark:to-orange-600 p-2.5 sm:p-5 text-slate-950 shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  {/* Scan corners */}
                  <path d="M12 14V7h8M44 7h8v7M12 34v7h8M52 34v7h-8" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" fill="none" />
                  {/* Camera Body */}
                  <path d="M21 15l3-4h16l3 4h5c2 0 4 2 4 4v15c0 2-2 4-4 4H16c-2 0-4-2-4-4V19c0-2 2-4 4-4h5z" fill="#0F172A" />
                  <circle cx="32" cy="26" r="7.5" fill="#FFFFFF" />
                  <circle cx="32" cy="26" r="4.5" fill="#1D4ED8" />
                </svg>
                <div>
                  <span className="block font-display text-sm sm:text-lg font-extrabold leading-tight">
                    Scan &amp; Learn
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-950/15 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-bold text-slate-950 leading-tight">
                  फोटो से पढ़ें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-orange-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Tile 5: Mock Tests */}
            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'practice', { practiceTab: 'available' })
              }
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-cyan-500 via-teal-600 to-emerald-700 dark:from-teal-600 dark:via-teal-700 dark:to-emerald-900 p-2.5 sm:p-5 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  <rect x="17" y="6" width="30" height="38" rx="5" fill="#FFFFFF" />
                  <rect x="25" y="3" width="14" height="6" rx="3" fill="#0F172A" />
                  <path d="M23 18l2.5 2.5 4.5-4.5" stroke="#0284C7" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                  <line x1="33" y1="18" x2="42" y2="18" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M23 26l2.5 2.5 4.5-4.5" stroke="#0284C7" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                  <line x1="33" y1="26" x2="42" y2="26" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M23 34l2.5 2.5 4.5-4.5" stroke="#0284C7" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                  <line x1="33" y1="34" x2="42" y2="34" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
                <div>
                  <span className="block font-display text-sm sm:text-lg font-bold leading-tight">
                    Mock Tests
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-medium text-white/95 leading-tight">
                  अपनी तैयारी जांचें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-teal-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* Tile 6: Track Progress */}
            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'practice', { practiceTab: 'analytics' })
              }
              className="group relative rounded-2xl sm:rounded-3xl bg-gradient-to-br from-rose-500 via-pink-600 to-rose-700 dark:from-rose-600 dark:via-pink-700 dark:to-rose-900 p-2.5 sm:p-5 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[184px] cursor-pointer text-left"
            >
              <div className="flex flex-col items-center text-center gap-2 sm:gap-3 pt-1">
                <svg viewBox="0 0 64 48" className="w-12 h-9 sm:w-16 sm:h-12 drop-shadow-sm" aria-hidden="true">
                  <rect x="14" y="30" width="7" height="12" rx="2" fill="#FDE047" />
                  <rect x="24" y="24" width="7" height="18" rx="2" fill="#FDBA74" />
                  <rect x="34" y="18" width="7" height="24" rx="2" fill="#86EFAC" />
                  <rect x="44" y="12" width="7" height="30" rx="2" fill="#FFFFFF" />
                  <path d="M13 24 L31 15 L47 6" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" fill="none" />
                  <path d="M41 6h6v6" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </svg>
                <div>
                  <span className="block font-display text-sm sm:text-lg font-bold leading-tight">
                    Track Progress
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-sm font-medium text-white/95 leading-tight">
                  अपनी प्रगति देखें
                </span>
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white text-rose-700 flex items-center justify-center shrink-0 shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                </span>
              </div>
            </button>
          </div>
        </section>

        {/* 4. आपकी प्रगति (YOUR PROGRESS) SUMMARY CARD */}
        <section
          aria-labelledby="your-progress-heading"
          className={`rounded-3xl bg-white dark:bg-slate-900 shadow-sm overflow-hidden ${highContrastCardBorder}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pr-3 sm:pr-5">
            <div className="inline-flex items-center gap-2 rounded-br-3xl bg-gradient-to-r from-indigo-700 via-purple-700 to-violet-600 px-4 sm:px-5 py-2.5 text-white shadow-sm">
              <span aria-hidden="true" className="text-base">
                🏆
              </span>
              <h2 id="your-progress-heading" className="font-display text-sm sm:text-base font-bold">
                आपकी प्रगति
              </h2>
            </div>

            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'profile', { profileTab: 'dashboard' })
              }
              className="min-h-10 my-1.5 px-3.5 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>पूरा विवरण देखें</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="p-4 sm:px-6 sm:py-5 grid grid-cols-2 sm:grid-cols-4 gap-4 items-center">
            {/* Circular Progress Ring */}
            <div className="flex flex-col items-center justify-center sm:border-r border-slate-200 dark:border-slate-800 sm:pr-4">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    className="stroke-slate-200 dark:stroke-slate-800"
                    strokeWidth="9"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="#16A34A"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="absolute font-display text-xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                  {loadingStudentData ? '...' : `${progressSummary.overallPercent}%`}
                </span>
              </div>
              <span className="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                कुल प्रगति
              </span>
            </div>

            {/* Chapters Completed */}
            <div className="flex flex-col items-center text-center sm:border-r border-slate-200 dark:border-slate-800 sm:pr-4 space-y-1">
              <BookOpen className="w-6 h-6 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <p className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {progressSummary.chaptersCompleted}/{progressSummary.totalChapters}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">अध्याय पूरे</p>
            </div>

            {/* Tests Attempted */}
            <div className="flex flex-col items-center text-center sm:border-r border-slate-200 dark:border-slate-800 sm:pr-4 space-y-1">
              <CheckCircle2 className="w-6 h-6 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
              <p className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {progressSummary.testsCompleted}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">टेस्ट दिए</p>
            </div>

            {/* Study Time */}
            <div className="flex flex-col items-center text-center space-y-1">
              <Clock className="w-6 h-6 text-blue-700 dark:text-sky-400" aria-hidden="true" />
              <p className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {progressSummary.studyTimeLabel}
              </p>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">अध्ययन समय</p>
            </div>
          </div>

          {!user && (
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                अपनी वास्तविक प्रगति, टेस्ट अंक और अध्ययन समय सहेजने के लिए साइन इन करें।
              </span>
              <button
                type="button"
                onClick={() => onOpenStudentWorkspace('normal', 'profile', { profileTab: 'dashboard' })}
                className="font-bold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                छात्र लॉगिन / साइन इन →
              </button>
            </div>
          )}
        </section>

        {/* 5. आगामी गतिविधियाँ (UPCOMING ACTIVITIES / STUDY PLANNER) CARD */}
        <section
          aria-labelledby="upcoming-activities-heading"
          className={`rounded-3xl bg-white dark:bg-slate-900 shadow-sm overflow-hidden ${highContrastCardBorder}`}
        >
          <div className="bg-gradient-to-r from-amber-50 via-orange-50/80 to-amber-100/70 dark:from-amber-950/40 dark:via-slate-900 dark:to-slate-900 px-4 sm:px-5 py-2.5 border-b border-amber-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-orange-600 dark:text-amber-400" aria-hidden="true" />
              <h2
                id="upcoming-activities-heading"
                className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
              >
                आगामी गतिविधियाँ
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setRemindersOpen(true)}
              className="min-h-9 px-3 py-1 rounded-full bg-amber-200/80 hover:bg-amber-300 dark:bg-amber-900/50 dark:hover:bg-amber-900 text-amber-950 dark:text-amber-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>देखें सभी</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="p-4 sm:px-5 sm:py-4">
            {nextPlan ? (
              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 flex flex-col items-center justify-center shrink-0 text-center">
                    <span className="font-display text-lg font-extrabold text-indigo-800 dark:text-indigo-200 leading-none tabular-nums">
                      {nextPlanBadge.day}
                    </span>
                    <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 mt-0.5 truncate max-w-full px-1">
                      {nextPlanBadge.monthHi}
                    </span>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {nextPlan.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
                      <span>{nextPlanBadge.dateLabel}</span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={planBusy}
                  onClick={() => void handleTogglePlanComplete(nextPlan)}
                  className="min-h-10 px-3.5 py-2 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>रिमाइंडर सेट · पूर्ण करें</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex flex-col items-center justify-center shrink-0">
                    <Calendar className="w-5 h-5 text-indigo-700 dark:text-indigo-300" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      कोई आगामी अध्ययन प्लान नहीं है
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      अपने रिवीजन और मॉक टेस्ट लक्ष्य जोड़कर पढ़ाई की योजना बनाएं।
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRemindersOpen(true)}
                  className="min-h-10 px-4 py-2 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>नया प्लान जोड़ें</span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Mid-Feed Sponsored Ad Placement (outside welcome/profile headers) */}
        <HomeFeedAdSlot />

        {/* 6. BOTTOM 4 QUICK UTILITY TILES */}
        <section aria-label="Quick Student Utilities">
          <div className="grid grid-cols-2 min-[360px]:grid-cols-4 gap-2.5 sm:gap-4">
            {/* 1. मेरे बुकमार्क */}
            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'profile', { profileTab: 'bookmarks' })
              }
              className={`rounded-2xl bg-gradient-to-b from-sky-50 to-blue-100/70 hover:from-sky-100 hover:to-blue-100 dark:from-slate-900 dark:to-slate-900 dark:hover:bg-slate-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-1.5 shadow-sm transition-colors cursor-pointer min-h-[88px] ${highContrastCardBorder}`}
            >
              <svg viewBox="0 0 32 32" className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true">
                <path
                  d="M16 3l3.9 7.9 8.7 1.3-6.3 6.1 1.5 8.7L16 22.9 8.2 27l1.5-8.7-6.3-6.1 8.7-1.3L16 3z"
                  fill="#F59E0B"
                />
              </svg>
              <span className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                मेरे बुकमार्क
              </span>
            </button>

            {/* 2. मेरी उपलब्धियाँ */}
            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'profile', { profileTab: 'achievements' })
              }
              className={`rounded-2xl bg-gradient-to-b from-sky-50 to-blue-100/70 hover:from-sky-100 hover:to-blue-100 dark:from-slate-900 dark:to-slate-900 dark:hover:bg-slate-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-1.5 shadow-sm transition-colors cursor-pointer min-h-[88px] ${highContrastCardBorder}`}
            >
              <svg viewBox="0 0 32 32" className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true">
                <path d="M9 5h14v9c0 4.5-3.1 8-7 8s-7-3.5-7-8V5z" fill="#F59E0B" />
                <path d="M5 7h4v5c-2.5 0-4-1.5-4-4V7zm22 0h-4v5c2.5 0 4-1.5 4-4V7z" fill="#D97706" />
                <rect x="14" y="21" width="4" height="5" fill="#D97706" />
                <rect x="10" y="26" width="12" height="3" rx="1.5" fill="#B45309" />
              </svg>
              <span className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                मेरी उपलब्धियाँ
              </span>
            </button>

            {/* 3. मेरी हिस्ट्री */}
            <button
              type="button"
              onClick={() =>
                onOpenStudentWorkspace('normal', 'profile', { profileTab: 'history' })
              }
              className={`rounded-2xl bg-gradient-to-b from-sky-50 to-blue-100/70 hover:from-sky-100 hover:to-blue-100 dark:from-slate-900 dark:to-slate-900 dark:hover:bg-slate-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-1.5 shadow-sm transition-colors cursor-pointer min-h-[88px] ${highContrastCardBorder}`}
            >
              <svg viewBox="0 0 32 32" className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true">
                <path
                  d="M7 10A11 11 0 1 1 5.2 18"
                  stroke="#059669"
                  strokeWidth="3"
                  strokeLinecap="round"
                  fill="none"
                />
                <path d="M5 5v6h6" stroke="#059669" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M16 10v6l4 2.5" stroke="#059669" strokeWidth="2.8" strokeLinecap="round" fill="none" />
              </svg>
              <span className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                मेरी हिस्ट्री
              </span>
            </button>

            {/* 4. सेटिंग्स */}
            <button
              type="button"
              onClick={() => onOpenStudentWorkspace('normal', 'settings')}
              className={`rounded-2xl bg-gradient-to-b from-sky-50 to-blue-100/70 hover:from-sky-100 hover:to-blue-100 dark:from-slate-900 dark:to-slate-900 dark:hover:bg-slate-800 p-3 sm:p-4 flex flex-col items-center justify-center text-center gap-1.5 shadow-sm transition-colors cursor-pointer min-h-[88px] ${highContrastCardBorder}`}
            >
              <svg viewBox="0 0 32 32" className="w-7 h-7 sm:w-8 sm:h-8 text-slate-600 dark:text-slate-300" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M19.4 4.3l.6 2.5a9.4 9.4 0 0 1 2.2 1.3l2.4-.8 2 3.5-1.8 1.7c.2.8.3 1.7.3 2.5s-.1 1.7-.3 2.5l1.8 1.7-2 3.5-2.4-.8a9.4 9.4 0 0 1-2.2 1.3l-.6 2.5h-4l-.6-2.5a9.4 9.4 0 0 1-2.2-1.3l-2.4.8-2-3.5 1.8-1.7a9.7 9.7 0 0 1 0-5l-1.8-1.7 2-3.5 2.4.8a9.4 9.4 0 0 1 2.2-1.3l.6-2.5h4zM16 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"
                />
              </svg>
              <span className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                सेटिंग्स
              </span>
            </button>
          </div>
        </section>

        {/* 6B. CRAWLABLE UP BOARD PYQ & MODEL PAPER DIRECTORY (Non-Brand Google Discovery) */}
        <section
          aria-labelledby="up-board-seo-directory-heading"
          className={`rounded-2xl bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 ${highContrastCardBorder}`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="up-board-seo-directory-heading"
                className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50"
              >
                UP Board Class 10 &amp; 12 PYQ, Model Papers &amp; Question Bank (Hindi Medium)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Direct pages for trending board exam searches — 2025, 2026, 2027 papers &amp; subject-wise notes.
              </p>
            </div>
            <a
              href="/search"
              onClick={(e) => handleSeoAnchorClick(e, '/search')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <span>All Smart Search</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {SEO_LANDING_PAGES.map((p) => (
              <a
                key={p.path}
                href={p.path}
                onClick={(e) => handleSeoAnchorClick(e, p.path)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-400 px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 flex items-center justify-between gap-2 transition-colors"
              >
                <span className="truncate">{p.navLabel}</span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                  {p.shortTag}
                </span>
              </a>
            ))}
          </div>
        </section>

        {/* 7. CLEAN PLATFORM QUICK ACCESS & ADMIN PORTAL STRIP (Uncluttered Secondary Access) */}
        <section
          aria-label="5-Year PYQ Explorer, Admin Portal & Backend Status"
          className={`rounded-2xl bg-white/90 dark:bg-slate-900/90 p-4 space-y-3 ${highContrastCardBorder}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenStudentWorkspace('normal', 'pyq')}
                className="min-h-10 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>5-Year PYQ Explorer</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenStudentWorkspace('normal', 'notes')}
                className="min-h-10 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Notes &amp; PDF Reader</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenStudentWorkspace('normal', 'profile', { profileTab: 'rewards' })
                }
                className="min-h-10 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/70 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Daily Coins &amp; Rewards</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(isVerifiedAdmin ? 'admin' : 'admin-login')}
              className="min-h-10 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>{isVerifiedAdmin ? 'Open Admin Panel' : 'Admin Login'}</span>
            </button>
          </div>

          <details className="text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200/80 dark:border-slate-800 pt-2.5">
            <summary className="cursor-pointer font-medium hover:text-slate-900 dark:hover:text-slate-100 select-none">
              Backend &amp; Accessibility Readiness ({health ? `${health.services.filter((s) => s.connected).length}/${health.services.length} services connected` : 'checking...'})
            </summary>
            <div className="mt-2.5 overflow-x-auto">
              {healthError && (
                <p role="alert" className="text-red-700 dark:text-red-400">
                  Backend status unavailable: {healthError}
                </p>
              )}
              {health && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-1.5 pr-3">Service</th>
                      <th className="py-1.5 pr-3">Status</th>
                      <th className="py-1.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {health.services.map((svc) => (
                      <tr key={svc.key} className="border-b border-slate-100 dark:border-slate-800/70 last:border-b-0">
                        <td className="py-1.5 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {svc.name}
                        </td>
                        <td className="py-1.5 pr-3 font-mono whitespace-nowrap">
                          {svc.connected ? 'Connected' : 'Pending'}
                        </td>
                        <td className="py-1.5">{svc.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </details>
        </section>

        {/* Bottom Home Feed Responsive Banner (320x50 mobile / 468x60 tablet / 728x90 desktop) */}
        <HomeBottomAdSlot />
      </div>

      {/* SEARCH MODAL */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search VidyaSetu study materials"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center p-4 pt-16"
        >
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                खोजें (Search Class {selectedClass} Materials)
              </h2>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search dialog"
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="विषय, नोट्स, PDF या मॉक टेस्ट खोजें..."
              className="w-full min-h-11 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchableItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  कोई परिणाम नहीं मिला। कृपया दूसरा शब्द आज़माएँ या Subjects खोलें।
                </p>
              ) : (
                searchableItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onOpen}
                    className="w-full py-2.5 px-2 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.kind} · {item.subtitle}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* STUDY REMINDERS & STUDY PLAN DRAWER */}
      {remindersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Study Reminders and Planner"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  सूचनाएँ, परीक्षा तिथियाँ और रिमाइंडर
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  अपना स्टडी प्लान जोड़ें या पूर्ण करें, अथवा पूरा अलर्ट हब खोलें।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRemindersOpen(false)}
                aria-label="Close reminders dialog"
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3.5 py-2.5 text-xs">
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                {publicExamAlerts.length > 0
                  ? `${publicExamAlerts.length} published exam/board alert(s) available`
                  : 'View Exam Alerts, Important Dates & Smart Reminders'}
                {unreadNotificationsCount > 0 ? ` · ${unreadNotificationsCount} unread` : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setRemindersOpen(false);
                  onOpenStudentWorkspace('normal', 'notifications');
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
              >
                Open Alerts &amp; Dates Hub →
              </button>
            </div>

            {!user ? (
              <div className="rounded-2xl bg-sky-50 dark:bg-slate-950 border border-sky-200 dark:border-slate-800 p-4 space-y-3 text-center">
                <p className="text-sm text-slate-800 dark:text-slate-200">
                  स्टडी प्लान और रिमाइंडर सेव करने के लिए अपने छात्र खाते में साइन इन करें।
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRemindersOpen(false);
                    onOpenStudentWorkspace('normal', 'profile', { profileTab: 'dashboard' });
                  }}
                  className="min-h-11 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                >
                  छात्र लॉगिन खोलें →
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={(e) => void handleCreateStudyPlan(e)} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={newPlanTitle}
                      onChange={(e) => setNewPlanTitle(e.target.value)}
                      placeholder="जैसे: गणित - अध्याय 7 की पुनरावृत्ति"
                      className="sm:col-span-2 min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="date"
                      value={newPlanDate}
                      onChange={(e) => setNewPlanDate(e.target.value)}
                      aria-label="Target study date"
                      className="min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={planBusy}
                    className="w-full min-h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {planBusy ? 'सेव हो रहा है...' : '+ नया स्टडी प्लान जोड़ें'}
                  </button>
                  {planFeedback && (
                    <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">
                      {planFeedback}
                    </p>
                  )}
                </form>

                <div className="space-y-2 pt-2">
                  {studyPlans.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                      अभी कोई स्टडी प्लान नहीं जोड़ा गया है।
                    </p>
                  ) : (
                    studyPlans.map((plan) => {
                      const badge = formatUpcomingStudyPlanDate(plan.targetDate);
                      return (
                        <div
                          key={plan.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-semibold truncate ${
                                plan.completed
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {plan.title}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {badge.dateLabel}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={planBusy}
                            onClick={() => void handleTogglePlanComplete(plan)}
                            className="min-h-9 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer shrink-0"
                          >
                            {plan.completed ? 'फिर खोलें' : 'पूर्ण करें'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
