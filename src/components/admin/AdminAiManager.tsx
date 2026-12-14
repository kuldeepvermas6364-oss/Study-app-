import { AlertTriangle, Camera, CheckCircle2, Globe, RefreshCw, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminAiOverview,
  fetchAdminScannerSubmissions,
  reviewAdminAiGeneratedItem,
  reviewAdminAiReport,
  reviewAdminScannerSubmission,
  testAdminDuckDuckGoConnection,
  testAdminGroqConnection,
  updateAdminAiConfig,
} from '../../services/apiClient.ts';
import { canManageAppSettings, canPublishContent, canVerifyContent } from '../../shared/domain/rbac.ts';
import type { AdminRole } from '../../shared/types/academic.ts';
import type {
  AiContentReviewStatus,
  AiFeatureConfig,
  AiGeneratedContentReviewItem,
  AiReportedResponseItem,
  AiToolMode,
  AiUsageStatistics,
} from '../../shared/types/ai.ts';
import type { SavedScanDocument } from '../../shared/types/scanner.ts';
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
  const [testingGroq, setTestingGroq] = useState(false);
  const [testingDuckDuckGo, setTestingDuckDuckGo] = useState(false);
  const [groqTestNotice, setGroqTestNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [configured, setConfigured] = useState(false);
  const [provider, setProvider] = useState<'groq' | 'gemini' | 'unconfigured'>('unconfigured');
  const [groqMeta, setGroqMeta] = useState<{
    configured: boolean;
    activeModel: string;
    visionModel: string;
    hasApiKey?: boolean;
    supportedModels?: ReadonlyArray<{ id: string; label: string; vision: boolean }>;
  } | null>(null);
  const [config, setConfig] = useState<AiFeatureConfig | null>(null);
  const [stats, setStats] = useState<AiUsageStatistics | null>(null);
  const [generatedContent, setGeneratedContent] = useState<AiGeneratedContentReviewItem[]>([]);
  const [reports, setReports] = useState<AiReportedResponseItem[]>([]);
  const [scanSubmissions, setScanSubmissions] = useState<SavedScanDocument[]>([]);
  const [scanEdits, setScanEdits] = useState<Record<string, { title: string; correctedText: string; reviewerNotes: string }>>({});

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [res, scansRes] = await Promise.all([
        fetchAdminAiOverview(token),
        fetchAdminScannerSubmissions(token).catch(() => ({ submissions: [] as SavedScanDocument[] })),
      ]);
      setConfigured(res.configured);
      setProvider(res.provider ?? (res.configured ? 'groq' : 'unconfigured'));
      setGroqMeta(res.groq ?? null);
      setConfig(res.config);
      setStats(res.stats);
      setGeneratedContent(res.generatedContent);
      setReports(res.reports);
      setScanSubmissions(scansRes.submissions);
      const nextEdits: Record<string, { title: string; correctedText: string; reviewerNotes: string }> = {};
      for (const s of scansRes.submissions) {
        nextEdits[s.id] = {
          title: s.title,
          correctedText: s.combinedCorrectedText || s.combinedOriginalText,
          reviewerNotes: s.reviewerNotes || '',
        };
      }
      setScanEdits(nextEdits);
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
  const canPublish = canPublishContent(adminRole);

  const handleSaveConfig = async () => {
    if (!config || !canConfigure) return;
    setSavingConfig(true);
    try {
      const res = await updateAdminAiConfig(token, {
        ...config,
        selectedModel: config.selectedModel ?? '',
      });
      setConfig(res.config);
      onFeedback('Saved server-side AI Study Assistant configuration.');
      await loadOverview();
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Failed to update AI settings.',
        true
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestGroq = async () => {
    if (!canConfigure || testingGroq) return;
    setTestingGroq(true);
    setGroqTestNotice(null);
    try {
      const res = await testAdminGroqConnection(token);
      setGroqTestNotice({ ok: res.ok, message: res.message });
      onFeedback(res.message, !res.ok);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to test Groq connection.';
      setGroqTestNotice({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setTestingGroq(false);
    }
  };

  const handleTestDuckDuckGo = async () => {
    if (!canConfigure || testingDuckDuckGo) return;
    setTestingDuckDuckGo(true);
    setGroqTestNotice(null);
    try {
      const res = await testAdminDuckDuckGoConnection(token);
      setGroqTestNotice({ ok: res.ok, message: res.message });
      onFeedback(res.message, !res.ok);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to test DuckDuckGo search.';
      setGroqTestNotice({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setTestingDuckDuckGo(false);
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

  const handleReviewScanSubmission = async (
    id: string,
    reviewStatus: 'verified' | 'rejected' | 'published'
  ) => {
    if (!canReview) return;
    const draft = scanEdits[id];
    try {
      const res = await reviewAdminScannerSubmission(token, id, {
        reviewStatus,
        title: draft?.title,
        correctedText: draft?.correctedText,
        reviewerNotes: draft?.reviewerNotes,
      });
      setScanSubmissions((prev) => prev.map((s) => (s.id === id ? res.submission : s)));
      onFeedback(`Updated submitted scan "${res.submission.title}" to "${reviewStatus}".`);
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to update submitted scan.',
        true
      );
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
              Server-side Groq Free API configuration, model governance, tool toggles, token usage, and content review. API keys stay strictly on the server.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canConfigure && (
              <>
                <Button variant="secondary" onClick={() => void handleTestGroq()} disabled={testingGroq}>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>{testingGroq ? 'Testing Groq...' : 'Test Groq Connection'}</span>
                </Button>
                <Button variant="secondary" onClick={() => void handleTestDuckDuckGo()} disabled={testingDuckDuckGo}>
                  <Globe className="w-4 h-4" aria-hidden="true" />
                  <span>{testingDuckDuckGo ? 'Testing Search...' : 'Test DuckDuckGo Search'}</span>
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => void loadOverview()}>
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            configured
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {configured ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {provider === 'groq' && groqMeta
                ? `Groq Free AI active (${groqMeta.activeModel}; Vision: ${groqMeta.visionModel}). DuckDuckGo Web Search: ${config?.webSearchEnabled !== false ? 'Ready (No API Key)' : 'Disabled'}.`
                : provider === 'gemini'
                ? `Fallback Gemini provider active because GROQ_API_KEY is not set. DuckDuckGo Web Search: ${config?.webSearchEnabled !== false ? 'Ready' : 'Disabled'}.`
                : 'GROQ_API_KEY is missing in the server environment. Configure GROQ_API_KEY in .env.local or Vercel Environment Variables.'}
            </span>
          </div>
          <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded border border-current/25">
            Provider: {provider}
          </span>
        </div>

        {groqTestNotice && (
          <div
            role="status"
            className={`rounded-lg border p-3 text-xs ${
              groqTestNotice.ok
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-200'
            }`}
          >
            {groqTestNotice.message}
          </div>
        )}

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            {[
              { label: 'Total Requests', value: stats.totalRequests },
              { label: 'Today Requests', value: stats.requestsToday },
              { label: 'Total Tokens', value: stats.totalTokens ?? 0 },
              { label: 'Prompt / Output', value: `${stats.totalPromptTokens ?? 0}/${stats.totalCompletionTokens ?? 0}` },
              { label: 'English Responses', value: stats.byLanguage.en },
              { label: 'Hindi Responses', value: stats.byLanguage.hi },
              { label: 'Pending Review', value: stats.pendingReviewGeneratedCount },
              { label: 'Open Reports', value: stats.openReportsCount },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{card.label}</p>
                <p className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 mt-0.5 truncate">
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

            <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={config.webSearchEnabled !== false}
                disabled={!canConfigure}
                onChange={(e) => setConfig({ ...config, webSearchEnabled: e.target.checked })}
                className="w-4 h-4"
              />
              <span className="font-semibold">
                Enable DuckDuckGo Web Search Grounding (Empowers AI Teacher &amp; Admin MCQ Generator · No API key required)
              </span>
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

            <div className="sm:col-span-2">
              <label htmlFor="admin-ai-model-select" className="block font-semibold mb-1">
                Groq Text AI Model (Overrides GROQ_MODEL default when selected)
              </label>
              <select
                id="admin-ai-model-select"
                disabled={!canConfigure}
                value={config.selectedModel ?? ''}
                onChange={(e) => setConfig({ ...config, selectedModel: e.target.value || undefined })}
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Environment Default Free Tier (GROQ_MODEL / llama-3.3-70b-versatile)</option>
                {(groqMeta?.supportedModels && groqMeta.supportedModels.length > 0
                  ? groqMeta.supportedModels
                  : [
                      {
                        id: 'llama-3.3-70b-versatile',
                        label: 'llama-3.3-70b-versatile (Free Tier · Recommended Quality)',
                        vision: false,
                      },
                      {
                        id: 'llama-3.1-8b-instant',
                        label: 'llama-3.1-8b-instant (Free Tier · High Quota Ultra-Fast)',
                        vision: false,
                      },
                      {
                        id: 'openai/gpt-oss-120b',
                        label: 'openai/gpt-oss-120b (Free Tier · Heavy Reasoning)',
                        vision: false,
                      },
                      {
                        id: 'openai/gpt-oss-20b',
                        label: 'openai/gpt-oss-20b (Free Tier · Fast Reasoning)',
                        vision: false,
                      },
                      {
                        id: 'qwen/qwen3-32b',
                        label: 'qwen/qwen3-32b (Free Tier · Multilingual)',
                        vision: false,
                      },
                      {
                        id: 'qwen/qwen3.8-27b',
                        label: 'qwen/qwen3.8-27b (Free Tier · Multimodal Text + Vision)',
                        vision: true,
                      },
                    ]
                ).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} — {m.label}
                  </option>
                ))}
              </select>
              {groqMeta && (
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Active Text Model: <span className="font-mono font-semibold">{groqMeta.activeModel}</span> · Vision Model:{' '}
                  <span className="font-mono font-semibold">{groqMeta.visionModel}</span>
                </p>
              )}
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

      {/* Submitted Student Scans & OCR Review */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <Camera className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Submitted Student Scans &amp; OCR Verification ({scanSubmissions.length})</span>
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Only scans explicitly submitted by students appear here; private scans remain hidden.
          </span>
        </div>

        {scanSubmissions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No student scans have been submitted for admin OCR verification yet.
          </p>
        ) : (
          <div className="space-y-4">
            {scanSubmissions.map((sub) => {
              const draft = scanEdits[sub.id] ?? {
                title: sub.title,
                correctedText: sub.combinedCorrectedText || sub.combinedOriginalText,
                reviewerNotes: sub.reviewerNotes || '',
              };
              return (
                <div
                  key={sub.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {sub.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Class {sub.classLevel} · {sub.subjectName || sub.inferredSubject || 'Subject'} ·{' '}
                        {sub.pages.length} {sub.pages.length === 1 ? 'page' : 'pages'} · Language:{' '}
                        {sub.language === 'hi' ? 'Hindi' : 'English'}
                      </p>
                    </div>
                    <StatusTag status={sub.reviewStatus} />
                  </div>

                  {sub.pages.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {sub.pages.map((pg) => (
                        <img
                          key={pg.pageNumber}
                          src={pg.imageDataUrl}
                          alt={`Submitted scan ${sub.title} page ${pg.pageNumber}`}
                          className="h-32 w-auto rounded border border-slate-300 dark:border-slate-700 object-contain bg-slate-100 dark:bg-slate-950"
                        />
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div>
                      <p className="font-semibold mb-1">Original Extracted OCR Text</p>
                      <pre className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 whitespace-pre-wrap max-h-40 overflow-y-auto">
                        {sub.combinedOriginalText || 'No original OCR text recorded.'}
                      </pre>
                    </div>
                    <div>
                      <label
                        htmlFor={`admin-scan-edit-${sub.id}`}
                        className="block font-semibold mb-1"
                      >
                        Corrected OCR Text (Admin Editable)
                      </label>
                      <textarea
                        id={`admin-scan-edit-${sub.id}`}
                        rows={5}
                        disabled={!canReview}
                        value={draft.correctedText}
                        onChange={(e) =>
                          setScanEdits((prev) => ({
                            ...prev,
                            [sub.id]: { ...draft, correctedText: e.target.value },
                          }))
                        }
                        className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>

                  {sub.aiExplanationMarkdown && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/60 dark:bg-slate-900/40">
                      <p className="font-semibold mb-1">AI Visual Explanation Attached</p>
                      <p className="line-clamp-3 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                        {sub.aiExplanationMarkdown}
                      </p>
                    </div>
                  )}

                  {canReview && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        variant="secondary"
                        onClick={() => void handleReviewScanSubmission(sub.id, 'verified')}
                      >
                        Verify &amp; Save OCR
                      </Button>
                      {canPublish && (
                        <Button
                          variant="primary"
                          onClick={() => void handleReviewScanSubmission(sub.id, 'published')}
                        >
                          Approve &amp; Publish
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        onClick={() => void handleReviewScanSubmission(sub.id, 'rejected')}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
