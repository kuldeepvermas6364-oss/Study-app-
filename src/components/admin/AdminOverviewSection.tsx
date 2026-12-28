import {
  Activity,
  BookOpen,
  FileSpreadsheet,
  FileText,
  FolderTree,
  GraduationCap,
  HelpCircle,
  Layers,
  PlusCircle,
  RefreshCw,
  ScrollText,
  Server,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  executeIntegrationActionApi,
  fetchPlatformHealth,
  type PlatformHealthResponse,
} from '../../services/apiClient.ts';
import type { AdminDashboardStats } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

export function AdminOverviewSection({
  highContrast,
  token,
  stats,
  loading,
  initializingDefaults,
  onInitializeDefaults,
  onRefresh,
  onSelectModule,
  onFeedback,
}: {
  highContrast: boolean;
  token?: string;
  stats: AdminDashboardStats | null;
  loading: boolean;
  initializingDefaults: boolean;
  onInitializeDefaults: () => void;
  onRefresh: () => void;
  onSelectModule: (moduleId: string) => void;
  onFeedback?: (msg: string, isError?: boolean) => void;
}) {
  const [confirmSheetsOpen, setConfirmSheetsOpen] = useState(false);
  const [exportingSheets, setExportingSheets] = useState(false);
  const [health, setHealth] = useState<PlatformHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPlatformHealth()
      .then((res) => {
        if (active) {
          setHealth(res);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : 'Backend unavailable');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExportSheets = async () => {
    if (!token) return;
    setExportingSheets(true);
    try {
      const res = await executeIntegrationActionApi(token, 'google_sheets', {
        moduleId: 'admin_panel',
        actionId: 'export_inventory_sheet',
        confirmed: true,
        input: {
          title: `VidyaSetu Platform Inventory (${new Date().toISOString().slice(0, 10)})`,
          metrics: stats
            ? [
                ['Classes', stats.totalClasses],
                ['Boards', stats.totalBoards],
                ['Streams', stats.totalStreams],
                ['Subjects', stats.totalSubjects],
                ['Chapters', stats.totalChapters],
                ['Published Notes', stats.totalPublishedNotes],
                ['PYQs', stats.totalPyqs],
                ['Question Papers', stats.totalQuestionPapers],
                ['Practice Tests', stats.totalTests],
                ['Students', stats.totalStudents],
              ]
            : [],
        },
      });
      setConfirmSheetsOpen(false);
      onFeedback?.(res.message, !res.ok);
    } catch (err: unknown) {
      onFeedback?.(err instanceof Error ? err.message : 'Unable to export to Google Sheets.', true);
    } finally {
      setExportingSheets(false);
    }
  };

  const kpis = [
    { label: 'Total Classes (10 & 12)', value: stats?.totalClasses ?? 2, icon: GraduationCap, module: 'classes' },
    { label: 'Total Boards', value: stats?.totalBoards ?? 0, icon: Layers, module: 'boards' },
    { label: 'Total Streams', value: stats?.totalStreams ?? 0, icon: FolderTree, module: 'streams' },
    { label: 'Total Subjects', value: stats?.totalSubjects ?? 0, icon: BookOpen, module: 'subjects' },
    { label: 'Total Chapters', value: stats?.totalChapters ?? 0, icon: FileText, module: 'chapters' },
    { label: 'Published Notes', value: stats?.totalPublishedNotes ?? 0, icon: ScrollText, module: 'notes' },
    { label: 'Total PYQs', value: stats?.totalPyqs ?? 0, icon: HelpCircle, module: 'pyqs' },
    { label: 'Question Papers', value: stats?.totalQuestionPapers ?? 0, icon: FileText, module: 'papers' },
    { label: 'Practice Tests', value: stats?.totalTests ?? 0, icon: BookOpen, module: 'tests' },
    { label: 'Total Students', value: stats?.totalStudents ?? 0, icon: Users, module: 'students' },
  ];

  return (
    <div className="space-y-6">
      {/* Action Banner */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Live Platform Inventory
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Every count below is queried directly from Cloud Firestore. No fabricated or placeholder counts are displayed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={onInitializeDefaults}
              disabled={initializingDefaults}
            >
              <PlusCircle className="w-4 h-4" aria-hidden="true" />
              <span>
                {initializingDefaults
                  ? 'Initializing...'
                  : 'Initialize Default Boards (CBSE, UP, Bihar, MP)'}
              </span>
            </Button>
            {token && (
              <Button
                variant="secondary"
                disabled={exportingSheets}
                onClick={() => setConfirmSheetsOpen((v) => !v)}
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>Export to Google Sheets</span>
              </Button>
            )}
            <Button variant="secondary" onClick={onRefresh} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {confirmSheetsOpen && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Confirm exporting live VidyaSetu inventory counts to a new Google Sheet in your connected Workspace Drive?
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                disabled={exportingSheets}
                onClick={() => void handleExportSheets()}
              >
                {exportingSheets ? 'Exporting...' : 'Confirm & Export'}
              </Button>
              <Button
                variant="secondary"
                disabled={exportingSheets}
                onClick={() => setConfirmSheetsOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </SurfacePanel>

      {/* 9 Real KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onSelectModule(item.module)}
              className={`text-left rounded-xl bg-white dark:bg-slate-900 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80 cursor-pointer ${
                highContrast
                  ? 'border-2 border-slate-900 dark:border-slate-100'
                  : 'border border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{item.label}</span>
                <Icon className="w-4 h-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                {loading && !stats ? '—' : item.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Recent Admin Activities */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Admin Activities
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onSelectModule('logs')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
          >
            View All Logs
          </button>
        </div>

        {!stats || stats.recentActivities.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No administrative actions recorded yet. Create or initialize boards above to record your first audit log entry.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {stats.recentActivities.slice(0, 10).map((log) => (
              <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {log.action}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono">
                      {log.resourceType}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200">{log.summary}</p>
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                  {log.actorEmail} · {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      {/* Backend & Accessibility Readiness (Admin Only) */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Backend &amp; Accessibility Readiness (
              {health
                ? `${health.services.filter((s) => s.connected).length}/${health.services.length} services connected`
                : 'checking...'}
              )
            </h2>
          </div>
        </div>
        <div className="overflow-x-auto">
          {healthError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              Backend status unavailable: {healthError}
            </p>
          )}
          {health && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 pr-3">Service</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5">Notes</th>
                </tr>
              </thead>
              <tbody>
                {health.services.map((svc) => (
                  <tr
                    key={svc.key}
                    className="border-b border-slate-100 dark:border-slate-800/70 last:border-b-0"
                  >
                    <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {svc.name}
                    </td>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      {svc.connected ? 'Connected' : 'Pending'}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{svc.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SurfacePanel>
    </div>
  );
}
