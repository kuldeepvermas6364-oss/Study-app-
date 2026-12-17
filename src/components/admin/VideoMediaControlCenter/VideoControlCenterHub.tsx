import {
  BarChart3,
  Cpu,
  Film,
  Image as ImageIcon,
  LayoutDashboard,
  ListVideo,
  RefreshCw,
  Settings2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AcademicStream,
  AdminRole,
  Chapter,
  EducationBoard,
  Subject,
  Topic,
} from '../../../shared/types/academic.ts';
import { getVideoPermissionsForRole } from '../../../shared/domain/rbac.ts';
import type {
  MediaImageRecord,
  VideoAnalyticsReport,
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoProcessingJobRecord,
} from '../../../shared/types/video.ts';
import {
  fetchAdminMediaImages,
  fetchAdminPlaylists,
  fetchAdminProcessingJobs,
  fetchAdminVideoAnalytics,
  fetchAdminVideoOverview,
  fetchAdminVideosList,
  formatBytesCompact,
  type AdminVideoOverviewData,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';
import { MediaImageLibrary } from './MediaImageLibrary.tsx';
import { PlaylistManager } from './PlaylistManager.tsx';
import { VideoAnalyticsPanel } from './VideoAnalyticsPanel.tsx';
import { VideoLibraryManager } from './VideoLibraryManager.tsx';
import { VideoProcessingJobsPanel } from './VideoProcessingJobsPanel.tsx';
import { VideoSystemSettingsPanel } from './VideoSystemSettingsPanel.tsx';
import { VideoUploadStudio } from './VideoUploadStudio.tsx';

type VideoCenterTab =
  | 'overview'
  | 'library'
  | 'upload'
  | 'playlists'
  | 'images'
  | 'quality_infra'
  | 'jobs'
  | 'analytics';

interface VideoControlCenterHubProps {
  token: string;
  adminRole?: AdminRole;
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  onFeedback: (msg: string, isError?: boolean) => void;
}

const TABS: Array<{ id: VideoCenterTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'library', label: 'Video Library', icon: Film },
  { id: 'upload', label: 'Upload Studio', icon: Upload },
  { id: 'playlists', label: 'Playlists', icon: ListVideo },
  { id: 'images', label: 'Media Images', icon: ImageIcon },
  { id: 'quality_infra', label: 'Settings & Health', icon: Settings2 },
  { id: 'jobs', label: 'Processing Jobs', icon: Cpu },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
];

export function VideoControlCenterHub({
  token,
  adminRole,
  boards,
  streams,
  subjects,
  chapters,
  topics,
  onFeedback,
}: VideoControlCenterHubProps) {
  const [activeTab, setActiveTab] = useState<VideoCenterTab>('overview');
  const [loading, setLoading] = useState(true);

  const [overviewData, setOverviewData] = useState<AdminVideoOverviewData | null>(null);
  const [videos, setVideos] = useState<VideoLessonRecord[]>([]);
  const [playlists, setPlaylists] = useState<VideoPlaylistRecord[]>([]);
  const [images, setImages] = useState<MediaImageRecord[]>([]);
  const [jobs, setJobs] = useState<VideoProcessingJobRecord[]>([]);
  const [analyticsReport, setAnalyticsReport] = useState<VideoAnalyticsReport | null>(null);
  const [issueReports, setIssueReports] = useState<VideoIssueReportRecord[]>([]);

  const permissions = overviewData?.permissions ?? getVideoPermissionsForRole(adminRole ?? 'viewer');

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [ov, vidRes, plRes, imgRes, jobRes, anaRes] = await Promise.all([
        fetchAdminVideoOverview(token),
        fetchAdminVideosList(token),
        fetchAdminPlaylists(token),
        fetchAdminMediaImages(token),
        fetchAdminProcessingJobs(token),
        fetchAdminVideoAnalytics(token),
      ]);
      setOverviewData(ov);
      setVideos(vidRes.videos);
      setPlaylists(plRes.playlists);
      setImages(imgRes.images);
      setJobs(jobRes.jobs);
      setAnalyticsReport(anaRes.report);
      setIssueReports(anaRes.issueReports);
    } catch (err) {
      onFeedback(
        err instanceof Error ? err.message : 'Unable to load Video Control Center data.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, [onFeedback, token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const visibleTabs = TABS.filter((t) => {
    if (t.id === 'upload' && !permissions.uploadVideos) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header + Sub-nav */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              VidyaSetu Video &amp; Media Control Center
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Centralized video ingestion, authentic quality renditions, playlists, captions, security rules, and system health.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {permissions.uploadVideos && (
              <Button variant="primary" size="sm" onClick={() => setActiveTab('upload')}>
                <Upload className="w-3.5 h-3.5 mr-1.5" />
                Upload Video
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-10 px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && overviewData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {[
              ['Total Videos', overviewData.overview.totalVideos],
              ['Published', overviewData.overview.publishedVideos],
              ['Draft / Review', overviewData.overview.draftVideos],
              ['Scheduled (IST)', overviewData.overview.scheduledVideos],
              ['Failed Jobs', overviewData.overview.failedJobsCount],
              ['Playlists', overviewData.overview.totalPlaylists],
              ['Media Images', overviewData.overview.totalImages],
              ['Total Views', overviewData.overview.totalViews],
              ['Watch Hours', overviewData.overview.totalWatchHours],
              ['Open Reports', overviewData.overview.openIssueReports],
              ['Tracked Media', formatBytesCompact(overviewData.overview.localTrackedBytes)],
              [
                'Storage CDN',
                overviewData.infrastructure.connected
                  ? overviewData.infrastructure.cloudName || 'Cloudinary'
                  : overviewData.infrastructure.configured
                  ? 'Cloudinary Error'
                  : 'Backup Chunked',
              ],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
              >
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {label}
                </p>
                <p className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 truncate">
                  {val}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Recent Processing Pipeline Activity
                </h3>
                <Button variant="ghost" size="sm" onClick={() => setActiveTab('jobs')}>
                  View All Jobs
                </Button>
              </div>
              {jobs.length === 0 ? (
                <p className="text-xs text-slate-500">No video processing jobs run yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {jobs.slice(0, 5).map((j) => (
                    <div
                      key={j.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50"
                    >
                      <span className="font-medium truncate">{j.videoTitle}</span>
                      <span className="font-semibold capitalize shrink-0">{j.state}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Media Infrastructure &amp; Security Snapshot
                </h3>
                <Button variant="ghost" size="sm" onClick={() => setActiveTab('quality_infra')}>
                  Settings &amp; Health
                </Button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {overviewData.infrastructure.message}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Default Policy: <strong>{overviewData.qualityConfig.defaultQualityPolicy}</strong> ·
                Max Resolution: <strong>{overviewData.qualityConfig.maxProcessingResolution}</strong> ·
                Signed URLs:{' '}
                <strong>
                  {overviewData.systemSettings?.streaming.requireSignedUrlsForRestricted ? 'Required' : 'Optional'}
                </strong>
                {overviewData.health
                  ? ` · Health Score: ${overviewData.health.performance.deliveryHealthScore}/100`
                  : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'upload' && permissions.uploadVideos && (
        <VideoUploadStudio
          token={token}
          boards={boards}
          streams={streams}
          subjects={subjects}
          chapters={chapters}
          topics={topics}
          systemSettings={overviewData?.systemSettings}
          canUpload={permissions.uploadVideos}
          onVideoRegistered={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'library' && (
        <VideoLibraryManager
          token={token}
          videos={videos}
          boards={boards}
          streams={streams}
          subjects={subjects}
          chapters={chapters}
          topics={topics}
          permissions={permissions}
          onRefresh={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'playlists' && (
        <PlaylistManager
          token={token}
          playlists={playlists}
          videos={videos}
          boards={boards}
          streams={streams}
          subjects={subjects}
          onRefresh={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'images' && (
        <MediaImageLibrary
          token={token}
          images={images}
          videos={videos}
          playlists={playlists}
          onRefresh={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'quality_infra' && overviewData && overviewData.systemSettings && (
        <VideoSystemSettingsPanel
          token={token}
          systemSettings={overviewData.systemSettings}
          qualityConfig={overviewData.qualityConfig}
          infrastructure={overviewData.infrastructure}
          initialHealth={overviewData.health}
          permissions={permissions}
          localTrackedBytes={overviewData.overview.localTrackedBytes}
          onRefresh={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'jobs' && (
        <VideoProcessingJobsPanel
          token={token}
          jobs={jobs}
          onRefresh={() => void loadAll()}
          onFeedback={onFeedback}
        />
      )}

      {activeTab === 'analytics' && analyticsReport && (
        <VideoAnalyticsPanel
          token={token}
          initialReport={analyticsReport}
          initialIssueReports={issueReports}
          videos={videos}
          subjects={subjects}
          onFeedback={onFeedback}
        />
      )}
    </div>
  );
}
