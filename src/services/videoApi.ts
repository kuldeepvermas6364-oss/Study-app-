/**
 * Client API Service for VidyaSetu Video & Media Management Ecosystem
 * Supports both Admin Control Center and Student Video Learning Experience.
 */

import type {
  AdminOverviewPermissionsPayload,
  CloudinaryInfrastructureSnapshot,
  ImageCropConfig,
  MediaImageRecord,
  PlaybackSpeedOption,
  StudentVideoCatalogResponse,
  StudentVideoPlayerSettings,
  VideoAccessLevel,
  VideoAnalyticsEventRecord,
  VideoAnalyticsReport,
  VideoAuditAction,
  VideoAuditLogRecord,
  VideoDeletionImpact,
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoProcessingJobRecord,
  VideoQualityConfig,
  VideoQualityLabel,
  VideoSubtitleTrack,
  VideoSystemHealthSnapshot,
  VideoSystemSettings,
  VideoWatchProgressRecord,
} from '../shared/types/video.ts';
import { uploadAdminAsset, type UploadAssetResponse } from './apiClient.ts';

export type { StudentVideoPlayerSettings };

async function videoJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Unexpected server response (${res.status}).`);
  }
  if (!res.ok) {
    const errMsg =
      (typeof parsed.error === 'string' && parsed.error) ||
      (typeof parsed.message === 'string' && parsed.message) ||
      `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

function bearerHeaders(token?: string | null, withJson = true): HeadersInit {
  const h: Record<string, string> = {};
  if (withJson) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

// ---------------------------------------------------------------------------
// Admin Overview & Infrastructure
// ---------------------------------------------------------------------------

export interface AdminVideoOverviewData {
  overview: {
    totalVideos: number;
    publishedVideos: number;
    draftVideos: number;
    scheduledVideos: number;
    processingVideos: number;
    failedVideos: number;
    totalPlaylists: number;
    publishedPlaylists: number;
    totalImages: number;
    activeJobsCount: number;
    failedJobsCount: number;
    totalViews: number;
    totalWatchHours: number;
    openIssueReports: number;
    localTrackedBytes: number;
  };
  infrastructure: CloudinaryInfrastructureSnapshot;
  qualityConfig: VideoQualityConfig;
  systemSettings?: VideoSystemSettings;
  health?: VideoSystemHealthSnapshot;
  permissions?: AdminOverviewPermissionsPayload;
}

export async function fetchAdminVideoOverview(token: string): Promise<AdminVideoOverviewData> {
  return videoJson('/api/admin/videos/overview', { headers: bearerHeaders(token, false) });
}

export async function fetchAdminVideosList(
  token: string,
  filters?: {
    search?: string;
    classLevel?: 10 | 12 | '';
    subjectId?: string;
    status?: string;
    accessLevel?: string;
  }
): Promise<{ videos: VideoLessonRecord[] }> {
  const qs = new URLSearchParams();
  if (filters?.search) qs.set('search', filters.search);
  if (filters?.classLevel) qs.set('classLevel', String(filters.classLevel));
  if (filters?.subjectId) qs.set('subjectId', filters.subjectId);
  if (filters?.status) qs.set('status', filters.status);
  if (filters?.accessLevel) qs.set('accessLevel', filters.accessLevel);
  const tail = qs.toString() ? `?${qs.toString()}` : '';
  return videoJson(`/api/admin/videos/list${tail}`, { headers: bearerHeaders(token, false) });
}

export interface VideoUploadTelemetry {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  speedBps: number;
  remainingBytes: number;
}

export async function checkVideoUploadSignature(
  token: string,
  payload: {
    kind: 'video' | 'image';
    fileName: string;
    mimeType: string;
    byteSize: number;
    title?: string;
    idempotencyKey?: string;
    isBatchItem?: boolean;
  }
): Promise<{
  mode: 'cloudinary' | 'firestore_chunked';
  assetId: string;
  sessionId?: string;
  sanitizedFileName: string;
  maxAllowedBytes: number;
  duplicateMatch: { id: string; title: string; fileName: string } | null;
}> {
  return videoJson('/api/admin/videos/upload/sign', {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function cancelVideoUploadSession(
  token: string,
  sessionId: string
): Promise<{ ok: boolean }> {
  return videoJson(`/api/admin/videos/upload/session/${encodeURIComponent(sessionId)}/cancel`, {
    method: 'POST',
    headers: bearerHeaders(token, false),
  });
}

export async function uploadMediaBinaryWithTelemetry(params: {
  token: string;
  kind: 'video' | 'image';
  file: File;
  signal?: AbortSignal;
  onTelemetry?: (t: VideoUploadTelemetry) => void;
}): Promise<UploadAssetResponse> {
  const startedAt = Date.now();
  const totalBytes = Math.max(1, params.file.size);

  if (params.signal?.aborted) {
    throw new Error('Upload cancelled by administrator.');
  }

  let cancelled = false;
  const onAbort = () => {
    cancelled = true;
  };
  params.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await uploadAdminAsset(params.token, params.kind, params.file, {
      accessLevel: 'public',
      status: 'published',
      onProgress: (percent) => {
        if (cancelled) return;
        const clamped = Math.max(0, Math.min(100, percent));
        const loadedBytes = Math.round((clamped / 100) * totalBytes);
        const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
        const speedBps = Math.round(loadedBytes / elapsedSec);
        params.onTelemetry?.({
          percent: clamped,
          loadedBytes,
          totalBytes,
          speedBps,
          remainingBytes: Math.max(0, totalBytes - loadedBytes),
        });
      },
    });
    if (cancelled) {
      throw new Error('Upload cancelled by administrator.');
    }
    return res;
  } finally {
    params.signal?.removeEventListener('abort', onAbort);
  }
}

export async function registerUploadedVideo(
  token: string,
  payload: Record<string, unknown>
): Promise<{ video: VideoLessonRecord; job: VideoProcessingJobRecord }> {
  return videoJson('/api/admin/videos/upload/register', {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminVideoMetadata(
  token: string,
  videoId: string,
  patch: Record<string, unknown>
): Promise<{ video: VideoLessonRecord }> {
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}`, {
    method: 'PATCH',
    headers: bearerHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function transitionAdminVideoStatus(
  token: string,
  videoId: string,
  payload: {
    status: VideoLessonRecord['status'];
    dateIst?: string;
    timeIst?: string;
    scheduledForUtc?: string;
    scheduledIstLabel?: string;
  }
): Promise<{ video: VideoLessonRecord }> {
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}/status`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function replaceAdminVideoFile(
  token: string,
  videoId: string,
  payload: Record<string, unknown>
): Promise<{ video: VideoLessonRecord; job: VideoProcessingJobRecord }> {
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}/replace`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function runAdminVideoBulkAction(
  token: string,
  action: 'publish' | 'unpublish' | 'archive' | 'delete',
  videoIds: string[],
  archiveOnly?: boolean
): Promise<{ updatedCount: number; failed: Array<{ id: string; reason: string }> }> {
  return videoJson('/api/admin/videos/bulk', {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify({ action, videoIds, archiveOnly }),
  });
}

export async function fetchVideoDeletionImpact(
  token: string,
  videoId: string
): Promise<{ impact: VideoDeletionImpact }> {
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}/delete-impact`, {
    headers: bearerHeaders(token, false),
  });
}

export async function deleteAdminVideoSafe(
  token: string,
  videoId: string,
  options?: { archiveOnly?: boolean }
): Promise<{ ok: boolean; deletedId: string; archivedOnly?: boolean; impact?: VideoDeletionImpact }> {
  const qs = options?.archiveOnly ? '?archiveOnly=true' : '';
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}${qs}`, {
    method: 'DELETE',
    headers: bearerHeaders(token, false),
  });
}

export async function deleteAdminVideo(token: string, videoId: string): Promise<void> {
  await deleteAdminVideoSafe(token, videoId);
}

// Subtitles
export async function uploadAdminVideoSubtitle(
  token: string,
  videoId: string,
  payload: {
    trackId?: string;
    languageCode: string;
    label: string;
    fileName: string;
    rawContent: string;
    enabled?: boolean;
    reviewed?: boolean;
  }
): Promise<{ track: VideoSubtitleTrack; video: VideoLessonRecord }> {
  return videoJson(`/api/admin/videos/${encodeURIComponent(videoId)}/subtitles`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminVideoSubtitle(
  token: string,
  videoId: string,
  trackId: string,
  patch: Partial<Pick<VideoSubtitleTrack, 'enabled' | 'label' | 'languageCode' | 'reviewed'>>
): Promise<{ track: VideoSubtitleTrack; video: VideoLessonRecord }> {
  return videoJson(
    `/api/admin/videos/${encodeURIComponent(videoId)}/subtitles/${encodeURIComponent(trackId)}`,
    {
      method: 'PATCH',
      headers: bearerHeaders(token),
      body: JSON.stringify(patch),
    }
  );
}

export async function deleteAdminVideoSubtitle(
  token: string,
  videoId: string,
  trackId: string
): Promise<{ ok: boolean; video: VideoLessonRecord }> {
  return videoJson(
    `/api/admin/videos/${encodeURIComponent(videoId)}/subtitles/${encodeURIComponent(trackId)}`,
    {
      method: 'DELETE',
      headers: bearerHeaders(token, false),
    }
  );
}

// Playlists
export async function fetchAdminPlaylists(
  token: string
): Promise<{ playlists: VideoPlaylistRecord[] }> {
  return videoJson('/api/admin/videos/playlists', { headers: bearerHeaders(token, false) });
}

export async function saveAdminPlaylist(
  token: string,
  payload: Record<string, unknown>
): Promise<{ playlist: VideoPlaylistRecord }> {
  return videoJson('/api/admin/videos/playlists', {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminPlaylist(
  token: string,
  playlistId: string,
  patch: Record<string, unknown>
): Promise<{ playlist: VideoPlaylistRecord }> {
  return videoJson(`/api/admin/videos/playlists/${encodeURIComponent(playlistId)}`, {
    method: 'PATCH',
    headers: bearerHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function transitionAdminPlaylistStatus(
  token: string,
  playlistId: string,
  payload: { status: VideoPlaylistRecord['status']; dateIst?: string; timeIst?: string }
): Promise<{ playlist: VideoPlaylistRecord }> {
  return videoJson(`/api/admin/videos/playlists/${encodeURIComponent(playlistId)}/status`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminPlaylist(token: string, playlistId: string): Promise<void> {
  await videoJson(`/api/admin/videos/playlists/${encodeURIComponent(playlistId)}`, {
    method: 'DELETE',
    headers: bearerHeaders(token, false),
  });
}

// Media Images
export async function fetchAdminMediaImages(
  token: string
): Promise<{ images: MediaImageRecord[] }> {
  return videoJson('/api/admin/videos/images', { headers: bearerHeaders(token, false) });
}

export async function registerAdminMediaImage(
  token: string,
  payload: Record<string, unknown>
): Promise<{ image: MediaImageRecord }> {
  return videoJson('/api/admin/videos/images', {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function cropAdminMediaImage(
  token: string,
  imageId: string,
  cropConfig: ImageCropConfig
): Promise<{ image: MediaImageRecord }> {
  return videoJson(`/api/admin/videos/images/${encodeURIComponent(imageId)}/crop`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(cropConfig),
  });
}

export async function assignAdminMediaImage(
  token: string,
  imageId: string,
  targetType: 'video' | 'playlist',
  targetId: string
): Promise<{ ok: boolean; thumbnailUrl: string }> {
  return videoJson(`/api/admin/videos/images/${encodeURIComponent(imageId)}/assign`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify({ targetType, targetId }),
  });
}

export async function deleteAdminMediaImage(token: string, imageId: string): Promise<void> {
  await videoJson(`/api/admin/videos/images/${encodeURIComponent(imageId)}`, {
    method: 'DELETE',
    headers: bearerHeaders(token, false),
  });
}

// Jobs, Quality, Analytics
export async function fetchAdminProcessingJobs(
  token: string
): Promise<{ jobs: VideoProcessingJobRecord[] }> {
  return videoJson('/api/admin/videos/jobs', { headers: bearerHeaders(token, false) });
}

export async function retryAdminProcessingJob(
  token: string,
  jobId: string
): Promise<{ job: VideoProcessingJobRecord; video: VideoLessonRecord }> {
  return videoJson(`/api/admin/videos/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers: bearerHeaders(token, false),
  });
}

export async function cancelAdminProcessingJob(
  token: string,
  jobId: string
): Promise<{ job: VideoProcessingJobRecord; video: VideoLessonRecord }> {
  return videoJson(`/api/admin/videos/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: bearerHeaders(token, false),
  });
}

export async function saveAdminVideoQualityConfig(
  token: string,
  patch: Partial<VideoQualityConfig>
): Promise<{ qualityConfig: VideoQualityConfig }> {
  return videoJson('/api/admin/videos/quality-config', {
    method: 'PUT',
    headers: bearerHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function fetchAdminVideoSystemSettings(
  token: string
): Promise<{
  systemSettings: VideoSystemSettings;
  permissions: AdminOverviewPermissionsPayload;
}> {
  return videoJson('/api/admin/videos/system-settings', {
    headers: bearerHeaders(token, false),
  });
}

export async function saveAdminVideoSystemSettings(
  token: string,
  patch: Partial<VideoSystemSettings>
): Promise<{ systemSettings: VideoSystemSettings; qualityConfig: VideoQualityConfig }> {
  return videoJson('/api/admin/videos/system-settings', {
    method: 'PUT',
    headers: bearerHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function fetchAdminVideoHealth(
  token: string
): Promise<{
  infrastructure: CloudinaryInfrastructureSnapshot;
  health: VideoSystemHealthSnapshot;
}> {
  return videoJson('/api/admin/videos/performance-health', {
    headers: bearerHeaders(token, false),
  });
}

export async function testAdminVideoHealth(
  token: string
): Promise<{
  infrastructure: CloudinaryInfrastructureSnapshot;
  health: VideoSystemHealthSnapshot;
}> {
  return videoJson('/api/admin/videos/health/test', {
    method: 'POST',
    headers: bearerHeaders(token, false),
  });
}

export async function fetchAdminVideoAuditLogs(
  token: string,
  filters?: {
    action?: VideoAuditAction;
    resourceType?: VideoAuditLogRecord['resourceType'];
    result?: VideoAuditLogRecord['result'];
    search?: string;
    limit?: number;
  }
): Promise<{ logs: VideoAuditLogRecord[] }> {
  const qs = new URLSearchParams();
  if (filters?.action) qs.set('action', filters.action);
  if (filters?.resourceType) qs.set('resourceType', filters.resourceType);
  if (filters?.result) qs.set('result', filters.result);
  if (filters?.search) qs.set('search', filters.search);
  if (filters?.limit) qs.set('limit', String(filters.limit));
  const tail = qs.toString() ? `?${qs.toString()}` : '';
  return videoJson(`/api/admin/videos/audit-logs${tail}`, {
    headers: bearerHeaders(token, false),
  });
}

export async function fetchAdminVideoAnalytics(
  token: string,
  filters?: { videoId?: string; classLevel?: 10 | 12 | ''; subjectId?: string }
): Promise<{ report: VideoAnalyticsReport; issueReports: VideoIssueReportRecord[] }> {
  const qs = new URLSearchParams();
  if (filters?.videoId) qs.set('videoId', filters.videoId);
  if (filters?.classLevel) qs.set('classLevel', String(filters.classLevel));
  if (filters?.subjectId) qs.set('subjectId', filters.subjectId);
  const tail = qs.toString() ? `?${qs.toString()}` : '';
  return videoJson(`/api/admin/videos/analytics${tail}`, { headers: bearerHeaders(token, false) });
}

export async function downloadAdminVideoAnalyticsCsv(token: string): Promise<void> {
  const res = await fetch('/api/admin/videos/analytics/export.csv', {
    headers: bearerHeaders(token, false),
  });
  if (!res.ok) throw new Error('Unable to export video analytics CSV.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vidyasetu-video-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function resolveAdminVideoReport(
  token: string,
  reportId: string
): Promise<{ report: VideoIssueReportRecord }> {
  return videoJson(`/api/admin/videos/reports/${encodeURIComponent(reportId)}/resolve`, {
    method: 'POST',
    headers: bearerHeaders(token, false),
  });
}

// ---------------------------------------------------------------------------
// Student Video Learning Experience APIs
// ---------------------------------------------------------------------------

export type StudentVideoCatalogPayload = StudentVideoCatalogResponse;

export async function fetchStudentVideoCatalog(
  token?: string | null,
  classLevel?: 10 | 12
): Promise<StudentVideoCatalogPayload> {
  const qs = classLevel ? `?classLevel=${classLevel}` : '';
  return videoJson(`/api/videos/catalog${qs}`, {
    headers: bearerHeaders(token, false),
  });
}

export async function fetchStudentVideoDetail(
  videoId: string,
  token?: string | null
): Promise<{
  video: VideoLessonRecord & { playbackStreamUrl: string; signedSubtitleUrls?: Record<string, string> };
  progress: VideoWatchProgressRecord | null;
  relatedVideos: Array<VideoLessonRecord & { playbackStreamUrl: string; signedSubtitleUrls?: Record<string, string> }>;
  playerSettings: StudentVideoPlayerSettings;
}> {
  return videoJson(`/api/videos/${encodeURIComponent(videoId)}`, {
    headers: bearerHeaders(token, false),
  });
}

export async function saveStudentWatchProgress(
  videoId: string,
  payload: {
    guestSessionId?: string;
    playlistId?: string;
    lastPositionSeconds: number;
    totalDurationSeconds: number;
    completed?: boolean;
    lastQualityUsed?: VideoQualityLabel;
    playbackSpeedUsed?: PlaybackSpeedOption;
  },
  token?: string | null
): Promise<{ progress: VideoWatchProgressRecord }> {
  return videoJson(`/api/videos/${encodeURIComponent(videoId)}/progress`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function sendVideoTelemetryEvent(
  videoId: string,
  payload: {
    guestSessionId?: string;
    playlistId?: string;
    eventType: VideoAnalyticsEventRecord['eventType'];
    positionSeconds?: number;
    durationSeconds?: number;
    quality?: VideoQualityLabel;
    errorMessage?: string;
    watchDeltaSeconds?: number;
  },
  token?: string | null
): Promise<{ ok: boolean; countedNewView: boolean }> {
  return videoJson(`/api/videos/${encodeURIComponent(videoId)}/telemetry`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function reportStudentVideoIssue(
  videoId: string,
  payload: {
    reason: VideoIssueReportRecord['reason'];
    details: string;
  },
  token?: string | null
): Promise<{ report: VideoIssueReportRecord }> {
  return videoJson(`/api/videos/${encodeURIComponent(videoId)}/report`, {
    method: 'POST',
    headers: bearerHeaders(token),
    body: JSON.stringify(payload),
  });
}

export const VIDEO_ACCESS_LEVEL_LABELS: Record<VideoAccessLevel, string> = {
  public_app: 'Public in App',
  logged_in_students: 'Logged-in Students Only',
  selected_classes: 'Class-Restricted',
  selected_streams: 'Stream-Restricted',
  selected_subjects: 'Subject-Restricted',
  restricted: 'Restricted (Private)',
  draft_only: 'Draft (Admin Only)',
};

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDurationClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
