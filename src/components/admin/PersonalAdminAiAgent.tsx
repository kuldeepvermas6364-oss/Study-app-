/**
 * Vidya AI — Fully Integrated AI Admin Manager Workspace
 * Mounted inside the existing Admin Panel (`personal_ai` module).
 * Features:
 * - Command Center (Hindi & English natural language admin chat + approval cards + web research)
 * - Dashboard Intelligence KPIs (Scheduled Today IST, Pending Approvals, Failed Tasks, Drafts)
 * - Content & IST Scheduling Manager (Bulk scheduler, Draft Analyzer, Notification Composer, Workflows)
 * - Task Queue & Monitoring (Filters, Approve/Reject/Retry, Manual Scheduler Tick)
 * - Revisions & Tamper-Resistant Audit Logs
 * - Personal Owner Control Panel (Pause/Resume, Revoke, Permissions, Working Hours IST)
 */

import {
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Globe,
  History,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AdminRole, PracticeTest } from '../../shared/types/academic.ts';
import type {
  AiAdminAuditLogEntry,
  AiAdminChatMessage,
  AiAdminConfig,
  AiAdminDashboardIntelligence,
  AiAdminModuleInfo,
  AiAdminTask,
  AiAdminWorkflowDefinition,
  ContentRevisionRecord,
} from '../../shared/types/aiAdmin.ts';
import {
  approveAiAdminTask,
  clearAiAdminChat,
  controlAiAdminStateApi,
  fetchAiAdminOverview,
  rejectAiAdminTask,
  restoreContentRevisionApi,
  retryAiAdminTask,
  runAiAdminWebSearchApi,
  sendAiAdminChatCommand,
  tickAiAdminSchedulerApi,
  updateAiAdminConfigApi,
  type AiAdminOverviewResponse,
} from '../../services/apiClient.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import { AiAdminAuditAndRevisions } from './AiAdminAuditAndRevisions.tsx';
import { AiAdminOwnerControls } from './AiAdminOwnerControls.tsx';
import { AiAdminTaskScheduler } from './AiAdminTaskScheduler.tsx';

interface PersonalAdminAiAgentProps {
  highContrast: boolean;
  token: string;
  adminRole?: AdminRole;
  data: ContentDataBundle;
  tests?: PracticeTest[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

type WorkspaceTab = 'command' | 'scheduler' | 'tasks' | 'audit' | 'controls';

const QUICK_ADMIN_PROMPTS = [
  'Show daily admin report',
  'Kaun-kaun se integrations connected hain?',
  'Last 7 days mein Google Drive kitni baar use hua?',
  'Class 12 Physics ke 5 notes kal subah 8 baje schedule karo',
  'Run content quality check',
  'Create notification draft for Class 12 Board Revision',
];

export function PersonalAdminAiAgent({
  highContrast,
  token,
  data,
  tests = [],
  onRefresh,
  onFeedback,
}: PersonalAdminAiAgentProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('command');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [config, setConfig] = useState<AiAdminConfig | null>(null);
  const [dashboard, setDashboard] = useState<AiAdminDashboardIntelligence | null>(null);
  const [tasks, setTasks] = useState<AiAdminTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AiAdminAuditLogEntry[]>([]);
  const [revisions, setRevisions] = useState<ContentRevisionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<AiAdminChatMessage[]>([]);
  const [workflows, setWorkflows] = useState<AiAdminWorkflowDefinition[]>([]);
  const [modules, setModules] = useState<AiAdminModuleInfo[]>([]);
  const [announcements, setAnnouncements] = useState<AiAdminOverviewResponse['announcements']>([]);
  const [canConfigure, setCanConfigure] = useState(false);

  const [instruction, setInstruction] = useState('');
  const [webQuery, setWebQuery] = useState('');
  const [webResults, setWebResults] = useState<
    Array<{
      title: string;
      url: string;
      snippet: string;
      extractedContent?: string;
      contentFetched?: boolean;
    }>
  >([]);

  const loadOverview = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const ov = await fetchAiAdminOverview(token);
      setConfig(ov.config);
      setDashboard(ov.dashboard);
      setTasks(ov.tasks);
      setAuditLogs(ov.auditLogs);
      setRevisions(ov.revisions);
      setChatMessages(ov.chatMessages);
      setWorkflows(ov.workflows);
      setModules(ov.knowledgeBaseModules);
      setAnnouncements(ov.announcements);
      setCanConfigure(ov.canConfigureOwnerControls);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load Vidya AI Admin Manager.', true);
    } finally {
      setLoading(false);
    }
  }, [token, onFeedback]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleRefreshAll = async () => {
    await Promise.all([loadOverview(), onRefresh()]);
  };

  const handleSendChat = async (e?: FormEvent, preset?: string) => {
    if (e) e.preventDefault();
    const q = (preset ?? instruction).trim();
    if (!q || busy) return;
    if (!preset) setInstruction('');
    setBusy(true);
    try {
      const res = await sendAiAdminChatCommand(token, q);
      setChatMessages(res.messages);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'AI Admin command failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleClearChat = async () => {
    setBusy(true);
    try {
      await clearAiAdminChat(token);
      setChatMessages([]);
      onFeedback('Chat history cleared.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to clear chat.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleApproveTask = async (taskId: string, companionIds?: string[]) => {
    setBusy(true);
    try {
      const res = await approveAiAdminTask(token, taskId, companionIds);
      onFeedback(res.message);
      await handleRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to approve task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRejectTask = async (taskId: string) => {
    setBusy(true);
    try {
      await rejectAiAdminTask(token, taskId, 'Rejected from Admin AI Manager');
      onFeedback('Task rejected.');
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to reject task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRetryTask = async (taskId: string) => {
    setBusy(true);
    try {
      const res = await retryAiAdminTask(token, taskId);
      onFeedback(res.message);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to retry task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRunDueTick = async () => {
    setBusy(true);
    try {
      const res = await tickAiAdminSchedulerApi(token);
      onFeedback(
        res.summary.skippedReason
          ? `Scheduler skipped: ${res.summary.skippedReason}`
          : `Scheduler checked: ${res.summary.dueCount} due · ${res.summary.executedCount} executed · ${res.summary.failedCount} failed.`
      );
      await handleRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Scheduler tick error.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreRevision = async (revisionId: string) => {
    setBusy(true);
    try {
      const res = await restoreContentRevisionApi(token, revisionId);
      onFeedback(res.message);
      await handleRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to restore revision.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateConfig = async (patch: Partial<AiAdminConfig>) => {
    setBusy(true);
    try {
      const res = await updateAiAdminConfigApi(token, patch);
      setConfig(res.config);
      onFeedback('Vidya AI Admin configuration updated.');
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save owner settings.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleControlAction = async (action: 'pause' | 'resume' | 'revoke' | 'restore') => {
    setBusy(true);
    try {
      const res = await controlAiAdminStateApi(token, action);
      setConfig(res.config);
      onFeedback(`AI Admin access state updated (${action}).`);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Control action failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleWebSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!webQuery.trim() || busy) return;
    setBusy(true);
    try {
      const res = await runAiAdminWebSearchApi(token, webQuery.trim());
      setWebResults(res.data?.results ?? []);
      onFeedback(res.message);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Web search failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof Bot }> = [
    { id: 'command', label: 'Command Center', icon: Bot },
    { id: 'scheduler', label: 'Content & IST Schedule', icon: CalendarClock },
    { id: 'tasks', label: `Tasks (${tasks.filter((t) => t.status === 'pending_approval').length} Pending)`, icon: ClipboardList },
    { id: 'audit', label: 'Revisions & Audit', icon: History },
    { id: 'controls', label: 'Owner Controls', icon: Sliders },
  ];

  return (
    <div className="space-y-4">
      {/* Header & Live Status Banner */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold">Vidya AI — Integrated Admin Manager</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Authorized administrative operations, IST scheduling, approval gates, content revisions, and audit logs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700">
              TZ: Asia/Kolkata (IST)
            </span>
            {config && (
              <span
                className={`px-2 py-1 rounded border font-bold ${
                  config.revokedAt
                    ? 'border-red-300 text-red-700 dark:border-red-800 dark:text-red-300'
                    : config.paused
                    ? 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300'
                    : config.enabled
                    ? 'border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300'
                    : 'border-slate-300 text-slate-600'
                }`}
              >
                {config.revokedAt
                  ? 'ACCESS REVOKED'
                  : config.paused
                  ? 'PAUSED'
                  : config.enabled
                  ? 'AUTHORIZED'
                  : 'DISABLED'}
              </span>
            )}
            <Button variant="secondary" disabled={busy} onClick={() => void handleRefreshAll()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Sync</span>
            </Button>
          </div>
        </div>

        {/* Workspace Sub-Navigation */}
        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                  activeTab === tab.id
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </SurfacePanel>

      {/* Intelligence KPI Strip */}
      {dashboard && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Pending Approvals
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.taskMetrics.pendingApproval}
            </div>
            <div className="text-[11px] font-mono text-slate-500">Mode 2 Review Gate</div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Scheduled (Today / Total)
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.taskMetrics.scheduledTodayIst} / {dashboard.taskMetrics.scheduledUpcoming}
            </div>
            <div className="text-[11px] font-mono text-slate-500">IST Queue</div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Unpublished Drafts
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.contentMetrics.draftNotes + dashboard.contentMetrics.draftPdfs}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              PYQ Pending: {dashboard.contentMetrics.pendingPyqs}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Failed Tasks
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5 text-red-600 dark:text-red-400">
              {dashboard.taskMetrics.failedCount}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              Completed: {dashboard.taskMetrics.completedCount}
            </div>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 1: Command Center (Chat + Approval Cards + Web Content Extractor) */}
      {activeTab === 'command' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <SurfacePanel highContrast={highContrast} className="lg:col-span-2 p-4 flex flex-col justify-between gap-3 min-h-[420px]">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div className="text-sm font-bold">AI Admin Command Center (English &amp; Hindi)</div>
              {chatMessages.length > 0 && (
                <Button variant="secondary" disabled={busy} onClick={() => void handleClearChat()}>
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </Button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 max-h-[380px] pr-1">
              {chatMessages.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs space-y-2">
                  <p className="font-semibold">
                    Give natural-language instructions in English or Hindi/Hinglish:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ADMIN_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleSendChat(undefined, q)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'admin' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-lg p-3 text-xs space-y-2 border ${
                        msg.role === 'admin'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono opacity-80">
                        <span>{msg.role === 'admin' ? 'Admin' : 'Vidya AI Admin'}</span>
                        <span>· {msg.istTimestamp}</span>
                        {msg.toolExecuted && <span>· Tool: {msg.toolExecuted}</span>}
                        {msg.executionMode && <span>· {msg.executionMode}</span>}
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                      {msg.missingFieldsPrompt && msg.missingFieldsPrompt.length > 0 && (
                        <div className="p-2 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                          Missing info needed: {msg.missingFieldsPrompt.join(', ')}
                        </div>
                      )}

                      {msg.approvalCard && (
                        <div className="p-2.5 rounded border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 space-y-2">
                          <div className="font-bold flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                            <span>{msg.approvalCard.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {msg.approvalCard.summary}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              disabled={busy}
                              onClick={() =>
                                void handleApproveTask(
                                  msg.approvalCard!.taskId,
                                  Array.isArray(msg.approvalCard!.previewData?.taskIds)
                                    ? (msg.approvalCard!.previewData!.taskIds as string[])
                                    : undefined
                                )
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Approve &amp; Execute</span>
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void handleRejectTask(msg.approvalCard!.taskId)}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Reject</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={(e) => void handleSendChat(e)} className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <input
                type="text"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="Ask Vidya AI Admin (e.g., Schedule 5 Physics notes at 8 AM IST, Draft notification, Daily report)..."
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <Button type="submit" variant="primary" disabled={busy || !instruction.trim()}>
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Execute</span>
              </Button>
            </form>
          </SurfacePanel>

          {/* Right Rail: Pending Approvals + Full-Content Web Search Tool */}
          <div className="space-y-4">
            <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
              <h3 className="text-sm font-bold">Pending Admin Approvals</h3>
              {tasks.filter((t) => t.status === 'pending_approval').length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Zero pending approvals right now.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {tasks
                    .filter((t) => t.status === 'pending_approval')
                    .slice(0, 5)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                      >
                        <div className="font-bold">{t.title}</div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                          {t.description}
                        </p>
                        <div className="flex gap-1.5">
                          <Button variant="primary" disabled={busy} onClick={() => void handleApproveTask(t.id)}>
                            Approve
                          </Button>
                          <Button variant="secondary" disabled={busy} onClick={() => void handleRejectTask(t.id)}>
                            Reject
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>Live Web Content Research</span>
              </h3>
              <form onSubmit={(e) => void handleWebSearch(e)} className="flex gap-1.5">
                <input
                  type="text"
                  value={webQuery}
                  onChange={(e) => setWebQuery(e.target.value)}
                  placeholder="Topic to search & extract content..."
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <Button type="submit" variant="secondary" disabled={busy || !webQuery.trim()}>
                  Search
                </Button>
              </form>
              {webResults.length > 0 && (
                <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                  {webResults.map((r, i) => (
                    <div key={`${r.url}-${i}`} className="p-2 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="font-bold text-blue-700 dark:text-blue-400 underline block truncate"
                      >
                        {r.title}
                      </a>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-3">
                        {r.extractedContent || r.snippet}
                      </p>
                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                        {r.contentFetched ? 'Full Page Content Extracted' : 'Snippet Only'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SurfacePanel>
          </div>
        </div>
      )}

      {/* TAB 2: Content & IST Scheduling Manager */}
      {activeTab === 'scheduler' && (
        <AiAdminTaskScheduler
          highContrast={highContrast}
          token={token}
          data={data}
          tests={tests}
          workflows={workflows}
          announcements={announcements}
          onRefreshAll={handleRefreshAll}
          onFeedback={onFeedback}
        />
      )}

      {/* TAB 3: Tasks Queue & Monitoring */}
      {activeTab === 'tasks' && (
        <AiAdminAuditAndRevisions
          highContrast={highContrast}
          tasks={tasks}
          auditLogs={auditLogs}
          revisions={revisions}
          modules={modules}
          busy={busy}
          mode="tasks"
          onApproveTask={(id) => handleApproveTask(id)}
          onRejectTask={handleRejectTask}
          onRetryTask={handleRetryTask}
          onRunDueTick={handleRunDueTick}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {/* TAB 4: Revisions & Audit Trail */}
      {activeTab === 'audit' && (
        <AiAdminAuditAndRevisions
          highContrast={highContrast}
          tasks={tasks}
          auditLogs={auditLogs}
          revisions={revisions}
          modules={modules}
          busy={busy}
          mode="audit"
          onApproveTask={(id) => handleApproveTask(id)}
          onRejectTask={handleRejectTask}
          onRetryTask={handleRetryTask}
          onRunDueTick={handleRunDueTick}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {/* TAB 5: Owner Control Panel */}
      {activeTab === 'controls' && config && (
        <AiAdminOwnerControls
          highContrast={highContrast}
          config={config}
          canConfigure={canConfigure}
          busy={busy}
          onUpdateConfig={handleUpdateConfig}
          onControlAction={handleControlAction}
        />
      )}
    </div>
  );
}
