/**
 * Pure Video & Media Domain Engine
 * - No-upscale genuine rendition generator
 * - Adaptive bitrate selector
 * - SRT to WebVTT subtitle converter
 * - Backend publish readiness & RBAC visibility enforcement
 * - View deduplication & student recommendation engine
 * - Real metrics analytics aggregation & CSV export
 */

import type { StudentAccountRecord } from '../types/academic.ts';
import type {
  VideoAnalyticsEventRecord,
  VideoAnalyticsReport,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoQualityConfig,
  VideoQualityLabel,
  VideoRendition,
  VideoWatchProgressRecord,
} from '../types/video.ts';

export const ORDERED_VIDEO_QUALITIES: ReadonlyArray<{
  quality: Exclude<VideoQualityLabel, 'auto'>;
  label: string;
  height: number;
  width: number;
  defaultBitrateKbps: number;
}> = [
  { quality: '144p', label: '144p', height: 144, width: 256, defaultBitrateKbps: 180 },
  { quality: '240p', label: '240p', height: 240, width: 426, defaultBitrateKbps: 350 },
  { quality: '360p', label: '360p', height: 360, width: 640, defaultBitrateKbps: 700 },
  { quality: '480p', label: '480p', height: 480, width: 854, defaultBitrateKbps: 1200 },
  { quality: '720p', label: '720p HD', height: 720, width: 1280, defaultBitrateKbps: 2500 },
  { quality: '1080p', label: '1080p Full HD', height: 1080, width: 1920, defaultBitrateKbps: 4800 },
  { quality: '1440p', label: '1440p QHD', height: 1440, width: 2560, defaultBitrateKbps: 9000 },
  { quality: '2160p', label: '2160p 4K', height: 2160, width: 3840, defaultBitrateKbps: 16000 },
];

export const QUALITY_HEIGHT_MAP: Record<Exclude<VideoQualityLabel, 'auto'>, number> = {
  '144p': 144,
  '240p': 240,
  '360p': 360,
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '2160p': 2160,
};

export const ALLOWED_PLAYBACK_SPEEDS_VIDEO = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export const VIEW_DEDUPE_WINDOW_MS = 30 * 60 * 1000; // 30 minutes per viewer per video

export function formatResolutionLabel(height: number): string {
  if (!Number.isFinite(height) || height <= 0) return 'Unknown';
  if (height >= 2160) return '2160p 4K';
  if (height >= 1440) return '1440p QHD';
  if (height >= 1080) return '1080p Full HD';
  if (height >= 720) return '720p HD';
  if (height >= 480) return '480p';
  if (height >= 360) return '360p';
  if (height >= 240) return '240p';
  return `${Math.round(height)}p`;
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '16:9';
  }
  const ratio = width / height;
  if (Math.abs(ratio - 16 / 9) < 0.08) return '16:9';
  if (Math.abs(ratio - 4 / 3) < 0.08) return '4:3';
  if (Math.abs(ratio - 1) < 0.06) return '1:1';
  if (Math.abs(ratio - 9 / 16) < 0.08) return '9:16';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const w = Math.round(width);
  const h = Math.round(height);
  const divisor = gcd(w, h) || 1;
  return `${Math.round(w / divisor)}:${Math.round(h / divisor)}`;
}

export function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const s = Math.floor(totalSeconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatByteSizeHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

/**
 * Generates genuine video playback renditions strictly capped by the source height
 * AND the administrator's max processing resolution. Never upscales a lower-resolution video.
 */
export function computeGenuineRenditionsForSource(params: {
  sourceHeight: number;
  sourceWidth: number;
  originalUrl: string;
  qualityConfig: Pick<VideoQualityConfig, 'maxProcessingResolution' | 'targetRenditions'>;
  urlBuilderForHeight?: (height: number) => string;
}): VideoRendition[] {
  const safeSourceHeight =
    Number.isFinite(params.sourceHeight) && params.sourceHeight > 0
      ? Math.round(params.sourceHeight)
      : 480;
  const maxConfiguredHeight =
    QUALITY_HEIGHT_MAP[params.qualityConfig.maxProcessingResolution] ?? 1080;
  const hardCeiling = Math.min(safeSourceHeight, maxConfiguredHeight);
  const allowedTargets = new Set(params.qualityConfig.targetRenditions);

  const renditions: VideoRendition[] = [];
  for (const spec of ORDERED_VIDEO_QUALITIES) {
    if (spec.height > hardCeiling) continue;
    if (allowedTargets.size > 0 && !allowedTargets.has(spec.quality)) continue;

    const aspect =
      params.sourceWidth > 0 && safeSourceHeight > 0
        ? params.sourceWidth / safeSourceHeight
        : 16 / 9;
    const computedWidth = Math.max(120, Math.round((spec.height * aspect) / 2) * 2);
    const url = params.urlBuilderForHeight
      ? params.urlBuilderForHeight(spec.height)
      : params.originalUrl;

    renditions.push({
      quality: spec.quality,
      label: spec.label,
      width: computedWidth,
      height: spec.height,
      bitrateKbps: spec.defaultBitrateKbps,
      format: 'mp4',
      url,
      deliverable: Boolean(url),
    });
  }

  // Ensure at least the closest authentic source rendition exists
  if (renditions.length === 0 && params.originalUrl) {
    const fallbackSpec =
      [...ORDERED_VIDEO_QUALITIES].reverse().find((q) => q.height <= safeSourceHeight) ??
      ORDERED_VIDEO_QUALITIES[0];
    renditions.push({
      quality: fallbackSpec.quality,
      label: formatResolutionLabel(safeSourceHeight),
      width: params.sourceWidth > 0 ? params.sourceWidth : fallbackSpec.width,
      height: safeSourceHeight,
      bitrateKbps: fallbackSpec.defaultBitrateKbps,
      format: 'mp4',
      url: params.originalUrl,
      deliverable: true,
    });
  }

  return renditions;
}

/**
 * Selects optimal genuine rendition for current network speed, screen capability, and student choice.
 */
export function selectAdaptiveQuality(params: {
  renditions: VideoRendition[];
  preferredQuality: VideoQualityLabel;
  downlinkMbps?: number;
  screenHeightPx?: number;
  bufferStallCount?: number;
}): VideoRendition | null {
  const deliverable = params.renditions.filter((r) => r.deliverable && r.url);
  if (deliverable.length === 0) return null;

  const sorted = [...deliverable].sort((a, b) => a.height - b.height);

  if (params.preferredQuality !== 'auto') {
    const exact = sorted.find((r) => r.quality === params.preferredQuality);
    if (exact) return exact;
    const targetH = QUALITY_HEIGHT_MAP[params.preferredQuality] ?? 720;
    const closestLower = [...sorted].reverse().find((r) => r.height <= targetH);
    return closestLower ?? sorted[0];
  }

  const speedMbps =
    typeof params.downlinkMbps === 'number' && Number.isFinite(params.downlinkMbps)
      ? Math.max(0.15, params.downlinkMbps)
      : 4.5;
  const maxScreenH =
    typeof params.screenHeightPx === 'number' && params.screenHeightPx > 0
      ? params.screenHeightPx
      : 1080;
  const stallPenalty = (params.bufferStallCount ?? 0) >= 2 ? 0.5 : 1;
  const effectiveMbps = speedMbps * stallPenalty;

  let maxAllowedHeight = 360;
  if (effectiveMbps >= 14) maxAllowedHeight = 2160;
  else if (effectiveMbps >= 8) maxAllowedHeight = 1440;
  else if (effectiveMbps >= 4.2) maxAllowedHeight = 1080;
  else if (effectiveMbps >= 2.0) maxAllowedHeight = 720;
  else if (effectiveMbps >= 1.0) maxAllowedHeight = 480;
  else if (effectiveMbps >= 0.45) maxAllowedHeight = 360;
  else maxAllowedHeight = 240;

  maxAllowedHeight = Math.min(maxAllowedHeight, maxScreenH);
  const chosen = [...sorted].reverse().find((r) => r.height <= maxAllowedHeight);
  return chosen ?? sorted[0];
}

/**
 * Normalizes .srt subtitle cues into standard HTML5 WebVTT (.vtt).
 */
export function convertSrtToVtt(rawSubtitle: string): { format: 'vtt' | 'srt'; vttText: string } {
  const clean = rawSubtitle.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (/^WEBVTT/i.test(clean)) {
    return { format: 'vtt', vttText: clean };
  }

  const converted = clean
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
    .replace(/(\d{2}:\d{2}),(\d{3})/g, '$1.$2');

  return {
    format: 'srt',
    vttText: `WEBVTT\n\n${converted}\n`,
  };
}

/**
 * Enforces publication readiness criteria before marking any video as published.
 */
export function validateVideoPublishReadiness(video: VideoLessonRecord): {
  ready: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (video.processingState !== 'ready') {
    reasons.push(`Video processing is "${video.processingState}", must be "ready".`);
  }
  const hasPlayback =
    Boolean(video.originalPlaybackUrl) ||
    video.renditions.some((r) => r.deliverable && Boolean(r.url));
  if (!hasPlayback) {
    reasons.push('Verified playback URL is missing.');
  }
  if (!video.thumbnailUrl || !video.thumbnailUrl.trim()) {
    reasons.push('Video thumbnail is missing.');
  }
  if (!video.title || video.title.trim().length < 2) {
    reasons.push('Video title must be at least 2 characters.');
  }
  if (!video.boardId || !video.subjectId || !video.chapterId) {
    reasons.push('Required educational metadata (Board, Subject, Chapter) is incomplete.');
  }
  if (video.classLevel !== 10 && video.classLevel !== 12) {
    reasons.push('Class level must be Class 10 or Class 12.');
  }
  if (video.accessLevel === 'draft_only' || video.accessLevel === 'restricted') {
    reasons.push('Visibility access is restricted or draft-only.');
  }
  return { ready: reasons.length === 0, reasons };
}

/**
 * Enforces backend access control rules for students requesting catalog or playback.
 */
export function canStudentAccessVideo(params: {
  video: VideoLessonRecord;
  isSignedIn: boolean;
  isAdmin?: boolean;
  studentProfile?: Partial<StudentAccountRecord> | null;
  enrolledSubjectIds?: string[];
  accessPolicy?: {
    enforceStudentOnlyForProtected?: boolean;
    enforceClassRestrictions?: boolean;
    enforceStreamRestrictions?: boolean;
    enforceSubjectRestrictions?: boolean;
  };
}): { allowed: boolean; reason?: string } {
  const { video, isSignedIn, isAdmin, studentProfile, enrolledSubjectIds, accessPolicy } = params;
  if (isAdmin) return { allowed: true };

  if (video.status !== 'published') {
    return { allowed: false, reason: 'This video lesson is not currently published.' };
  }

  const enforceStudentOnly = accessPolicy?.enforceStudentOnlyForProtected !== false;
  const enforceClass = accessPolicy?.enforceClassRestrictions !== false;
  const enforceStream = accessPolicy?.enforceStreamRestrictions !== false;
  const enforceSubject = accessPolicy?.enforceSubjectRestrictions !== false;

  switch (video.accessLevel) {
    case 'public_app':
      return { allowed: true };
    case 'logged_in_students':
      if (!enforceStudentOnly) return { allowed: true };
      return isSignedIn
        ? { allowed: true }
        : { allowed: false, reason: 'Sign in with your student account to watch this lesson.' };
    case 'selected_classes': {
      if (enforceStudentOnly && (!isSignedIn || !studentProfile)) {
        return { allowed: false, reason: 'Sign in to access class-restricted lessons.' };
      }
      if (!enforceClass) return { allowed: true };
      if (!studentProfile?.classLevel) {
        return { allowed: false, reason: 'Select your class profile to access class-restricted lessons.' };
      }
      const allowedClasses =
        video.allowedClassLevels && video.allowedClassLevels.length > 0
          ? video.allowedClassLevels
          : [video.classLevel];
      return allowedClasses.includes(studentProfile.classLevel as 10 | 12)
        ? { allowed: true }
        : { allowed: false, reason: `Restricted to Class ${allowedClasses.join(' & ')}.` };
    }
    case 'selected_streams': {
      if (enforceStudentOnly && (!isSignedIn || !studentProfile?.streamId)) {
        return { allowed: false, reason: 'Select your stream & sign in to access this lesson.' };
      }
      if (!enforceStream) return { allowed: true };
      if (!studentProfile?.streamId) {
        return { allowed: false, reason: 'Select your stream to access stream-restricted lessons.' };
      }
      const allowedStreams =
        video.allowedStreamIds && video.allowedStreamIds.length > 0
          ? video.allowedStreamIds
          : [video.streamId];
      return allowedStreams.includes(studentProfile.streamId)
        ? { allowed: true }
        : { allowed: false, reason: 'This lesson is restricted to a different academic stream.' };
    }
    case 'selected_subjects': {
      if (enforceStudentOnly && !isSignedIn) {
        return { allowed: false, reason: 'Sign in to access subject-scoped lessons.' };
      }
      if (
        enforceClass &&
        video.allowedClassLevels?.length &&
        studentProfile?.classLevel &&
        !video.allowedClassLevels.includes(studentProfile.classLevel)
      ) {
        return { allowed: false, reason: 'Restricted to selected student classes.' };
      }
      if (
        enforceSubject &&
        video.allowedSubjectIds?.length &&
        enrolledSubjectIds?.length &&
        !video.allowedSubjectIds.some((sid) => enrolledSubjectIds.includes(sid))
      ) {
        return { allowed: false, reason: 'This lesson is restricted to enrolled subject students.' };
      }
      return { allowed: true };
    }
    case 'restricted':
    case 'draft_only':
    default:
      return { allowed: false, reason: 'This video is restricted by an administrator.' };
  }
}

export function shouldCountAsNewView(
  lastViewedAtIso: string | undefined,
  nowMs: number,
  dedupeWindowMinutes = 30
): boolean {
  if (!lastViewedAtIso) return true;
  const lastMs = new Date(lastViewedAtIso).getTime();
  if (Number.isNaN(lastMs)) return true;
  const windowMs = Math.max(1, Math.min(1440, dedupeWindowMinutes)) * 60 * 1000;
  return nowMs - lastMs >= windowMs;
}

export function recommendLessonsForStudent(params: {
  accessibleVideos: VideoLessonRecord[];
  progressByVideoId: Record<string, VideoWatchProgressRecord>;
  studentClassLevel?: 10 | 12;
  preferredSubjectId?: string;
}): {
  continueWatching: VideoLessonRecord[];
  recommendedLessons: VideoLessonRecord[];
  popularLessons: VideoLessonRecord[];
  recentlyAdded: VideoLessonRecord[];
  completedVideoIds: string[];
} {
  const { accessibleVideos, progressByVideoId, studentClassLevel, preferredSubjectId } = params;

  const progressValues = Object.values(progressByVideoId);
  const completedVideoIds = progressValues.filter((p) => p.completed).map((p) => p.videoId);

  const inProgressEntries = progressValues
    .filter((p) => !p.completed && p.lastPositionSeconds >= 5)
    .sort((a, b) => new Date(b.lastWatchedAt).getTime() - new Date(a.lastWatchedAt).getTime());

  const videoMap = new Map(accessibleVideos.map((v) => [v.id, v]));
  const continueWatching = inProgressEntries
    .map((p) => videoMap.get(p.videoId))
    .filter((v): v is VideoLessonRecord => Boolean(v));

  const recentSubjectIds = new Set(continueWatching.map((v) => v.subjectId));
  if (preferredSubjectId) recentSubjectIds.add(preferredSubjectId);

  const recommendedLessons = [...accessibleVideos]
    .filter((v) => !completedVideoIds.includes(v.id))
    .sort((a, b) => {
      const scoreA =
        (studentClassLevel && a.classLevel === studentClassLevel ? 10 : 0) +
        (recentSubjectIds.has(a.subjectId) ? 8 : 0) +
        Math.min(5, a.viewCount * 0.2);
      const scoreB =
        (studentClassLevel && b.classLevel === studentClassLevel ? 10 : 0) +
        (recentSubjectIds.has(b.subjectId) ? 8 : 0) +
        Math.min(5, b.viewCount * 0.2);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.publishedAt || b.uploadedAt).getTime() - new Date(a.publishedAt || a.uploadedAt).getTime();
    })
    .slice(0, 12);

  const popularLessons = [...accessibleVideos]
    .sort((a, b) => b.viewCount - a.viewCount || b.completionCount - a.completionCount)
    .slice(0, 10);

  const recentlyAdded = [...accessibleVideos]
    .sort(
      (a, b) =>
        new Date(b.publishedAt || b.uploadedAt).getTime() -
        new Date(a.publishedAt || a.uploadedAt).getTime()
    )
    .slice(0, 12);

  return {
    continueWatching,
    recommendedLessons,
    popularLessons,
    recentlyAdded,
    completedVideoIds,
  };
}

export function computeVideoAnalyticsReport(params: {
  videos: VideoLessonRecord[];
  playlists: VideoPlaylistRecord[];
  events: VideoAnalyticsEventRecord[];
  progressList: VideoWatchProgressRecord[];
  totalImages: number;
  failedJobsCount: number;
  filters?: {
    classLevel?: 10 | 12;
    subjectId?: string;
    chapterId?: string;
    videoId?: string;
    playlistId?: string;
    startDate?: string;
    endDate?: string;
  };
}): VideoAnalyticsReport {
  const f = params.filters ?? {};
  const scopedVideos = params.videos.filter((v) => {
    if (f.classLevel && v.classLevel !== f.classLevel) return false;
    if (f.subjectId && v.subjectId !== f.subjectId) return false;
    if (f.chapterId && v.chapterId !== f.chapterId) return false;
    if (f.videoId && v.id !== f.videoId) return false;
    if (f.playlistId && !v.playlistIds.includes(f.playlistId)) return false;
    return true;
  });

  const scopedIds = new Set(scopedVideos.map((v) => v.id));
  const startMs = f.startDate ? new Date(f.startDate).getTime() : 0;
  const endMs = f.endDate ? new Date(`${f.endDate}T23:59:59.999Z`).getTime() : Number.MAX_SAFE_INTEGER;

  const scopedEvents = params.events.filter((ev) => {
    if (!scopedIds.has(ev.videoId)) return false;
    const t = new Date(ev.createdAt).getTime();
    return t >= startMs && t <= endMs;
  });

  const scopedProgress = params.progressList.filter((p) => scopedIds.has(p.videoId));

  const totalViews = scopedVideos.reduce((acc, v) => acc + v.viewCount, 0);
  const totalWatchSeconds = scopedVideos.reduce((acc, v) => acc + v.totalWatchSeconds, 0);
  const completionCount = scopedVideos.reduce((acc, v) => acc + v.completionCount, 0);
  const playbackErrors = scopedVideos.reduce((acc, v) => acc + v.playbackErrors, 0);
  const bufferingEvents = scopedVideos.reduce((acc, v) => acc + v.bufferingEvents, 0);
  const storageUsedBytes = scopedVideos.reduce((acc, v) => acc + (v.technical.fileSizeBytes || 0), 0);

  const uniqueViewersSet = new Set<string>();
  for (const p of scopedProgress) uniqueViewersSet.add(p.studentId);
  for (const e of scopedEvents) {
    if (e.eventType === 'view_start') uniqueViewersSet.add(e.studentId);
  }

  const avgWatchSeconds = totalViews > 0 ? Math.round(totalWatchSeconds / totalViews) : 0;
  const avgCompletionRate =
    totalViews > 0 ? Math.min(100, Math.round((completionCount / totalViews) * 100)) : 0;

  // Drop-off buckets from actual progress snapshots
  const buckets = [
    { label: '0–25%', min: 0, max: 25, count: 0 },
    { label: '25–50%', min: 25, max: 50, count: 0 },
    { label: '50–75%', min: 50, max: 75, count: 0 },
    { label: '75–100%', min: 75, max: 101, count: 0 },
  ];
  for (const p of scopedProgress) {
    const b = buckets.find((x) => p.watchPercentage >= x.min && p.watchPercentage < x.max);
    if (b) b.count += 1;
  }
  const dropTotal = buckets.reduce((sum, b) => sum + b.count, 0);
  const dropOffBuckets = buckets.map((b) => ({
    bucketLabel: b.label,
    count: b.count,
    percentage: dropTotal > 0 ? Math.round((b.count / dropTotal) * 100) : 0,
  }));

  // Quality selection distribution from real telemetry + watch progress
  const qCounts = new Map<string, number>();
  for (const e of scopedEvents) {
    if ((e.eventType === 'view_start' || e.eventType === 'quality_change') && e.quality) {
      qCounts.set(e.quality, (qCounts.get(e.quality) || 0) + 1);
    }
  }
  const qTotal = Array.from(qCounts.values()).reduce((s, n) => s + n, 0);
  const qualityDistribution = Array.from(qCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([quality, count]) => ({
      quality,
      count,
      percentage: qTotal > 0 ? Math.round((count / qTotal) * 100) : 0,
    }));

  const mostWatchedVideos = [...scopedVideos]
    .sort((a, b) => b.viewCount - a.viewCount)
    .slice(0, 10)
    .map((v) => ({
      id: v.id,
      title: v.title,
      views: v.viewCount,
      completionCount: v.completionCount,
      avgWatchSeconds: v.viewCount > 0 ? Math.round(v.totalWatchSeconds / v.viewCount) : 0,
    }));

  const leastWatchedVideos = [...scopedVideos]
    .filter((v) => v.status === 'published')
    .sort((a, b) => a.viewCount - b.viewCount)
    .slice(0, 10)
    .map((v) => ({
      id: v.id,
      title: v.title,
      views: v.viewCount,
      publishedAt: v.publishedAt,
    }));

  const popularPlaylists = [...params.playlists]
    .sort((a, b) => b.viewCount - a.viewCount)
    .slice(0, 10)
    .map((p) => ({
      id: p.id,
      title: p.title,
      videoCount: p.videoIds.length,
      views: p.viewCount,
    }));

  const classMap = new Map<string, { videoCount: number; views: number; watchSeconds: number }>();
  const subjectMap = new Map<string, { videoCount: number; views: number; watchSeconds: number }>();
  for (const v of scopedVideos) {
    const ck = `Class ${v.classLevel}`;
    const cEntry = classMap.get(ck) ?? { videoCount: 0, views: 0, watchSeconds: 0 };
    cEntry.videoCount += 1;
    cEntry.views += v.viewCount;
    cEntry.watchSeconds += v.totalWatchSeconds;
    classMap.set(ck, cEntry);

    const sk = v.subjectId || 'unassigned';
    const sEntry = subjectMap.get(sk) ?? { videoCount: 0, views: 0, watchSeconds: 0 };
    sEntry.videoCount += 1;
    sEntry.views += v.viewCount;
    sEntry.watchSeconds += v.totalWatchSeconds;
    subjectMap.set(sk, sEntry);
  }

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      totalVideos: scopedVideos.length,
      publishedVideos: scopedVideos.filter((v) => v.status === 'published').length,
      draftVideos: scopedVideos.filter((v) => v.status === 'draft' || v.status === 'ready_for_review').length,
      processingVideos: scopedVideos.filter((v) => v.status === 'processing' || v.processingState === 'processing' || v.processingState === 'queued').length,
      failedJobs: params.failedJobsCount,
      totalImages: params.totalImages,
      totalPlaylists: params.playlists.length,
      totalViews,
      uniqueViewers: uniqueViewersSet.size,
      totalWatchSeconds,
      avgWatchSeconds,
      avgCompletionRate,
      completionCount,
      playbackErrors,
      bufferingEvents,
      storageUsedBytes,
    },
    dropOffBuckets,
    qualityDistribution,
    mostWatchedVideos,
    leastWatchedVideos,
    popularPlaylists,
    classUsage: Array.from(classMap.entries()).map(([classLevel, stat]) => ({ classLevel, ...stat })),
    subjectUsage: Array.from(subjectMap.entries()).map(([subjectId, stat]) => ({ subjectId, ...stat })),
  };
}

export function buildVideoAnalyticsCsv(videos: VideoLessonRecord[]): string {
  const esc = (v: unknown) => {
    const str = String(v ?? '');
    return str.includes(',') || str.includes('"') || str.includes('\n')
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };
  const header = [
    'Video ID',
    'Title',
    'Class',
    'Subject ID',
    'Chapter ID',
    'Teacher',
    'Status',
    'Resolution',
    'Duration (s)',
    'Views',
    'Unique Viewers',
    'Total Watch (s)',
    'Completions',
    'Buffering Events',
    'Playback Errors',
    'Published At',
  ].join(',');

  const rows = videos.map((v) =>
    [
      esc(v.id),
      esc(v.title),
      esc(`Class ${v.classLevel}`),
      esc(v.subjectId),
      esc(v.chapterId),
      esc(v.teacherName),
      esc(v.status),
      esc(v.technical.resolutionLabel),
      v.technical.durationSeconds,
      v.viewCount,
      v.uniqueViewerCount,
      v.totalWatchSeconds,
      v.completionCount,
      v.bufferingEvents,
      v.playbackErrors,
      esc(v.publishedAt || ''),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}
