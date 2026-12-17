import { BarChart3, CheckCircle, Download, Flag } from 'lucide-react';
import { useState } from 'react';
import type { Subject } from '../../../shared/types/academic.ts';
import type {
  VideoAnalyticsReport,
  VideoIssueReportRecord,
  VideoLessonRecord,
} from '../../../shared/types/video.ts';
import {
  downloadAdminVideoAnalyticsCsv,
  fetchAdminVideoAnalytics,
  formatDurationClock,
  resolveAdminVideoReport,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface VideoAnalyticsPanelProps {
  token: string;
  initialReport: VideoAnalyticsReport;
  initialIssueReports: VideoIssueReportRecord[];
  videos: VideoLessonRecord[];
  subjects: Subject[];
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function VideoAnalyticsPanel({
  token,
  initialReport,
  initialIssueReports,
  videos,
  subjects,
  onFeedback,
}: VideoAnalyticsPanelProps) {
  const [report, setReport] = useState<VideoAnalyticsReport>(initialReport);
  const [issueReports, setIssueReports] = useState<VideoIssueReportRecord[]>(initialIssueReports);
  const [videoFilter, setVideoFilter] = useState('');
  const [classFilter, setClassFilter] = useState<'' | 10 | 12>('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [loadingFilter, setLoadingFilter] = useState(false);

  const applyFilters = async (
    nextVideo = videoFilter,
    nextClass = classFilter,
    nextSubject = subjectFilter
  ) => {
    setLoadingFilter(true);
    try {
      const res = await fetchAdminVideoAnalytics(token, {
        videoId: nextVideo || undefined,
        classLevel: nextClass || undefined,
        subjectId: nextSubject || undefined,
      });
      setReport(res.report);
      setIssueReports(res.issueReports);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to refresh analytics.', true);
    } finally {
      setLoadingFilter(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      await downloadAdminVideoAnalyticsCsv(token);
      onFeedback('Exported CSV analytics report.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'CSV export failed.', true);
    }
  };

  const handleResolveIssue = async (reportId: string) => {
    try {
      await resolveAdminVideoReport(token, reportId);
      setIssueReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status: 'resolved' } : r))
      );
      onFeedback('Student video report marked resolved.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to resolve report.', true);
    }
  };

  const subjectNameById = new Map(subjects.map((s) => [s.id, s.name]));
  const totalDrop = Math.max(1, report.dropOffBuckets.reduce((a, b) => a + b.count, 0));

  return (
    <div className="space-y-5">
      {/* Filters & Export */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={videoFilter}
            onChange={(e) => {
              setVideoFilter(e.target.value);
              void applyFilters(e.target.value, classFilter, subjectFilter);
            }}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs max-w-[240px]"
          >
            <option value="">All Video Lessons</option>
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => {
              const val = e.target.value ? (Number(e.target.value) as 10 | 12) : '';
              setClassFilter(val);
              void applyFilters(videoFilter, val, subjectFilter);
            }}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="">All Classes (10 & 12)</option>
            <option value="10">Class 10</option>
            <option value="12">Class 12</option>
          </select>

          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              void applyFilters(videoFilter, classFilter, e.target.value);
            }}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => void handleExportCsv()}
          disabled={loadingFilter}
        >
          <Download className="w-3.5 h-3.5 mr-1.5" />
          Export CSV
        </Button>
      </div>

      {/* Real Telemetry Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        {[
          ['Total Views', report.totals.totalViews.toLocaleString()],
          ['Unique Viewers', report.totals.uniqueViewers.toLocaleString()],
          ['Watch Hours', (report.totals.totalWatchSeconds / 3600).toFixed(2)],
          ['Avg Watch', formatDurationClock(report.totals.avgWatchSeconds)],
          ['Completion Rate', `${report.totals.avgCompletionRate}%`],
          ['Buffering Events', report.totals.bufferingEvents.toLocaleString()],
          ['Playback Errors', report.totals.playbackErrors.toLocaleString()],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</p>
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Drop-off Retention & Quality Distribution */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              Watch Completion & Drop-Off Distribution
            </h4>
            <div className="mt-3 space-y-2.5">
              {report.dropOffBuckets.map((b) => {
                const pct = Math.round((b.count / totalDrop) * 100);
                return (
                  <div key={b.bucketLabel} className="space-y-1 text-xs">
                    <div className="flex justify-between tabular-nums">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {b.bucketLabel} watched
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {b.count} session(s) ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">
              Quality & Subject Usage
            </h4>
            {report.qualityDistribution.length === 0 ? (
              <p className="text-xs text-slate-500">No quality switch/playback events yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {report.qualityDistribution.map((q) => (
                  <span
                    key={q.quality}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold tabular-nums"
                  >
                    {q.quality}: {q.count}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Top & Least Watched */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Top Watched Lessons
          </h4>
          {report.mostWatchedVideos.length === 0 ? (
            <p className="text-xs text-slate-500">No student video views recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {report.mostWatchedVideos.map((v) => {
                const videoObj = videos.find((item) => item.id === v.id);
                const subName = videoObj ? subjectNameById.get(videoObj.subjectId) : '';
                return (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {v.title}
                      </p>
                      <p className="text-[11px] text-slate-500">{subName || ''}</p>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p className="font-bold">{v.views} views</p>
                      <p className="text-[11px] text-slate-500">
                        {v.completionCount} completed
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Student Issue Reports */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Flag className="w-4 h-4 text-amber-600" />
          Student Reported Video Issues ({issueReports.length})
        </h4>
        {issueReports.length === 0 ? (
          <p className="text-xs text-slate-500">No video issues reported by students.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {issueReports.map((rep) => (
              <div
                key={rep.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {rep.videoTitle} · <span className="uppercase">{rep.reason.replace('_', ' ')}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                    {rep.details || 'No extra details provided'} · {new Date(rep.createdAt).toLocaleString()}
                  </p>
                </div>
                {rep.status === 'open' ? (
                  <Button variant="secondary" size="sm" onClick={() => void handleResolveIssue(rep.id)}>
                    <CheckCircle className="w-3.5 h-3.5 mr-1" />
                    Mark Resolved
                  </Button>
                ) : (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Resolved
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
