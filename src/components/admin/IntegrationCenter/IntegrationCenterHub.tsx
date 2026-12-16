/**
 * VidyaSetu Centralized Integration Control Center
 *
 * Single centralized hub inside Admin Panel managing all 18 Google AI Studio integrations
 * across 6 categories, module-level RBAC matrix (18 x 9), redacted IST activity monitor,
 * live Workspace OAuth session bridge, and real architecture health diagnostics.
 */

import {
  Activity,
  CheckCircle2,
  KeyRound,
  Link2Off,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  disconnectWorkspaceSessionApi,
  fetchIntegrationActivity,
  fetchIntegrationCenterOverview,
  refreshIntegrationHealthApi,
  testIntegrationConnectionApi,
  updateIntegrationConfigApi,
  updateIntegrationPermissionsApi,
  verifyWorkspaceTokenApi,
} from '../../../services/apiClient.ts';
import {
  connectWorkspaceOAuth,
  disconnectWorkspaceOAuth,
  getWorkspaceSessionInfo,
  subscribeWorkspaceSession,
} from '../../../services/workspaceAuthBridge.ts';
import {
  INTEGRATION_CATEGORIES,
  VIDYA_MODULES_LIST,
} from '../../../shared/domain/integrations.ts';
import { canManageAppSettings } from '../../../shared/domain/rbac.ts';
import type { AdminRole } from '../../../shared/types/academic.ts';
import type {
  IntegrationActivityLogEntry,
  IntegrationCategoryId,
  IntegrationCenterOverviewResponse,
  IntegrationConnectionStatus,
  IntegrationId,
  IntegrationViewModel,
  VidyaModuleId,
} from '../../../shared/types/integrations.ts';
import { Button } from '../../design-system/Button.tsx';
import { SurfacePanel } from '../../design-system/Card.tsx';
import { IntegrationDetailDrawer } from './IntegrationDetailDrawer.tsx';
import {
  IntegrationIcon,
  getConnectionStatusMeta,
  getHealthStatusMeta,
} from './IntegrationIcons.tsx';

type CenterSubTab = 'overview' | 'permissions' | 'activity' | 'architecture';

interface IntegrationCenterHubProps {
  highContrast: boolean;
  token: string;
  adminRole: AdminRole;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function IntegrationCenterHub({
  highContrast,
  token,
  adminRole,
  onFeedback,
}: IntegrationCenterHubProps) {
  const canEdit = canManageAppSettings(adminRole);

  const [subTab, setSubTab] = useState<CenterSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [overview, setOverview] = useState<IntegrationCenterOverviewResponse | null>(null);
  const [selectedId, setSelectedId] = useState<IntegrationId | null>(null);

  // Filters for Overview
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | IntegrationCategoryId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | IntegrationConnectionStatus>('all');

  // Activity Monitor filters
  const [activityLogs, setActivityLogs] = useState<IntegrationActivityLogEntry[]>([]);
  const [dateFilter, setDateFilter] = useState<'today' | '7d' | '30d' | 'custom' | 'all'>('7d');
  const [fromDateIst, setFromDateIst] = useState('');
  const [toDateIst, setToDateIst] = useState('');
  const [actIntegrationFilter, setActIntegrationFilter] = useState<'all' | IntegrationId>('all');
  const [actModuleFilter, setActModuleFilter] = useState<'all' | VidyaModuleId>('all');
  const [actOutcomeFilter, setActOutcomeFilter] = useState<'all' | 'success' | 'blocked' | 'error'>('all');

  // Mirror in-memory Workspace session state
  const [wsLocalSession, setWsLocalSession] = useState(() => getWorkspaceSessionInfo());

  useEffect(() => {
    return subscribeWorkspaceSession((s) => setWsLocalSession(s));
  }, []);

  const loadOverview = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchIntegrationCenterOverview(token);
      setOverview(res);
      setActivityLogs(res.recentActivity);
    } catch (err: unknown) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to load Integration Control Center.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, [token, onFeedback]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadFilteredActivity = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetchIntegrationActivity(token, {
        dateFilter,
        fromDateIst: dateFilter === 'custom' ? fromDateIst : undefined,
        toDateIst: dateFilter === 'custom' ? toDateIst : undefined,
        integrationId: actIntegrationFilter === 'all' ? undefined : actIntegrationFilter,
        moduleId: actModuleFilter === 'all' ? undefined : actModuleFilter,
        outcome: actOutcomeFilter,
        limit: 150,
      });
      setActivityLogs(res.logs);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load activity logs.', true);
    }
  }, [token, dateFilter, fromDateIst, toDateIst, actIntegrationFilter, actModuleFilter, actOutcomeFilter, onFeedback]);

  useEffect(() => {
    if (subTab === 'activity') {
      void loadFilteredActivity();
    }
  }, [subTab, loadFilteredActivity]);

  const handleConnectWorkspace = async () => {
    setBusy(true);
    try {
      const session = await connectWorkspaceOAuth();
      const verified = await verifyWorkspaceTokenApi(token, session.accessToken);
      if (verified.overview) {
        setOverview(verified.overview);
        setActivityLogs(verified.overview.recentActivity);
      } else {
        await loadOverview();
      }
      onFeedback(verified.message || `Workspace OAuth connected (${session.accountEmail}).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Workspace OAuth connection failed.';
      onFeedback(msg, true);
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectWorkspace = async () => {
    setBusy(true);
    try {
      await disconnectWorkspaceOAuth();
      await disconnectWorkspaceSessionApi(token);
      onFeedback('Disconnected in-memory Google Workspace OAuth session.');
      await loadOverview();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to disconnect session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshAllHealth = async () => {
    setBusy(true);
    try {
      const res = await refreshIntegrationHealthApi(token);
      setOverview(res.overview);
      setActivityLogs(res.overview.recentActivity);
      onFeedback('Refreshed live health diagnostics across all 18 integrations.');
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to refresh health status.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickTest = async (id: IntegrationId) => {
    setBusy(true);
    try {
      const res = await testIntegrationConnectionApi(token, id);
      onFeedback(`${id}: ${res.message}`, !res.ok);
      await loadOverview();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Test connection failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleMatrixPermissionToggle = async (
    id: IntegrationId,
    moduleId: VidyaModuleId,
    nextVal: boolean
  ) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await updateIntegrationPermissionsApi(token, id, { [moduleId]: nextVal });
      await loadOverview();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Permission update failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleGlobalEnableToggle = async (id: IntegrationId, nextEnabled: boolean) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await updateIntegrationConfigApi(token, id, { enabled: nextEnabled });
      await loadOverview();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Toggle failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const filteredIntegrations = useMemo(() => {
    const items = overview?.integrations ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((vm) => {
      if (categoryFilter !== 'all' && vm.definition.categoryId !== categoryFilter) return false;
      if (statusFilter !== 'all' && vm.connectionStatus !== statusFilter) return false;
      if (q) {
        const hay = `${vm.definition.name} ${vm.definition.shortName} ${vm.definition.description} ${vm.definition.categoryLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview?.integrations, categoryFilter, statusFilter, searchQuery]);

  const selectedVm: IntegrationViewModel | null = useMemo(() => {
    if (!selectedId || !overview) return null;
    return overview.integrations.find((i) => i.definition.id === selectedId) ?? null;
  }, [selectedId, overview]);

  if (loading && !overview) {
    return (
      <SurfacePanel highContrast={highContrast} className="p-6 text-sm text-slate-600 dark:text-slate-300">
        Loading Centralized Integration Control Center (18 integrations)...
      </SurfacePanel>
    );
  }

  const summary = overview?.summary;
  const wsConnected = Boolean(overview?.workspaceSession.connected || wsLocalSession);
  const wsEmail = overview?.workspaceSession.accountEmail || wsLocalSession?.accountEmail;

  return (
    <div className="space-y-5">
      {/* Control Header & Workspace OAuth Bridge */}
      <SurfacePanel highContrast={highContrast} className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Plug className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Centralized Integration Control Center</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Manage all 18 Google AI Studio integrations, Workspace OAuth permissions, module RBAC rules, and redacted audit telemetry from one hub.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {wsConnected ? (
              <Button variant="secondary" disabled={busy} onClick={() => void handleDisconnectWorkspace()}>
                <Link2Off className="w-4 h-4" aria-hidden="true" />
                <span>Disconnect Workspace</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void handleConnectWorkspace().catch(() => {})}
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>Connect Workspace OAuth</span>
              </Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={() => void handleRefreshAllHealth()}>
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Verify All Health</span>
            </Button>
          </div>
        </div>

        {/* Workspace Session Status Strip */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            wsConnected
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            {wsConnected ? (
              <span>
                Workspace OAuth active in browser RAM for <strong>{wsEmail}</strong> ·{' '}
                {overview?.workspaceSession.grantedScopes.length ?? 0} verified scopes (zero tokens stored on disk).
              </span>
            ) : (
              <span>
                Google Workspace OAuth not connected for this browser session. OAuth brand configured on{' '}
                <code className="font-mono">{overview?.workspaceSession.oauthProjectId}</code> — click{' '}
                <strong>Connect Workspace OAuth</strong> to authorize Drive, Docs, Sheets, Gmail, Calendar &amp; Classroom.
              </span>
            )}
          </div>
          {!canEdit && (
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              Read-Only Role ({adminRole})
            </span>
          )}
        </div>

        {/* KPI Bar */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
            {[
              { label: 'Total', val: summary.totalIntegrations },
              { label: 'Connected', val: summary.connectedCount },
              { label: 'Actively Used', val: summary.activelyUsedCount },
              { label: 'Authorized', val: summary.authorizedCount },
              { label: 'Configured', val: summary.configuredCount },
              { label: 'Needs Auth', val: summary.requiresAuthCount },
              { label: 'Disabled', val: summary.disabledCount },
              { label: 'Errors', val: summary.errorCount },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5"
              >
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                  {kpi.label}
                </span>
                <span className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-50">
                  {kpi.val}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Sub-Tab Strip */}
        <div
          role="tablist"
          aria-label="Integration Center Views"
          className="flex flex-wrap gap-2 pt-1 border-t border-slate-200 dark:border-slate-800"
        >
          {(
            [
              { id: 'overview', label: 'All 18 Integrations', icon: Plug },
              { id: 'permissions', label: 'Module Permissions Matrix', icon: ShieldCheck },
              { id: 'activity', label: 'Activity Monitor (IST)', icon: Activity },
              { id: 'architecture', label: 'Health & Usage Map', icon: Sliders },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </SurfacePanel>

      {/* TAB 1: Overview (All 18 Integrations by Category A-F) */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          {/* Filter Toolbar */}
          <SurfacePanel highContrast={highContrast} className="p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-52">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 18 integrations..."
                aria-label="Search integrations"
                className="w-full min-h-10 pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | IntegrationCategoryId)}
              aria-label="Filter by integration category"
              className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="all">All 6 Categories (18)</option>
              {INTEGRATION_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.code}. {cat.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | IntegrationConnectionStatus)}
              aria-label="Filter by connection status"
              className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="actively_used">Actively Used</option>
              <option value="connected">Connected</option>
              <option value="authorized">Authorized</option>
              <option value="configured">Configured</option>
              <option value="available">Available</option>
              <option value="disabled">Disabled</option>
              <option value="error">Error</option>
            </select>
          </SurfacePanel>

          {INTEGRATION_CATEGORIES.map((cat) => {
            const catItems = filteredIntegrations.filter((i) => i.definition.categoryId === cat.id);
            if (catItems.length === 0) return null;

            return (
              <section key={cat.id} className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Category {cat.code} · {cat.label}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{cat.description}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {catItems.map((vm) => {
                    const connMeta = getConnectionStatusMeta(vm.connectionStatus);
                    const healthMeta = getHealthStatusMeta(vm.healthStatus);
                    return (
                      <div
                        key={vm.definition.id}
                        className={`rounded-xl bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3 ${
                          highContrast
                            ? 'border-2 border-slate-900 dark:border-slate-100'
                            : 'border border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-blue-700 dark:text-blue-400 shrink-0">
                                <IntegrationIcon id={vm.definition.id} className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                                  {vm.definition.name}
                                </h4>
                                <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${healthMeta.textColor}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${healthMeta.dotColor}`} />
                                  {healthMeta.label}
                                </span>
                              </div>
                            </div>

                            <span className={`px-2 py-0.5 text-[10px] font-semibold rounded border shrink-0 ${connMeta.classes}`}>
                              {connMeta.label}
                            </span>
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {vm.healthMessage}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            <span>Modules: {vm.activeModuleCount}/9</span>
                            {vm.definition.requiredScopes.length > 0 && (
                              <span>
                                Scopes: {vm.authorizedScopes.length}/{vm.definition.requiredScopes.length}
                              </span>
                            )}
                            <span>7d Calls: {vm.executionCountLast7Days}</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleQuickTest(vm.definition.id)}
                            className="min-h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedId(vm.definition.id)}
                            className="min-h-9 px-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
                          >
                            Configure &amp; Inspect
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* TAB 2: Permissions Matrix (18 Integrations x 9 Modules) */}
      {subTab === 'permissions' && overview && (
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                Module-Level Integration RBAC Matrix (18 × 9)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Every API request passes backend module authorization before reaching external providers.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2.5 font-bold">Integration</th>
                  <th className="p-2.5 font-bold text-center">Global</th>
                  {VIDYA_MODULES_LIST.map((mod) => (
                    <th key={mod.id} className="p-2 font-semibold text-center whitespace-nowrap">
                      {mod.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {overview.integrations.map((vm) => (
                  <tr
                    key={vm.definition.id}
                    className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/50 dark:hover:bg-slate-900/40"
                  >
                    <td className="p-2.5 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedId(vm.definition.id)}
                        className="text-left hover:underline text-blue-700 dark:text-blue-400 cursor-pointer"
                      >
                        {vm.definition.shortName}
                      </button>
                    </td>
                    <td className="p-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Global toggle ${vm.definition.name}`}
                        checked={vm.config.enabled}
                        disabled={!canEdit || busy}
                        onChange={(e) => void handleGlobalEnableToggle(vm.definition.id, e.target.checked)}
                      />
                    </td>
                    {VIDYA_MODULES_LIST.map((mod) => (
                      <td key={mod.id} className="p-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${vm.definition.name} for ${mod.label}`}
                          checked={Boolean(vm.config.allowedModules[mod.id])}
                          disabled={!canEdit || busy || !vm.config.enabled}
                          onChange={(e) =>
                            void handleMatrixPermissionToggle(vm.definition.id, mod.id, e.target.checked)
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfacePanel>
      )}

      {/* TAB 3: Activity Monitor (IST Date Filtering + Redacted Audit Logs) */}
      {subTab === 'activity' && (
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                Centralized Integration Activity Monitor (IST · Redacted)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Tracks execution outcomes, blocked module requests, and API latency. Tokens &amp; secrets are always stripped.
              </p>
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => void loadFilteredActivity()}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reload Logs</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
              aria-label="Date range filter"
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="today">Today (IST)</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="custom">Custom IST Range</option>
              <option value="all">All Recorded</option>
            </select>

            <select
              value={actIntegrationFilter}
              onChange={(e) => setActIntegrationFilter(e.target.value as 'all' | IntegrationId)}
              aria-label="Filter activity by integration"
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">All Integrations</option>
              {overview?.integrations.map((vm) => (
                <option key={vm.definition.id} value={vm.definition.id}>
                  {vm.definition.name}
                </option>
              ))}
            </select>

            <select
              value={actModuleFilter}
              onChange={(e) => setActModuleFilter(e.target.value as 'all' | VidyaModuleId)}
              aria-label="Filter activity by Vidya module"
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">All Modules</option>
              {VIDYA_MODULES_LIST.map((mod) => (
                <option key={mod.id} value={mod.id}>
                  {mod.label}
                </option>
              ))}
            </select>

            <select
              value={actOutcomeFilter}
              onChange={(e) => setActOutcomeFilter(e.target.value as typeof actOutcomeFilter)}
              aria-label="Filter activity by outcome"
              className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">All Outcomes</option>
              <option value="success">Success</option>
              <option value="blocked">Blocked (403/412)</option>
              <option value="error">Error</option>
            </select>
          </div>

          {dateFilter === 'custom' && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="font-semibold">From (IST):</span>
                <input
                  type="date"
                  value={fromDateIst}
                  onChange={(e) => setFromDateIst(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-semibold">To (IST):</span>
                <input
                  type="date"
                  value={toDateIst}
                  onChange={(e) => setToDateIst(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>
            </div>
          )}

          {activityLogs.length === 0 ? (
            <p className="text-xs text-slate-500 p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700">
              No integration activity logs match these filters yet. Test an integration or execute an action to record telemetry.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2.5">IST Time</th>
                    <th className="p-2.5">Integration</th>
                    <th className="p-2.5">Module</th>
                    <th className="p-2.5">Action &amp; Summary</th>
                    <th className="p-2.5">Outcome</th>
                    <th className="p-2.5">Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {activityLogs.map((log) => (
                    <tr
                      key={log.id}
                      className="border-b border-slate-100 dark:border-slate-800/70"
                    >
                      <td className="p-2.5 font-mono text-[11px] whitespace-nowrap">{log.istTimestamp}</td>
                      <td className="p-2.5 font-semibold whitespace-nowrap">{log.integrationName}</td>
                      <td className="p-2.5 font-mono text-[11px] whitespace-nowrap">{log.moduleId}</td>
                      <td className="p-2.5">
                        <div className="font-semibold">{log.summary}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {log.action} · {log.actorEmail}
                        </div>
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                            log.outcome === 'success'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : log.outcome === 'blocked'
                              ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                          }`}
                        >
                          {log.outcome} ({log.statusCode})
                        </span>
                      </td>
                      <td className="p-2.5 font-mono tabular-nums whitespace-nowrap">{log.latencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfacePanel>
      )}

      {/* TAB 4: Health & Architecture Usage Map */}
      {subTab === 'architecture' && overview && (
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
              Module-to-Integration Architecture Usage Map
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Live mapping showing how VidyaSetu modules consume centralized connectors via /api/admin/integrations/* enforcement.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {VIDYA_MODULES_LIST.map((mod) => {
              const linked = overview.integrations.filter(
                (vm) => vm.config.enabled && vm.config.allowedModules[mod.id]
              );
              return (
                <div
                  key={mod.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {mod.label}
                    </h4>
                    <span className="font-mono text-[11px] text-slate-500">
                      {linked.length} allowed
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {linked.map((vm) => (
                      <button
                        key={`${mod.id}-${vm.definition.id}`}
                        type="button"
                        onClick={() => setSelectedId(vm.definition.id)}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px] font-medium hover:border-blue-400 cursor-pointer"
                      >
                        {vm.definition.shortName}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </SurfacePanel>
      )}

      {/* Detail Inspection Modal Drawer */}
      {selectedVm && (
        <IntegrationDetailDrawer
          token={token}
          integration={selectedVm}
          logs={activityLogs}
          canEdit={canEdit}
          onClose={() => setSelectedId(null)}
          onRefresh={loadOverview}
          onConnectWorkspace={handleConnectWorkspace}
          onFeedback={onFeedback}
        />
      )}
    </div>
  );
}
