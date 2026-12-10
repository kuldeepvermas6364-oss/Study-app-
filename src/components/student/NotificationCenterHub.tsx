import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  History,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  clearStudentNotificationsInbox,
  createStudentStudyPlan,
  createStudentStudyReminder,
  deleteStudentNotificationItem,
  deleteStudentStudyReminder,
  fetchPublicExamAlerts,
  fetchStudentNotificationsBundle,
  fetchStudentStudyPlans,
  markAllStudentNotificationsAsRead,
  markStudentNotificationAsRead,
  updateStudentStudyReminder,
} from '../../services/apiClient.ts';
import {
  ALL_NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  REMINDER_CATEGORY_LABELS,
  formatAccessibleDateTime,
  formatVerificationBadgeLabel,
  sanitizeNotificationDestinationUrl,
} from '../../shared/domain/notifications.ts';
import type { StudyPlanItem } from '../../shared/types/academic.ts';
import type { StudentSectionId } from '../../shared/types/accessibility.ts';
import type {
  ExamAlertView,
  NotificationActionTarget,
  NotificationCategory,
  NotificationStatusFilter,
  ReminderCategory,
  ReminderExecutionHistoryItem,
  ReminderFrequency,
  SmartStudyReminder,
  StudentNotificationPreferences,
  StudentNotificationRecord,
} from '../../shared/types/notifications.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

export type NotificationHubTab = 'inbox' | 'exam_alerts' | 'reminders';

interface NotificationCenterHubProps {
  highContrast: boolean;
  mode: 'normal' | 'audio';
  language?: 'en-IN' | 'hi-IN';
  initialTab?: NotificationHubTab;
  onSelectSection: (section: StudentSectionId) => void;
  onOpenActionTarget?: (target: NotificationActionTarget) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onUnreadCountChange?: (count: number) => void;
}

const PRIORITY_BADGES: Record<string, string> = {
  essential_account:
    'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
  urgent:
    'bg-red-100 text-red-900 border-red-300 dark:bg-red-950/60 dark:text-red-200 dark:border-red-800',
  important:
    'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  standard:
    'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
};

export function NotificationCenterHub({
  highContrast,
  mode,
  language = 'en-IN',
  initialTab = 'inbox',
  onSelectSection,
  onOpenActionTarget,
  onAnnounce,
  onUnreadCountChange,
}: NotificationCenterHubProps) {
  const { user, getFreshToken } = useAuth();
  const isHindi = language === 'hi-IN';

  const [activeTab, setActiveTab] = useState<NotificationHubTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState<NotificationStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | NotificationCategory>('all');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<StudentNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [examAlerts, setExamAlerts] = useState<ExamAlertView[]>([]);
  const [reminders, setReminders] = useState<SmartStudyReminder[]>([]);
  const [reminderHistory, setReminderHistory] = useState<ReminderExecutionHistoryItem[]>([]);
  const [prefs, setPrefs] = useState<StudentNotificationPreferences | null>(null);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [expandedHistoryAlertId, setExpandedHistoryAlertId] = useState<string | null>(null);

  // Smart Study Reminder Form State
  const [editingReminderId, setEditingReminderId] = useState<string | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remNotes, setRemNotes] = useState('');
  const [remCategory, setRemCategory] = useState<ReminderCategory>('daily_study');
  const [remFrequency, setRemFrequency] = useState<ReminderFrequency>('daily');
  const [remDate, setRemDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remTime, setRemTime] = useState('18:00');
  const [remStudyPlanId, setRemStudyPlanId] = useState('');
  const [alsoCreateStudyPlan, setAlsoCreateStudyPlan] = useState(false);
  const [savingReminder, setSavingReminder] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const publicRes = await fetchPublicExamAlerts().catch(() => ({ alerts: [] as ExamAlertView[] }));
      if (!user) {
        setNotifications([]);
        setUnreadCount(0);
        setExamAlerts(publicRes.alerts);
        setReminders([]);
        setReminderHistory([]);
        setStudyPlans([]);
        onUnreadCountChange?.(0);
        return;
      }

      const token = await getFreshToken().catch(() => null);
      if (!token) {
        setExamAlerts(publicRes.alerts);
        return;
      }

      const [bundle, plansRes] = await Promise.all([
        fetchStudentNotificationsBundle(token),
        fetchStudentStudyPlans(token).catch(() => ({ plans: [] as StudyPlanItem[] })),
      ]);
      setNotifications(bundle.notifications);
      setUnreadCount(bundle.unreadCount);
      setExamAlerts(bundle.examAlerts.length > 0 ? bundle.examAlerts : publicRes.alerts);
      setReminders(bundle.reminders);
      setReminderHistory(bundle.reminderHistory);
      setPrefs(bundle.preferences);
      setStudyPlans(plansRes.plans);
      onUnreadCountChange?.(bundle.unreadCount);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [user, getFreshToken, onUnreadCountChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      if (statusFilter === 'unread' && item.isRead) return false;
      if (statusFilter === 'read' && !item.isRead) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      return true;
    });
  }, [notifications, statusFilter, categoryFilter]);

  const handleMarkRead = async (item: StudentNotificationRecord) => {
    if (item.isRead || !user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await markStudentNotificationAsRead(token, item.id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => {
        const next = Math.max(0, c - 1);
        onUnreadCountChange?.(next);
        return next;
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await markAllStudentNotificationsAsRead(token);
      const nowIso = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
      setUnreadCount(0);
      onUnreadCountChange?.(0);
      setFeedbackMsg('All inbox notifications marked as read.');
      onAnnounce('All inbox notifications marked as read.', 'navigation');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark all as read.');
    }
  };

  const handleDeleteNotification = async (id: string) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await deleteStudentNotificationItem(token, id);
      const target = notifications.find((n) => n.id === id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (target && !target.isRead) {
        setUnreadCount((c) => {
          const next = Math.max(0, c - 1);
          onUnreadCountChange?.(next);
          return next;
        });
      }
      setFeedbackMsg('Notification removed.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete notification.');
    }
  };

  const handleClearInbox = async () => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await clearStudentNotificationsInbox(token);
      setClearConfirmOpen(false);
      await loadData();
      setFeedbackMsg('Optional inbox cleared. Essential account notices remain preserved.');
      onAnnounce('Optional notification inbox cleared.', 'navigation');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear inbox.');
    }
  };

  const handleOpenTarget = async (item: StudentNotificationRecord) => {
    if (!item.isRead) {
      await handleMarkRead(item);
    }
    if (!item.actionTarget) return;
    if (item.actionTarget.type === 'open_exam_alert') {
      setActiveTab('exam_alerts');
      return;
    }
    if (item.actionTarget.type === 'open_settings') {
      onSelectSection('settings');
      return;
    }
    if (item.actionTarget.type === 'open_planner') {
      setActiveTab('reminders');
      return;
    }
    if (onOpenActionTarget) {
      onOpenActionTarget(item.actionTarget);
      return;
    }
    if (item.actionTarget.section) {
      onSelectSection(item.actionTarget.section);
    }
  };

  const resetReminderForm = () => {
    setEditingReminderId(null);
    setRemTitle('');
    setRemNotes('');
    setRemCategory('daily_study');
    setRemFrequency('daily');
    setRemDate(new Date().toISOString().slice(0, 10));
    setRemTime('18:00');
    setRemStudyPlanId('');
    setAlsoCreateStudyPlan(false);
  };

  const handleSaveReminder = async (e: FormEvent) => {
    e.preventDefault();
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      setErrorMsg('Please sign in to your student account to manage study reminders.');
      return;
    }
    setSavingReminder(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      let linkedPlanId = remStudyPlanId || undefined;
      if (!editingReminderId && alsoCreateStudyPlan && !linkedPlanId) {
        const planRes = await createStudentStudyPlan(token, {
          title: remTitle.trim(),
          targetDate: remDate,
          preferredMode: mode,
        });
        linkedPlanId = planRes.plan.id;
        setStudyPlans((prev) => [planRes.plan, ...prev]);
      }

      if (editingReminderId) {
        const res = await updateStudentStudyReminder(token, editingReminderId, {
          title: remTitle.trim(),
          notes: remNotes.trim() || undefined,
          category: remCategory,
          frequency: remFrequency,
          scheduledDate: remDate,
          scheduledTime: remTime,
        });
        setReminders((prev) => prev.map((r) => (r.id === res.reminder.id ? res.reminder : r)));
        setFeedbackMsg(`Updated reminder "${res.reminder.title}".`);
      } else {
        const res = await createStudentStudyReminder(token, {
          title: remTitle.trim(),
          notes: remNotes.trim() || undefined,
          category: remCategory,
          frequency: remFrequency,
          scheduledDate: remDate,
          scheduledTime: remTime,
          timezone: prefs?.timezone || 'Asia/Kolkata',
          studyPlanId: linkedPlanId,
        });
        setReminders((prev) => [res.reminder, ...prev]);
        setFeedbackMsg(`Smart reminder "${res.reminder.title}" saved.`);
        onAnnounce(`Smart reminder ${res.reminder.title} created.`, 'navigation');
      }
      resetReminderForm();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setSavingReminder(false);
    }
  };

  const handleToggleReminderEnabled = async (rem: SmartStudyReminder) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      const res = await updateStudentStudyReminder(token, rem.id, { enabled: !rem.enabled });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? res.reminder : r)));
      setFeedbackMsg(`Reminder ${res.reminder.enabled ? 'enabled' : 'paused'}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update reminder.');
    }
  };

  const handleMarkReminderCompleted = async (rem: SmartStudyReminder) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      const res = await updateStudentStudyReminder(token, rem.id, { markCompleted: true });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? res.reminder : r)));
      setFeedbackMsg(`Marked "${rem.title}" complete (${res.reminder.completedCount} total completions).`);
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update reminder completion.');
    }
  };

  const handleDeleteReminder = async (id: string) => {
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    try {
      await deleteStudentStudyReminder(token, id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
      setFeedbackMsg('Study reminder deleted.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete reminder.');
    }
  };

  const userTimezone = prefs?.timezone || 'Asia/Kolkata';

  return (
    <div className="space-y-5">
      <SurfacePanel
        highContrast={highContrast}
        as="section"
        ariaLabelledBy="notifications-hub-heading"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BellRing className="w-5 h-5 text-blue-700 dark:text-sky-400" aria-hidden="true" />
              <h2
                id="notifications-hub-heading"
                className="font-display text-xl font-bold text-slate-900 dark:text-slate-50"
              >
                Notifications, Exam Alerts &amp; Smart Reminders
              </h2>
              {unreadCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-xs font-bold tabular-nums">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Official &amp; tentative exam dates, curriculum updates, and Study Planner-linked reminders in{' '}
              <span className="font-mono">{userTimezone}</span>.
              {mode === 'audio' &&
                ' Distraction-free Audio protection is active: notifications never interrupt playing lessons.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => onSelectSection('settings')}>
              <Settings className="w-4 h-4" aria-hidden="true" />
              <span>Alert &amp; Quiet Hours Settings</span>
            </Button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div
          role="tablist"
          aria-label="Notification Center Sections"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              { id: 'inbox', label: `Inbox (${notifications.length})` },
              { id: 'exam_alerts', label: `Exam Alerts & Dates (${examAlerts.length})` },
              { id: 'reminders', label: `Smart Reminders (${reminders.length})` },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-11 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${
                  selected
                    ? 'bg-blue-700 text-white dark:bg-sky-400 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-900 dark:text-red-200"
          >
            {errorMsg}
          </div>
        )}
        {feedbackMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200"
          >
            {feedbackMsg}
          </div>
        )}

        {/* TAB 1: INBOX */}
        {activeTab === 'inbox' && (
          <div className="space-y-4">
            {!user ? (
              <div className="rounded-2xl border border-sky-200 dark:border-slate-800 bg-sky-50/70 dark:bg-slate-950 p-5 text-center space-y-3">
                <p className="text-sm text-slate-800 dark:text-slate-200">
                  Sign in to view your personalized board/class notifications, unread history, and synced study reminders.
                </p>
                <Button variant="primary" onClick={() => onSelectSection('profile')}>
                  Open Student Sign-In →
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {(['all', 'unread', 'read'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        aria-pressed={statusFilter === st}
                        className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                          statusFilter === st
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                            : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                    <select
                      aria-label="Filter notifications by category"
                      value={categoryFilter}
                      onChange={(e) =>
                        setCategoryFilter(e.target.value as 'all' | NotificationCategory)
                      }
                      className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="all">All Categories</option>
                      {ALL_NOTIFICATION_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {isHindi
                            ? `${NOTIFICATION_CATEGORY_LABELS[cat].en} (${NOTIFICATION_CATEGORY_LABELS[cat].hi})`
                            : NOTIFICATION_CATEGORY_LABELS[cat].en}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      disabled={unreadCount === 0}
                      onClick={() => void handleMarkAllRead()}
                    >
                      <CheckCheck className="w-4 h-4" aria-hidden="true" />
                      <span>Mark All Read</span>
                    </Button>
                    {notifications.length > 0 && !clearConfirmOpen && (
                      <Button variant="secondary" onClick={() => setClearConfirmOpen(true)}>
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                        <span>Clear Inbox</span>
                      </Button>
                    )}
                  </div>
                </div>

                {clearConfirmOpen && (
                  <div
                    role="alertdialog"
                    aria-label="Confirm clear notification inbox"
                    className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <p className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 font-medium">
                      Clear all non-essential notifications from your inbox? Essential account security notices will remain.
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" onClick={() => setClearConfirmOpen(false)}>
                        Cancel
                      </Button>
                      <Button variant="primary" onClick={() => void handleClearInbox()}>
                        Confirm Clear
                      </Button>
                    </div>
                  </div>
                )}

                {loading ? (
                  <p className="text-sm text-slate-500 py-8 text-center">Loading notifications...</p>
                ) : filteredNotifications.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
                    <Bell className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      No notifications match this filter
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Real board alerts, published notes/PYQs, and your active study reminders will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-3" aria-label="Student notifications list">
                    {filteredNotifications.map((item) => {
                      const title = isHindi && item.titleHi ? item.titleHi : item.title;
                      const message = isHindi && item.messageHi ? item.messageHi : item.message;
                      const catLabel = isHindi
                        ? NOTIFICATION_CATEGORY_LABELS[item.category].hi
                        : NOTIFICATION_CATEGORY_LABELS[item.category].en;
                      const badge = item.verificationStatus
                        ? formatVerificationBadgeLabel(item.verificationStatus)
                        : null;
                      return (
                        <li
                          key={item.id}
                          className={`rounded-2xl border p-4 space-y-2.5 transition-colors ${
                            item.isRead
                              ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60'
                              : 'border-blue-300 dark:border-sky-700 bg-blue-50/50 dark:bg-sky-950/30'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              {!item.isRead && (
                                <span className="px-2 py-0.5 rounded-full bg-blue-700 text-white font-bold">
                                  Unread
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-full border font-semibold ${
                                  PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.standard
                                }`}
                              >
                                {catLabel}
                              </span>
                              {item.isEssentialSecurity && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-700 text-white font-semibold">
                                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                                  Essential Account Notice
                                </span>
                              )}
                              {badge && (
                                <span
                                  className={`px-2 py-0.5 rounded-full border font-semibold ${
                                    badge.isOfficial
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                                      : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
                                  }`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>

                            <time
                              dateTime={item.createdAt}
                              className="text-[11px] text-slate-500 dark:text-slate-400"
                            >
                              {formatAccessibleDateTime(item.createdAt, userTimezone, language)}
                            </time>
                          </div>

                          <div className="space-y-1">
                            <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50">
                              {title}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                              {message}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.actionTarget && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenTarget(item)}
                                  className="min-h-10 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {item.actionTarget.label || 'Open Target Content →'}
                                </button>
                              )}
                              {!item.isRead && (
                                <button
                                  type="button"
                                  onClick={() => void handleMarkRead(item)}
                                  className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Mark Read</span>
                                </button>
                              )}
                            </div>

                            {!item.isEssentialSecurity && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteNotification(item.id)}
                                aria-label={`Delete notification "${item.title}"`}
                                className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: EXAM ALERTS & IMPORTANT DATES */}
        {activeTab === 'exam_alerts' && (
          <div className="space-y-4">
            {examAlerts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
                <Calendar className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No published exam dates or board alerts yet
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Only verified or explicitly marked tentative dates published by curriculum administration are shown here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {examAlerts.map((alert) => {
                  const badge = formatVerificationBadgeLabel(alert.verificationStatus);
                  const safeUrl = sanitizeNotificationDestinationUrl(alert.officialSourceUrl);
                  const historyOpen = expandedHistoryAlertId === alert.id;
                  const title = isHindi && alert.titleHi ? alert.titleHi : alert.title;
                  const message = isHindi && alert.messageHi ? alert.messageHi : alert.message;

                  return (
                    <article
                      key={alert.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-bold ${
                                badge.isOfficial
                                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                                  : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {badge.isOfficial ? (
                                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              {badge.label}
                            </span>

                            {alert.examType && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold uppercase">
                                {alert.examType.replace(/_/g, ' ')}
                              </span>
                            )}
                            {alert.targetScope?.classLevels && alert.targetScope.classLevels.length > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-semibold">
                                Class {alert.targetScope.classLevels.join(' & ')}
                              </span>
                            )}
                          </div>

                          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                            {title}
                          </h3>
                        </div>

                        {alert.examDate && (
                          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-2 text-right shrink-0">
                            <p className="font-mono text-sm font-bold text-indigo-900 dark:text-indigo-200">
                              {alert.examDate}
                              {alert.examTime ? ` · ${alert.examTime}` : ''}
                            </p>
                            {typeof alert.daysRemaining === 'number' && (
                              <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                {alert.daysRemaining === 0
                                  ? 'Scheduled Today'
                                  : alert.daysRemaining > 0
                                  ? `${alert.daysRemaining} day${alert.daysRemaining === 1 ? '' : 's'} remaining`
                                  : `${Math.abs(alert.daysRemaining)} day(s) ago`}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                        {message}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                        <div className="flex flex-wrap items-center gap-3">
                          {alert.officialSourceName && (
                            <span>
                              Source: <strong>{alert.officialSourceName}</strong>
                            </span>
                          )}
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-sky-400 font-semibold hover:underline"
                            >
                              <span>Official Notice</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          )}
                          <span>
                            Updated: {formatAccessibleDateTime(alert.updatedAt, userTimezone, language)}
                          </span>
                        </div>

                        {alert.dateChangeHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryAlertId(historyOpen ? null : alert.id)
                            }
                            aria-expanded={historyOpen}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Date Change History ({alert.dateChangeHistory.length})
                            </span>
                          </button>
                        )}
                      </div>

                      {historyOpen && alert.dateChangeHistory.length > 0 && (
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            Verified Date Revision Log:
                          </p>
                          <ul className="space-y-1.5">
                            {alert.dateChangeHistory.map((chg) => (
                              <li key={chg.id} className="text-slate-700 dark:text-slate-300">
                                <span className="font-mono line-through text-slate-500">
                                  {chg.previousDate}
                                </span>{' '}
                                →{' '}
                                <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                  {chg.newDate}
                                </span>{' '}
                                — {chg.reason} (
                                {formatAccessibleDateTime(chg.changedAt, userTimezone, language)})
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SMART STUDY REMINDERS */}
        {activeTab === 'reminders' && (
          <div className="space-y-6">
            {!user ? (
              <div className="rounded-2xl border border-sky-200 dark:border-slate-800 bg-sky-50/70 dark:bg-slate-950 p-5 text-center space-y-3">
                <p className="text-sm text-slate-800 dark:text-slate-200">
                  Sign in to create Study Planner-linked reminders, schedules, and completion tracking.
                </p>
                <Button variant="primary" onClick={() => onSelectSection('profile')}>
                  Sign In to Manage Reminders →
                </Button>
              </div>
            ) : (
              <>
                <form
                  onSubmit={(e) => void handleSaveReminder(e)}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {editingReminderId ? 'Edit Study Reminder' : 'Create Smart Study Reminder'}
                    </h3>
                    {editingReminderId && (
                      <button
                        type="button"
                        onClick={resetReminderForm}
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 underline cursor-pointer"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="rem-title"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Reminder Goal Title *
                      </label>
                      <input
                        id="rem-title"
                        type="text"
                        required
                        value={remTitle}
                        onChange={(e) => setRemTitle(e.target.value)}
                        placeholder="e.g., Revise Electrostatics Formulas & 2024 PYQs"
                        className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="rem-category"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Category
                      </label>
                      <select
                        id="rem-category"
                        value={remCategory}
                        onChange={(e) => setRemCategory(e.target.value as ReminderCategory)}
                        className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      >
                        {(Object.keys(REMINDER_CATEGORY_LABELS) as ReminderCategory[]).map((cat) => (
                          <option key={cat} value={cat}>
                            {isHindi
                              ? `${REMINDER_CATEGORY_LABELS[cat].en} (${REMINDER_CATEGORY_LABELS[cat].hi})`
                              : REMINDER_CATEGORY_LABELS[cat].en}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="rem-frequency"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Recurrence
                      </label>
                      <select
                        id="rem-frequency"
                        value={remFrequency}
                        onChange={(e) => setRemFrequency(e.target.value as ReminderFrequency)}
                        className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      >
                        <option value="once">One-Time</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="rem-date"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Start / Target Date *
                      </label>
                      <input
                        id="rem-date"
                        type="date"
                        required
                        value={remDate}
                        onChange={(e) => setRemDate(e.target.value)}
                        className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="rem-time"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Time (24h) *
                      </label>
                      <input
                        id="rem-time"
                        type="time"
                        required
                        value={remTime}
                        onChange={(e) => setRemTime(e.target.value)}
                        className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  {!editingReminderId && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                      <div className="space-y-1">
                        <label
                          htmlFor="rem-planner-link"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Link to Existing Study Planner Goal (Optional)
                        </label>
                        <select
                          id="rem-planner-link"
                          value={remStudyPlanId}
                          onChange={(e) => {
                            setRemStudyPlanId(e.target.value);
                            if (e.target.value) setAlsoCreateStudyPlan(false);
                          }}
                          className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                        >
                          <option value="">None (Standalone Reminder)</option>
                          {studyPlans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} {p.targetDate ? `(${p.targetDate})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {!remStudyPlanId && (
                        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-4 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={alsoCreateStudyPlan}
                            onChange={(e) => setAlsoCreateStudyPlan(e.target.checked)}
                            className="w-4 h-4"
                          />
                          <span>Also add this goal to my Study Planner</span>
                        </label>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor="rem-notes"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Notes / Chapter Focus (Optional)
                    </label>
                    <input
                      id="rem-notes"
                      type="text"
                      value={remNotes}
                      onChange={(e) => setRemNotes(e.target.value)}
                      placeholder="Optional focus instructions or chapter reference"
                      className="w-full min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" disabled={savingReminder}>
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {savingReminder
                          ? 'Saving...'
                          : editingReminderId
                          ? 'Update Reminder'
                          : 'Save Smart Reminder'}
                      </span>
                    </Button>
                  </div>
                </form>

                {/* Active & Paused Reminders List */}
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Your Smart Study Reminders ({reminders.length})
                  </h3>
                  {reminders.length === 0 ? (
                    <p className="text-xs text-slate-600 dark:text-slate-400 py-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                      No study reminders created yet. Add one above or connect one to your Study Planner.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {reminders.map((rem) => (
                        <li
                          key={rem.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded-full font-semibold ${
                                  rem.enabled
                                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {rem.enabled ? 'Active' : 'Paused'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200 font-medium">
                                {REMINDER_CATEGORY_LABELS[rem.category]?.en || rem.category}
                              </span>
                              <span className="font-mono text-slate-600 dark:text-slate-400">
                                {rem.frequency} · {rem.scheduledDate} at {rem.scheduledTime}
                              </span>
                              {rem.studyPlanId && (
                                <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200 font-medium">
                                  Planner Linked
                                </span>
                              )}
                            </div>
                            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                              {rem.title}
                            </p>
                            {rem.notes && (
                              <p className="text-xs text-slate-600 dark:text-slate-400">{rem.notes}</p>
                            )}
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Completions: <strong>{rem.completedCount}</strong>
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleMarkReminderCompleted(rem)}
                              className="min-h-10 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Done</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleReminderEnabled(rem)}
                              className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              {rem.enabled ? 'Pause' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit reminder ${rem.title}`}
                              onClick={() => {
                                setEditingReminderId(rem.id);
                                setRemTitle(rem.title);
                                setRemNotes(rem.notes || '');
                                setRemCategory(rem.category);
                                setRemFrequency(rem.frequency);
                                setRemDate(rem.scheduledDate);
                                setRemTime(rem.scheduledTime);
                              }}
                              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete reminder ${rem.title}`}
                              onClick={() => void handleDeleteReminder(rem.id)}
                              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-red-700 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {reminderHistory.length > 0 && (
                  <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                      Recent Reminder Execution History
                    </h3>
                    <ul className="space-y-1.5 text-xs">
                      {reminderHistory.slice(0, 8).map((h) => (
                        <li
                          key={h.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {h.title}{' '}
                            <span className="text-slate-500">({h.action})</span>
                          </span>
                          <span className="text-slate-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatAccessibleDateTime(h.triggeredAt, userTimezone, language)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
