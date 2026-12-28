import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  CheckSquare,
  ClipboardCheck,
  FileText,
  FileWarning,
  Film,
  FolderTree,
  Globe,
  GraduationCap,
  HardDriveUpload,
  Headphones,
  HelpCircle,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Plug,
  Repeat,
  ScanText,
  ScrollText,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  fetchAdminActivityLogs,
  fetchAdminAnnouncements,
  fetchAdminAssets,
  fetchAdminAudioLessons,
  fetchAdminBoards,
  fetchAdminChapters,
  fetchAdminClasses,
  fetchAdminNotes,
  fetchAdminOverview,
  fetchAdminPdfDocuments,
  fetchAdminPdfErrorAlerts,
  fetchAdminPyqs,
  fetchAdminQuestionPapers,
  fetchAdminRepeatedClusters,
  fetchAdminSettings,
  fetchAdminStreams,
  fetchAdminStudents,
  fetchAdminSubjects,
  fetchAdminTeam,
  fetchAdminTests,
  fetchAdminTopics,
  initDefaultBoards,
  type EnrichedStudentRecord,
} from '../../services/apiClient.ts';
import { canManageAdmins, canManageAppSettings, canManageStudents } from '../../shared/domain/rbac.ts';
import type {
  AdminActivityLog,
  AdminDashboardStats,
  AdminRole,
  AdminUserProfile,
  AppSettingsRecord,
  PracticeTest,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import type { AdminAnnouncementRecord } from '../../shared/types/notifications.ts';
import type { AiAdminChatResponse, AiNavigationIntent } from '../../shared/types/aiAdmin.ts';
import { executeJarvisScreenActions } from '../../services/jarvisScreenController.ts';
import { Button } from '../design-system/Button.tsx';
import { AdminAuthGate } from '../admin/AdminAuthGate.tsx';
import {
  AudioContentManager,
  NotesManager,
  PyqManager,
  QuestionPaperManager,
  RepeatedQuestionManager,
  type ContentDataBundle,
} from '../admin/AdminContentManagers.tsx';
import {
  BoardManager,
  ChapterManager,
  ClassManager,
  StreamManager,
  SubjectManager,
  TopicManager,
} from '../admin/AdminCurriculumManagers.tsx';
import {
  AuditLogsManager,
  PublishingWorkflowManager,
  StudentManager,
} from '../admin/AdminOperationsManagers.tsx';
import { AdminOverviewSection } from '../admin/AdminOverviewSection.tsx';
import { AdminQuotaSaverCard } from '../admin/AdminQuotaSaverCard.tsx';
import { AdminPdfErrorAlertsManager } from '../admin/AdminPdfErrorAlertsManager.tsx';
import { PdfDocumentsManager } from '../admin/AdminPdfLibraryManager.tsx';
import {
  AdminTeamManager,
  AppSettingsManager,
  AssetsManager,
  TestsManager,
} from '../admin/AdminTestsAndAssetsManagers.tsx';
import { AdminAiManager } from '../admin/AdminAiManager.tsx';
import { AdminAnnouncementsManager } from '../admin/AdminAnnouncementsManager.tsx';
import { AdsterraDashboardHub } from '../admin/AdsterraDashboardHub.tsx';
import { AdminAdControlsManager } from '../admin/AdminAdControlsManager.tsx';
import { AdminSeoManager } from '../admin/AdminSeoManager.tsx';
import { IntegrationCenterHub } from '../admin/IntegrationCenter/IntegrationCenterHub.tsx';
import { JarvisFloatingHud } from '../admin/JarvisFloatingHud.tsx';
import { PersonalAdminAiAgent } from '../admin/PersonalAdminAiAgent.tsx';
import { VideoControlCenterHub } from '../admin/VideoMediaControlCenter/VideoControlCenterHub.tsx';
import { PWAInstallButton } from '../pwa/PWAInstallAndOffline.tsx';

type AdminModuleId =
  | 'overview'
  | 'boards'
  | 'classes'
  | 'streams'
  | 'subjects'
  | 'chapters'
  | 'topics'
  | 'notes'
  | 'pdf_docs'
  | 'pdf_errors'
  | 'pyqs'
  | 'papers'
  | 'repeated'
  | 'audio'
  | 'video_media'
  | 'tests'
  | 'announcements'
  | 'assets'
  | 'publishing'
  | 'students'
  | 'team'
  | 'ai_management'
  | 'personal_ai'
  | 'integrations'
  | 'adsterra_revenue'
  | 'ad_controls'
  | 'seo_management'
  | 'settings'
  | 'logs';

interface ModuleNavItem {
  id: AdminModuleId;
  label: string;
  group: 'overview' | 'curriculum' | 'content' | 'operations';
  icon: typeof LayoutDashboard;
  isAllowed?: (role: AdminRole) => boolean;
}

const ADMIN_NAV_ITEMS: ModuleNavItem[] = [
  { id: 'overview', label: 'Dashboard', group: 'overview', icon: LayoutDashboard },
  { id: 'boards', label: 'Boards', group: 'curriculum', icon: Layers },
  { id: 'classes', label: 'Classes (10 & 12)', group: 'curriculum', icon: GraduationCap },
  { id: 'streams', label: 'Streams', group: 'curriculum', icon: FolderTree },
  { id: 'subjects', label: 'Subjects', group: 'curriculum', icon: BookOpen },
  { id: 'chapters', label: 'Chapters', group: 'curriculum', icon: ListChecks },
  { id: 'topics', label: 'Topics', group: 'curriculum', icon: FileText },
  { id: 'notes', label: 'Notes & PDF/DOCX', group: 'content', icon: ScrollText },
  { id: 'pdf_docs', label: 'PDF Library & OCR', group: 'content', icon: ScanText },
  { id: 'pdf_errors', label: 'PDF Doctor Bot & Alerts', group: 'operations', icon: FileWarning },
  { id: 'pyqs', label: 'PYQ Bank', group: 'content', icon: HelpCircle },
  { id: 'papers', label: 'Question Papers', group: 'content', icon: FileText },
  { id: 'repeated', label: 'Repeated Qs', group: 'content', icon: Repeat },
  { id: 'audio', label: 'Audio Lessons', group: 'content', icon: Headphones },
  { id: 'video_media', label: 'Video & Media', group: 'content', icon: Film },
  { id: 'tests', label: 'Practice Tests', group: 'content', icon: ClipboardCheck },
  { id: 'announcements', label: 'Alerts & Exam Dates', group: 'operations', icon: Bell },
  { id: 'assets', label: 'File Storage', group: 'operations', icon: HardDriveUpload },
  { id: 'publishing', label: 'Publishing & QC', group: 'operations', icon: CheckSquare },
  {
    id: 'students',
    label: 'Students',
    group: 'operations',
    icon: Users,
    isAllowed: canManageStudents,
  },
  {
    id: 'team',
    label: 'Admin Roles',
    group: 'operations',
    icon: ShieldCheck,
    isAllowed: canManageAdmins,
  },
  {
    id: 'ai_management',
    label: 'AI Management',
    group: 'operations',
    icon: Sparkles,
  },
  {
    id: 'personal_ai',
    label: 'Personal Admin AI',
    group: 'operations',
    icon: Bot,
  },
  {
    id: 'integrations',
    label: 'Integration Center',
    group: 'operations',
    icon: Plug,
  },
  {
    id: 'adsterra_revenue',
    label: 'Monetization · Adsterra',
    group: 'operations',
    icon: TrendingUp,
  },
  {
    id: 'seo_management',
    label: 'SEO & Search',
    group: 'operations',
    icon: Globe,
    isAllowed: canManageAppSettings,
  },
  {
    id: 'ad_controls',
    label: 'Ad Controls (On/Off)',
    group: 'operations',
    icon: Sliders,
    isAllowed: canManageAppSettings,
  },
  {
    id: 'settings',
    label: 'App Settings',
    group: 'operations',
    icon: Sliders,
    isAllowed: canManageAppSettings,
  },
  { id: 'logs', label: 'Activity Logs', group: 'operations', icon: Activity },
];

interface AdminPanelProps {
  highContrast: boolean;
  embedded?: boolean;
  theme?: 'light' | 'dark';
  textScale?: 'standard' | 'large' | 'xlarge';
  onSetTheme?: (nextTheme: 'light' | 'dark') => void;
  onSetTextScale?: (nextScale: 'standard' | 'large' | 'xlarge') => void;
  onToggleHighContrast?: (next?: boolean) => void;
  onAnnounce: (msg: string) => void;
  onReturnStudent?: () => void;
  onOpenStudentWorkspace?: (target: {
    view: 'landing' | 'normal' | 'audio';
    section?: string;
    filterClassLevel?: 10 | 12;
  }) => void;
}

export function AdminPanel({
  highContrast,
  embedded = false,
  theme = 'light',
  textScale = 'standard',
  onSetTheme,
  onSetTextScale,
  onToggleHighContrast,
  onAnnounce,
  onReturnStudent,
  onOpenStudentWorkspace,
}: AdminPanelProps) {
  const { adminProfile, adminChecked, getFreshToken, logout, authBusy } = useAuth();
  const [activeModule, setActiveModule] = useState<AdminModuleId>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [bundle, setBundle] = useState<ContentDataBundle>({
    boards: [],
    classes: [],
    streams: [],
    subjects: [],
    chapters: [],
    topics: [],
    notes: [],
    pdfDocuments: [],
    pyqs: [],
    papers: [],
    clusters: [],
    audioLessons: [],
  });
  const [tests, setTests] = useState<Array<PracticeTest & { questionCount?: number }>>([]);
  const [announcements, setAnnouncements] = useState<AdminAnnouncementRecord[]>([]);
  const [assets, setAssets] = useState<UploadedAssetRecord[]>([]);
  const [students, setStudents] = useState<EnrichedStudentRecord[]>([]);
  const [team, setTeam] = useState<AdminUserProfile[]>([]);
  const [settings, setSettings] = useState<AppSettingsRecord | null>(null);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [initializingDefaults, setInitializingDefaults] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [activeToken, setActiveToken] = useState<string>('');
  const [openPdfErrors, setOpenPdfErrors] = useState(0);
  const [moduleFlash, setModuleFlash] = useState(false);
  const [requestedAiTab, setRequestedAiTab] = useState<string | undefined>(undefined);
  const [jarvisSharedSession, setJarvisSharedSession] = useState<{
    conversationId?: string;
    lastReply?: string;
    lastActionHint?: string;
    expandHud?: boolean;
  }>({});

  const handleFeedback = useCallback(
    (msg: string, isError = false) => {
      const safeMsg =
        typeof msg === 'string' && msg.trim()
          ? msg
          : isError
          ? 'Action failed.'
          : 'Completed.';
      setFeedback({ text: safeMsg, isError });
      onAnnounce(safeMsg);
    },
    [onAnnounce]
  );

  const refreshAllData = useCallback(async () => {
    if (!adminProfile) return;
    const token = await getFreshToken();
    if (!token) return;
    setActiveToken(token);
    setLoading(true);
    try {
      const [
        overviewRes,
        boardsRes,
        classesRes,
        streamsRes,
        subjectsRes,
        chaptersRes,
        topicsRes,
        notesRes,
        pdfDocsRes,
        pyqsRes,
        papersRes,
        clustersRes,
        audioRes,
        testsRes,
        announcementsRes,
        assetsRes,
        settingsRes,
        studentsRes,
        teamRes,
        logsRes,
        pdfErrRes,
      ] = await Promise.all([
        fetchAdminOverview(token),
        fetchAdminBoards(token),
        fetchAdminClasses(token),
        fetchAdminStreams(token),
        fetchAdminSubjects(token),
        fetchAdminChapters(token),
        fetchAdminTopics(token),
        fetchAdminNotes(token),
        fetchAdminPdfDocuments(token),
        fetchAdminPyqs(token),
        fetchAdminQuestionPapers(token),
        fetchAdminRepeatedClusters(token),
        fetchAdminAudioLessons(token),
        fetchAdminTests(token),
        fetchAdminAnnouncements(token).catch(() => ({ announcements: [] as AdminAnnouncementRecord[] })),
        fetchAdminAssets(token),
        fetchAdminSettings(token),
        canManageStudents(adminProfile.role)
          ? fetchAdminStudents(token)
          : Promise.resolve({ students: [] as EnrichedStudentRecord[] }),
        canManageAdmins(adminProfile.role)
          ? fetchAdminTeam(token)
          : Promise.resolve({ admins: [] as AdminUserProfile[] }),
        fetchAdminActivityLogs(token),
        fetchAdminPdfErrorAlerts(token, { status: 'open' }).catch(() => null),
      ]);

      setStats(overviewRes);
      if (pdfErrRes) {
        setOpenPdfErrors(pdfErrRes.summary.openCount);
      }
      setBundle({
        boards: boardsRes.boards,
        classes: classesRes.classes,
        streams: streamsRes.streams,
        subjects: subjectsRes.subjects,
        chapters: chaptersRes.chapters,
        topics: topicsRes.topics,
        notes: notesRes.notes,
        pdfDocuments: pdfDocsRes.pdfDocuments,
        pyqs: pyqsRes.pyqs,
        papers: papersRes.papers,
        clusters: clustersRes.clusters,
        audioLessons: audioRes.audioLessons,
      });
      setTests(testsRes.tests);
      setAnnouncements(announcementsRes.announcements);
      setAssets(assetsRes.assets);
      setSettings(settingsRes.settings);
      setStudents(studentsRes.students);
      setTeam(teamRes.admins);
      setLogs(logsRes.logs);
    } catch (err: unknown) {
      handleFeedback(
        err instanceof Error ? err.message : 'Unable to load admin workspace data.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, [adminProfile, getFreshToken, handleFeedback]);

  useEffect(() => {
    if (adminProfile) {
      void refreshAllData();
    }
  }, [adminProfile, refreshAllData]);

  const handleInitDefaults = async () => {
    const token = await getFreshToken();
    if (!token) return;
    setInitializingDefaults(true);
    try {
      const res = await initDefaultBoards(token);
      handleFeedback(
        `Initialized ${res.createdBoards} boards and ${res.createdStreams} Class 10/12 streams in Firestore.`
      );
      await refreshAllData();
    } catch (err: unknown) {
      handleFeedback(
        err instanceof Error ? err.message : 'Failed to initialize default boards.',
        true
      );
    } finally {
      setInitializingDefaults(false);
    }
  };

  const visibleNavItems = adminProfile
    ? ADMIN_NAV_ITEMS.filter(
        (item) => !item.isAllowed || item.isAllowed(adminProfile.role)
      )
    : [];

  const activeNav = visibleNavItems.find((n) => n.id === activeModule) ?? visibleNavItems[0];

  const selectModule = useCallback(
    (id: AdminModuleId) => {
      setActiveModule(id);
      setMobileDrawerOpen(false);
      const label = ADMIN_NAV_ITEMS.find((n) => n.id === id)?.label ?? id;
      onAnnounce(`Opened Admin module: ${label}.`);
    },
    [onAnnounce]
  );

  const handleNavigateIntentDirect = useCallback(
    (intent: AiNavigationIntent) => {
      if (intent.targetArea === 'admin_module' && intent.moduleId) {
        const found = visibleNavItems.find((n) => n.id === intent.moduleId);
        if (found) {
          selectModule(found.id);
          setModuleFlash(true);
          setTimeout(() => setModuleFlash(false), 1150);
          handleFeedback(`VIDYA AI switched screen to ${found.label}.`);
        } else {
          handleFeedback(`Your admin role does not grant access to ${intent.moduleId}.`, true);
        }
      } else if (onOpenStudentWorkspace) {
        onOpenStudentWorkspace({
          view: intent.studentView || 'normal',
          section: intent.studentSection,
          filterClassLevel: intent.filterClassLevel,
        });
      } else {
        onReturnStudent?.();
      }
    },
    [handleFeedback, onOpenStudentWorkspace, onReturnStudent, selectModule, visibleNavItems]
  );

  const handleAiCommandExecuted = useCallback(
    (res: AiAdminChatResponse, autoNavigate = true) => {
      setJarvisSharedSession({
        conversationId: res.conversationId,
        lastReply: res.reply,
        lastActionHint: res.uiActions?.map((a) => a.label).join(' · ') || '',
        expandHud: Boolean(res.navigationIntent && autoNavigate),
      });

      if (res.refreshRequired) {
        void refreshAllData();
      }

      const willNavigateAway = Boolean(
        res.navigationIntent &&
          autoNavigate &&
          !(res.navigationIntent.targetArea === 'admin_module' && res.navigationIntent.moduleId === activeModule)
      );

      if (res.navigationIntent && autoNavigate) {
        const navTarget = res.navigationIntent;
        setTimeout(() => {
          handleNavigateIntentDirect(navTarget);
        }, activeModule === 'personal_ai' ? 280 : 120);
      }

      if (res.uiActions && res.uiActions.length > 0) {
        setTimeout(() => {
          void executeJarvisScreenActions(res.uiActions, {
            onSetTheme,
            onSetTextScale,
            onToggleHighContrast,
            onRefreshData: refreshAllData,
            onSwitchAiTab: (tabId) => {
              setRequestedAiTab(tabId);
              if (activeModule !== 'personal_ai') {
                selectModule('personal_ai');
              }
            },
          }).then((executed) => {
            if (executed.length > 0) {
              const summary = executed.join(' · ');
              setJarvisSharedSession((prev) => ({
                ...prev,
                lastActionHint: summary,
              }));
              handleFeedback(`VIDYA AI executed on screen: ${summary}`);
            }
          });
        }, willNavigateAway ? 480 : 90);
      }
    },
    [
      activeModule,
      handleFeedback,
      handleNavigateIntentDirect,
      onSetTextScale,
      onSetTheme,
      onToggleHighContrast,
      refreshAllData,
      selectModule,
    ]
  );

  if (!adminChecked || !adminProfile) {
    return <AdminAuthGate highContrast={highContrast} onReturnStudent={onReturnStudent} />;
  }

  return (
    <div
      className={
        embedded
          ? 'space-y-4 overflow-x-hidden'
          : 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 pb-24 md:pb-8 overflow-x-hidden space-y-5'
      }
    >
      {/* Compact Admin Header (Mobile App-Like Bar) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] font-mono text-blue-700 dark:text-blue-400 truncate">
            Admin CMS · {adminProfile.email} ({adminProfile.role})
          </p>
          {embedded ? (
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 truncate">
              {activeNav.label}
            </h2>
          ) : (
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 truncate">
              {activeNav.label}
            </h1>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeModule !== 'personal_ai' && (
            <Button
              type="button"
              variant="primary"
              onClick={() => selectModule('personal_ai')}
            >
              <Bot className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Ask VIDYA AI</span>
            </Button>
          )}
          {!embedded && <PWAInstallButton compact />}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open all admin modules"
            className="md:hidden inline-flex items-center gap-1.5 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
            <span>Modules</span>
          </button>
          {!embedded && (
            <Button variant="secondary" onClick={() => void logout()} disabled={authBusy}>
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          )}
        </div>
      </div>

      {/* Inline Mobile Quick-Switch Strip when embedded inside Profile */}
      {embedded && (
        <div
          aria-label="Quick admin modules"
          className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const selected = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectModule(item.id)}
                aria-current={selected ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 min-h-10 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selected
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
                {item.id === 'pdf_errors' && openPdfErrors > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums leading-none">
                    {openPdfErrors}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Operation Feedback Banner */}
      {feedback && (
        <div
          role={feedback.isError ? 'alert' : 'status'}
          className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm ${
            feedback.isError
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
              : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Desktop Sidebar + Workspace Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        <aside className="hidden md:block md:col-span-3 lg:col-span-3 sticky top-4">
          <nav
            aria-label="Admin portal modules"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1"
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const selected = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectModule(item.id)}
                  aria-current={selected ? 'page' : undefined}
                  className={`w-full text-left flex items-center gap-2.5 min-h-11 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                    selected
                      ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate flex-1">{item.label}</span>
                  {item.id === 'pdf_errors' && openPdfErrors > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums shrink-0">
                      {openPdfErrors}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <section
          id="admin-workspace-content"
          className={`md:col-span-9 min-w-0 rounded-xl transition-shadow ${
            moduleFlash ? 'jarvis-module-flash' : ''
          }`}
        >
          {activeModule === 'overview' && (
            <div className="space-y-6">
              {openPdfErrors > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-red-900 dark:text-red-200">
                    <FileWarning className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-bold">
                        {openPdfErrors} broken PDF alert{openPdfErrors > 1 ? 's' : ''} mili hain!
                      </p>
                      <p className="text-xs opacity-90">
                        Kuch PDFs open nahi hui hain — reason dekhein, Replace karein ya Delete karein.
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => selectModule('pdf_errors')}
                  >
                    Dekhein / Fix Karein
                  </Button>
                </div>
              )}
              <AdminQuotaSaverCard
                getFreshToken={getFreshToken}
                onAnnounce={onAnnounce}
              />
              <AdminOverviewSection
                highContrast={highContrast}
                token={activeToken}
                stats={stats}
                loading={loading}
                initializingDefaults={initializingDefaults}
                onInitializeDefaults={() => void handleInitDefaults()}
                onRefresh={() => void refreshAllData()}
                onSelectModule={(id) => selectModule(id as AdminModuleId)}
                onFeedback={handleFeedback}
              />
            </div>
          )}
          {activeModule === 'boards' && (
            <BoardManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'classes' && (
            <ClassManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'streams' && (
            <StreamManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'subjects' && (
            <SubjectManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'chapters' && (
            <ChapterManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'topics' && (
            <TopicManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'notes' && (
            <NotesManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              maxUploadMegabytes={settings?.maxUploadMegabytes}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'pdf_docs' && (
            <PdfDocumentsManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              maxUploadMegabytes={settings?.maxUploadMegabytes}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'pdf_errors' && (
            <AdminPdfErrorAlertsManager
              highContrast={highContrast}
              token={activeToken}
              onRefreshAll={refreshAllData}
              onFeedback={handleFeedback}
              onCountChange={setOpenPdfErrors}
            />
          )}
          {activeModule === 'pyqs' && (
            <PyqManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'papers' && (
            <QuestionPaperManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              maxUploadMegabytes={settings?.maxUploadMegabytes}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'repeated' && (
            <RepeatedQuestionManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'audio' && (
            <AudioContentManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              maxUploadMegabytes={settings?.maxUploadMegabytes}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'video_media' && (
            <VideoControlCenterHub
              token={activeToken}
              adminRole={adminProfile.role}
              boards={bundle.boards}
              streams={bundle.streams}
              subjects={bundle.subjects}
              chapters={bundle.chapters}
              topics={bundle.topics}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'tests' && (
            <TestsManager
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              data={bundle}
              tests={tests}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'announcements' && (
            <AdminAnnouncementsManager
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              data={bundle}
              announcements={announcements}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'assets' && (
            <AssetsManager
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              data={bundle}
              assets={assets}
              maxUploadMegabytes={settings?.maxUploadMegabytes}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'publishing' && (
            <PublishingWorkflowManager
              highContrast={highContrast}
              token={activeToken}
              data={bundle}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'students' && (
            <StudentManager
              highContrast={highContrast}
              token={activeToken}
              students={students}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'team' && (
            <AdminTeamManager
              highContrast={highContrast}
              token={activeToken}
              currentAdminUid={adminProfile.uid}
              currentAdminRole={adminProfile.role}
              admins={team}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'ai_management' && (
            <AdminAiManager
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'personal_ai' && (
            <PersonalAdminAiAgent
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              data={bundle}
              tests={tests}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
              screenContextMeta={{
                activeModule,
                activeModuleLabel: activeNav.label,
                currentView: 'admin',
                theme,
                textScale,
                highContrast,
              }}
              requestedTab={requestedAiTab}
              onConsumeRequestedTab={() => setRequestedAiTab(undefined)}
              onAiCommandExecuted={handleAiCommandExecuted}
              onNavigateIntent={handleNavigateIntentDirect}
            />
          )}
          {activeModule === 'integrations' && (
            <IntegrationCenterHub
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'adsterra_revenue' && (
            <AdsterraDashboardHub
              highContrast={highContrast}
              token={activeToken}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'seo_management' && (
            <AdminSeoManager
              highContrast={highContrast}
              token={activeToken}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'ad_controls' && (
            <AdminAdControlsManager
              highContrast={highContrast}
              token={activeToken}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'settings' && (
            <AppSettingsManager
              key={settings?.updatedAt ?? 'default-settings'}
              highContrast={highContrast}
              token={activeToken}
              adminRole={adminProfile.role}
              settings={settings}
              onRefresh={refreshAllData}
              onFeedback={handleFeedback}
            />
          )}
          {activeModule === 'logs' && <AuditLogsManager highContrast={highContrast} logs={logs} />}
        </section>
      </div>

      {/* Persistent Cross-Screen JARVIS Floating Mini-HUD (standalone admin view only) */}
      {!embedded && activeToken && activeModule !== 'personal_ai' && (
        <JarvisFloatingHud
          token={activeToken}
          activeModuleLabel={activeNav.label}
          screenContextMeta={{
            activeModule,
            activeModuleLabel: activeNav.label,
            currentView: 'admin',
            theme,
            textScale,
            highContrast,
          }}
          sharedConversationId={jarvisSharedSession.conversationId}
          sharedLastReply={jarvisSharedSession.lastReply}
          sharedActionHint={jarvisSharedSession.lastActionHint}
          defaultExpanded={jarvisSharedSession.expandHud}
          onExpandFullConsole={() => selectModule('personal_ai')}
          onFeedback={handleFeedback}
          onAiCommandExecuted={handleAiCommandExecuted}
          onNavigateIntent={handleNavigateIntentDirect}
        />
      )}

      {/* Mobile App-Like Bottom Tab Bar (standalone admin view only) */}
      {!embedded && (
        <nav
          aria-label="Mobile admin quick navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
        >
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'subjects', label: 'Subjects', icon: BookOpen },
              { id: 'notes', label: 'Notes', icon: ScrollText },
              { id: 'tests', label: 'Tests', icon: ClipboardCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeModule === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectModule(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  active
                    ? 'text-blue-700 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-expanded={mobileDrawerOpen}
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
            <span>More</span>
          </button>
        </nav>
      )}

      {/* Mobile Slide-Up All Modules Sheet */}
      {mobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All Admin Modules"
          className="md:hidden fixed inset-0 z-50 bg-black/50 flex items-end"
        >
          <div className="w-full max-h-[82vh] overflow-y-auto rounded-t-2xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                All Admin Modules
              </h2>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close modules drawer"
                className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 pb-4">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const selected = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectModule(item.id)}
                    className={`flex items-center gap-2.5 min-h-12 px-3 py-2 rounded-xl border text-left text-xs font-medium cursor-pointer ${
                      selected
                        ? 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate flex-1">{item.label}</span>
                    {item.id === 'pdf_errors' && openPdfErrors > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums shrink-0">
                        {openPdfErrors}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
