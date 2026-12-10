import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminAiOverview,
  reviewAdminAiGeneratedItem,
  reviewAdminAiReport,
  updateAdminAiConfig,
} from '../../services/apiClient.ts';
import { canManageAppSettings, canVerifyContent } from '../../shared/domain/rbac.ts';
import type { AdminRole } from '../../shared/types/academic.ts';
import type {
  AiContentReviewStatus,
  AiFeatureConfig,
  AiGeneratedContentReviewItem,
  AiReportedResponseItem,
  AiToolMode,
  AiUsageStatistics,
} from '../../shared/types/ai.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { StatusTag } from './AdminSharedUi.tsx';

interface AdminAiManagerProps {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const TOOL_LABELS: Record<AiToolMode, string> = {
  chat: 'AI Teacher Chat',
  concept_explainer: 'Concept Explainer',
  notes_generator: 'AI Notes Generator',
  question_explainer: 'Question Explainer',
  doubt_solver: 'Doubt Solver',
  practice_generator: 'Practice Question Generator',
};

export function AdminAiManager({
  highContrast,
  token,
  adminRole,
  onFeedback,
}: AdminAiManagerProps) {
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [config, setConfig] = useState<AiFeatureConfig | null>(null);
  const [stats, setStats] = useState<AiUsageStatistics | null>(null);
  const [generatedContent, setGeneratedContent] = useState<AiGeneratedContentReviewItem[]>([]);
  const [reports, setReports] = useState<AiReportedResponseItem[]>([]);

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchAdminAiOverview(token);
      setConfigured(res.configured);
      setConfig(res.config);
      setStats(res.stats);
      setGeneratedContent(res.generatedContent);
      setReports(res.reports);
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to load AI governance overview.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, [token, onFeedback]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const canConfigure = canManageAppSettings(adminRole);
  const canReview = canVerifyContent(adminRole);

  const handleSaveConfig = async () => {
    if (!config || !canConfigure) return;
    setSavingConfig(true);
    try {
      const res = await updateAdminAiConfig(token, config);
      setConfig(res.config);
      onFeedback('Saved server-side AI Study Assistant configuration.');
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Failed to update AI settings.',
        true
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReviewItem = async (id: string, reviewStatus: AiContentReviewStatus) => {
    if (!canReview) return;
    try {
      const res = await reviewAdminAiGeneratedItem(token, id, { reviewStatus });
      setGeneratedContent((prev) => prev.map((item) => (item.id === id ? res.item : item)));
      onFeedback(`Updated AI-generated item status to "${reviewStatus}".`);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update review status.', true);
    }
  };

  const handleReviewReport = async (
    id: string,
    status: 'reviewed' | 'resolved' | 'dismissed'
  ) => {
    if (!canReview) return;
    try {
      const res = await reviewAdminAiReport(token, id, { status });
      setReports((prev) => prev.map((r) => (r.id === id ? res.report : r)));
      onFeedback(`Marked AI response report as "${status}".`);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update report.', true);
    }
  };

  if (loading && !config) {
    return (
      <SurfacePanel highContrast={highContrast}>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Loading AI Management console...
        </p>
      </SurfacePanel>
    );
  }

  return (
    <div className="space-y-6">
      {/* Provider & Aggregated Usage Summary */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>AI Study Assistant Governance &amp; Review</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Server-side Gemini configuration, tool toggles, daily limits, content review, and inaccuracy reports. API secrets stay hidden on the server.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void loadOverview()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>

        <div
          className={`rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
            configured
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
          }`}
        >
          {configured ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {configured
              ? 'Server GEMINI_API_KEY detected cleanly (never exposed to browser or admin UI).'
              : 'GEMINI_API_KEY is missing in the server environment. Configure it in Settings > Secrets.'}
          </span>
        </div>

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Requests', value: stats.totalRequests },
              { label: 'Today Requests', value: stats.requestsToday },
              { label: 'English Responses', value: stats.byLanguage.en },
              { label: 'Hindi Responses', value: stats.byLanguage.hi },
              { label: 'Pending Review Items', value: stats.pendingReviewGeneratedCount },
              { label: 'Open Reports', value: stats.openReportsCount },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{card.label}</p>
                <p className="font-display text-xl font-bold text-slate-900 dark:text-slate-50 mt-0.5">
                  {card.value}
                </p>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      {/* AI Feature Controls */}
      {config && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>AI Controls &amp; Usage Limits</span>
            </h3>
            {!canConfigure && (
              <span className="text-xs text-slate-500">
                Read-only for Reviewer role (Super Admin / Admin required to save config)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.aiEnabled}
                disabled={!canConfigure}
                onChange={(e) => setConfig({ ...config, aiEnabled: e.target.checked })}
                className="w-4 h-4"
              />
              <span className="font-semibold">Enable AI Study Assistant Platform-Wide</span>
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.allowImageDoubts}
                disabled={!canConfigure}
                onChange={(e) => setConfig({ ...config, allowImageDoubts: e.target.checked })}
                className="w-4 h-4"
              />
              <span className="font-semibold">Allow Image-Based Doubt Uploads</span>
            </label>

            <div>
              <label htmlFor="admin-ai-daily-limit" className="block font-semibold mb-1">
                Daily Per-Student Request Limit
              </label>
              <input
                id="admin-ai-daily-limit"
                type="number"
                min={1}
                max={500}
                disabled={!canConfigure}
                value={config.dailyStudentLimit}
                onChange={(e) =>
                  setConfig({ ...config, dailyStudentLimit: Number(e.target.value) || 1 })
                }
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="admin-ai-max-chars" className="block font-semibold mb-1">
                Maximum Prompt Length (Characters)
              </label>
              <input
                id="admin-ai-max-chars"
                type="number"
                min={200}
                max={8000}
                disabled={!canConfigure}
                value={config.maxPromptChars}
                onChange={(e) =>
                  setConfig({ ...config, maxPromptChars: Number(e.target.value) || 200 })
                }
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Enabled Student AI Tools
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {(Object.keys(TOOL_LABELS) as AiToolMode[]).map((toolKey) => (
                <label
                  key={toolKey}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={config.enabledTools[toolKey]}
                    disabled={!canConfigure}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        enabledTools: {
                          ...config.enabledTools,
                          [toolKey]: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4"
                  />
                  <span>{TOOL_LABELS[toolKey]}</span>
                </label>
              ))}
            </div>
          </div>

          {canConfigure && (
            <Button variant="primary" onClick={() => void handleSaveConfig()} disabled={savingConfig}>
              {savingConfig ? 'Saving...' : 'Save AI Settings'}
            </Button>
          )}
        </SurfacePanel>
      )}

      {/* AI-Generated Notes & Practice Questions Review */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
          AI-Generated Study Notes &amp; Practice Question Review ({generatedContent.length})
        </h3>
        {generatedContent.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No AI-generated notes or practice sets have been created yet.
          </p>
        ) : (
          <div className="space-y-3">
            {generatedContent.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{item.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Class {item.classLevel} · {item.subjectName} · {item.chapterTitle} ·{' '}
                      {item.language === 'hi' ? 'Hindi' : 'English'}
                    </p>
                  </div>
                  <StatusTag status={item.reviewStatus} />
                </div>

                <p className="text-slate-700 dark:text-slate-300 line-clamp-3 whitespace-pre-wrap">
                  {item.contentMarkdown}
                </p>

                {canReview && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      variant="secondary"
                      onClick={() => void handleReviewItem(item.id, 'verified')}
                    >
                      Mark Verified
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => void handleReviewItem(item.id, 'published')}
                    >
                      Publish Reviewed
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => void handleReviewItem(item.id, 'rejected')}
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      {/* Reported Inaccurate AI Responses */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
          Reported AI Responses ({reports.length})
        </h3>
        {reports.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No student accuracy reports submitted.
          </p>
        ) : (
          <div className="space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Reason: {rep.reason}
                  </span>
                  <StatusTag status={rep.status} />
                </div>
                {rep.questionExcerpt && (
                  <p className="text-slate-600 dark:text-slate-400">
                    <strong>Question:</strong> {rep.questionExcerpt}
                  </p>
                )}
                {rep.responseExcerpt && (
                  <p className="text-slate-700 dark:text-slate-300 line-clamp-3">
                    <strong>AI Response:</strong> {rep.responseExcerpt}
                  </p>
                )}
                {canReview && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      variant="secondary"
                      onClick={() => void handleReviewReport(rep.id, 'reviewed')}
                    >
                      Mark Reviewed
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => void handleReviewReport(rep.id, 'resolved')}
                    >
                      Resolve
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => void handleReviewReport(rep.id, 'dismissed')}
                    >
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
