/**
 * Content Organizer, Bulk IST Publication Scheduler, Autonomous Workflows & Notification Composer
 */

import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  FilePlus2,
  Play,
  Sparkles,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type {
  AiAdminBulkScheduleItemInput,
  AiAdminBulkSchedulePreviewItem,
  AiAdminWorkflowDefinition,
  AiAdminWorkflowId,
} from '../../shared/types/aiAdmin.ts';
import type { PracticeTest } from '../../shared/types/academic.ts';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import {
  bulkScheduleNotesApi,
  createAiMaterialDraftApi,
  createAiNotificationDraftApi,
  executeIntegrationActionApi,
  runAiAdminWorkflowApi,
} from '../../services/apiClient.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface AiAdminTaskSchedulerProps {
  highContrast: boolean;
  token: string;
  data: ContentDataBundle;
  tests?: PracticeTest[];
  workflows: AiAdminWorkflowDefinition[];
  announcements: Array<{
    id: string;
    title: string;
    status: string;
    category: string;
    priority: string;
    scheduledFor?: string;
    publishedAt?: string;
    readCount: number;
    dismissedCount: number;
  }>;
  onRefreshAll: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function AiAdminTaskScheduler({
  highContrast,
  token,
  data,
  tests = [],
  workflows,
  announcements,
  onRefreshAll,
  onFeedback,
}: AiAdminTaskSchedulerProps) {
  const [busy, setBusy] = useState(false);

  // 1. AI Study Material Draft Organizer State
  const [draftTitle, setDraftTitle] = useState('');
  const [draftClass, setDraftClass] = useState<string>('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftChapter, setDraftChapter] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftResult, setDraftResult] = useState<{
    message: string;
    missingFields?: string[];
    inferredTags?: string[];
    duplicates?: Array<{ title: string; similarity: number }>;
  } | null>(null);

  // 2. Bulk IST Scheduler State
  const todayIstDefault = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [startDateIst, setStartDateIst] = useState(todayIstDefault);
  const [timeIst, setTimeIst] = useState('08:00');
  const [intervalDays, setIntervalDays] = useState(1);
  const [schedulePreview, setSchedulePreview] = useState<AiAdminBulkSchedulePreviewItem[]>([]);
  const [confirmCalendarSync, setConfirmCalendarSync] = useState(false);

  // 3. Notification Composer State
  const [notifTitle, setNotifTitle] = useState('');
  const [notifTitleHi, setNotifTitleHi] = useState('');
  const [notifMsg, setNotifMsg] = useState('');
  const [notifCategory, setNotifCategory] = useState<
    'admin_announcement' | 'exam_announcement' | 'new_study_material' | 'test_announcement'
  >('admin_announcement');
  const [notifPriority, setNotifPriority] = useState<'standard' | 'important' | 'urgent'>('important');
  const [notifClassTarget, setNotifClassTarget] = useState<'all' | '10' | '12'>('all');
  const [notifScheduleIst, setNotifScheduleIst] = useState('');
  const [workflowOutput, setWorkflowOutput] = useState<{ title: string; summary: string; details: string } | null>(null);

  const candidateMaterials: AiAdminBulkScheduleItemInput[] = [
    ...data.notes
      .filter((n) => n.status !== 'published' && n.status !== 'archived')
      .map((n) => ({
        resourceType: 'note' as const,
        resourceId: n.id,
        title: n.title,
        classLevel: n.classLevel,
      })),
    ...data.pdfDocuments
      .filter((p) => p.status !== 'published' && p.status !== 'archived')
      .map((p) => ({
        resourceType: 'pdf_document' as const,
        resourceId: p.id,
        title: p.title,
        classLevel: p.classLevel,
      })),
    ...tests
      .filter((t) => t.status !== 'published' && t.status !== 'archived')
      .map((t) => ({
        resourceType: 'test' as const,
        resourceId: t.id,
        title: t.title,
        classLevel: t.classLevel,
      })),
  ];

  const handleAnalyzeDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() && !draftBody.trim()) return;
    setBusy(true);
    try {
      const res = await createAiMaterialDraftApi(token, {
        title: draftTitle.trim() || undefined,
        contentText: draftBody.trim() || undefined,
        classLevel: draftClass ? Number(draftClass) : undefined,
        subjectName: draftSubject.trim() || undefined,
        chapterTitle: draftChapter.trim() || undefined,
      });
      setDraftResult({
        message: res.message,
        missingFields: res.missingFields,
        inferredTags: res.data?.inferredTags,
        duplicates: res.data?.duplicates,
      });
      onFeedback(res.message);
      await onRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to classify draft.', true);
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkSchedule = async (previewOnly: boolean) => {
    const chosen = candidateMaterials.filter((m) => selectedIds.includes(m.resourceId));
    if (chosen.length === 0) {
      onFeedback('Select at least one draft note, PDF, or test to schedule.', true);
      return;
    }
    setBusy(true);
    try {
      const res = await bulkScheduleNotesApi(token, {
        items: chosen,
        startDateIst,
        timeIst,
        intervalDays,
        previewOnly,
      });
      setSchedulePreview(res.data?.schedulePreview ?? []);
      onFeedback(res.message);
      if (!previewOnly) {
        setSelectedIds([]);
        await onRefreshAll();
      }
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to build schedule.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNotificationDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMsg.trim()) return;
    setBusy(true);
    try {
      const res = await createAiNotificationDraftApi(token, {
        title: notifTitle.trim(),
        titleHi: notifTitleHi.trim() || undefined,
        message: notifMsg.trim(),
        category: notifCategory,
        priority: notifPriority,
        targetScope:
          notifClassTarget === 'all'
            ? { allStudents: true }
            : { allStudents: false, classLevels: [Number(notifClassTarget) as 10 | 12] },
        scheduledForIst: notifScheduleIst.trim() || undefined,
      });
      onFeedback(res.message);
      setNotifTitle('');
      setNotifTitleHi('');
      setNotifMsg('');
      await onRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to queue notification draft.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRunWorkflow = async (wfId: AiAdminWorkflowId) => {
    setBusy(true);
    try {
      const res = await runAiAdminWorkflowApi(token, wfId);
      setWorkflowOutput({
        title: res.data?.workflowName || wfId,
        summary: res.message,
        details: JSON.stringify(res.data?.findings ?? {}, null, 2),
      });
      onFeedback(res.message);
      await onRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Workflow failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncToGoogleCalendar = async () => {
    setBusy(true);
    try {
      const parsedStart = new Date(`${startDateIst}T${timeIst}:00+05:30`);
      const startIso = Number.isNaN(parsedStart.getTime())
        ? new Date().toISOString()
        : parsedStart.toISOString();
      const endIso = new Date(new Date(startIso).getTime() + 45 * 60 * 1000).toISOString();
      const res = await executeIntegrationActionApi(token, 'google_calendar', {
        moduleId: 'study_planner',
        actionId: 'create_calendar_event',
        confirmed: true,
        input: {
          summary: `VidyaSetu Publishing Slot (${selectedIds.length || 1} material${selectedIds.length === 1 ? '' : 's'})`,
          description: 'Scheduled from VidyaSetu Admin Content & IST Scheduling Engine.',
          startIso,
          endIso,
        },
      });
      setConfirmCalendarSync(false);
      onFeedback(res.message, !res.ok);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Google Calendar sync failed.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Autonomous Workflows Strip */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>Autonomous Administrative Workflows</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-500">5 Playbooks · Audited</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {workflows.map((wf) => (
            <div
              key={wf.id}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2 text-xs"
            >
              <div>
                <div className="font-bold">{wf.name}</div>
                <p className="text-slate-600 dark:text-slate-400 mt-1 line-clamp-3">{wf.description}</p>
              </div>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void handleRunWorkflow(wf.id)}
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Run Now</span>
              </Button>
            </div>
          ))}
        </div>

        {workflowOutput && (
          <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 text-xs space-y-1.5">
            <div className="font-bold">{workflowOutput.title}</div>
            <p>{workflowOutput.summary}</p>
            <pre className="p-2 rounded bg-white/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 overflow-x-auto text-[11px] font-mono max-h-40">
              {workflowOutput.details}
            </pre>
          </div>
        )}
      </SurfacePanel>

      {/* 2. Bulk IST Study Material Scheduler */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>Automatic Content Scheduling Engine (IST · Asia/Kolkata)</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Select draft notes, PDFs, or tests and queue sequential daily IST publishing slots with idempotency protection.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={candidateMaterials.length === 0}
            onClick={() =>
              setSelectedIds(
                selectedIds.length === candidateMaterials.length
                  ? []
                  : candidateMaterials.map((c) => c.resourceId)
              )
            }
          >
            {selectedIds.length === candidateMaterials.length && candidateMaterials.length > 0
              ? 'Clear Selection'
              : `Select All Drafts (${candidateMaterials.length})`}
          </Button>
        </div>

        {candidateMaterials.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400 p-3 rounded border border-dashed border-slate-300 dark:border-slate-700">
            No unpublished draft notes, PDFs, or tests found. Create a draft below or upload notes in Study Notes / PDF Library first.
          </p>
        ) : (
          <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
            {candidateMaterials.map((item) => (
              <label
                key={item.resourceId}
                className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.resourceId)}
                  onChange={() => toggleSelectItem(item.resourceId)}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{item.title}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {item.resourceType} {item.classLevel ? `· Class ${item.classLevel}` : ''}
                  </div>
                </div>
              </label>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-1">
          <div>
            <label htmlFor="sched-start-date" className="block font-semibold mb-1">
              Start Date (IST)
            </label>
            <input
              id="sched-start-date"
              type="date"
              value={startDateIst}
              onChange={(e) => setStartDateIst(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
          </div>
          <div>
            <label htmlFor="sched-time-ist" className="block font-semibold mb-1">
              Publish Time (IST)
            </label>
            <input
              id="sched-time-ist"
              type="time"
              value={timeIst}
              onChange={(e) => setTimeIst(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
          </div>
          <div>
            <label htmlFor="sched-interval" className="block font-semibold mb-1">
              Cadence (Days)
            </label>
            <input
              id="sched-interval"
              type="number"
              min={1}
              max={30}
              value={intervalDays}
              onChange={(e) => setIntervalDays(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
          </div>
          <div className="flex items-end gap-2">
            <Button
              variant="secondary"
              disabled={busy || selectedIds.length === 0}
              onClick={() => void handleBulkSchedule(true)}
            >
              Preview Schedule
            </Button>
            <Button
              variant="primary"
              disabled={busy || selectedIds.length === 0}
              onClick={() => void handleBulkSchedule(false)}
            >
              Save Queue
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirmCalendarSync((v) => !v)}
            >
              Sync Calendar
            </Button>
          </div>
        </div>

        {confirmCalendarSync && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Confirm adding an IST publishing milestone event on <strong>{startDateIst} at {timeIst} IST</strong> to Google Calendar?
            </span>
            <div className="flex items-center gap-2">
              <Button variant="primary" disabled={busy} onClick={() => void handleSyncToGoogleCalendar()}>
                Confirm &amp; Sync
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setConfirmCalendarSync(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {schedulePreview.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2">#</th>
                  <th className="p-2">Material</th>
                  <th className="p-2">Type</th>
                  <th className="p-2">Scheduled IST Slot</th>
                </tr>
              </thead>
              <tbody>
                {schedulePreview.map((slot) => (
                  <tr key={slot.idempotencyKey} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="p-2 font-mono">{slot.index}</td>
                    <td className="p-2 font-semibold">{slot.title}</td>
                    <td className="p-2 font-mono">{slot.resourceType}</td>
                    <td className="p-2 font-mono">{slot.scheduledIstLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfacePanel>

      {/* 3. AI Study Material Draft Organizer + Notification Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>AI Study Material Draft Analyzer &amp; Duplicate Guard</span>
          </h3>
          <form onSubmit={(e) => void handleAnalyzeDraft(e)} className="space-y-2.5 text-xs">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Title (e.g., Class 12 Physics Gauss Law Notes)"
              className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={draftClass}
                onChange={(e) => setDraftClass(e.target.value)}
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                aria-label="Draft class level"
              >
                <option value="">Auto-detect Class</option>
                <option value="10">Class 10</option>
                <option value="12">Class 12</option>
              </select>
              <input
                type="text"
                value={draftSubject}
                onChange={(e) => setDraftSubject(e.target.value)}
                placeholder="Subject (e.g., Physics)"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                value={draftChapter}
                onChange={(e) => setDraftChapter(e.target.value)}
                placeholder="Chapter title"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <textarea
              rows={3}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder="Paste note content or summary for automatic classification, tag extraction, and duplicate detection..."
              className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <Button type="submit" variant="primary" disabled={busy}>
              Classify, Check Duplicates &amp; Save Draft
            </Button>
          </form>

          {draftResult && (
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5">
                {draftResult.missingFields && draftResult.missingFields.length > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                )}
                <span>{draftResult.message}</span>
              </div>
              {draftResult.inferredTags && draftResult.inferredTags.length > 0 && (
                <div className="font-mono text-[11px]">Tags: {draftResult.inferredTags.join(', ')}</div>
              )}
              {draftResult.duplicates && draftResult.duplicates.length > 0 && (
                <div className="text-amber-700 dark:text-amber-400">
                  Possible duplicates: {draftResult.duplicates.map((d) => `${d.title} (${Math.round(d.similarity * 100)}%)`).join(' · ')}
                </div>
              )}
            </div>
          )}
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>AI Notification Composer (Approval Gated)</span>
          </h3>
          <form onSubmit={(e) => void handleCreateNotificationDraft(e)} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="English Title"
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                value={notifTitleHi}
                onChange={(e) => setNotifTitleHi(e.target.value)}
                placeholder="Hindi Title (optional)"
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <textarea
              required
              rows={2}
              value={notifMsg}
              onChange={(e) => setNotifMsg(e.target.value)}
              placeholder="Notification message for students..."
              className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select
                value={notifCategory}
                onChange={(e) => setNotifCategory(e.target.value as typeof notifCategory)}
                className="px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                aria-label="Notification category"
              >
                <option value="admin_announcement">Announcement</option>
                <option value="exam_announcement">Exam Alert</option>
                <option value="new_study_material">New Material</option>
                <option value="test_announcement">Test Alert</option>
              </select>
              <select
                value={notifPriority}
                onChange={(e) => setNotifPriority(e.target.value as typeof notifPriority)}
                className="px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                aria-label="Notification priority"
              >
                <option value="standard">Standard</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
              <select
                value={notifClassTarget}
                onChange={(e) => setNotifClassTarget(e.target.value as typeof notifClassTarget)}
                className="px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                aria-label="Target class"
              >
                <option value="all">All Students</option>
                <option value="10">Class 10</option>
                <option value="12">Class 12</option>
              </select>
              <input
                type="text"
                value={notifScheduleIst}
                onChange={(e) => setNotifScheduleIst(e.target.value)}
                placeholder="YYYY-MM-DD HH:MM"
                className="px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                title="Optional IST schedule (e.g. 2026-12-16 08:00)"
              />
            </div>
            <Button type="submit" variant="primary" disabled={busy}>
              Create Preview &amp; Queue Approval
            </Button>
          </form>

          {announcements.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] space-y-1">
              <div className="font-bold">Recent Notification Delivery Metrics (Non-PII):</div>
              <div className="max-h-24 overflow-y-auto space-y-1">
                {announcements.slice(0, 4).map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 font-mono">
                    <span className="truncate">{a.title}</span>
                    <span>
                      [{a.status}] Reads: {a.readCount} · Dismissed: {a.dismissedCount}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SurfacePanel>
      </div>
    </div>
  );
}
