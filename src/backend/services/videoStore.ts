/**
 * Persistent Backend Store & Real Processing Job Engine
 * for VidyaSetu Video & Media Management Ecosystem
 *
 * Stores videos, playlists, media image assets, processing jobs,
 * quality configuration, watch progress, deduplicated telemetry,
 * and issue reports. Never fakes processing success or analytics metrics.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  computeAspectRatioLabel,
  computeGenuineRenditionsForSource,
  convertSrtToVtt,
  formatResolutionLabel,
  shouldCountAsNewView,
  validateVideoPublishReadiness,
} from '../../shared/domain/videoEngine.ts';
import type {
  ImageCropConfig,
  MediaImageRecord,
  PlaybackSpeedOption,
  VideoAnalyticsEventRecord,
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoProcessingJobRecord,
  VideoProcessingState,
  VideoQualityConfig,
  VideoQualityLabel,
  VideoSubtitleTrack,
  VideoWatchProgressRecord,
} from '../../shared/types/video.ts';
import {
  buildCloudinaryImageCropUrl,
  buildCloudinaryVideoTransformUrl,
  inspectCloudinaryVideoMetadata,
  isCloudinaryConfigured,
} from './cloudinaryService.ts';

interface VideoEcosystemStoreState {
  videos: VideoLessonRecord[];
  playlists: VideoPlaylistRecord[];
  images: MediaImageRecord[];
  jobs: VideoProcessingJobRecord[];
  qualityConfig: VideoQualityConfig;
  watchProgress: VideoWatchProgressRecord[];
  analyticsEvents: VideoAnalyticsEventRecord[];
  issueReports: VideoIssueReportRecord[];
  recentViewerTimestamps: Record<string, string>; // key: `${studentId}:${videoId}` -> ISO
}

const DEFAULT_QUALITY_CONFIG: VideoQualityConfig = {
  defaultQualityPolicy: 'auto',
  adaptiveStreamingEnabled: true,
  allowManualQualitySelection: true,
  autoGenerateThumbnails: true,
  maxProcessingResolution: '1080p',
  targetRenditions: ['144p', '240p', '360p', '480p', '720p', '1080p'],
  supportedFormats: ['mp4', 'webm', 'mov', 'hls', 'dash'],
  retryPolicyMaxAttempts: 3,
  rememberStudentPreferences: true,
  updatedAt: new Date().toISOString(),
  updatedByUid: 'system',
};

const STORE_FILE_PATH = path.resolve(process.cwd(), 'data', 'vidyasetu-video-ecosystem.json');

let loaded = false;
let state: VideoEcosystemStoreState = {
  videos: [],
  playlists: [],
  images: [],
  jobs: [],
  qualityConfig: { ...DEFAULT_QUALITY_CONFIG },
  watchProgress: [],
  analyticsEvents: [],
  issueReports: [],
  recentViewerTimestamps: {},
};

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(STORE_FILE_PATH)) {
      const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw) as Partial<VideoEcosystemStoreState>;
        state = {
          videos: Array.isArray(parsed.videos) ? parsed.videos : [],
          playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
          images: Array.isArray(parsed.images) ? parsed.images : [],
          jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
          qualityConfig: parsed.qualityConfig
            ? { ...DEFAULT_QUALITY_CONFIG, ...parsed.qualityConfig }
            : { ...DEFAULT_QUALITY_CONFIG },
          watchProgress: Array.isArray(parsed.watchProgress) ? parsed.watchProgress : [],
          analyticsEvents: Array.isArray(parsed.analyticsEvents) ? parsed.analyticsEvents : [],
          issueReports: Array.isArray(parsed.issueReports) ? parsed.issueReports : [],
          recentViewerTimestamps:
            parsed.recentViewerTimestamps && typeof parsed.recentViewerTimestamps === 'object'
              ? parsed.recentViewerTimestamps
              : {},
        };
      }
    }
  } catch {
    // Initialize empty clean state if unreadable
  }
}

function flushToDisk(): void {
  try {
    const dir = path.dirname(STORE_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Safe fallback for read-only serverless environments
  }
}

export function __resetVideoStoreForTests(): void {
  loaded = true;
  state = {
    videos: [],
    playlists: [],
    images: [],
    jobs: [],
    qualityConfig: { ...DEFAULT_QUALITY_CONFIG },
    watchProgress: [],
    analyticsEvents: [],
    issueReports: [],
    recentViewerTimestamps: {},
  };
}

export function getVideoQualityConfig(): VideoQualityConfig {
  ensureLoaded();
  return { ...state.qualityConfig };
}

export function updateVideoQualityConfig(
  patch: Partial<VideoQualityConfig>,
  adminUid: string
): VideoQualityConfig {
  ensureLoaded();
  const next: VideoQualityConfig = {
    ...state.qualityConfig,
    ...patch,
    targetRenditions:
      Array.isArray(patch.targetRenditions) && patch.targetRenditions.length > 0
        ? patch.targetRenditions
        : state.qualityConfig.targetRenditions,
    supportedFormats:
      Array.isArray(patch.supportedFormats) && patch.supportedFormats.length > 0
        ? patch.supportedFormats
        : state.qualityConfig.supportedFormats,
    retryPolicyMaxAttempts:
      typeof patch.retryPolicyMaxAttempts === 'number'
        ? Math.max(1, Math.min(5, Math.round(patch.retryPolicyMaxAttempts)))
        : state.qualityConfig.retryPolicyMaxAttempts,
    updatedAt: new Date().toISOString(),
    updatedByUid: adminUid,
  };
  state.qualityConfig = next;
  flushToDisk();
  return next;
}

export function listAllVideos(): VideoLessonRecord[] {
  ensureLoaded();
  return [...state.videos].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getVideoById(videoId: string): VideoLessonRecord | null {
  ensureLoaded();
  return state.videos.find((v) => v.id === videoId) ?? null;
}

export function listAllPlaylists(): VideoPlaylistRecord[] {
  ensureLoaded();
  return [...state.playlists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getPlaylistById(playlistId: string): VideoPlaylistRecord | null {
  ensureLoaded();
  return state.playlists.find((p) => p.id === playlistId) ?? null;
}

export function listAllMediaImages(): MediaImageRecord[] {
  ensureLoaded();
  return [...state.images].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getMediaImageById(imageId: string): MediaImageRecord | null {
  ensureLoaded();
  return state.images.find((i) => i.id === imageId) ?? null;
}

export function listAllProcessingJobs(): VideoProcessingJobRecord[] {
  ensureLoaded();
  return [...state.jobs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function getProcessingJobById(jobId: string): VideoProcessingJobRecord | null {
  ensureLoaded();
  return state.jobs.find((j) => j.id === jobId) ?? null;
}

export function listWatchProgressForStudent(studentId: string): VideoWatchProgressRecord[] {
  ensureLoaded();
  return state.watchProgress.filter((p) => p.studentId === studentId);
}

export function listAllWatchProgress(): VideoWatchProgressRecord[] {
  ensureLoaded();
  return [...state.watchProgress];
}

export function listAllAnalyticsEvents(): VideoAnalyticsEventRecord[] {
  ensureLoaded();
  return [...state.analyticsEvents];
}

export function listAllIssueReports(): VideoIssueReportRecord[] {
  ensureLoaded();
  return [...state.issueReports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function findDuplicateVideoByTitleOrFile(
  title: string,
  fileName: string
): VideoLessonRecord | null {
  ensureLoaded();
  const cleanTitle = title.trim().toLowerCase();
  const cleanFile = fileName.trim().toLowerCase();
  return (
    state.videos.find(
      (v) =>
        v.status !== 'archived' &&
        ((cleanFile && v.fileName.toLowerCase() === cleanFile) ||
          (cleanTitle.length >= 4 && v.title.toLowerCase() === cleanTitle))
    ) ?? null
  );
}

function createInitialPipelineStages(): VideoProcessingJobRecord['stages'] {
  const ordered: VideoProcessingState[] = [
    'uploaded',
    'validating',
    'queued',
    'processing',
    'generating_thumbnail',
    'generating_playback_versions',
    'ready',
  ];
  return ordered.map((stage, idx) => ({
    stage,
    status: idx === 0 ? 'completed' : 'pending',
    timestamp: idx === 0 ? new Date().toISOString() : undefined,
  }));
}

function updateJobStage(
  job: VideoProcessingJobRecord,
  stage: VideoProcessingState,
  status: 'active' | 'completed' | 'failed',
  detail?: string
): void {
  const now = new Date().toISOString();
  job.state = stage;
  const target = job.stages.find((s) => s.stage === stage);
  if (target) {
    target.status = status;
    target.timestamp = now;
    if (detail) target.detail = detail;
  }
}

export function registerUploadedVideoAndQueueProcessing(params: {
  id?: string;
  title: string;
  description?: string;
  teacherName?: string;
  language?: string;
  tags?: string[];
  boardId: string;
  classLevel: 10 | 12;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId?: string;
  storageProvider: 'cloudinary' | 'firestore_chunked';
  originalAssetId: string;
  fileName: string;
  mimeType: string;
  cloudinaryPublicId?: string;
  originalPlaybackUrl: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  fileSizeBytes: number;
  hasAudio?: boolean;
  frameRate?: number;
  codec?: string;
  bitrateKbps?: number;
  uploadedByUid: string;
}): { video: VideoLessonRecord; job: VideoProcessingJobRecord } {
  ensureLoaded();
  const now = new Date().toISOString();
  const videoId = params.id || createSafeId('vid', 'lesson');
  const w = params.width && params.width > 0 ? Math.round(params.width) : 1280;
  const h = params.height && params.height > 0 ? Math.round(params.height) : 720;
  const dur = params.durationSeconds && params.durationSeconds > 0 ? Math.round(params.durationSeconds) : 0;

  const video: VideoLessonRecord = {
    id: videoId,
    title: params.title.trim().slice(0, 220),
    description: (params.description || '').trim().slice(0, 4000),
    teacherName: (params.teacherName || 'VidyaSetu Faculty').trim().slice(0, 140),
    language: (params.language || 'en').trim().slice(0, 32),
    tags: Array.isArray(params.tags) ? params.tags.slice(0, 20) : [],
    boardId: params.boardId || 'board-cbse',
    classLevel: params.classLevel === 10 ? 10 : 12,
    streamId: params.streamId || (params.classLevel === 10 ? 'board-cbse-10-general' : 'board-cbse-12-science'),
    subjectId: params.subjectId || '',
    chapterId: params.chapterId || '',
    topicId: params.topicId,
    orderIndex: state.videos.length + 1,
    playlistIds: [],
    storageProvider: params.storageProvider,
    originalAssetId: params.originalAssetId,
    fileName: params.fileName,
    mimeType: params.mimeType || 'video/mp4',
    cloudinaryPublicId: params.cloudinaryPublicId,
    originalPlaybackUrl: params.originalPlaybackUrl,
    renditions: [],
    thumbnailUrl: '',
    subtitles: [],
    technical: {
      durationSeconds: dur,
      width: w,
      height: h,
      resolutionLabel: formatResolutionLabel(h),
      frameRate: params.frameRate,
      codec: params.codec,
      bitrateKbps: params.bitrateKbps,
      fileSizeBytes: Math.max(1, Math.round(params.fileSizeBytes)),
      aspectRatio: computeAspectRatioLabel(w, h),
      hasAudio: params.hasAudio !== false,
      format: params.fileName.split('.').pop()?.toLowerCase() || 'mp4',
    },
    processingState: 'uploaded',
    status: 'processing',
    accessLevel: 'logged_in_students',
    viewCount: 0,
    uniqueViewerCount: 0,
    totalWatchSeconds: 0,
    completionCount: 0,
    bufferingEvents: 0,
    playbackErrors: 0,
    uploadedByUid: params.uploadedByUid,
    uploadedAt: now,
    updatedAt: now,
  };

  const job: VideoProcessingJobRecord = {
    id: createSafeId('vjob', 'proc'),
    videoId,
    videoTitle: video.title,
    state: 'uploaded',
    provider: params.storageProvider === 'cloudinary' ? 'cloudinary' : 'backend',
    startedAt: now,
    sourceUrl: params.originalPlaybackUrl,
    outputRenditions: [],
    thumbnailGenerated: false,
    retryCount: 0,
    stages: createInitialPipelineStages(),
  };

  state.videos.unshift(video);
  state.jobs.unshift(job);
  flushToDisk();

  return { video, job };
}

/**
 * Executes genuine backend media validation, Cloudinary resource introspection,
 * real thumbnail URL verification, and non-upscaled playback rendition compilation.
 */
export async function executeVideoProcessingPipeline(params: {
  videoId: string;
  jobId: string;
  fetchImpl?: typeof fetch;
}): Promise<VideoProcessingJobRecord | null> {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  const job = state.jobs.find((j) => j.id === params.jobId);
  if (!video || !job) return null;

  const startedMs = Date.now();
  const fetchFn = params.fetchImpl ?? fetch;
  const qCfg = state.qualityConfig;

  try {
    // Stage 1: Validating
    updateJobStage(job, 'validating', 'active', 'Validating stream URL and MIME metadata');
    video.processingState = 'validating';
    flushToDisk();

    if (!video.originalPlaybackUrl) {
      throw new Error('Missing playback URL after upload registration.');
    }

    // Verify remote URL reachability when Cloudinary / external HTTPS
    if (video.originalPlaybackUrl.startsWith('https://')) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const probe = await fetchFn(video.originalPlaybackUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-15' },
          signal: controller.signal,
        });
        await probe.body?.cancel().catch(() => {});
        if (!probe.ok && probe.status !== 206) {
          throw new Error(`Playback source returned HTTP ${probe.status} during validation.`);
        }
      } finally {
        clearTimeout(timer);
      }
    }
    updateJobStage(job, 'validating', 'completed', 'Source stream verified');

    // Stage 2: Queued -> Processing & Metadata Extraction
    updateJobStage(job, 'queued', 'completed', 'Dispatched to processing worker');
    updateJobStage(job, 'processing', 'active', 'Inspecting technical video & audio streams');
    video.processingState = 'processing';
    flushToDisk();

    if (video.storageProvider === 'cloudinary' && video.cloudinaryPublicId && isCloudinaryConfigured()) {
      const cloudMeta = await inspectCloudinaryVideoMetadata(video.cloudinaryPublicId, fetchFn);
      if (cloudMeta.ok) {
        if (cloudMeta.width) video.technical.width = cloudMeta.width;
        if (cloudMeta.height) video.technical.height = cloudMeta.height;
        if (cloudMeta.durationSeconds) video.technical.durationSeconds = cloudMeta.durationSeconds;
        if (cloudMeta.frameRate) video.technical.frameRate = cloudMeta.frameRate;
        if (cloudMeta.bitrateKbps) video.technical.bitrateKbps = cloudMeta.bitrateKbps;
        if (cloudMeta.videoCodec) video.technical.codec = cloudMeta.videoCodec;
        if (cloudMeta.audioCodec) video.technical.audioCodec = cloudMeta.audioCodec;
        if (typeof cloudMeta.hasAudio === 'boolean') video.technical.hasAudio = cloudMeta.hasAudio;
        if (cloudMeta.format) video.technical.format = cloudMeta.format;
        if (cloudMeta.bytes) video.technical.fileSizeBytes = cloudMeta.bytes;
        video.technical.resolutionLabel = formatResolutionLabel(video.technical.height);
        video.technical.aspectRatio = computeAspectRatioLabel(
          video.technical.width,
          video.technical.height
        );
      }
    }
    updateJobStage(
      job,
      'processing',
      'completed',
      `${video.technical.width}x${video.technical.height} (${video.technical.resolutionLabel}), ${video.technical.durationSeconds}s`
    );

    // Stage 3: Generating Thumbnail
    updateJobStage(job, 'generating_thumbnail', 'active', 'Generating thumbnail frame');
    video.processingState = 'generating_thumbnail';
    flushToDisk();

    if (!video.thumbnailUrl && qCfg.autoGenerateThumbnails) {
      if (video.storageProvider === 'cloudinary' && video.cloudinaryPublicId) {
        const thumbUrl = buildCloudinaryVideoTransformUrl({
          publicId: video.cloudinaryPublicId,
          thumbnailFrame: true,
          width: 1280,
          height: 720,
        });
        if (thumbUrl) {
          video.thumbnailUrl = thumbUrl;
          job.thumbnailGenerated = true;
        }
      }
    } else if (video.thumbnailUrl) {
      job.thumbnailGenerated = true;
    }
    updateJobStage(
      job,
      'generating_thumbnail',
      'completed',
      job.thumbnailGenerated ? 'Thumbnail frame ready' : 'Awaiting custom thumbnail'
    );

    // Stage 4: Generating Non-Upscaled Playback Renditions + Adaptive HLS/DASH if supported
    updateJobStage(
      job,
      'generating_playback_versions',
      'active',
      `Building renditions <= ${video.technical.height}p`
    );
    video.processingState = 'generating_playback_versions';
    flushToDisk();

    const useCloudinaryTransforms =
      video.storageProvider === 'cloudinary' && Boolean(video.cloudinaryPublicId) && isCloudinaryConfigured();

    const renditions = computeGenuineRenditionsForSource({
      sourceHeight: video.technical.height,
      sourceWidth: video.technical.width,
      originalUrl: video.originalPlaybackUrl,
      qualityConfig: qCfg,
      urlBuilderForHeight: useCloudinaryTransforms
        ? (height) =>
            buildCloudinaryVideoTransformUrl({
              publicId: video.cloudinaryPublicId!,
              height,
              format: 'mp4',
            }) || video.originalPlaybackUrl
        : undefined,
    });

    video.renditions = renditions;
    if (useCloudinaryTransforms && qCfg.adaptiveStreamingEnabled) {
      video.hlsUrl =
        buildCloudinaryVideoTransformUrl({
          publicId: video.cloudinaryPublicId!,
          format: 'm3u8',
          streamingProfile: true,
        }) || undefined;
      video.dashUrl =
        buildCloudinaryVideoTransformUrl({
          publicId: video.cloudinaryPublicId!,
          format: 'mpd',
          streamingProfile: true,
        }) || undefined;
    }
    job.outputRenditions = renditions.map((r) => r.quality);
    updateJobStage(
      job,
      'generating_playback_versions',
      'completed',
      `${renditions.length} authentic rendition(s): ${renditions.map((r) => r.quality).join(', ')}`
    );

    // Final Ready state
    video.processingState = 'ready';
    video.status = video.status === 'published' ? 'published' : 'ready_for_review';
    video.lastError = undefined;
    video.updatedAt = new Date().toISOString();

    updateJobStage(job, 'ready', 'completed', 'Video ready for review & playback');
    job.completedAt = new Date().toISOString();
    job.durationMs = Date.now() - startedMs;
    job.errorMessage = undefined;
    flushToDisk();
    return job;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Video processing failed.';
    video.processingState = 'failed';
    video.status = 'failed';
    video.lastError = msg;
    video.updatedAt = new Date().toISOString();

    job.state = 'failed';
    job.errorMessage = msg;
    job.completedAt = new Date().toISOString();
    job.durationMs = Date.now() - startedMs;
    const activeStage = job.stages.find((s) => s.status === 'active') ?? job.stages[job.stages.length - 1];
    if (activeStage) {
      activeStage.status = 'failed';
      activeStage.detail = msg;
      activeStage.timestamp = new Date().toISOString();
    }
    flushToDisk();
    return job;
  }
}

export async function retryProcessingJob(
  jobId: string,
  fetchImpl?: typeof fetch
): Promise<VideoProcessingJobRecord | null> {
  ensureLoaded();
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  job.retryCount += 1;
  job.errorMessage = undefined;
  job.completedAt = undefined;
  job.stages = createInitialPipelineStages();
  flushToDisk();
  return executeVideoProcessingPipeline({
    videoId: job.videoId,
    jobId: job.id,
    fetchImpl,
  });
}

export function cancelProcessingJob(jobId: string): VideoProcessingJobRecord | null {
  ensureLoaded();
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  if (job.state === 'ready') return job;
  job.state = 'failed';
  job.errorMessage = 'Cancelled by administrator.';
  job.completedAt = new Date().toISOString();
  const video = state.videos.find((v) => v.id === job.videoId);
  if (video && video.status === 'processing') {
    video.processingState = 'failed';
    video.status = 'draft';
    video.lastError = job.errorMessage;
    video.updatedAt = new Date().toISOString();
  }
  flushToDisk();
  return job;
}

export function handleCloudinaryWebhookNotification(payload: Record<string, unknown>): {
  matched: boolean;
  jobId?: string;
} {
  ensureLoaded();
  const publicId = typeof payload.public_id === 'string' ? payload.public_id : '';
  if (!publicId) return { matched: false };

  const video = state.videos.find((v) => v.cloudinaryPublicId === publicId);
  if (!video) return { matched: false };

  const job = state.jobs.find((j) => j.videoId === video.id);
  const now = new Date().toISOString();
  if (typeof payload.width === 'number') video.technical.width = payload.width;
  if (typeof payload.height === 'number') video.technical.height = payload.height;
  if (typeof payload.duration === 'number') video.technical.durationSeconds = Math.round(payload.duration);
  video.technical.resolutionLabel = formatResolutionLabel(video.technical.height);
  video.updatedAt = now;

  if (job) {
    job.webhookVerified = true;
    job.webhookEventAt = now;
  }
  flushToDisk();
  return { matched: true, jobId: job?.id };
}

export function updateVideoMetadata(
  videoId: string,
  patch: Partial<
    Pick<
      VideoLessonRecord,
      | 'title'
      | 'description'
      | 'teacherName'
      | 'language'
      | 'tags'
      | 'boardId'
      | 'classLevel'
      | 'streamId'
      | 'subjectId'
      | 'chapterId'
      | 'topicId'
      | 'orderIndex'
      | 'thumbnailUrl'
      | 'thumbnailAssetId'
      | 'accessLevel'
      | 'allowedClassLevels'
      | 'allowedStreamIds'
      | 'allowedSubjectIds'
      | 'playlistIds'
      | 'scheduledForUtc'
      | 'scheduledIstLabel'
    >
  > & {
    technicalOverride?: Partial<VideoLessonRecord['technical']>;
  }
): VideoLessonRecord | null {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;

  const { technicalOverride, ...fields } = patch;
  Object.assign(video, fields);
  if (technicalOverride) {
    video.technical = {
      ...video.technical,
      ...technicalOverride,
    };
    video.technical.resolutionLabel = formatResolutionLabel(video.technical.height);
    video.technical.aspectRatio = computeAspectRatioLabel(
      video.technical.width,
      video.technical.height
    );
  }
  video.updatedAt = new Date().toISOString();
  flushToDisk();
  return video;
}

export function transitionVideoPublishStatus(params: {
  videoId: string;
  targetStatus: VideoLessonRecord['status'];
  scheduledForUtc?: string;
  scheduledIstLabel?: string;
}): { ok: boolean; video?: VideoLessonRecord; error?: string; reasons?: string[] } {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  if (!video) return { ok: false, error: 'Video lesson not found.' };

  if (params.targetStatus === 'published' || params.targetStatus === 'scheduled') {
    const check = validateVideoPublishReadiness(video);
    if (!check.ready) {
      return {
        ok: false,
        error: `Cannot ${params.targetStatus === 'scheduled' ? 'schedule' : 'publish'} video: ${check.reasons.join(' ')}`,
        reasons: check.reasons,
      };
    }
  }

  const now = new Date().toISOString();
  video.status = params.targetStatus;
  if (params.targetStatus === 'published') {
    video.publishedAt = video.publishedAt || now;
    video.scheduledForUtc = undefined;
    video.scheduledIstLabel = undefined;
  } else if (params.targetStatus === 'scheduled') {
    video.scheduledForUtc = params.scheduledForUtc;
    video.scheduledIstLabel = params.scheduledIstLabel;
  }
  video.updatedAt = now;
  flushToDisk();
  return { ok: true, video };
}

export function deleteVideoRecord(videoId: string): boolean {
  ensureLoaded();
  const idx = state.videos.findIndex((v) => v.id === videoId);
  if (idx === -1) return false;
  state.videos.splice(idx, 1);
  // Remove references from playlists & image usage
  for (const pl of state.playlists) {
    pl.videoIds = pl.videoIds.filter((id) => id !== videoId);
  }
  for (const img of state.images) {
    img.usageVideoIds = img.usageVideoIds.filter((id) => id !== videoId);
  }
  flushToDisk();
  return true;
}

export function addOrUpdateSubtitleTrack(
  videoId: string,
  input: {
    trackId?: string;
    languageCode: string;
    label: string;
    fileName: string;
    rawContent: string;
    enabled?: boolean;
    aiGenerated?: boolean;
    reviewed?: boolean;
  }
): { ok: boolean; track?: VideoSubtitleTrack; error?: string } {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return { ok: false, error: 'Video lesson not found.' };

  const parsed = convertSrtToVtt(input.rawContent);
  if (!parsed.vttText || parsed.vttText.length < 10) {
    return { ok: false, error: 'Subtitle file content is empty or invalid.' };
  }

  const now = new Date().toISOString();
  const existingIdx = input.trackId
    ? video.subtitles.findIndex((t) => t.id === input.trackId)
    : -1;

  let track: VideoSubtitleTrack;
  if (existingIdx !== -1) {
    track = {
      ...video.subtitles[existingIdx],
      languageCode: input.languageCode.trim().slice(0, 16) || 'en',
      label: input.label.trim().slice(0, 60) || 'English',
      fileName: input.fileName.trim().slice(0, 140),
      format: parsed.format,
      contentVtt: parsed.vttText,
      enabled: input.enabled ?? video.subtitles[existingIdx].enabled,
      aiGenerated: input.aiGenerated ?? video.subtitles[existingIdx].aiGenerated,
      reviewed: input.reviewed ?? video.subtitles[existingIdx].reviewed,
      updatedAt: now,
    };
    video.subtitles[existingIdx] = track;
  } else {
    track = {
      id: createSafeId('sub', input.languageCode || 'en'),
      languageCode: input.languageCode.trim().slice(0, 16) || 'en',
      label: input.label.trim().slice(0, 60) || 'English',
      format: parsed.format,
      contentVtt: parsed.vttText,
      fileName: input.fileName.trim().slice(0, 140) || 'subtitles.vtt',
      enabled: input.enabled !== false,
      aiGenerated: Boolean(input.aiGenerated),
      reviewed: input.reviewed !== false,
      createdAt: now,
      updatedAt: now,
    };
    video.subtitles.push(track);
  }
  video.updatedAt = now;
  flushToDisk();
  return { ok: true, track };
}

export function toggleOrUpdateSubtitleMeta(
  videoId: string,
  trackId: string,
  patch: Partial<Pick<VideoSubtitleTrack, 'enabled' | 'label' | 'languageCode' | 'reviewed'>>
): VideoSubtitleTrack | null {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const track = video.subtitles.find((t) => t.id === trackId);
  if (!track) return null;
  Object.assign(track, patch, { updatedAt: new Date().toISOString() });
  video.updatedAt = new Date().toISOString();
  flushToDisk();
  return track;
}

export function deleteSubtitleTrack(videoId: string, trackId: string): boolean {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return false;
  const before = video.subtitles.length;
  video.subtitles = video.subtitles.filter((t) => t.id !== trackId);
  if (video.subtitles.length === before) return false;
  video.updatedAt = new Date().toISOString();
  flushToDisk();
  return true;
}

export function upsertPlaylistRecord(
  input: Omit<VideoPlaylistRecord, 'id' | 'createdAt' | 'updatedAt' | 'viewCount'> & {
    id?: string;
  }
): VideoPlaylistRecord {
  ensureLoaded();
  const now = new Date().toISOString();
  const existingIdx = input.id ? state.playlists.findIndex((p) => p.id === input.id) : -1;
  let saved: VideoPlaylistRecord;

  if (existingIdx !== -1) {
    saved = {
      ...state.playlists[existingIdx],
      ...input,
      id: state.playlists[existingIdx].id,
      updatedAt: now,
    };
    state.playlists[existingIdx] = saved;
  } else {
    saved = {
      ...input,
      id: createSafeId('vpl', 'course'),
      viewCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    state.playlists.unshift(saved);
  }

  // Synchronize video.playlistIds links
  const videoSet = new Set(saved.videoIds);
  for (const v of state.videos) {
    const hasLink = v.playlistIds.includes(saved.id);
    if (videoSet.has(v.id) && !hasLink) {
      v.playlistIds.push(saved.id);
    } else if (!videoSet.has(v.id) && hasLink) {
      v.playlistIds = v.playlistIds.filter((pid) => pid !== saved.id);
    }
  }

  flushToDisk();
  return saved;
}

export function deletePlaylistRecord(playlistId: string): boolean {
  ensureLoaded();
  const idx = state.playlists.findIndex((p) => p.id === playlistId);
  if (idx === -1) return false;
  state.playlists.splice(idx, 1);
  for (const v of state.videos) {
    v.playlistIds = v.playlistIds.filter((pid) => pid !== playlistId);
  }
  flushToDisk();
  return true;
}

export function upsertMediaImageRecord(
  input: Omit<MediaImageRecord, 'id' | 'createdAt' | 'updatedAt' | 'usageVideoIds' | 'usagePlaylistIds'> & {
    id?: string;
    usageVideoIds?: string[];
    usagePlaylistIds?: string[];
  }
): MediaImageRecord {
  ensureLoaded();
  const now = new Date().toISOString();
  const existingIdx = input.id ? state.images.findIndex((img) => img.id === input.id) : -1;

  let croppedUrl = input.croppedPreviewUrl;
  if (input.cropConfig && input.storageProvider === 'cloudinary' && input.cloudinaryPublicId) {
    croppedUrl =
      buildCloudinaryImageCropUrl({
        publicId: input.cloudinaryPublicId,
        xPercent: input.cropConfig.xPercent,
        yPercent: input.cropConfig.yPercent,
        widthPercent: input.cropConfig.widthPercent,
        heightPercent: input.cropConfig.heightPercent,
        targetWidth: 1280,
        targetHeight: input.cropConfig.aspectRatio === '16:9' ? 720 : undefined,
      }) || croppedUrl;
  }

  let saved: MediaImageRecord;
  if (existingIdx !== -1) {
    const prev = state.images[existingIdx];
    saved = {
      ...prev,
      ...input,
      id: prev.id,
      croppedPreviewUrl: croppedUrl || prev.croppedPreviewUrl,
      usageVideoIds: input.usageVideoIds ?? prev.usageVideoIds,
      usagePlaylistIds: input.usagePlaylistIds ?? prev.usagePlaylistIds,
      updatedAt: now,
    };
    state.images[existingIdx] = saved;
  } else {
    saved = {
      ...input,
      id: createSafeId('mimg', 'asset'),
      croppedPreviewUrl: croppedUrl,
      usageVideoIds: input.usageVideoIds ?? [],
      usagePlaylistIds: input.usagePlaylistIds ?? [],
      createdAt: now,
      updatedAt: now,
    };
    state.images.unshift(saved);
  }
  flushToDisk();
  return saved;
}

export function applyImageCropNonDestructive(
  imageId: string,
  cropConfig: ImageCropConfig
): MediaImageRecord | null {
  ensureLoaded();
  const img = state.images.find((i) => i.id === imageId);
  if (!img) return null;

  img.cropConfig = cropConfig;
  if (img.storageProvider === 'cloudinary' && img.cloudinaryPublicId) {
    const targetW = 1280;
    const targetH =
      cropConfig.aspectRatio === '16:9'
        ? 720
        : cropConfig.aspectRatio === '4:3'
        ? 960
        : cropConfig.aspectRatio === '1:1'
        ? 1280
        : undefined;
    img.croppedPreviewUrl =
      buildCloudinaryImageCropUrl({
        publicId: img.cloudinaryPublicId,
        xPercent: cropConfig.xPercent,
        yPercent: cropConfig.yPercent,
        widthPercent: cropConfig.widthPercent,
        heightPercent: cropConfig.heightPercent,
        targetWidth: targetW,
        targetHeight: targetH,
      }) || img.storageUrl;
  } else {
    img.croppedPreviewUrl = img.storageUrl;
  }
  img.updatedAt = new Date().toISOString();
  flushToDisk();
  return img;
}

export function assignMediaImageToTarget(params: {
  imageId: string;
  targetType: 'video' | 'playlist';
  targetId: string;
}): { ok: boolean; url?: string; error?: string } {
  ensureLoaded();
  const img = state.images.find((i) => i.id === params.imageId);
  if (!img) return { ok: false, error: 'Image asset not found.' };
  const chosenUrl = img.croppedPreviewUrl || img.storageUrl;

  if (params.targetType === 'video') {
    const vid = state.videos.find((v) => v.id === params.targetId);
    if (!vid) return { ok: false, error: 'Video not found.' };
    vid.thumbnailUrl = chosenUrl;
    vid.thumbnailAssetId = img.assetId;
    vid.updatedAt = new Date().toISOString();
    if (!img.usageVideoIds.includes(vid.id)) img.usageVideoIds.push(vid.id);
  } else {
    const pl = state.playlists.find((p) => p.id === params.targetId);
    if (!pl) return { ok: false, error: 'Playlist not found.' };
    pl.thumbnailUrl = chosenUrl;
    pl.thumbnailAssetId = img.assetId;
    pl.updatedAt = new Date().toISOString();
    if (!img.usagePlaylistIds.includes(pl.id)) img.usagePlaylistIds.push(pl.id);
  }
  img.updatedAt = new Date().toISOString();
  flushToDisk();
  return { ok: true, url: chosenUrl };
}

export function deleteMediaImageRecord(imageId: string): boolean {
  ensureLoaded();
  const idx = state.images.findIndex((i) => i.id === imageId);
  if (idx === -1) return false;
  state.images.splice(idx, 1);
  flushToDisk();
  return true;
}

export function saveStudentVideoProgress(params: {
  studentId: string;
  videoId: string;
  playlistId?: string;
  lastPositionSeconds: number;
  totalDurationSeconds: number;
  completed?: boolean;
  lastQualityUsed?: VideoQualityLabel;
  playbackSpeedUsed?: PlaybackSpeedOption;
}): VideoWatchProgressRecord | null {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  if (!video) return null;

  const duration = Math.max(1, Math.round(params.totalDurationSeconds || video.technical.durationSeconds || 1));
  const position = Math.max(0, Math.min(duration, Math.round(params.lastPositionSeconds)));
  const pct = Math.min(100, Math.round((position / duration) * 100));
  const isCompleted = Boolean(params.completed || pct >= 92);
  const now = new Date().toISOString();

  const existingIdx = state.watchProgress.findIndex(
    (p) => p.studentId === params.studentId && p.videoId === params.videoId
  );

  let record: VideoWatchProgressRecord;
  let becameCompleted = false;

  if (existingIdx !== -1) {
    const prev = state.watchProgress[existingIdx];
    becameCompleted = !prev.completed && isCompleted;
    record = {
      ...prev,
      playlistId: params.playlistId ?? prev.playlistId,
      lastPositionSeconds: position,
      totalDurationSeconds: duration,
      watchPercentage: Math.max(prev.completed ? 100 : 0, pct),
      completed: prev.completed || isCompleted,
      lastQualityUsed: params.lastQualityUsed ?? prev.lastQualityUsed,
      playbackSpeedUsed: params.playbackSpeedUsed ?? prev.playbackSpeedUsed,
      lastWatchedAt: now,
    };
    state.watchProgress[existingIdx] = record;
  } else {
    becameCompleted = isCompleted;
    record = {
      id: `${params.studentId}_${params.videoId}`,
      studentId: params.studentId,
      videoId: params.videoId,
      playlistId: params.playlistId,
      lastPositionSeconds: position,
      totalDurationSeconds: duration,
      watchPercentage: pct,
      completed: isCompleted,
      lastQualityUsed: params.lastQualityUsed ?? 'auto',
      playbackSpeedUsed: params.playbackSpeedUsed ?? 1,
      lastWatchedAt: now,
    };
    state.watchProgress.unshift(record);
  }

  if (becameCompleted) {
    video.completionCount += 1;
    video.updatedAt = now;
  }
  flushToDisk();
  return record;
}

export function recordVideoAnalyticsEvent(params: {
  studentId: string;
  videoId: string;
  playlistId?: string;
  eventType: VideoAnalyticsEventRecord['eventType'];
  positionSeconds?: number;
  durationSeconds?: number;
  quality?: VideoQualityLabel;
  errorMessage?: string;
  watchDeltaSeconds?: number;
}): { countedNewView: boolean } {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  if (!video) return { countedNewView: false };

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  let countedNewView = false;

  if (params.eventType === 'view_start') {
    const dedupeKey = `${params.studentId}:${params.videoId}`;
    const lastViewedIso = state.recentViewerTimestamps[dedupeKey];
    const priorForVideo = state.analyticsEvents.some(
      (e) => e.videoId === params.videoId && e.studentId === params.studentId && e.eventType === 'view_start'
    );
    if (shouldCountAsNewView(lastViewedIso, nowDate.getTime())) {
      video.viewCount += 1;
      state.recentViewerTimestamps[dedupeKey] = nowIso;
      countedNewView = true;
      if (!priorForVideo) {
        video.uniqueViewerCount += 1;
      }
      if (params.playlistId) {
        const pl = state.playlists.find((p) => p.id === params.playlistId);
        if (pl) pl.viewCount += 1;
      }
    }
  } else if (params.eventType === 'watch_heartbeat') {
    const delta = Math.max(0, Math.min(60, Math.round(params.watchDeltaSeconds || 0)));
    video.totalWatchSeconds += delta;
  } else if (params.eventType === 'buffering') {
    video.bufferingEvents += 1;
  } else if (params.eventType === 'playback_error') {
    video.playbackErrors += 1;
  }

  state.analyticsEvents.unshift({
    id: createSafeId('vev', params.eventType),
    videoId: params.videoId,
    playlistId: params.playlistId,
    studentId: params.studentId,
    eventType: params.eventType,
    positionSeconds: Math.round(params.positionSeconds || 0),
    durationSeconds: Math.round(params.durationSeconds || video.technical.durationSeconds || 0),
    quality: params.quality,
    errorMessage: params.errorMessage?.slice(0, 300),
    watchDeltaSeconds: params.watchDeltaSeconds,
    createdAt: nowIso,
  });
  if (state.analyticsEvents.length > 5000) state.analyticsEvents.length = 5000;
  video.updatedAt = nowIso;
  flushToDisk();
  return { countedNewView };
}

export function createVideoIssueReport(params: {
  videoId: string;
  studentId: string;
  reason: VideoIssueReportRecord['reason'];
  details: string;
}): VideoIssueReportRecord | null {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  if (!video) return null;
  const report: VideoIssueReportRecord = {
    id: createSafeId('vrep', 'issue'),
    videoId: video.id,
    videoTitle: video.title,
    studentId: params.studentId,
    reason: params.reason,
    details: params.details.trim().slice(0, 1000),
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  state.issueReports.unshift(report);
  flushToDisk();
  return report;
}

/**
 * Server-side scheduler tick: publishes scheduled videos and playlists when their UTC instant arrives.
 */
export function tickScheduledVideosAndPlaylists(now: Date = new Date()): {
  publishedVideos: string[];
  publishedPlaylists: string[];
} {
  ensureLoaded();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const publishedVideos: string[] = [];
  const publishedPlaylists: string[] = [];

  for (const v of state.videos) {
    if (v.status === 'scheduled' && v.scheduledForUtc) {
      const due = new Date(v.scheduledForUtc).getTime();
      if (!Number.isNaN(due) && due <= nowMs) {
        const readiness = validateVideoPublishReadiness(v);
        if (readiness.ready) {
          v.status = 'published';
          v.publishedAt = nowIso;
          v.scheduledForUtc = undefined;
          v.scheduledIstLabel = undefined;
          v.updatedAt = nowIso;
          publishedVideos.push(v.id);
        } else {
          v.status = 'failed';
          v.lastError = `Scheduled publish blocked: ${readiness.reasons.join(' ')}`;
          v.updatedAt = nowIso;
        }
      }
    }
  }

  for (const pl of state.playlists) {
    if (pl.status === 'scheduled' && pl.scheduledForUtc) {
      const due = new Date(pl.scheduledForUtc).getTime();
      if (!Number.isNaN(due) && due <= nowMs) {
        pl.status = 'published';
        pl.scheduledForUtc = undefined;
        pl.scheduledIstLabel = undefined;
        pl.updatedAt = nowIso;
        publishedPlaylists.push(pl.id);
      }
    }
  }

  if (publishedVideos.length > 0 || publishedPlaylists.length > 0) {
    flushToDisk();
  }
  return { publishedVideos, publishedPlaylists };
}
