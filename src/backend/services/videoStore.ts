/**
 * Persistent Backend Store & Real Processing Job Engine
 * for VidyaSetu Video & Media Management Ecosystem
 *
 * Stores videos, playlists, media image assets, processing jobs,
 * full VideoSystemSettings, quality config, watch progress, deduplicated telemetry,
 * issue reports, upload sessions, and immutable admin audit logs.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import { ALLOWED_ADMIN_ROLES } from '../../shared/domain/rbac.ts';
import {
  computeAspectRatioLabel,
  computeGenuineRenditionsForSource,
  convertSrtToVtt,
  formatResolutionLabel,
  shouldCountAsNewView,
  validateVideoPublishReadiness,
} from '../../shared/domain/videoEngine.ts';
import {
  computeVideoDeletionImpact,
  sanitizeAuditMetadata,
} from '../../shared/domain/videoSecurity.ts';
import type { AdminRole } from '../../shared/types/academic.ts';
import type {
  CloudinaryInfrastructureSnapshot,
  ImageCropConfig,
  MediaImageRecord,
  PlaybackSpeedOption,
  StudentVideoPlayerSettings,
  VideoAnalyticsEventRecord,
  VideoAuditAction,
  VideoAuditLogRecord,
  VideoDeletionImpact,
  VideoIntegrationHealthItem,
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoProcessingJobRecord,
  VideoProcessingState,
  VideoQualityConfig,
  VideoQualityLabel,
  VideoSubtitleTrack,
  VideoSystemHealthSnapshot,
  VideoSystemSettings,
  VideoUploadSessionRecord,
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
  systemSettings: VideoSystemSettings;
  watchProgress: VideoWatchProgressRecord[];
  analyticsEvents: VideoAnalyticsEventRecord[];
  issueReports: VideoIssueReportRecord[];
  auditLogs: VideoAuditLogRecord[];
  uploadSessions: VideoUploadSessionRecord[];
  idempotencyVideoMap: Record<string, string>; // key -> videoId
  recentViewerTimestamps: Record<string, string>; // key: `${studentId}:${videoId}` -> ISO
  lastSchedulerTickAt?: string;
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

export function createDefaultVideoSystemSettings(): VideoSystemSettings {
  const now = new Date().toISOString();
  return {
    general: {
      videoSystemEnabled: true,
      defaultVisibility: 'logged_in_students',
      defaultAutoplay: false,
      defaultQualityPolicy: 'auto',
      defaultThumbnailMode: 'auto_frame',
      organizationGrouping: 'subject_chapter',
      defaultSubtitleBehavior: 'off',
      deletionPolicy: 'delete_with_cleanup',
    },
    upload: {
      allowedFormats: ['mp4', 'webm', 'mov', 'm4v', 'mkv'],
      maxUploadSizeMb: 100,
      allowMultiUpload: true,
      maxConcurrentUploadsPerAdmin: 5,
      chunkedUploadEnabled: true,
      duplicateDetectionEnabled: true,
      allowedUploadRoles: [
        'super_admin',
        'admin',
        'content_manager',
        'content_admin',
        'video_manager',
        'editor',
      ],
    },
    storage: {
      primaryProvider: 'cloudinary',
      cloudinaryFolderPrefix: 'vidyasetu',
      storageAlertThresholdPercent: 85,
      cleanupUnusedMediaOnDelete: true,
      videoFolderPattern: 'vidyasetu/video/{year}',
      imageFolderPattern: 'vidyasetu/image/{year}',
      preferCloudinaryCdn: true,
      fallbackFirestoreChunked: true,
    },
    processing: {
      autoStartOnUpload: true,
      autoGenerateThumbnails: true,
      retryMaxAttempts: 3,
      alertOnFailureCountThreshold: 3,
      targetRenditions: ['144p', '240p', '360p', '480p', '720p', '1080p'],
    },
    quality: {
      defaultQualityPolicy: 'auto',
      adaptiveStreamingEnabled: true,
      allowManualQualitySelection: true,
      maxProcessingResolution: '1080p',
      mobileQualityCeiling: '720p',
      lowBandwidthPolicy: 'downgrade_auto',
      rememberStudentPreferences: true,
    },
    streaming: {
      hlsEnabled: true,
      dashEnabled: true,
      signedStreamTokenTtlSeconds: 900,
      requireSignedUrlsForRestricted: true,
      httpRangeDeliveryEnabled: true,
      preloadMode: 'metadata',
      retryNetworkAttempts: 3,
    },
    player: {
      allowedPlaybackSpeeds: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
      enableFullscreen: true,
      enablePictureInPicture: true,
      enableKeyboardShortcuts: true,
      enableTouchGestures: true,
      autoHideControlsMs: 3000,
      defaultLayout: 'standard',
      autoplayNextInPlaylist: false,
    },
    thumbnails: {
      autoGenerateFromFrame: true,
      defaultAspectRatio: '16:9',
      targetWidthPx: 1280,
      targetHeightPx: 720,
      cloudinaryAutoOptimize: true,
      allowThumbnailReplacement: true,
    },
    subtitles: {
      subtitlesEnabled: true,
      supportedFormats: ['vtt', 'srt'],
      availableLanguages: [
        { code: 'en', label: 'English' },
        { code: 'hi', label: 'Hindi' },
      ],
      defaultLanguageCode: 'en',
      enableCaptionsByDefault: false,
      allowEditorSubtitleUpload: true,
    },
    access: {
      allowPublicCatalogBrowsing: true,
      enforceStudentOnlyForProtected: true,
      enforceClassRestrictions: true,
      enforceStreamRestrictions: true,
      enforceSubjectRestrictions: true,
      defaultNewVideoVisibility: 'logged_in_students',
    },
    publishing: {
      defaultPublishMode: 'instant',
      requireReviewBeforePublish: false,
      allowScheduledPublishingIst: true,
      showUpcomingCountdownToStudents: true,
      unpublishBehavior: 'hide_from_students',
    },
    analytics: {
      viewDedupeWindowMinutes: 30,
      watchHeartbeatIntervalSeconds: 10,
      completionThresholdPercent: 92,
      trackQualityAndBuffering: true,
      eventRetentionDays: 180,
      csvExportColumns: [
        'Video ID',
        'Title',
        'Class',
        'Subject ID',
        'Views',
        'Unique Viewers',
        'Total Watch (s)',
        'Completions',
      ],
    },
    updatedAt: now,
    updatedByUid: 'system',
  };
}

const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const STORE_FILE_PATH = IS_SERVERLESS_RUNTIME
  ? path.join(os.tmpdir(), 'vidyasetu-video-ecosystem.json')
  : path.resolve(process.cwd(), 'data', 'vidyasetu-video-ecosystem.json');

let loaded = false;
let state: VideoEcosystemStoreState = {
  videos: [],
  playlists: [],
  images: [],
  jobs: [],
  qualityConfig: { ...DEFAULT_QUALITY_CONFIG },
  systemSettings: createDefaultVideoSystemSettings(),
  watchProgress: [],
  analyticsEvents: [],
  issueReports: [],
  auditLogs: [],
  uploadSessions: [],
  idempotencyVideoMap: {},
  recentViewerTimestamps: {},
};

function mergeSystemSettings(
  base: VideoSystemSettings,
  incoming?: Partial<VideoSystemSettings>
): VideoSystemSettings {
  if (!incoming) return base;
  return {
    general: { ...base.general, ...(incoming.general ?? {}) },
    upload: {
      ...base.upload,
      ...(incoming.upload ?? {}),
      allowedFormats:
        Array.isArray(incoming.upload?.allowedFormats) && incoming.upload.allowedFormats.length > 0
          ? incoming.upload.allowedFormats
          : base.upload.allowedFormats,
      maxUploadSizeMb:
        typeof incoming.upload?.maxUploadSizeMb === 'number'
          ? Math.max(1, Math.min(100, Math.round(incoming.upload.maxUploadSizeMb)))
          : base.upload.maxUploadSizeMb,
      maxConcurrentUploadsPerAdmin:
        typeof incoming.upload?.maxConcurrentUploadsPerAdmin === 'number'
          ? Math.max(1, Math.min(20, Math.round(incoming.upload.maxConcurrentUploadsPerAdmin)))
          : base.upload.maxConcurrentUploadsPerAdmin,
      allowedUploadRoles:
        Array.isArray(incoming.upload?.allowedUploadRoles) && incoming.upload.allowedUploadRoles.length > 0
          ? incoming.upload.allowedUploadRoles.filter((r): r is AdminRole => ALLOWED_ADMIN_ROLES.includes(r))
          : base.upload.allowedUploadRoles,
    },
    storage: { ...base.storage, ...(incoming.storage ?? {}) },
    processing: {
      ...base.processing,
      ...(incoming.processing ?? {}),
      targetRenditions:
        Array.isArray(incoming.processing?.targetRenditions) &&
        incoming.processing.targetRenditions.length > 0
          ? incoming.processing.targetRenditions
          : base.processing.targetRenditions,
      retryMaxAttempts:
        typeof incoming.processing?.retryMaxAttempts === 'number'
          ? Math.max(1, Math.min(5, Math.round(incoming.processing.retryMaxAttempts)))
          : base.processing.retryMaxAttempts,
      alertOnFailureCountThreshold:
        typeof incoming.processing?.alertOnFailureCountThreshold === 'number'
          ? Math.max(1, Math.min(50, Math.round(incoming.processing.alertOnFailureCountThreshold)))
          : base.processing.alertOnFailureCountThreshold,
    },
    quality: { ...base.quality, ...(incoming.quality ?? {}) },
    streaming: {
      ...base.streaming,
      ...(incoming.streaming ?? {}),
      signedStreamTokenTtlSeconds:
        typeof incoming.streaming?.signedStreamTokenTtlSeconds === 'number'
          ? Math.max(60, Math.min(86_400, Math.round(incoming.streaming.signedStreamTokenTtlSeconds)))
          : base.streaming.signedStreamTokenTtlSeconds,
      retryNetworkAttempts:
        typeof incoming.streaming?.retryNetworkAttempts === 'number'
          ? Math.max(0, Math.min(6, Math.round(incoming.streaming.retryNetworkAttempts)))
          : base.streaming.retryNetworkAttempts,
    },
    player: {
      ...base.player,
      ...(incoming.player ?? {}),
      allowedPlaybackSpeeds:
        Array.isArray(incoming.player?.allowedPlaybackSpeeds) &&
        incoming.player.allowedPlaybackSpeeds.length > 0
          ? incoming.player.allowedPlaybackSpeeds
          : base.player.allowedPlaybackSpeeds,
      autoHideControlsMs:
        typeof incoming.player?.autoHideControlsMs === 'number'
          ? Math.max(1000, Math.min(15000, Math.round(incoming.player.autoHideControlsMs)))
          : base.player.autoHideControlsMs,
    },
    thumbnails: { ...base.thumbnails, ...(incoming.thumbnails ?? {}) },
    subtitles: {
      ...base.subtitles,
      ...(incoming.subtitles ?? {}),
      supportedFormats:
        Array.isArray(incoming.subtitles?.supportedFormats) &&
        incoming.subtitles.supportedFormats.length > 0
          ? incoming.subtitles.supportedFormats
          : base.subtitles.supportedFormats,
      availableLanguages:
        Array.isArray(incoming.subtitles?.availableLanguages) &&
        incoming.subtitles.availableLanguages.length > 0
          ? incoming.subtitles.availableLanguages
          : base.subtitles.availableLanguages,
    },
    access: { ...base.access, ...(incoming.access ?? {}) },
    publishing: { ...base.publishing, ...(incoming.publishing ?? {}) },
    analytics: {
      ...base.analytics,
      ...(incoming.analytics ?? {}),
      viewDedupeWindowMinutes:
        typeof incoming.analytics?.viewDedupeWindowMinutes === 'number'
          ? Math.max(1, Math.min(1440, Math.round(incoming.analytics.viewDedupeWindowMinutes)))
          : base.analytics.viewDedupeWindowMinutes,
      watchHeartbeatIntervalSeconds:
        typeof incoming.analytics?.watchHeartbeatIntervalSeconds === 'number'
          ? Math.max(5, Math.min(120, Math.round(incoming.analytics.watchHeartbeatIntervalSeconds)))
          : base.analytics.watchHeartbeatIntervalSeconds,
      completionThresholdPercent:
        typeof incoming.analytics?.completionThresholdPercent === 'number'
          ? Math.max(50, Math.min(100, Math.round(incoming.analytics.completionThresholdPercent)))
          : base.analytics.completionThresholdPercent,
      eventRetentionDays:
        typeof incoming.analytics?.eventRetentionDays === 'number'
          ? Math.max(7, Math.min(730, Math.round(incoming.analytics.eventRetentionDays)))
          : base.analytics.eventRetentionDays,
    },
    updatedAt: incoming.updatedAt || base.updatedAt,
    updatedByUid: incoming.updatedByUid || base.updatedByUid,
  };
}

function syncQualityConfigFromSystemSettings(): void {
  const s = state.systemSettings;
  state.qualityConfig = {
    ...state.qualityConfig,
    defaultQualityPolicy: s.quality.defaultQualityPolicy,
    adaptiveStreamingEnabled: s.quality.adaptiveStreamingEnabled,
    allowManualQualitySelection: s.quality.allowManualQualitySelection,
    autoGenerateThumbnails: s.processing.autoGenerateThumbnails,
    maxProcessingResolution: s.quality.maxProcessingResolution,
    targetRenditions: s.processing.targetRenditions,
    retryPolicyMaxAttempts: s.processing.retryMaxAttempts,
    rememberStudentPreferences: s.quality.rememberStudentPreferences,
    updatedAt: s.updatedAt,
    updatedByUid: s.updatedByUid,
  };
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(STORE_FILE_PATH)) {
      const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw) as Partial<VideoEcosystemStoreState>;
        const defaults = createDefaultVideoSystemSettings();
        state = {
          videos: Array.isArray(parsed.videos) ? parsed.videos : [],
          playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
          images: Array.isArray(parsed.images) ? parsed.images : [],
          jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
          qualityConfig: parsed.qualityConfig
            ? { ...DEFAULT_QUALITY_CONFIG, ...parsed.qualityConfig }
            : { ...DEFAULT_QUALITY_CONFIG },
          systemSettings: mergeSystemSettings(defaults, parsed.systemSettings),
          watchProgress: Array.isArray(parsed.watchProgress) ? parsed.watchProgress : [],
          analyticsEvents: Array.isArray(parsed.analyticsEvents) ? parsed.analyticsEvents : [],
          issueReports: Array.isArray(parsed.issueReports) ? parsed.issueReports : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          uploadSessions: Array.isArray(parsed.uploadSessions) ? parsed.uploadSessions : [],
          idempotencyVideoMap:
            parsed.idempotencyVideoMap && typeof parsed.idempotencyVideoMap === 'object'
              ? parsed.idempotencyVideoMap
              : {},
          recentViewerTimestamps:
            parsed.recentViewerTimestamps && typeof parsed.recentViewerTimestamps === 'object'
              ? parsed.recentViewerTimestamps
              : {},
          lastSchedulerTickAt:
            typeof parsed.lastSchedulerTickAt === 'string' ? parsed.lastSchedulerTickAt : undefined,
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
    // Safe fallback for read-only environments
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
    systemSettings: createDefaultVideoSystemSettings(),
    watchProgress: [],
    analyticsEvents: [],
    issueReports: [],
    auditLogs: [],
    uploadSessions: [],
    idempotencyVideoMap: {},
    recentViewerTimestamps: {},
    lastSchedulerTickAt: undefined,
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
  // Sync into systemSettings cleanly
  state.systemSettings = mergeSystemSettings(state.systemSettings, {
    quality: {
      ...state.systemSettings.quality,
      defaultQualityPolicy: next.defaultQualityPolicy,
      adaptiveStreamingEnabled: next.adaptiveStreamingEnabled,
      allowManualQualitySelection: next.allowManualQualitySelection,
      maxProcessingResolution: next.maxProcessingResolution,
      rememberStudentPreferences: next.rememberStudentPreferences,
    },
    processing: {
      ...state.systemSettings.processing,
      autoGenerateThumbnails: next.autoGenerateThumbnails,
      targetRenditions: next.targetRenditions,
      retryMaxAttempts: next.retryPolicyMaxAttempts,
    },
    general: {
      ...state.systemSettings.general,
      defaultQualityPolicy: next.defaultQualityPolicy,
    },
    updatedAt: next.updatedAt,
    updatedByUid: adminUid,
  });
  flushToDisk();
  return next;
}

export function getVideoSystemSettings(): VideoSystemSettings {
  ensureLoaded();
  return structuredClone(state.systemSettings);
}

export function updateVideoSystemSettings(
  patch: Partial<VideoSystemSettings>,
  adminUid: string
): VideoSystemSettings {
  ensureLoaded();
  const next = mergeSystemSettings(state.systemSettings, {
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedByUid: adminUid,
  });
  state.systemSettings = next;
  syncQualityConfigFromSystemSettings();
  flushToDisk();
  return structuredClone(next);
}

export function buildStudentPlayerSettingsPayload(): StudentVideoPlayerSettings {
  ensureLoaded();
  const s = state.systemSettings;
  return {
    defaultQualityPolicy: s.quality.defaultQualityPolicy,
    adaptiveStreamingEnabled: s.quality.adaptiveStreamingEnabled,
    allowManualQualitySelection: s.quality.allowManualQualitySelection,
    rememberStudentPreferences: s.quality.rememberStudentPreferences,
    mobileQualityCeiling: s.quality.mobileQualityCeiling,
    lowBandwidthPolicy: s.quality.lowBandwidthPolicy,
    hlsEnabled: s.streaming.hlsEnabled,
    preloadMode: s.streaming.preloadMode,
    retryNetworkAttempts: s.streaming.retryNetworkAttempts,
    allowedPlaybackSpeeds: [...s.player.allowedPlaybackSpeeds],
    enableFullscreen: s.player.enableFullscreen,
    enablePictureInPicture: s.player.enablePictureInPicture,
    enableKeyboardShortcuts: s.player.enableKeyboardShortcuts,
    enableTouchGestures: s.player.enableTouchGestures,
    autoHideControlsMs: s.player.autoHideControlsMs,
    defaultLayout: s.player.defaultLayout,
    autoplayNextInPlaylist: s.player.autoplayNextInPlaylist,
    defaultAutoplay: s.general.defaultAutoplay,
    defaultSubtitleBehavior: s.general.defaultSubtitleBehavior,
    defaultSubtitleLanguage: s.subtitles.defaultLanguageCode,
    enableCaptionsByDefault:
      s.subtitles.subtitlesEnabled &&
      (s.subtitles.enableCaptionsByDefault ||
        s.general.defaultSubtitleBehavior !== 'off'),
    completionThresholdPercent: s.analytics.completionThresholdPercent,
    watchHeartbeatIntervalSeconds: s.analytics.watchHeartbeatIntervalSeconds,
  };
}

// ---------------------------------------------------------------------------
// Audit Logging (Part 15.6)
// ---------------------------------------------------------------------------

export function appendVideoAuditLog(params: {
  adminUid: string;
  adminEmail: string;
  role: AdminRole;
  action: VideoAuditAction;
  resourceType: VideoAuditLogRecord['resourceType'];
  resourceId: string;
  result: VideoAuditLogRecord['result'];
  summary: string;
  metadata?: Record<string, unknown>;
}): VideoAuditLogRecord {
  ensureLoaded();
  const record: VideoAuditLogRecord = {
    id: createSafeId('vaud', params.action),
    adminUid: params.adminUid || 'system',
    adminEmail: (params.adminEmail || 'system@vidyasetu.internal').slice(0, 160),
    role: params.role,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: (params.resourceId || 'global').slice(0, 128),
    timestamp: new Date().toISOString(),
    result: params.result,
    summary: params.summary.slice(0, 400),
    metadata: sanitizeAuditMetadata(params.metadata),
  };
  state.auditLogs.unshift(record);
  if (state.auditLogs.length > 2500) {
    state.auditLogs.length = 2500;
  }
  flushToDisk();
  return record;
}

export function listVideoAuditLogs(filters?: {
  action?: VideoAuditAction;
  resourceType?: VideoAuditLogRecord['resourceType'];
  result?: VideoAuditLogRecord['result'];
  search?: string;
  limit?: number;
}): VideoAuditLogRecord[] {
  ensureLoaded();
  let list = state.auditLogs;
  if (filters?.action) list = list.filter((l) => l.action === filters.action);
  if (filters?.resourceType) list = list.filter((l) => l.resourceType === filters.resourceType);
  if (filters?.result) list = list.filter((l) => l.result === filters.result);
  if (filters?.search) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.adminEmail.toLowerCase().includes(q) ||
        l.resourceId.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q)
    );
  }
  const lim = Math.max(1, Math.min(500, filters?.limit ?? 150));
  return list.slice(0, lim);
}

// ---------------------------------------------------------------------------
// Upload Sessions & Idempotency (Part 15.3 & 15.7)
// ---------------------------------------------------------------------------

export function countActiveUploadSessionsForAdmin(adminUid: string): number {
  ensureLoaded();
  const nowMs = Date.now();
  return state.uploadSessions.filter(
    (s) =>
      s.adminUid === adminUid &&
      (s.status === 'signed' || s.status === 'uploading') &&
      new Date(s.expiresAt).getTime() > nowMs
  ).length;
}

export function createUploadSession(params: {
  assetId: string;
  kind: 'video' | 'image';
  fileName: string;
  byteSize: number;
  adminUid: string;
  mode: 'cloudinary' | 'firestore_chunked';
  idempotencyKey?: string;
}): VideoUploadSessionRecord {
  ensureLoaded();
  if (params.idempotencyKey) {
    const existing = state.uploadSessions.find(
      (s) =>
        s.idempotencyKey === params.idempotencyKey &&
        s.adminUid === params.adminUid &&
        s.status !== 'cancelled' &&
        s.status !== 'expired'
    );
    if (existing) return existing;
  }

  const now = new Date();
  const session: VideoUploadSessionRecord = {
    sessionId: createSafeId('upsess', params.kind),
    idempotencyKey: params.idempotencyKey?.slice(0, 128),
    assetId: params.assetId,
    kind: params.kind,
    fileName: params.fileName.slice(0, 200),
    byteSize: Math.max(1, Math.round(params.byteSize)),
    adminUid: params.adminUid,
    status: 'signed',
    mode: params.mode,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
  };
  state.uploadSessions.unshift(session);
  if (state.uploadSessions.length > 500) state.uploadSessions.length = 500;
  flushToDisk();
  return session;
}

export function cancelUploadSession(
  sessionId: string,
  adminUid: string
): VideoUploadSessionRecord | null {
  ensureLoaded();
  const session = state.uploadSessions.find((s) => s.sessionId === sessionId);
  if (!session) return null;
  if (session.status === 'registered') return session;
  session.status = 'cancelled';
  session.updatedAt = new Date().toISOString();
  void adminUid;
  flushToDisk();
  return session;
}

export function markUploadSessionRegistered(
  sessionId: string | undefined,
  videoId: string
): void {
  if (!sessionId) return;
  ensureLoaded();
  const session = state.uploadSessions.find((s) => s.sessionId === sessionId);
  if (session) {
    session.status = 'registered';
    session.videoId = videoId;
    session.updatedAt = new Date().toISOString();
    flushToDisk();
  }
}

export function findVideoByIdempotencyKey(idempotencyKey: string): VideoLessonRecord | null {
  ensureLoaded();
  const videoId = state.idempotencyVideoMap[idempotencyKey];
  if (!videoId) return null;
  return state.videos.find((v) => v.id === videoId) ?? null;
}

export function listUploadSessions(limit = 50): VideoUploadSessionRecord[] {
  ensureLoaded();
  return state.uploadSessions.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Core Queries
// ---------------------------------------------------------------------------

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
  idempotencyKey?: string;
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
}): { video: VideoLessonRecord; job: VideoProcessingJobRecord; deduplicated?: boolean } {
  ensureLoaded();

  if (params.idempotencyKey) {
    const existingVid = findVideoByIdempotencyKey(params.idempotencyKey);
    if (existingVid) {
      const existingJob =
        state.jobs.find((j) => j.videoId === existingVid.id) ??
        ({
          id: createSafeId('vjob', 'proc'),
          videoId: existingVid.id,
          videoTitle: existingVid.title,
          state: existingVid.processingState,
          provider: existingVid.storageProvider === 'cloudinary' ? 'cloudinary' : 'backend',
          startedAt: existingVid.uploadedAt,
          sourceUrl: existingVid.originalPlaybackUrl,
          outputRenditions: existingVid.renditions.map((r) => r.quality),
          thumbnailGenerated: Boolean(existingVid.thumbnailUrl),
          retryCount: 0,
          stages: createInitialPipelineStages(),
        } satisfies VideoProcessingJobRecord);
      return { video: existingVid, job: existingJob, deduplicated: true };
    }
  }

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
    accessLevel: state.systemSettings.access.defaultNewVideoVisibility || 'logged_in_students',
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
  if (params.idempotencyKey) {
    state.idempotencyVideoMap[params.idempotencyKey.slice(0, 128)] = video.id;
  }
  flushToDisk();

  return { video, job };
}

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
  const sysCfg = state.systemSettings;

  try {
    updateJobStage(job, 'validating', 'active', 'Validating stream URL and MIME metadata');
    video.processingState = 'validating';
    flushToDisk();

    if (!video.originalPlaybackUrl) {
      throw new Error('Missing playback URL after upload registration.');
    }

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

    updateJobStage(job, 'generating_thumbnail', 'active', 'Generating thumbnail frame');
    video.processingState = 'generating_thumbnail';
    flushToDisk();

    if (!video.thumbnailUrl && (qCfg.autoGenerateThumbnails || sysCfg.thumbnails.autoGenerateFromFrame)) {
      if (video.storageProvider === 'cloudinary' && video.cloudinaryPublicId) {
        const thumbUrl = buildCloudinaryVideoTransformUrl({
          publicId: video.cloudinaryPublicId,
          thumbnailFrame: true,
          width: sysCfg.thumbnails.targetWidthPx || 1280,
          height: sysCfg.thumbnails.targetHeightPx || 720,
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
      video.hlsUrl = sysCfg.streaming.hlsEnabled
        ? buildCloudinaryVideoTransformUrl({
            publicId: video.cloudinaryPublicId!,
            format: 'm3u8',
            streamingProfile: true,
          }) || undefined
        : undefined;
      video.dashUrl = sysCfg.streaming.dashEnabled
        ? buildCloudinaryVideoTransformUrl({
            publicId: video.cloudinaryPublicId!,
            format: 'mpd',
            streamingProfile: true,
          }) || undefined
        : undefined;
    } else {
      video.hlsUrl = undefined;
      video.dashUrl = undefined;
    }
    job.outputRenditions = renditions.map((r) => r.quality);
    updateJobStage(
      job,
      'generating_playback_versions',
      'completed',
      `${renditions.length} authentic rendition(s): ${renditions.map((r) => r.quality).join(', ')}`
    );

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
  const maxRetries = state.systemSettings.processing.retryMaxAttempts || 3;
  if (job.retryCount >= maxRetries) {
    job.errorMessage = `Max retry attempts (${maxRetries}) reached in Processing Settings.`;
    flushToDisk();
    return job;
  }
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
  reviewApproved?: boolean;
}): { ok: boolean; video?: VideoLessonRecord; error?: string; reasons?: string[] } {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === params.videoId);
  if (!video) return { ok: false, error: 'Video lesson not found.' };

  if (params.targetStatus === 'published' || params.targetStatus === 'scheduled') {
    if (
      state.systemSettings.publishing.requireReviewBeforePublish &&
      video.status === 'draft' &&
      !params.reviewApproved
    ) {
      return {
        ok: false,
        error:
          'Publish Workflow Policy requires moving draft videos to "ready_for_review" before publishing.',
        reasons: ['Draft video must pass review stage first.'],
      };
    }

    if (
      params.targetStatus === 'scheduled' &&
      !state.systemSettings.publishing.allowScheduledPublishingIst
    ) {
      return {
        ok: false,
        error: 'Scheduled IST publishing is disabled in Admin Video Settings.',
        reasons: ['Scheduled publishing disabled in system settings.'],
      };
    }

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

export function getVideoDeletionImpactSummary(videoId: string): VideoDeletionImpact | null {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  return computeVideoDeletionImpact({
    video,
    playlists: state.playlists,
    images: state.images,
    progressList: state.watchProgress,
    jobs: state.jobs,
    deletionPolicy: state.systemSettings.general.deletionPolicy,
  });
}

export function deleteVideoRecord(
  videoId: string,
  options?: { forceArchiveOverride?: boolean }
): boolean {
  ensureLoaded();
  const idx = state.videos.findIndex((v) => v.id === videoId);
  if (idx === -1) return false;
  state.videos.splice(idx, 1);

  for (const pl of state.playlists) {
    pl.videoIds = pl.videoIds.filter((id) => id !== videoId);
  }
  for (const img of state.images) {
    img.usageVideoIds = img.usageVideoIds.filter((id) => id !== videoId);
  }
  state.watchProgress = state.watchProgress.filter((p) => p.videoId !== videoId);
  state.jobs = state.jobs.filter((j) => j.videoId !== videoId);
  for (const [k, vid] of Object.entries(state.idempotencyVideoMap)) {
    if (vid === videoId) delete state.idempotencyVideoMap[k];
  }
  void options;
  flushToDisk();
  return true;
}

export function safeDeleteVideoWithPolicy(
  videoId: string,
  options?: { archiveOnly?: boolean }
): {
  ok: boolean;
  archivedOnly?: boolean;
  impact?: VideoDeletionImpact;
  error?: string;
} {
  ensureLoaded();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return { ok: false, error: 'Video lesson not found.' };

  const impact = getVideoDeletionImpactSummary(videoId)!;
  if (options?.archiveOnly || impact.requiresArchiveFirst) {
    if (options?.archiveOnly) {
      video.status = 'archived';
      video.updatedAt = new Date().toISOString();
      flushToDisk();
      return { ok: true, archivedOnly: true, impact };
    }
    return {
      ok: false,
      impact,
      error:
        'Safe Deletion Policy is set to "Archive First". Archive this video first before permanent removal.',
    };
  }

  deleteVideoRecord(videoId);
  return { ok: true, impact };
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

  const ext = input.fileName.trim().split('.').pop()?.toLowerCase();
  if (
    ext &&
    (ext === 'vtt' || ext === 'srt') &&
    !state.systemSettings.subtitles.supportedFormats.includes(ext)
  ) {
    return {
      ok: false,
      error: `Subtitle format ".${ext}" is disabled in Subtitle Settings.`,
    };
  }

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
        targetWidth: state.systemSettings.thumbnails.targetWidthPx || 1280,
        targetHeight:
          input.cropConfig.aspectRatio === '16:9'
            ? state.systemSettings.thumbnails.targetHeightPx || 720
            : undefined,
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
    const targetW = state.systemSettings.thumbnails.targetWidthPx || 1280;
    const targetH =
      cropConfig.aspectRatio === '16:9'
        ? state.systemSettings.thumbnails.targetHeightPx || 720
        : cropConfig.aspectRatio === '4:3'
        ? Math.round((targetW * 3) / 4)
        : cropConfig.aspectRatio === '1:1'
        ? targetW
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
    if (vid.thumbnailUrl && !state.systemSettings.thumbnails.allowThumbnailReplacement) {
      return { ok: false, error: 'Thumbnail replacement is locked in Thumbnail Settings.' };
    }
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
  const img = state.images[idx];
  // Clear linked thumbnail references cleanly if deleted
  for (const vid of state.videos) {
    if (vid.thumbnailAssetId === img.assetId) {
      vid.thumbnailAssetId = undefined;
      vid.thumbnailUrl = '';
    }
  }
  for (const pl of state.playlists) {
    if (pl.thumbnailAssetId === img.assetId) {
      pl.thumbnailAssetId = undefined;
      pl.thumbnailUrl = '';
    }
  }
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
  const threshold = state.systemSettings.analytics.completionThresholdPercent || 92;
  const isCompleted = Boolean(params.completed || pct >= threshold);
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

  const sysAna = state.systemSettings.analytics;
  if (
    !sysAna.trackQualityAndBuffering &&
    (params.eventType === 'quality_change' || params.eventType === 'buffering')
  ) {
    return { countedNewView: false };
  }

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  let countedNewView = false;

  if (params.eventType === 'view_start') {
    const dedupeKey = `${params.studentId}:${params.videoId}`;
    const lastViewedIso = state.recentViewerTimestamps[dedupeKey];
    const priorForVideo = state.analyticsEvents.some(
      (e) => e.videoId === params.videoId && e.studentId === params.studentId && e.eventType === 'view_start'
    );
    if (shouldCountAsNewView(lastViewedIso, nowDate.getTime(), sysAna.viewDedupeWindowMinutes)) {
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
    const delta = Math.max(0, Math.min(120, Math.round(params.watchDeltaSeconds || 0)));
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

export function tickScheduledVideosAndPlaylists(now: Date = new Date()): {
  publishedVideos: string[];
  publishedPlaylists: string[];
} {
  ensureLoaded();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  state.lastSchedulerTickAt = nowIso;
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

  flushToDisk();
  return { publishedVideos, publishedPlaylists };
}

/**
 * Computes real Integration Health & System Performance snapshot (Parts 16.13 & 16.14).
 * Never reports fake connectivity when Cloudinary credentials are missing or disconnected.
 */
export function computeVideoSystemHealth(
  cloudInfo: CloudinaryInfrastructureSnapshot
): VideoSystemHealthSnapshot {
  ensureLoaded();
  const nowIso = new Date().toISOString();
  const jobs = state.jobs;
  const videos = state.videos;
  const sessions = state.uploadSessions;

  const failedJobs = jobs.filter((j) => j.state === 'failed');
  const completedJobs = jobs.filter((j) => j.state === 'ready' && typeof j.durationMs === 'number');
  const avgJobDurationMs =
    completedJobs.length > 0
      ? Math.round(
          completedJobs.reduce((acc, j) => acc + (j.durationMs || 0), 0) / completedJobs.length
        )
      : null;

  const totalPlaybackErrors = videos.reduce((acc, v) => acc + v.playbackErrors, 0);
  const totalBufferingEvents = videos.reduce((acc, v) => acc + v.bufferingEvents, 0);
  const failedSessions = sessions.filter((s) => s.status === 'cancelled' || s.status === 'expired');
  const activeSessions = sessions.filter(
    (s) =>
      (s.status === 'signed' || s.status === 'uploading') &&
      new Date(s.expiresAt).getTime() > Date.now()
  );

  const recentErrors: Array<{ source: string; message: string; timestamp: string }> = [];
  for (const j of failedJobs.slice(0, 5)) {
    recentErrors.push({
      source: `Processing Job (${j.videoTitle})`,
      message: j.errorMessage || 'Processing failed',
      timestamp: j.completedAt || j.startedAt,
    });
  }
  for (const ev of state.analyticsEvents.filter((e) => e.eventType === 'playback_error').slice(0, 5)) {
    recentErrors.push({
      source: `Playback Error (${ev.videoId})`,
      message: ev.errorMessage || 'Stream playback error reported',
      timestamp: ev.createdAt,
    });
  }

  const services: VideoIntegrationHealthItem[] = [
    {
      id: 'cloudinary_cdn',
      serviceName: 'Cloudinary Media Storage & CDN',
      category: 'storage',
      status: cloudInfo.connected
        ? 'healthy'
        : cloudInfo.configured
        ? 'error'
        : 'unconfigured',
      message: cloudInfo.message,
      lastCheckedAt: cloudInfo.checkedAt,
      lastSuccessAt: cloudInfo.connected ? cloudInfo.checkedAt : undefined,
      recentError: cloudInfo.configured && !cloudInfo.connected ? cloudInfo.message : undefined,
      usageSummary:
        cloudInfo.storageUsedBytes !== null
          ? `${Math.round((cloudInfo.storageUsedBytes / (1024 * 1024)) * 10) / 10} MB used`
          : 'Backup Firestore storage active',
    },
    {
      id: 'video_processing_pipeline',
      serviceName: 'Video Processing & Rendition Pipeline',
      category: 'processing',
      status:
        failedJobs.length >= state.systemSettings.processing.alertOnFailureCountThreshold
          ? 'degraded'
          : 'healthy',
      message: `${completedJobs.length} succeeded, ${failedJobs.length} failed out of ${jobs.length} total job(s).`,
      lastCheckedAt: nowIso,
      lastSuccessAt: completedJobs[0]?.completedAt,
      recentError: failedJobs[0]?.errorMessage,
      usageSummary: avgJobDurationMs !== null ? `Avg ${avgJobDurationMs} ms/job` : 'Idle',
    },
    {
      id: 'subtitle_normalizer',
      serviceName: 'Subtitle & WebVTT Normalizer',
      category: 'captions',
      status: 'healthy',
      message: `Supports ${state.systemSettings.subtitles.supportedFormats.join(', ').toUpperCase()} across ${videos.reduce((s, v) => s + v.subtitles.length, 0)} track(s).`,
      lastCheckedAt: nowIso,
      lastSuccessAt: nowIso,
    },
    {
      id: 'video_scheduler',
      serviceName: 'IST Publication Scheduler',
      category: 'scheduler',
      status: 'healthy',
      message: state.systemSettings.publishing.allowScheduledPublishingIst
        ? `${videos.filter((v) => v.status === 'scheduled').length} video(s) scheduled in IST.`
        : 'Scheduled IST publishing disabled by admin policy.',
      lastCheckedAt: state.lastSchedulerTickAt || nowIso,
      lastSuccessAt: state.lastSchedulerTickAt,
    },
    {
      id: 'signed_playback_gate',
      serviceName: 'HMAC Signed Playback URL Gate',
      category: 'security',
      status: 'healthy',
      message: `HMAC-SHA256 active (TTL ${state.systemSettings.streaming.signedStreamTokenTtlSeconds}s).`,
      lastCheckedAt: nowIso,
      lastSuccessAt: nowIso,
    },
    {
      id: 'telemetry_store',
      serviceName: 'Video Analytics & Telemetry Engine',
      category: 'analytics',
      status: totalPlaybackErrors > 10 ? 'degraded' : 'healthy',
      message: `${state.analyticsEvents.length} events recorded · ${state.systemSettings.analytics.viewDedupeWindowMinutes}m view deduplication.`,
      lastCheckedAt: nowIso,
      lastSuccessAt: state.analyticsEvents[0]?.createdAt || nowIso,
    },
  ];

  const totalViews = videos.reduce((acc, v) => acc + v.viewCount, 0);
  const errorPenalty = Math.min(40, totalPlaybackErrors * 4 + failedJobs.length * 5);
  const bufferPenalty = totalViews > 0 ? Math.min(20, Math.round((totalBufferingEvents / Math.max(1, totalViews)) * 10)) : 0;
  const deliveryHealthScore = Math.max(25, 100 - errorPenalty - bufferPenalty);

  return {
    checkedAt: nowIso,
    services,
    performance: {
      totalPlaybackErrors,
      totalBufferingEvents,
      processingFailuresCount: failedJobs.length,
      cancelledOrFailedUploadSessions: failedSessions.length,
      activeUploadSessions: activeSessions.length,
      avgJobDurationMs,
      deliveryHealthScore,
      recentErrors,
    },
  };
}
