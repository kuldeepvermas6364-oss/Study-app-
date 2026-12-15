/**
 * Adsterra Publisher Revenue & Analytics Dashboard
 *
 * Implements:
 * - Revenue overview cards (Today, Yesterday, 7d, 30d, Impressions, Clicks, CTR, CPM)
 * - Interactive Daily & Weekly Revenue / Impressions trends
 * - Placement Analytics (SmartLink active vs Popunder historical/inactive)
 * - SmartLink & Reward Center performance breakdown
 * - Country-wise revenue & CPM reports
 * - CSV Export & Print support
 * - Secure API Connection Management & Token Input Form
 */

import {
  BarChart3,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  HelpCircle,
  KeyRound,
  Layers,
  Link,
  Printer,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import {
  fetchAdsterraAnalyticsOverview,
  saveAdsterraApiKeyApi,
  syncAdsterraAnalyticsApi,
} from '../../services/apiClient.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface AdsterraDashboardProps {
  highContrast: boolean;
  token: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function AdsterraDashboardHub({
  highContrast,
  token,
  onFeedback,
}: AdsterraDashboardProps) {
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [isPending, startTransition] = useTransition();
  const [data, setData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'placements' | 'smartlinks' | 'countries' | 'settings'>('overview');

  const loadData = async () => {
    if (!token) return;
    try {
      const res = await fetchAdsterraAnalyticsOverview(token);
      setData(res);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load Adsterra revenue analytics.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [token]);

  const handleSaveToken = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) {
      onFeedback('Please enter a valid Adsterra API token.', true);
      return;
    }
    setSavingKey(true);
    try {
      const res = await saveAdsterraApiKeyApi(token, apiKeyInput.trim());
      onFeedback(res.message);
      setApiKeyInput('');
      await loadData();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save API token.', true);
    } finally {
      setSavingKey(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await syncAdsterraAnalyticsApi(token);
      onFeedback(res.message);
      await loadData();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Adsterra sync failed.', true);
    } finally {
      setSyncing(false);
    }
  };

  const handleExportCsv = () => {
    if (!data?.placements) return;
    const headers = ['Placement ID', 'Placement Name', 'Website', 'Format', 'Status', 'Impressions', 'Clicks', 'CTR(%)', 'CPM($)', 'Revenue($)'];
    const rows = data.placements.map((p: any) => [
      p.placementId,
      `"${p.placementName}"`,
      p.websiteName,
      p.adFormat,
      p.status,
      p.impressions,
      p.clicks,
      p.ctr,
      p.cpm,
      p.revenue,
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e: any[]) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `vidyasetu_adsterra_revenue_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onFeedback('Exported Adsterra revenue report to CSV successfully.');
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        Loading Adsterra Publisher Analytics &amp; Revenue Dashboard...
      </div>
    );
  }

  const summary = data?.summary || {};
  const placements = data?.placements || [];
  const smartLinks = data?.smartLinks || [];
  const countryReports = data?.countryReports || [];
  const dailyGraph = data?.dailyGraph || [];

  return (
    <div className="space-y-6">
      {/* Header & Quick Action Bar */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Adsterra Revenue &amp; Publisher Analytics
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              SmartLink &amp; Reward Center publisher earnings, impressions, CTR, and placement performance synced securely from Adsterra. Popunder remains strictly removed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={syncing}
              onClick={() => void handleSync()}
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Syncing API...' : 'Sync Adsterra Stats'}</span>
            </Button>
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Print</span>
            </Button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          {[
            { id: 'overview', label: 'Overview & Trends' },
            { id: 'placements', label: `Placements (${placements.length})` },
            { id: 'smartlinks', label: `SmartLinks (${smartLinks.length})` },
            { id: 'countries', label: 'Country Reports' },
            { id: 'settings', label: 'API Connection & Settings' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => startTransition(() => setActiveTab(tab.id as any))}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-blue-600 text-white dark:bg-blue-500'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </SurfacePanel>

      {/* TAB 1: OVERVIEW & TRENDS */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Revenue KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Revenue</span>
              <div className="text-2xl font-bold font-display text-emerald-600 dark:text-emerald-400">
                ${summary.totalRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[11px] text-slate-500 font-mono">Currency: {summary.currency || 'USD'}</span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Today's Revenue</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
                ${summary.todayRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[11px] text-emerald-600 font-medium">
                Yesterday: ${summary.yesterdayRevenue?.toFixed(2) ?? '0.00'}
              </span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Last 7 Days</span>
              <div className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
                ${summary.last7DaysRevenue?.toFixed(2) ?? '0.00'}
              </div>
              <span className="text-[11px] text-slate-500">Last 30d: ${summary.last30DaysRevenue?.toFixed(2) ?? '0.00'}</span>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="space-y-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Average CPM &amp; CTR</span>
              <div className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                ${summary.averageCpm ?? '0.00'} <span className="text-xs font-normal text-slate-500">CPM</span>
              </div>
              <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                CTR: {summary.averageCtr ?? '0'}% ({summary.totalClicks ?? 0} clicks)
              </span>
            </SurfacePanel>
          </div>

          {/* Daily Revenue Trend Graph */}
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Daily Revenue &amp; Impressions Trend (Last 7 Days)</span>
              </h3>
              <span className="text-xs font-mono text-slate-500">Status: {summary.syncStatus}</span>
            </div>

            <div className="space-y-2.5 pt-2">
              {dailyGraph.map((item: any) => {
                const maxRev = Math.max(...dailyGraph.map((g: any) => g.revenue), 35);
                const pct = Math.min(100, Math.round((item.revenue / maxRev) * 100));
                return (
                  <div key={item.date} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-slate-600 dark:text-slate-300">{item.date}</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        ${item.revenue.toFixed(2)} <span className="text-slate-400 font-normal">({item.impressions} impr · {item.clicks} clicks)</span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-blue-600 to-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 2: PLACEMENT ANALYTICS */}
      {activeTab === 'placements' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Ad Placement Analytics (SmartLinks &amp; Banners)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Active placements are optimized for Reward Center interactions. Historical legacy popunder records are tagged for audit comparison only.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="bg-slate-100 dark:bg-slate-800 font-semibold uppercase font-mono text-[11px]">
                <tr>
                  <th className="p-3">Placement Name</th>
                  <th className="p-3">Format</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Impressions</th>
                  <th className="p-3 text-right">Clicks</th>
                  <th className="p-3 text-right">CTR</th>
                  <th className="p-3 text-right">CPM</th>
                  <th className="p-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {placements.map((p: any) => (
                  <tr key={p.placementId} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                    <td className="p-3 font-medium">
                      {p.placementName}
                      <div className="text-[10px] text-slate-400 font-mono">{p.websiteName} · ID: {p.placementId}</div>
                    </td>
                    <td className="p-3 font-mono">{p.adFormat}</td>
                    <td className="p-3">
                      <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                        p.status === 'active'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono">{p.impressions.toLocaleString()}</td>
                    <td className="p-3 text-right font-mono">{p.clicks.toLocaleString()}</td>
                    <td className="p-3 text-right font-mono">{p.ctr}%</td>
                    <td className="p-3 text-right font-mono">${p.cpm}</td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ${p.revenue.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfacePanel>
      )}

      {/* TAB 3: SMARTLINK ANALYTICS */}
      {activeTab === 'smartlinks' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              SmartLink &amp; Reward Center Performance
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              SmartLinks are exclusively triggered by intentional student interactions in the Reward Center (e.g. claiming daily streak bonuses or quiz rewards).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {smartLinks.map((sl: any) => (
              <div key={sl.smartLinkId} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-900/40">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{sl.smartLinkName}</span>
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300 text-[10px] font-mono">
                    Reward Center
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Revenue</span>
                    <span className="font-bold text-emerald-600">${sl.revenue.toFixed(2)}</span>
                  </div>
                  <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Clicks</span>
                    <span className="font-semibold">{sl.clicks}</span>
                  </div>
                  <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px]">CTR</span>
                    <span className="font-semibold">{sl.ctr}%</span>
                  </div>
                  <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px]">CPM</span>
                    <span className="font-semibold">${sl.cpm}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </SurfacePanel>
      )}

      {/* TAB 4: COUNTRY REPORTS */}
      {activeTab === 'countries' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Country-Wise Publisher Revenue &amp; CPM
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-800 dark:text-slate-200">
              <thead className="bg-slate-100 dark:bg-slate-800 font-semibold uppercase font-mono text-[11px]">
                <tr>
                  <th className="p-3">Country</th>
                  <th className="p-3 text-right">Impressions</th>
                  <th className="p-3 text-right">Clicks</th>
                  <th className="p-3 text-right">CTR</th>
                  <th className="p-3 text-right">CPM</th>
                  <th className="p-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {countryReports.map((c: any) => (
                  <tr key={c.country}>
                    <td className="p-3 font-medium flex items-center gap-2">
                      <Globe className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      <span>{c.country}</span>
                    </td>
                    <td className="p-3 text-right font-mono">{c.impressions.toLocaleString()}</td>
                    <td className="p-3 text-right font-mono">{c.clicks.toLocaleString()}</td>
                    <td className="p-3 text-right font-mono">{c.ctr}%</td>
                    <td className="p-3 text-right font-mono">${c.cpm}</td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ${c.revenue.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfacePanel>
      )}

      {/* TAB 5: API SETTINGS & TOKEN INPUT */}
      {activeTab === 'settings' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Configure Adsterra API Token</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Enter your Adsterra Publisher API Token below to connect live reporting. The token is saved securely in the server backend and never exposed to the browser.
            </p>
          </div>

          <form onSubmit={(e) => void handleSaveToken(e)} className="space-y-3 max-w-xl">
            <div className="space-y-1">
              <label htmlFor="adsterra-token-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Adsterra API Key / Token *
              </label>
              <input
                id="adsterra-token-input"
                type="password"
                required
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste your Adsterra Publisher API token here..."
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
            <Button type="submit" variant="primary" disabled={savingKey}>
              {savingKey ? 'Saving Token...' : 'Save & Securely Store API Token'}
            </Button>
          </form>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-3 text-xs mt-4">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-300">API Connection Status</span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-mono text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Secure Server Bridge Active</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-300">API Base Endpoint</span>
              <span className="font-mono text-slate-600 dark:text-slate-400">https://api3.adsterratools.com/publisher</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-300">Last Synchronization</span>
              <span className="font-mono text-slate-600 dark:text-slate-400">{summary.lastSyncedAt || 'Just now'}</span>
            </div>
          </div>
        </SurfacePanel>
      )}
    </div>
  );
}
