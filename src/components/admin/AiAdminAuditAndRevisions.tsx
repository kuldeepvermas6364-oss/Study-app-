/**
 * Task Monitoring Queue, Content Revision Rollback, Tamper-Resistant Audit Log & Admin Knowledge Base
 */

import {
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  RotateCcw,
  Shield,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AiAdminAuditLogEntry,
  AiAdminModuleInfo,
  AiAdminTask,
  AiAdminTaskStatus,
  ContentRevisionRecord,
} from '../../shared/types/aiAdmin.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface AiAdminAuditAndRevisionsProps {
  highContrast: boolean;
  tasks: AiAdminTask[];
  auditLogs: AiAdminAuditLogEntry[];
  revisions: ContentRevisionRecord[];
  modules: AiAdminModuleInfo[];
  busy: boolean;
  mode: 'tasks' | 'audit';
  onApproveTask: (taskId: string) => Promise<void>;
  onRejectTask: (taskId: string) => Promise<void>;
  onRetryTask: (taskId: string) => Promise<void>;
  onRunDueTick: () => Promise<void>;
  onRestoreRevision: (revisionId: string) => Promise<void>;
}

const FILTER_OPTIONS: Array<{ id: AiAdminTaskStatus | 'all' | 'running'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending_approval', label: 'Pending Approval' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'running', label: 'Running' },
  { id: 'completed', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
];

export function AiAdminAuditAndRevisions({
  highContrast,
  tasks,
  auditLogs,
  revisions,
  modules,
  busy,
  mode,
  onApproveTask,
  onRejectTask,
  onRetryTask,
  onRunDueTick,
  onRestoreRevision,
}: AiAdminAuditAndRevisionsProps) {
  const [filter, setFilter] = useState<AiAdminTaskStatus | 'all' | 'running'>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'all') return true;
    if (filter === 'running') return t.status === 'processing' || t.status === 'publishing';
    if (filter === 'completed') return t.status === 'completed' || t.status === 'published';
    return t.status === filter;
  });

  const filteredLogs = auditLogs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.toolName.toLowerCase().includes(q) ||
      l.summary.toLowerCase().includes(q)
    );
  });

  if (mode === 'tasks') {
    return (
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Task Management &amp; IST Scheduler Queue</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Monitor scheduled IST publications, pending human approvals, completed tasks, and retry failed tasks safely.
            </p>
          </div>
          <Button variant="secondary" disabled={busy} onClick={() => void onRunDueTick()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Run Due Tasks Now</span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                filter === opt.id
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {filteredTasks.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400 p-3 rounded border border-dashed border-slate-300 dark:border-slate-700">
            No tasks match filter "{filter}".
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredTasks.map((t) => (
              <div
                key={t.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{t.title}</span>
                    <span className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px] uppercase">
                      {t.status}
                    </span>
                    <span className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[10px]">
                      {t.executionMode}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{t.description}</p>
                  <div className="font-mono text-[11px] text-slate-500 flex flex-wrap gap-3">
                    <span>ID: {t.id}</span>
                    {t.scheduledIstLabel && <span>IST: {t.scheduledIstLabel}</span>}
                    <span>Approval: {t.approvalStatus}</span>
                    <span>Retries: {t.retryCount}/{t.maxRetries}</span>
                  </div>
                  {t.lastError && (
                    <div className="text-red-700 dark:text-red-400 font-mono text-[11px]">
                      Error: {t.lastError}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {t.status === 'pending_approval' && (
                    <>
                      <Button variant="primary" disabled={busy} onClick={() => void onApproveTask(t.id)}>
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Approve</span>
                      </Button>
                      <Button variant="secondary" disabled={busy} onClick={() => void onRejectTask(t.id)}>
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Reject</span>
                      </Button>
                    </>
                  )}
                  {t.status === 'failed' && (
                    <Button variant="secondary" disabled={busy} onClick={() => void onRetryTask(t.id)}>
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    );
  }

  // mode === 'audit': Revisions + Immutable Audit Logs + Knowledge Base
  return (
    <div className="space-y-4">
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <History className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>Content Revisions &amp; 1-Click Version Restore</span>
        </h3>
        {revisions.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            No AI content revisions recorded yet. Every AI edit saves an immutable pre-edit snapshot here.
          </p>
        ) : (
          <div className="space-y-2">
            {revisions.map((rev) => (
              <div
                key={rev.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold">
                    {rev.title} <span className="font-mono text-[11px] text-slate-500">({rev.resourceType})</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">{rev.changeSummary}</div>
                  <div className="font-mono text-[11px] text-slate-500">{rev.istTimestamp} · {rev.id}</div>
                </div>
                <Button variant="secondary" disabled={busy} onClick={() => void onRestoreRevision(rev.id)}>
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Restore Version</span>
                </Button>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>Tamper-Resistant AI Admin Audit Log (Append-Only)</span>
          </h3>
          <input
            type="search"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter logs by action or summary..."
            className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-64 max-w-full"
          />
        </div>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-80">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-2">IST Time</th>
                <th className="p-2">Actor</th>
                <th className="p-2">Tool / Action</th>
                <th className="p-2">Mode</th>
                <th className="p-2">Outcome</th>
                <th className="p-2">Summary</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.slice(0, 60).map((log) => (
                <tr key={log.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="p-2 font-mono text-[11px] whitespace-nowrap">{log.istTimestamp}</td>
                  <td className="p-2 font-mono text-[11px]">{log.actorType}</td>
                  <td className="p-2 font-mono text-[11px]">{log.toolName}</td>
                  <td className="p-2 font-mono text-[11px]">{log.executionMode}</td>
                  <td className="p-2 font-mono text-[11px]">{log.outcome}</td>
                  <td className="p-2">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
        <h3 className="text-sm font-bold">Discovered Admin Panel Knowledge Base ({modules.length} Modules)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {modules.map((mod) => (
            <div key={mod.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>{mod.label}</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700">
                  {mod.aiExecutionMode}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 mt-1">{mod.purpose}</p>
            </div>
          ))}
        </div>
      </SurfacePanel>
    </div>
  );
}
