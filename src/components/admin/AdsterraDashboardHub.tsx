/**
 * Adsterra Publisher Revenue & Analytics Hub
 *
 * Implements:
 * 1. Main Revenue KPI cards with real period comparison badges (no fake data)
 * 2. Interactive SVG Charts (Daily / Weekly / Monthly + Metric Switcher + Date Filter)
 * 3. Ad Placement Analytics (SmartLink active vs Popunder historical/inactive)
 * 4. Dedicated SmartLink & Reward Center Sub-ID section
 * 5. Country and conditional Device/OS/Browser analytics
 * 6. Detailed Grouped Reports with CSV export & print support
 * 7. VidyaSetu Ad Management Registry (user-click Reward Center policy)
 * 8. API Connection Management (ADSTERRA_API_KEY server env info, Test API, Sync, Auto-refresh)
 */

import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Filter,
  Globe,
  Info,
  KeyRound,
  Layers,
  Link as LinkIcon,
  Monitor,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Smartphone,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, useTransition, type FormEvent } from 'react';
import {
  clearAdsterraTokenApi,
  downloadAdsterraCsvReport,
  fetchAdsterraAnalyticsOverview,
  saveAdsterraApiKeyApi,
  syncAdsterraAnalyticsApi,
  testAdsterraConnectionApi,
} from '../../services/apiClient.ts';
import type {
  AdsterraChartGranularity,
  AdsterraChartPoint,
  AdsterraDashboardResponse,
  AdsterraDatePreset,
  AdsterraGroupBy,
  AdsterraPlacementAnalytics,
} from '../../shared/types/adsterra.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { AdminAdControlsManager } from './AdminAdControlsManager.tsx';

interface AdsterraDashboardProps {
  highContrast: boolean;
  token: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

type DashboardTabId =
  | 'overview'
  | 'placements'
  | 'smartlinks'
  | 'countries'
  | 'reports'
  | 'ad_management'
  | 'ad_controls'
  | 'settings';

export function AdsterraDashboardHub({
  highContrast,
  token,
  onFeedback,
}: AdsterraDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTabId>('overview');
  const [isPending, startTransition] = useTransition();

  // Filters
  const [preset, setPreset] = useState<AdsterraDatePreset>('last_30_days');
  const [customStart, setCustomStart] = useState('');
  const [customFinish, setCustomFinish] = useState('');
  const [reportGroupBy, setReportGroupBy] = useState<AdsterraGroupBy>('placement');

  // Chart controls
  const [chartGranularity, setChartGranularity] = useState<AdsterraChartGranularity>('daily');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'impressions' | 'clicks' | 'ctr' | 'cpm'>('revenue');

  // Data & loading states
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [data, setData] = useState<AdsterraDashboardResponse | null>(null);

  // Settings inputs
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [autoSyncInterval, setAutoSyncInterval] = useState(30);

  // Search & filter
  const [placementSearch, setPlacementSearch] = useState('');

  const loadOverview = useCallback(
    async (overridePreset?: AdsterraDatePreset) => {
      if (!token) return;
      setLoading(true);
      try {
        const activePreset = overridePreset ?? preset;
        const res = await fetchAdsterraAnalyticsOverview(token, {
          preset: activePreset,
          startDate: activePreset === 'custom' ? customStart : undefined,
          finishDate: activePreset === 'custom' ? customFinish : undefined,
          groupBy: reportGroupBy,
        });
        setData(res);
        setAutoSyncEnabled(res.sync.autoSyncEnabled);
        setAutoSyncInterval(res.sync.autoSyncIntervalMinutes);
      } catch (err) {
        onFeedback(err instanceof Error ? err.message : 'Failed to load Adsterra dashboard.', true);
      } finally {
        setLoading(false);
      }
    },
    [token, preset, customStart, customFinish, reportGroupBy, onFeedback]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handlePresetChange = (newPreset: AdsterraDatePreset) => {
    setPreset(newPreset);
    startTransition(() => {
      void loadOverview(newPreset);
    });
  };

  const handleApplyCustomDates = (e: FormEvent) => {
    e.preventDefault();
    if (!customStart || !customFinish) {
      onFeedback('Please select both Start and Finish dates.', true);
      return;
    }
    setPreset('custom');
    void loadOverview('custom');
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    try {
      const res = await testAdsterraConnectionApi(token);
      if (res.ok) {
        onFeedback(`Connection successful! ${res.message}`);
      } else {
        onFeedback(res.message, true);
      }
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Adsterra connection test failed.', true);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncAdsterraAnalyticsApi(token);
      if (res.ok) {
        onFeedback(`Synchronized successfully! ${res.message}`);
      } else {
        onFeedback(res.message, true);
      }
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Synchronization failed.', true);
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveTokenAndSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await saveAdsterraApiKeyApi(token, {
        apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : undefined,
        autoSyncEnabled,
        autoSyncIntervalMinutes: Number(autoSyncInterval),
      });
      onFeedback(res.message);
      setApiKeyInput('');
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save Adsterra configuration.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearToken = async () => {
    if (!window.confirm('Are you sure you want to remove the sealed Adsterra API token from this server?')) {
      return;
    }
    setSavingConfig(true);
    try {
      const res = await clearAdsterraTokenApi(token);
      onFeedback(res.message);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to clear token.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      await downloadAdsterraCsvReport(token, {
        preset,
        startDate: preset === 'custom' ? customStart : undefined,
        finishDate: preset === 'custom' ? customFinish : undefined,
        groupBy: reportGroupBy,
      });
      onFeedback('Adsterra CSV report downloaded successfully.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to download CSV.', true);
    }
  };

  const sync = data?.sync;
  const kpis = data?.kpis;
  const charts = data?.charts;
  const placements = useMemo(() => {
    const list = data?.placements ?? [];
    if (!placementSearch.trim()) return list;
    const q = placementSearch.toLowerCase();
    return list.filter(
      (p) =>
        p.placementName.toLowerCase().includes(q) ||
        p.placementId.toLowerCase().includes(q) ||
        p.adFormat.toLowerCase().includes(q)
    );
  }, [data?.placements, placementSearch]);

  const activeChartPoints: AdsterraChartPoint[] = useMemo(() => {
    if (!charts) return [];
    if (chartGranularity === 'weekly') return charts.weekly;
    if (chartGranularity === 'monthly') return charts.monthly;
    return charts.daily;
  }, [charts, chartGranularity]);

  const isConfigured = Boolean(sync?.tokenConfigured);

  return (
    <div className="space-y-6">
      {/* Top Header & Sync Health Banner */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 flex items-center justify-center text-blue-700 dark:text-blue-400">
                <BarChart3 className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Adsterra Revenue &amp; Publisher Analytics
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Official Publisher API v3 synchronized reporting for VidyaSetu. Zero simulated metrics. Popunder is permanently removed; SmartLink is restricted strictly to student Reward Center user clicks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={syncing || testingConnection}
              onClick={() => void handleTestConnection()}
            >
              <KeyRound className={`w-4 h-4 ${testingConnection ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{testingConnection ? 'Testing...' : 'Test Connection'}</span>
            </Button>
            <Button
              variant="primary"
              disabled={syncing || !isConfigured}
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
            </Button>
            <Button variant="secondary" onClick={() => void handleExportCsv()}>
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Print</span>
            </Button>
          </div>
        </div>

        {/* Sync Status Alert Banner */}
        <div
          className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            !isConfigured
              ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
              : sync?.status === 'error'
              ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!isConfigured ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            ) : sync?.status === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <span className="font-semibold">
                {!isConfigured
                  ? 'API Token Not Configured'
                  : sync?.status === 'error'
                  ? 'Synchronization Error'
                  : 'Adsterra API Synchronized'}
              </span>
              <span className="mx-1.5 opacity-60">·</span>
              <span className="opacity-90">
                {!isConfigured
                  ? `Add ${sync?.envVarName || 'ADSTERRA_API_KEY'} in App Secrets / Server Environment Variables or configure it in API Connection below.`
                  : sync?.lastError
                  ? sync.lastError
                  : `Last Synced: ${sync?.lastSyncedAt ? new Date(sync.lastSyncedAt).toLocaleString() : 'Pending'}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
            <span className="px-2 py-0.5 rounded bg-white/70 dark:bg-slate-900/70 border border-current">
              Source: {sync?.tokenSource === 'env_var' ? 'Server Env Var (ADSTERRA_API_KEY)' : sync?.tokenSource === 'sealed_admin_secret' ? 'Sealed Admin Secret' : 'Not Configured'}
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
          {[
            { id: 'overview', label: 'Overview & Charts' },
            { id: 'placements', label: `Placements (${data?.placements?.length ?? 0})` },
            { id: 'smartlinks', label: `SmartLink & Reward Center (${data?.smartLinks?.length ?? 0})` },
            { id: 'countries', label: `Countries (${data?.countries?.length ?? 0})` },
            { id: 'reports', label: 'Detailed Reports' },
            { id: 'ad_management', label: 'Ad Registry & Policy' },
            { id: 'settings', label: 'API Connection' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => startTransition(() => setActiveTab(tab.id as DashboardTabId))}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-blue-600 text-white dark:bg-blue-500'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Global Date Range Preset Filter Bar (visible across data tabs) */}
        {activeTab !== 'settings' && activeTab !== 'ad_management' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 flex items-center gap-1 mr-1">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Period:</span>
              </span>
              {[
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: 'last_7_days', label: 'Last 7 Days' },
                { id: 'last_30_days', label: 'Last 30 Days' },
                { id: 'this_month', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetChange(p.id as AdsterraDatePreset)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                    preset === p.id
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Custom Date Form */}
            <form onSubmit={handleApplyCustomDates} className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                aria-label="Start Date"
              />
              <span className="text-slate-400 text-xs">to</span>
              <input
                type="date"
                value={customFinish}
                onChange={(e) => setCustomFinish(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                aria-label="Finish Date"
              />
              <Button type="submit" variant="secondary" className="px-2.5 py-1 text-xs">
                Apply
              </Button>
            </form>
          </div>
        )}
      </SurfacePanel>

      {/* TAB 1: OVERVIEW & REVENUE CHARTS */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Main Revenue KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {/* Total Revenue */}
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Total Revenue</span>
              <div className="text-2xl font-extrabold font-display text-emerald-600 dark:text-emerald-400">
                ${kpis?.totalRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[10px] text-slate-400 font-mono">Currency: USD</span>
            </SurfacePanel>

            {/* Today Revenue */}
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Today's Revenue</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50">
                ${kpis?.todayRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <div className="text-[11px] flex items-center gap-1 font-medium">
                {kpis?.comparisons?.todayVsYesterday?.changePercent !== null ? (
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      (kpis?.comparisons?.todayVsYesterday?.changePercent ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(kpis?.comparisons?.todayVsYesterday?.changePercent ?? 0) >= 0 ? (
                      <ArrowUpRight className="w-3 h-3" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3" />
                    )}
                    {Math.abs(kpis?.comparisons?.todayVsYesterday?.changePercent ?? 0)}% vs yesterday
                  </span>
                ) : (
                  <span className="text-slate-400">vs Yesterday: ${kpis?.yesterdayRevenue?.toFixed(2) ?? '0.00'}</span>
                )}
              </div>
            </SurfacePanel>

            {/* Yesterday Revenue */}
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Yesterday's Revenue</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50">
                ${kpis?.yesterdayRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[10px] text-slate-500">
                {kpis?.yesterdayImpressions?.toLocaleString() ?? 0} impr · {kpis?.yesterdayClicks ?? 0} clicks
              </span>
            </SurfacePanel>

            {/* Last 7 Days Revenue */}
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Last 7 Days</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50">
                ${kpis?.last7DaysRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <div className="text-[11px]">
                {kpis?.comparisons?.last7VsPrev7?.changePercent !== null ? (
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      (kpis?.comparisons?.last7VsPrev7?.changePercent ?? 0) >= 0
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                    }`}
                  >
                    {(kpis?.comparisons?.last7VsPrev7?.changePercent ?? 0) >= 0 ? (
                      <ArrowUpRight className="w-3 h-3" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3" />
                    )}
                    {Math.abs(kpis?.comparisons?.last7VsPrev7?.changePercent ?? 0)}% vs prev 7d
                  </span>
                ) : (
                  <span className="text-slate-400">No previous 7d comparison</span>
                )}
              </div>
            </SurfacePanel>

            {/* Last 30 Days Revenue */}
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Last 30 Days</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50">
                ${kpis?.last30DaysRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[10px] text-slate-500">
                This Month: ${kpis?.thisMonthRevenue?.toFixed(2) ?? '0.00'} · Last Month: ${kpis?.lastMonthRevenue?.toFixed(2) ?? '0.00'}
              </span>
            </SurfacePanel>
          </div>

          {/* Secondary Volume Metrics Grid (Impressions, Clicks, CTR, CPM) */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs text-slate-500 font-medium">Selected Period Impressions</span>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {kpis?.totalImpressions?.toLocaleString() ?? 0}
              </div>
              <span className="text-[10px] text-slate-400">
                {typeof kpis?.comparisons?.rangeImpressions?.changePercent === 'number'
                  ? `${kpis.comparisons.rangeImpressions.changePercent > 0 ? '+' : ''}${kpis.comparisons.rangeImpressions.changePercent}% vs prior period`
                  : 'Based on actual API rows'}
              </span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs text-slate-500 font-medium">Selected Period Clicks</span>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {kpis?.totalClicks?.toLocaleString() ?? 0}
              </div>
              <span className="text-[10px] text-slate-400">
                {typeof kpis?.comparisons?.rangeClicks?.changePercent === 'number'
                  ? `${kpis.comparisons.rangeClicks.changePercent > 0 ? '+' : ''}${kpis.comparisons.rangeClicks.changePercent}% vs prior period`
                  : 'Intentional interactions'}
              </span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs text-slate-500 font-medium">Average CTR</span>
              <div className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400">
                {kpis?.averageCtr?.toFixed(2) ?? '0.00'}%
              </div>
              <span className="text-[10px] text-slate-400">Click-through rate</span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs text-slate-500 font-medium">Average CPM</span>
              <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
                ${kpis?.averageCpm?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[10px] text-slate-400">Revenue per 1,000 impressions</span>
            </SurfacePanel>
          </div>

          {/* Interactive Chart Section */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Advertising Performance Trends
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Interactive visualization of synchronized Adsterra publisher data.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Granularity Toggle */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
                  {(['daily', 'weekly', 'monthly'] as AdsterraChartGranularity[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setChartGranularity(g)}
                      className={`px-2.5 py-1 rounded font-medium capitalize cursor-pointer transition-colors ${
                        chartGranularity === g
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>

                {/* Metric Selector */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
                  {[
                    { id: 'revenue', label: 'Revenue ($)' },
                    { id: 'impressions', label: 'Impressions' },
                    { id: 'clicks', label: 'Clicks' },
                    { id: 'ctr', label: 'CTR (%)' },
                    { id: 'cpm', label: 'CPM ($)' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setChartMetric(m.id as any)}
                      className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                        chartMetric === m.id
                          ? 'bg-emerald-600 text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* SVG Rendered Interactive Graph */}
            {activeChartPoints.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {!isConfigured
                  ? 'No synchronized Adsterra statistics yet. Configure ADSTERRA_API_KEY in App Secrets or API Connection settings to load live reporting.'
                  : 'No activity recorded in the selected period.'}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="w-full h-56 relative border border-slate-100 dark:border-slate-800 rounded-xl bg-slate-50/40 dark:bg-slate-900/30 p-3 flex items-end">
                  <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 800 200">
                    <defs>
                      <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563eb" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Polyline Graph */}
                    {(() => {
                      const values = activeChartPoints.map((p) => p[chartMetric]);
                      const maxVal = Math.max(...values, 0.01);
                      const minVal = 0;
                      const count = activeChartPoints.length;

                      const coords = activeChartPoints.map((p, i) => {
                        const x = count === 1 ? 400 : (i / (count - 1)) * 760 + 20;
                        const y = 180 - (p[chartMetric] / maxVal) * 160;
                        return { x, y, pt: p };
                      });

                      const pointsStr = coords.map((c) => `${c.x},${c.y}`).join(' ');
                      const areaStr = `20,180 ${pointsStr} 780,180`;

                      return (
                        <>
                          <polygon points={areaStr} fill="url(#chartGradient)" />
                          <polyline fill="none" stroke="#2563eb" strokeWidth="2.5" points={pointsStr} />
                          {coords.map((c) => (
                            <g key={c.pt.key} className="group cursor-pointer">
                              <circle
                                cx={c.x}
                                cy={c.y}
                                r="4"
                                className="fill-white stroke-blue-600 dark:stroke-blue-400 stroke-2 hover:r-6 transition-all"
                              />
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>

                {/* Table Data Preview of Points */}
                <div className="overflow-x-auto max-h-48">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      <tr>
                        <th className="p-2">Period Key</th>
                        <th className="p-2 text-right">Revenue (USD)</th>
                        <th className="p-2 text-right">Impressions</th>
                        <th className="p-2 text-right">Clicks</th>
                        <th className="p-2 text-right">CTR (%)</th>
                        <th className="p-2 text-right">CPM (USD)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeChartPoints.map((pt) => (
                        <tr key={pt.key} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                          <td className="p-2 font-medium">{pt.label}</td>
                          <td className="p-2 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                            ${pt.revenue.toFixed(2)}
                          </td>
                          <td className="p-2 text-right">{pt.impressions.toLocaleString()}</td>
                          <td className="p-2 text-right">{pt.clicks.toLocaleString()}</td>
                          <td className="p-2 text-right">{pt.ctr.toFixed(2)}%</td>
                          <td className="p-2 text-right">${pt.cpm.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </SurfacePanel>

          {/* Best Placement Highlight Banner */}
          {data?.bestPlacement && (
            <SurfacePanel highContrast={highContrast} className="space-y-2 border-l-4 border-l-blue-600">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-bold">
                    Top Performing Adsterra Placement
                  </span>
                  <h4 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    {data.bestPlacement.placementName} ({data.bestPlacement.adFormat})
                  </h4>
                  <p className="text-xs text-slate-500">
                    Domain: {data.bestPlacement.websiteName} · Placement ID: {data.bestPlacement.placementId}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs font-mono">
                  <div className="text-right">
                    <span className="block text-slate-400 text-[10px]">Revenue</span>
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-base">
                      ${data.bestPlacement.revenue.toFixed(2)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-slate-400 text-[10px]">CTR / CPM</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {data.bestPlacement.ctr}% / ${data.bestPlacement.cpm}
                    </span>
                  </div>
                </div>
              </div>
            </SurfacePanel>
          )}
        </div>
      )}

      {/* TAB 2: AD PLACEMENT ANALYTICS */}
      {activeTab === 'placements' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Ad Placement Performance
              </h3>
              <p className="text-xs text-slate-500">
                Every Adsterra placement registered with your account. Historical Popunder units are clearly identified as removed and inactive.
              </p>
            </div>
            <div className="w-64">
              <input
                type="text"
                placeholder="Search placement..."
                value={placementSearch}
                onChange={(e) => setPlacementSearch(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="bg-slate-100 dark:bg-slate-800 font-semibold uppercase font-mono text-[11px]">
                <tr>
                  <th className="p-3">Placement</th>
                  <th className="p-3">Format</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Impressions</th>
                  <th className="p-3 text-right">Clicks</th>
                  <th className="p-3 text-right">CTR (%)</th>
                  <th className="p-3 text-right">CPM ($)</th>
                  <th className="p-3 text-right">Revenue ($)</th>
                  <th className="p-3 text-right">Last Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {placements.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-500">
                      {!isConfigured
                        ? 'No placement data. Configure ADSTERRA_API_KEY in App Secrets or API Connection settings to sync.'
                        : 'No placements found matching query.'}
                    </td>
                  </tr>
                ) : (
                  placements.map((p) => (
                    <tr key={p.placementId} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                      <td className="p-3 font-medium">
                        <div>{p.placementName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          ID: {p.placementId} · {p.websiteName}
                        </div>
                      </td>
                      <td className="p-3 font-mono text-[11px]">{p.adFormat}</td>
                      <td className="p-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                            p.status === 'active'
                              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {p.status === 'active' ? 'Active' : 'Historical (Inactive)'}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono">{p.impressions.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono">{p.clicks.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono">{p.ctr.toFixed(2)}%</td>
                      <td className="p-3 text-right font-mono">${p.cpm.toFixed(2)}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        ${p.revenue.toFixed(2)}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-400">
                        {p.lastActivityDate || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SurfacePanel>
      )}

      {/* TAB 3: SMARTLINK ANALYTICS */}
      {activeTab === 'smartlinks' && (
        <div className="space-y-6">
          {/* Reward Center Dedicated Summary */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="space-y-1">
              <span className="text-[10px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-bold">
                Designated Reward Center Placement
              </span>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Reward Center SmartLink Performance (User-Click Only)
              </h3>
              <p className="text-xs text-slate-500">
                Performance tracking for SmartLinks triggered strictly by student interactions inside Daily Rewards (Sub-ID: reward_center_daily_offer).
              </p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                <span className="text-slate-400 text-[10px] block">Reward Center Revenue</span>
                <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                  ${data?.rewardCenterSummary?.revenue?.toFixed(2) ?? '0.00'}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                <span className="text-slate-400 text-[10px] block">Verified Clicks</span>
                <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {data?.rewardCenterSummary?.clicks?.toLocaleString() ?? 0}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                <span className="text-slate-400 text-[10px] block">Impressions / CTR</span>
                <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {data?.rewardCenterSummary?.ctr?.toFixed(2) ?? '0.00'}%
                </span>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                <span className="text-slate-400 text-[10px] block">Average CPM</span>
                <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  ${data?.rewardCenterSummary?.cpm?.toFixed(2) ?? '0.00'}
                </span>
              </div>
            </div>
          </SurfacePanel>

          {/* SmartLink Placement Breakdown */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              All SmartLink Placements &amp; Sub-IDs
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(data?.smartLinks ?? []).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 col-span-2">
                  No SmartLink statistics recorded yet.
                </div>
              ) : (
                data?.smartLinks.map((sl) => (
                  <div
                    key={sl.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-sm">{sl.name}</span>
                        <div className="text-[10px] text-slate-400 font-mono">
                          Sub-ID: {sl.subId} · ID: {sl.placementId}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                          sl.isRewardCenter
                            ? 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300 font-bold'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {sl.isRewardCenter ? 'Reward Center' : 'SmartLink'}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-center text-xs font-mono">
                      <div className="p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span className="text-[9px] text-slate-400 block">Revenue</span>
                        <span className="font-bold text-emerald-600">${sl.revenue.toFixed(2)}</span>
                      </div>
                      <div className="p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span className="text-[9px] text-slate-400 block">Clicks</span>
                        <span className="font-semibold">{sl.clicks}</span>
                      </div>
                      <div className="p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span className="text-[9px] text-slate-400 block">CTR</span>
                        <span className="font-semibold">{sl.ctr.toFixed(1)}%</span>
                      </div>
                      <div className="p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span className="text-[9px] text-slate-400 block">CPM</span>
                        <span className="font-semibold">${sl.cpm.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 4: COUNTRY & DEVICE ANALYTICS */}
      {activeTab === 'countries' && (
        <div className="space-y-6">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Country-Wise Revenue &amp; Traffic
              </h3>
              <p className="text-xs text-slate-500">
                Geographic performance returned directly from Adsterra Publisher statistics.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
                <thead className="bg-slate-100 dark:bg-slate-800 font-semibold uppercase font-mono text-[11px]">
                  <tr>
                    <th className="p-3">Country</th>
                    <th className="p-3 text-right">Impressions</th>
                    <th className="p-3 text-right">Clicks</th>
                    <th className="p-3 text-right">CTR (%)</th>
                    <th className="p-3 text-right">CPM ($)</th>
                    <th className="p-3 text-right">Revenue ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(data?.countries ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        No country rows returned for this period.
                      </td>
                    </tr>
                  ) : (
                    data?.countries.map((c) => (
                      <tr key={c.country} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                        <td className="p-3 font-medium flex items-center gap-2">
                          <Globe className="w-4 h-4 text-slate-400" aria-hidden="true" />
                          <span>{c.country}</span>
                        </td>
                        <td className="p-3 text-right font-mono">{c.impressions.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono">{c.clicks.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono">{c.ctr.toFixed(2)}%</td>
                        <td className="p-3 text-right font-mono">${c.cpm.toFixed(2)}</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          ${c.revenue.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SurfacePanel>

          {/* Conditional Device / OS / Browser Section */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Device, OS &amp; Browser Analytics
              </h3>
              <p className="text-xs text-slate-500">
                Strict Rule: Only displays OS and browser statistics if the official API actually supplies them. Never invents unavailable metrics.
              </p>
            </div>

            {data?.devices?.supportedByApi ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500">Operating System Breakdown</h4>
                  <table className="w-full text-xs font-mono">
                    <tbody>
                      {data.devices.osRows.map((osRow) => (
                        <tr key={osRow.name} className="border-b border-slate-200 dark:border-slate-800">
                          <td className="p-2 font-medium">{osRow.name}</td>
                          <td className="p-2 text-right">{osRow.impressions.toLocaleString()} impr</td>
                          <td className="p-2 text-right font-bold text-emerald-600">${osRow.revenue.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500">Browser Breakdown</h4>
                  <table className="w-full text-xs font-mono">
                    <tbody>
                      {data.devices.browserRows.map((bRow) => (
                        <tr key={bRow.name} className="border-b border-slate-200 dark:border-slate-800">
                          <td className="p-2 font-medium">{bRow.name}</td>
                          <td className="p-2 text-right">{bRow.impressions.toLocaleString()} impr</td>
                          <td className="p-2 text-right font-bold text-emerald-600">${bRow.revenue.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 text-xs text-slate-500 space-y-1">
                <div className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                  <Info className="w-4 h-4 text-blue-600" aria-hidden="true" />
                  <span>{data?.devices?.message || 'Device analytics pending API response.'}</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  When Adsterra Publisher API includes OS/Browser breakdown dimensions in its reporting response, they will appear in this table automatically.
                </p>
              </div>
            )}
          </SurfacePanel>
        </div>
      )}

      {/* TAB 5: DETAILED GROUPED REPORTS */}
      {activeTab === 'reports' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Detailed Revenue Reports
              </h3>
              <p className="text-xs text-slate-500">
                Filter and group synchronized performance data by multiple dimensions.
              </p>
            </div>

            {/* Group By Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Group By:</span>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
                {(['date', 'website', 'placement', 'smartlink', 'sub_id', 'country'] as AdsterraGroupBy[]).map(
                  (gb) => (
                    <button
                      key={gb}
                      type="button"
                      onClick={() => {
                        setReportGroupBy(gb);
                        void loadOverview();
                      }}
                      className={`px-2.5 py-1 rounded font-medium capitalize cursor-pointer transition-colors ${
                        reportGroupBy === gb
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      {gb.replace('_', ' ')}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="bg-slate-100 dark:bg-slate-800 font-semibold uppercase font-mono text-[11px]">
                <tr>
                  <th className="p-3">Dimension ({reportGroupBy.replace('_', ' ')})</th>
                  <th className="p-3">Details / Tag</th>
                  <th className="p-3 text-right">Impressions</th>
                  <th className="p-3 text-right">Clicks</th>
                  <th className="p-3 text-right">CTR (%)</th>
                  <th className="p-3 text-right">CPM ($)</th>
                  <th className="p-3 text-right">Revenue (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(data?.groupedReport ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      No report rows recorded for the current filter.
                    </td>
                  </tr>
                ) : (
                  data?.groupedReport.map((r) => (
                    <tr key={r.groupKey} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                      <td className="p-3 font-semibold font-mono">{r.label}</td>
                      <td className="p-3 text-slate-500">
                        {r.secondaryLabel && <div>{r.secondaryLabel}</div>}
                        {r.statusTag && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800">
                            {r.statusTag}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono">{r.impressions.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono">{r.clicks.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono">{r.ctr.toFixed(2)}%</td>
                      <td className="p-3 text-right font-mono">${r.cpm.toFixed(2)}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        ${r.revenue.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SurfacePanel>
      )}

      {/* TAB 6: AD MANAGEMENT OVERVIEW & REGISTRY */}
      {activeTab === 'ad_management' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              VidyaSetu Ad Management &amp; Placement Registry
            </h3>
            <p className="text-xs text-slate-500">
              Strict Advertising Policy: SmartLink is restricted exclusively to intentional Reward Center user clicks. Normal navigation, scrolling, page loads, and quiz buttons never trigger advertisements.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(data?.appRegistry ?? []).map((reg) => (
              <div
                key={reg.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{reg.format}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-semibold ${
                      reg.status === 'active'
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    }`}
                  >
                    {reg.status === 'active' ? 'Active Placement' : 'Removed / Disabled'}
                  </span>
                </div>

                <div className="space-y-1 text-slate-600 dark:text-slate-400">
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Page:</span> {reg.page}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Location:</span> {reg.location}
                  </div>
                  <div className="font-mono text-[11px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Sub-ID:</span> {reg.subId}
                  </div>
                </div>

                <div className="p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] leading-relaxed">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 block">Trigger Policy:</span>
                  {reg.triggerPolicy}
                </div>
              </div>
            ))}
          </div>
        </SurfacePanel>
      )}

      {activeTab === 'ad_controls' && (
        <AdminAdControlsManager
          highContrast={highContrast}
          token={token}
          onFeedback={onFeedback}
        />
      )}

      {/* TAB 7: API CONNECTION & SETTINGS */}
      {activeTab === 'settings' && (
        <SurfacePanel highContrast={highContrast} className="space-y-6">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Adsterra Publisher API Connection Settings</span>
            </h3>
            <p className="text-xs text-slate-500">
              Configure your Publisher API Token securely on the server. The token is never exposed to frontend JavaScript or client logs.
            </p>
          </div>

          {/* Server Environment Variable / Secrets Instructions Card */}
          <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/20 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-blue-900 dark:text-blue-300">
              <Sparkles className="w-4 h-4 text-blue-600" aria-hidden="true" />
              <span>Recommended Setup (Server Secrets):</span>
            </div>
            <p className="text-slate-700 dark:text-slate-300">
              Add your Adsterra Publisher API Token in your <strong>AI Studio Secrets &rarr; Environment Variables</strong> under the exact name:
            </p>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 font-mono font-bold text-sm text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 inline-block">
              ADSTERRA_API_KEY
            </div>
            <p className="text-[11px] text-slate-500">
              Once configured, the server automatically reads <code className="font-mono">process.env.ADSTERRA_API_KEY</code> securely across all backend requests.
            </p>
          </div>

          {/* Sealed Admin Secret Form (Optional fallback / alternative) */}
          <form onSubmit={handleSaveTokenAndSettings} className="space-y-4 max-w-xl">
            <div className="space-y-1">
              <label htmlFor="adsterra-token-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Or Configure Sealed API Token via Admin Panel
              </label>
              <input
                id="adsterra-token-input"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={isConfigured ? '•••••••••••••••• (API Token Active)' : 'Paste Adsterra Publisher API Token...'}
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
              <span className="text-[11px] text-slate-400 block">
                Saved with AES-256-GCM server-side encryption. Never exposed to browser.
              </span>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Enable automatic periodic background synchronization</span>
              </label>

              {autoSyncEnabled && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500">Sync Interval:</span>
                  <select
                    value={autoSyncInterval}
                    onChange={(e) => setAutoSyncInterval(Number(e.target.value))}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  >
                    <option value={15}>Every 15 minutes</option>
                    <option value={30}>Every 30 minutes (recommended)</option>
                    <option value={60}>Every 1 hour</option>
                    <option value={120}>Every 2 hours</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button type="submit" variant="primary" disabled={savingConfig}>
                {savingConfig ? 'Saving...' : 'Save Configuration'}
              </Button>
              {sync?.tokenSource === 'sealed_admin_secret' && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingConfig}
                  onClick={() => void handleClearToken()}
                >
                  Clear Sealed Token
                </Button>
              )}
            </div>
          </form>

          {/* Connection Metadata Diagnostics Card */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">API Connection Status:</span>
              <span className="font-mono font-semibold">{sync?.status}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Configured Token Source:</span>
              <span className="font-mono font-semibold">{sync?.tokenSource}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Adsterra API Base URL:</span>
              <span className="font-mono">{sync?.apiBaseUrl}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Last Successful Sync:</span>
              <span className="font-mono">{sync?.lastSuccessAt ? new Date(sync.lastSuccessAt).toLocaleString() : 'Never'}</span>
            </div>
            {sync?.lastError && (
              <div className="flex items-center justify-between text-rose-600">
                <span>Last Error:</span>
                <span className="font-mono">{sync.lastError}</span>
              </div>
            )}
            <div className="pt-2 text-[11px] text-slate-400 border-t border-slate-200 dark:border-slate-800">
              {sync?.dataDelayNotice}
            </div>
          </div>
        </SurfacePanel>
      )}
    </div>
  );
}
