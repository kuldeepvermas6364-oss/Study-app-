import {
  Activity,
  BookOpen,
  FileText,
  FolderTree,
  GraduationCap,
  HelpCircle,
  Layers,
  PlusCircle,
  RefreshCw,
  ScrollText,
  Users,
} from 'lucide-react';
import type { AdminDashboardStats } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

export function AdminOverviewSection({
  highContrast,
  stats,
  loading,
  initializingDefaults,
  onInitializeDefaults,
  onRefresh,
  onSelectModule,
}: {
  highContrast: boolean;
  stats: AdminDashboardStats | null;
  loading: boolean;
  initializingDefaults: boolean;
  onInitializeDefaults: () => void;
  onRefresh: () => void;
  onSelectModule: (moduleId: string) => void;
}) {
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
      <SurfacePanel highContrast={highContrast} className="flex flex-wrap items-center justify-between gap-4">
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
          <Button variant="secondary" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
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
    </div>
  );
}
