import {
  Bell,
  Calendar,
  CheckCircle2,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  transitionAdminAnnouncementStatus,
  updateAdminAnnouncement,
} from '../../services/apiClient.ts';
import { ALL_NOTIFICATION_CATEGORIES, NOTIFICATION_CATEGORY_LABELS } from '../../shared/domain/notifications.ts';
import { canDeleteRecords, canPublishContent, canWriteCurriculumAndContent } from '../../shared/domain/rbac.ts';
import type { AdminRole } from '../../shared/types/academic.ts';
import type {
  AdminAnnouncementRecord,
  AnnouncementLifecycleStatus,
  ExamAlertType,
  ExamVerificationStatus,
  NotificationCategory,
  NotificationPriority,
} from '../../shared/types/notifications.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';

interface AdminAnnouncementsManagerProps {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  data: ContentDataBundle;
  announcements: AdminAnnouncementRecord[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const EXAM_TYPES: readonly { id: ExamAlertType; label: string }[] = [
  { id: 'board_exam', label: 'Board Examination' },
  { id: 'practical_exam', label: 'Practical Examination' },
  { id: 'internal_assessment', label: 'Internal Assessment' },
  { id: 'school_test', label: 'School Test / Pre-Board' },
  { id: 'mock_exam', label: 'Mock Exam' },
  { id: 'application_deadline', label: 'Form / Application Deadline' },
  { id: 'admit_card_release', label: 'Admit Card Release' },
  { id: 'result_declaration', label: 'Result Declaration' },
];

export function AdminAnnouncementsManager({
  highContrast,
  token,
  adminRole,
  data,
  announcements,
  onRefresh,
  onFeedback,
}: AdminAnnouncementsManagerProps) {
  const canWrite = canWriteCurriculumAndContent(adminRole);
  const canPublish = canPublishContent(adminRole);
  const canDelete = canDeleteRecords(adminRole);

  const [filterMode, setFilterMode] = useState<'all' | 'exam_alerts' | 'published' | 'scheduled' | 'draft'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Composer form fields
  const [title, setTitle] = useState('');
  const [titleHi, setTitleHi] = useState('');
  const [message, setMessage] = useState('');
  const [messageHi, setMessageHi] = useState('');
  const [category, setCategory] = useState<NotificationCategory>('exam_announcement');
  const [priority, setPriority] = useState<NotificationPriority>('important');
  const [status, setStatus] = useState<AnnouncementLifecycleStatus>(canPublish ? 'published' : 'draft');
  const [scheduledFor, setScheduledFor] = useState('');

  // Exam Alert & Important Date fields
  const [isExamAlert, setIsExamAlert] = useState(true);
  const [examType, setExamType] = useState<ExamAlertType>('board_exam');
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<ExamVerificationStatus>('tentative');
  const [officialSourceName, setOfficialSourceName] = useState('');
  const [officialSourceUrl, setOfficialSourceUrl] = useState('');
  const [dateChangeReason, setDateChangeReason] = useState('');

  // Target scope
  const [allStudents, setAllStudents] = useState(true);
  const [targetBoardId, setTargetBoardId] = useState('');
  const [targetClassLevel, setTargetClassLevel] = useState<'' | '10' | '12'>('');
  const [targetStreamId, setTargetStreamId] = useState('');

  const filtered = useMemo(() => {
    return announcements.filter((a) => {
      if (filterMode === 'exam_alerts') return a.isExamAlert;
      if (filterMode === 'published') return a.status === 'published';
      if (filterMode === 'scheduled') return a.status === 'scheduled';
      if (filterMode === 'draft') return a.status === 'draft';
      return true;
    });
  }, [announcements, filterMode]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setTitleHi('');
    setMessage('');
    setMessageHi('');
    setCategory('exam_announcement');
    setPriority('important');
    setStatus(canPublish ? 'published' : 'draft');
    setScheduledFor('');
    setIsExamAlert(true);
    setExamType('board_exam');
    setExamDate('');
    setExamTime('');
    setVerificationStatus('tentative');
    setOfficialSourceName('');
    setOfficialSourceUrl('');
    setDateChangeReason('');
    setAllStudents(true);
    setTargetBoardId('');
    setTargetClassLevel('');
    setTargetStreamId('');
  };

  const loadForEdit = (item: AdminAnnouncementRecord) => {
    setEditingId(item.id);
    setTitle(item.title);
    setTitleHi(item.titleHi || '');
    setMessage(item.message);
    setMessageHi(item.messageHi || '');
    setCategory(item.category);
    setPriority(item.priority);
    setStatus(item.status);
    setScheduledFor(item.scheduledFor ? item.scheduledFor.slice(0, 16) : '');
    setIsExamAlert(item.isExamAlert);
    setExamType(item.examType || 'board_exam');
    setExamDate(item.examDate || '');
    setExamTime(item.examTime || '');
    setVerificationStatus(item.verificationStatus || 'tentative');
    setOfficialSourceName(item.officialSourceName || '');
    setOfficialSourceUrl(item.officialSourceUrl || '');
    setDateChangeReason('');
    setAllStudents(Boolean(item.targetScope?.allStudents));
    setTargetBoardId(item.targetScope?.boardIds?.[0] || '');
    setTargetClassLevel(
      item.targetScope?.classLevels?.[0] ? String(item.targetScope.classLevels[0]) as '10' | '12' : ''
    );
    setTargetStreamId(item.targetScope?.streamIds?.[0] || '');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title: title.trim(),
        titleHi: titleHi.trim() || undefined,
        message: message.trim(),
        messageHi: messageHi.trim() || undefined,
        category,
        priority,
        status,
        scheduledFor: status === 'scheduled' && scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
        isExamAlert,
        examType: isExamAlert ? examType : undefined,
        examDate: isExamAlert && examDate ? examDate : undefined,
        examTime: isExamAlert && examTime ? examTime : undefined,
        verificationStatus: isExamAlert ? verificationStatus : undefined,
        officialSourceName: officialSourceName.trim() || undefined,
        officialSourceUrl: officialSourceUrl.trim() || undefined,
        dateChangeReason: editingId && dateChangeReason.trim() ? dateChangeReason.trim() : undefined,
        targetScope: {
          allStudents,
          boardIds: !allStudents && targetBoardId ? [targetBoardId] : [],
          classLevels: !allStudents && targetClassLevel ? [Number(targetClassLevel) as 10 | 12] : [],
          streamIds: !allStudents && targetStreamId ? [targetStreamId] : [],
        },
      };

      if (editingId) {
        await updateAdminAnnouncement(token, editingId, payload);
        onFeedback(`Updated "${title.trim()}".`);
      } else {
        await createAdminAnnouncement(token, payload);
        onFeedback(`Created "${title.trim()}" (${status}).`);
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save announcement.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (id: string, nextStatus: AnnouncementLifecycleStatus) => {
    setBusy(true);
    try {
      await transitionAdminAnnouncementStatus(token, id, nextStatus);
      onFeedback(`Announcement status updated to ${nextStatus}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to change status.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, titleText: string) => {
    setBusy(true);
    try {
      await deleteAdminAnnouncement(token, id);
      onFeedback(`Deleted "${titleText}".`);
      if (editingId === id) resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to delete announcement.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Bell className="w-5 h-5 text-blue-700 dark:text-sky-400" aria-hidden="true" />
              <span>Announcements, Exam Alerts &amp; Important Dates CMS</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Publish verified or tentative board exam schedules, schedule updates, track date changes, and target Class 10/12 cohorts.
            </p>
          </div>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        {canWrite ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ann-title" className="block text-xs font-semibold">
                  Title (English) *
                </label>
                <input
                  id="ann-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., CBSE Class 12 Physics Practical Schedule"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ann-title-hi" className="block text-xs font-semibold">
                  Title (Hindi Optional)
                </label>
                <input
                  id="ann-title-hi"
                  type="text"
                  value={titleHi}
                  onChange={(e) => setTitleHi(e.target.value)}
                  placeholder="वैकल्पिक हिंदी शीर्षक"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ann-msg" className="block text-xs font-semibold">
                  Message Details (English) *
                </label>
                <textarea
                  id="ann-msg"
                  required
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Include circular reference, instructions, and reporting details."
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ann-msg-hi" className="block text-xs font-semibold">
                  Message Details (Hindi Optional)
                </label>
                <textarea
                  id="ann-msg-hi"
                  rows={3}
                  value={messageHi}
                  onChange={(e) => setMessageHi(e.target.value)}
                  placeholder="वैकल्पिक हिंदी विवरण"
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label htmlFor="ann-cat" className="block text-xs font-semibold">
                  Category
                </label>
                <select
                  id="ann-cat"
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value as NotificationCategory;
                    setCategory(nextCat);
                    if (
                      nextCat === 'exam_announcement' ||
                      nextCat === 'exam_date_change' ||
                      nextCat === 'board_update'
                    ) {
                      setIsExamAlert(true);
                    }
                  }}
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {ALL_NOTIFICATION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {NOTIFICATION_CATEGORY_LABELS[c].en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="ann-priority" className="block text-xs font-semibold">
                  Priority
                </label>
                <select
                  id="ann-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as NotificationPriority)}
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="standard">Standard</option>
                  <option value="important">Important</option>
                  <option value="urgent">Urgent Exam / Board</option>
                  <option value="essential_account">Essential Account Security</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="ann-status" className="block text-xs font-semibold">
                  Status
                </label>
                <select
                  id="ann-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AnnouncementLifecycleStatus)}
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="draft">Draft</option>
                  {canPublish && <option value="scheduled">Scheduled</option>}
                  {canPublish && <option value="published">Published Immediately</option>}
                  {canPublish && <option value="archived">Archived</option>}
                </select>
              </div>

              {status === 'scheduled' && (
                <div className="space-y-1">
                  <label htmlFor="ann-sched" className="block text-xs font-semibold">
                    Publish At *
                  </label>
                  <input
                    id="ann-sched"
                    type="datetime-local"
                    required
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              )}
            </div>

            {/* Exam Date & Verification Metadata */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-3.5 space-y-3">
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isExamAlert}
                  onChange={(e) => setIsExamAlert(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Include Important Exam / Board Date Card with Countdown</span>
              </label>

              {isExamAlert && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="ann-exam-type" className="block text-xs font-semibold">
                      Event Type
                    </label>
                    <select
                      id="ann-exam-type"
                      value={examType}
                      onChange={(e) => setExamType(e.target.value as ExamAlertType)}
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      {EXAM_TYPES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="ann-exam-date" className="block text-xs font-semibold">
                      Date (YYYY-MM-DD)
                    </label>
                    <input
                      id="ann-exam-date"
                      type="date"
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="ann-exam-time" className="block text-xs font-semibold">
                      Time (Optional 24h)
                    </label>
                    <input
                      id="ann-exam-time"
                      type="time"
                      value={examTime}
                      onChange={(e) => setExamTime(e.target.value)}
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="ann-verif" className="block text-xs font-semibold">
                      Verification Accuracy
                    </label>
                    <select
                      id="ann-verif"
                      value={verificationStatus}
                      onChange={(e) => setVerificationStatus(e.target.value as ExamVerificationStatus)}
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                    >
                      <option value="tentative">Tentative / Unconfirmed</option>
                      <option value="verified">Verified Official Date</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="ann-src-name" className="block text-xs font-semibold">
                      Official Source / Circular Name
                    </label>
                    <input
                      id="ann-src-name"
                      type="text"
                      value={officialSourceName}
                      onChange={(e) => setOfficialSourceName(e.target.value)}
                      placeholder="e.g., CBSE Official Circular No. Acad-12/2026"
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="ann-src-url" className="block text-xs font-semibold">
                      Official Source URL (Optional https://)
                    </label>
                    <input
                      id="ann-src-url"
                      type="url"
                      value={officialSourceUrl}
                      onChange={(e) => setOfficialSourceUrl(e.target.value)}
                      placeholder="https://cbseacademic.nic.in/..."
                      className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>

                  {editingId && (
                    <div className="sm:col-span-4 space-y-1">
                      <label htmlFor="ann-change-reason" className="block text-xs font-semibold">
                        Date Change Reason (logged automatically in history if date changes)
                      </label>
                      <input
                        id="ann-change-reason"
                        type="text"
                        value={dateChangeReason}
                        onChange={(e) => setDateChangeReason(e.target.value)}
                        placeholder="e.g., Postponed per revised Board circular"
                        className="w-full min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Target Cohort Scoping */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={allStudents}
                  onChange={(e) => setAllStudents(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Send to All Students (Class 10 &amp; Class 12 across all Boards)</span>
              </label>

              {!allStudents && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    aria-label="Target Education Board"
                    value={targetBoardId}
                    onChange={(e) => setTargetBoardId(e.target.value)}
                    className="min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">All Boards</option>
                    {data.boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Target Class Level"
                    value={targetClassLevel}
                    onChange={(e) => setTargetClassLevel(e.target.value as '' | '10' | '12')}
                    className="min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">Class 10 &amp; 12</option>
                    <option value="10">Class 10 Only</option>
                    <option value="12">Class 12 Only</option>
                  </select>

                  <select
                    aria-label="Target Class 12 Stream"
                    value={targetStreamId}
                    onChange={(e) => setTargetStreamId(e.target.value)}
                    className="min-h-10 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">All Streams</option>
                    {data.streams.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={busy}>
                {editingId ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                <span>{busy ? 'Saving...' : editingId ? 'Save Changes' : 'Create Alert / Announcement'}</span>
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Your reviewer role can inspect scheduled and published announcements but cannot create or modify alerts.
          </p>
        )}
      </SurfacePanel>

      {/* Managed Announcements & Exam Alerts List */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
            Announcements &amp; Exam Dates ({filtered.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'exam_alerts', label: 'Exam Dates' },
                { id: 'published', label: 'Published' },
                { id: 'scheduled', label: 'Scheduled' },
                { id: 'draft', label: 'Drafts' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`min-h-9 px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  filterMode === f.id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            No announcements recorded yet.
          </p>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold uppercase ${
                          item.status === 'published'
                            ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                            : item.status === 'scheduled'
                            ? 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                            : 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                        {NOTIFICATION_CATEGORY_LABELS[item.category]?.en || item.category}
                      </span>
                      {item.isExamAlert && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-semibold">
                          <Calendar className="w-3 h-3" aria-hidden="true" />
                          {item.examDate || 'Exam Alert'} · {item.verificationStatus || 'tentative'}
                        </span>
                      )}
                      {item.verificationStatus === 'verified' && (
                        <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      )}
                    </div>
                    <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{item.message}</p>
                    <p className="text-[11px] text-slate-500">
                      Read receipts: <strong>{item.deliveryStats.readByUids.length}</strong> · Date revisions:{' '}
                      <strong>{item.dateChangeHistory.length}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWrite && (
                      <Button variant="secondary" onClick={() => loadForEdit(item)}>
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                    )}
                    {canPublish && item.status !== 'published' && (
                      <Button
                        variant="primary"
                        disabled={busy}
                        onClick={() => void handleTransition(item.id, 'published')}
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Publish</span>
                      </Button>
                    )}
                    {canPublish && item.status === 'published' && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleTransition(item.id, 'archived')}
                      >
                        <span>Archive</span>
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleDelete(item.id, item.title)}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-700 dark:text-red-400" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
