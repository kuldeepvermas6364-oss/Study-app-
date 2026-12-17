/**
 * Shared Domain Contracts for VidyaSetu Video & Media Management Ecosystem
 * Covers Admin Video Control Center, System Settings (16.1-16.14), Security/RBAC/Audit Logs,
 * Safe Deletion Impact, Upload Sessions, Student Video Player & Device Compatibility.
 */

import type { AdminRole, ClassLevel } from './academic.ts';
import type { VideoRolePermissionsMatrix } from '../domain/rbac.ts';

export type VideoProcessingState =
  | 'uploaded'
  | 'validating'
  | 'queued'
  | 'processing'
  | 'generating_thumbnail'
  | 'generating_playback_versions'
  | 'ready'
  | 'failed';

export type VideoPublishStatus =
  | 'draft'
  | 'processing'
  | 'ready_for_review'
  | 'scheduled'
  | 'published'
  | 'unpublished'
  | 'archived'
  | 'failed';

export type VideoAccessLevel =
  | 'public_app'
  | 'logged_in_students'
  | 'selected_classes'
  | 'selected_streams'
  | 'selected_subjects'
  | 'restricted'
  | 'draft_only';

export type VideoQualityLabel =
  | 'auto'
  | '144p'
  | '240p'
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '2160p';

export type PlaybackSpeedOption = 0.25 | 0.5 | 0.75 | 1 | 1.25 | 1.5 | 1.75 | 2;

export type VideoPlayerStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'seeking'
  | 'completed'
  | 'error'
  | 'recovering';

export interface VideoRendition {
  quality: Exclude<VideoQualityLabel, 'auto'>;
  label: string;
  width: number;
  height: number;
  bitrateKbps?: number;
  format: 'mp4' | 'hls' | 'dash' | 'webm';
  url: string;
  deliverable: boolean;
}

export interface VideoSubtitleTrack {
  id: string;
  languageCode: string;
  label: string;
  format: 'vtt' | 'srt';
  contentVtt: string;
  fileName: string;
  enabled: boolean;
  aiGenerated?: boolean;
  reviewed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VideoTechnicalMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  resolutionLabel: string;
  frameRate?: number;
  codec?: string;
  bitrateKbps?: number;
  fileSizeBytes: number;
  aspectRatio: string;
  hasAudio: boolean;
  audioCodec?: string;
  format: string;
}

export interface VideoLessonRecord {
  id: string;
  title: string;
  description: string;
  teacherName: string;
  language: string;
  tags: string[];
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId?: string;
  orderIndex: number;
  playlistIds: string[];
  storageProvider: 'cloudinary' | 'firestore_chunked';
  originalAssetId: string;
  fileName: string;
  mimeType: string;
  cloudinaryPublicId?: string;
  cloudinaryVersion?: string;
  originalPlaybackUrl: string;
  hlsUrl?: string;
  dashUrl?: string;
  renditions: VideoRendition[];
  thumbnailAssetId?: string;
  thumbnailUrl: string;
  subtitles: VideoSubtitleTrack[];
  technical: VideoTechnicalMetadata;
  processingState: VideoProcessingState;
  status: VideoPublishStatus;
  scheduledForUtc?: string;
  scheduledIstLabel?: string;
  accessLevel: VideoAccessLevel;
  allowedClassLevels?: ClassLevel[];
  allowedStreamIds?: string[];
  allowedSubjectIds?: string[];
  viewCount: number;
  uniqueViewerCount: number;
  totalWatchSeconds: number;
  completionCount: number;
  bufferingEvents: number;
  playbackErrors: number;
  uploadedByUid: string;
  uploadedAt: string;
  publishedAt?: string;
  updatedAt: string;
  lastError?: string;
}

export interface VideoPlaylistRecord {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  thumbnailAssetId?: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId?: string;
  videoIds: string[];
  visibility: VideoAccessLevel;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledForUtc?: string;
  scheduledIstLabel?: string;
  viewCount: number;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImageCropConfig {
  aspectRatio: '16:9' | '4:3' | '1:1' | 'free';
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  zoom: number;
}

export interface MediaImageRecord {
  id: string;
  name: string;
  fileName: string;
  fileType: string;
  width: number;
  height: number;
  byteSize: number;
  folder: string;
  altText: string;
  tags: string[];
  storageProvider: 'cloudinary' | 'firestore_chunked';
  assetId: string;
  cloudinaryPublicId?: string;
  storageUrl: string;
  croppedPreviewUrl?: string;
  cropConfig?: ImageCropConfig;
  usageVideoIds: string[];
  usagePlaylistIds: string[];
  uploadedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoProcessingStageLog {
  stage: VideoProcessingState;
  status: 'pending' | 'active' | 'completed' | 'failed';
  timestamp?: string;
  detail?: string;
}

export interface VideoProcessingJobRecord {
  id: string;
  videoId: string;
  videoTitle: string;
  state: VideoProcessingState;
  provider: 'cloudinary' | 'backend';
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  sourceUrl: string;
  outputRenditions: VideoQualityLabel[];
  thumbnailGenerated: boolean;
  errorMessage?: string;
  retryCount: number;
  webhookVerified?: boolean;
  webhookEventAt?: string;
  stages: VideoProcessingStageLog[];
}

export interface VideoQualityConfig {
  defaultQualityPolicy: VideoQualityLabel;
  adaptiveStreamingEnabled: boolean;
  allowManualQualitySelection: boolean;
  autoGenerateThumbnails: boolean;
  maxProcessingResolution: '720p' | '1080p' | '1440p' | '2160p';
  targetRenditions: Array<Exclude<VideoQualityLabel, 'auto'>>;
  supportedFormats: Array<'mp4' | 'webm' | 'mov' | 'hls' | 'dash'>;
  retryPolicyMaxAttempts: number;
  rememberStudentPreferences: boolean;
  updatedAt: string;
  updatedByUid: string;
}

/**
 * Comprehensive Admin Video System Settings (Part 16: Sections 16.1–16.14 + Security 15.5)
 */
export interface VideoSystemSettings {
  general: {
    videoSystemEnabled: boolean;
    defaultVisibility: VideoAccessLevel;
    defaultAutoplay: boolean;
    defaultQualityPolicy: VideoQualityLabel;
    defaultThumbnailMode: 'auto_frame' | 'custom_library';
    organizationGrouping: 'subject_chapter' | 'playlist_first' | 'class_stream';
    defaultSubtitleBehavior: 'off' | 'default_language' | 'always_on_when_available' | 'auto_preferred';
    deletionPolicy: 'archive_first' | 'delete_with_cleanup';
  };
  upload: {
    allowedFormats: Array<'mp4' | 'webm' | 'mov' | 'm4v' | 'mkv'>;
    maxUploadSizeMb: number; // capped against MAX_CONFIGURABLE_UPLOAD_MEGABYTES (100 MB) for fallback consistency
    allowMultiUpload: boolean;
    maxConcurrentUploadsPerAdmin: number;
    chunkedUploadEnabled: boolean;
    duplicateDetectionEnabled: boolean;
    allowedUploadRoles: AdminRole[];
  };
  storage: {
    primaryProvider: 'cloudinary' | 'firestore_chunked';
    cloudinaryFolderPrefix: string;
    storageAlertThresholdPercent: number;
    cleanupUnusedMediaOnDelete: boolean;
    videoFolderPattern: string;
    imageFolderPattern: string;
    preferCloudinaryCdn: boolean;
    fallbackFirestoreChunked: boolean;
  };
  processing: {
    autoStartOnUpload: boolean;
    autoGenerateThumbnails: boolean;
    retryMaxAttempts: number;
    alertOnFailureCountThreshold: number;
    targetRenditions: Array<Exclude<VideoQualityLabel, 'auto'>>;
  };
  quality: {
    defaultQualityPolicy: VideoQualityLabel;
    adaptiveStreamingEnabled: boolean;
    allowManualQualitySelection: boolean;
    maxProcessingResolution: '720p' | '1080p' | '1440p' | '2160p';
    mobileQualityCeiling: '360p' | '480p' | '720p' | '1080p';
    lowBandwidthPolicy: 'downgrade_auto' | 'cap_360p' | 'cap_480p';
    rememberStudentPreferences: boolean;
  };
  streaming: {
    hlsEnabled: boolean;
    dashEnabled: boolean;
    signedStreamTokenTtlSeconds: number;
    requireSignedUrlsForRestricted: boolean;
    httpRangeDeliveryEnabled: boolean;
    preloadMode: 'none' | 'metadata' | 'auto';
    retryNetworkAttempts: number;
  };
  player: {
    allowedPlaybackSpeeds: PlaybackSpeedOption[];
    enableFullscreen: boolean;
    enablePictureInPicture: boolean;
    enableKeyboardShortcuts: boolean;
    enableTouchGestures: boolean;
    autoHideControlsMs: number;
    defaultLayout: 'standard' | 'compact' | 'theater';
    autoplayNextInPlaylist: boolean;
  };
  thumbnails: {
    autoGenerateFromFrame: boolean;
    defaultAspectRatio: '16:9' | '4:3';
    targetWidthPx: number;
    targetHeightPx: number;
    cloudinaryAutoOptimize: boolean;
    allowThumbnailReplacement: boolean;
  };
  subtitles: {
    subtitlesEnabled: boolean;
    supportedFormats: Array<'vtt' | 'srt'>;
    availableLanguages: Array<{ code: string; label: string }>;
    defaultLanguageCode: string;
    enableCaptionsByDefault: boolean;
    allowEditorSubtitleUpload: boolean;
  };
  access: {
    allowPublicCatalogBrowsing: boolean;
    enforceStudentOnlyForProtected: boolean;
    enforceClassRestrictions: boolean;
    enforceStreamRestrictions: boolean;
    enforceSubjectRestrictions: boolean;
    defaultNewVideoVisibility: VideoAccessLevel;
  };
  publishing: {
    defaultPublishMode: 'instant' | 'scheduled_ist';
    requireReviewBeforePublish: boolean;
    allowScheduledPublishingIst: boolean;
    showUpcomingCountdownToStudents: boolean;
    unpublishBehavior: 'hide_from_students' | 'show_unavailable_notice';
  };
  analytics: {
    viewDedupeWindowMinutes: number;
    watchHeartbeatIntervalSeconds: number;
    completionThresholdPercent: number;
    trackQualityAndBuffering: boolean;
    eventRetentionDays: number;
    csvExportColumns: string[];
  };
  updatedAt: string;
  updatedByUid: string;
}

export type VideoAuditAction =
  | 'video_uploaded'
  | 'video_upload_signed'
  | 'video_upload_cancelled'
  | 'video_edited'
  | 'video_replaced'
  | 'video_published'
  | 'video_unpublished'
  | 'video_scheduled'
  | 'video_archived'
  | 'video_deleted'
  | 'playlist_modified'
  | 'playlist_deleted'
  | 'image_uploaded'
  | 'image_replaced'
  | 'image_deleted'
  | 'subtitle_modified'
  | 'access_rules_changed'
  | 'processing_retried'
  | 'processing_cancelled'
  | 'quality_settings_changed'
  | 'storage_settings_changed'
  | 'system_settings_changed'
  | 'webhook_received'
  | 'permission_denied';

export interface VideoAuditLogRecord {
  id: string;
  adminUid: string;
  adminEmail: string;
  role: AdminRole;
  action: VideoAuditAction;
  resourceType: 'video' | 'playlist' | 'image' | 'subtitle' | 'job' | 'settings' | 'upload_session' | 'system';
  resourceId: string;
  timestamp: string;
  result: 'success' | 'rejected' | 'failed';
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface VideoDeletionImpact {
  videoId: string;
  title: string;
  status: VideoPublishStatus;
  linkedPlaylistCount: number;
  linkedPlaylists: Array<{ id: string; title: string }>;
  linkedImageCount: number;
  linkedImageIds: string[];
  watchProgressCount: number;
  activeProcessingJobsCount: number;
  viewCount: number;
  configuredPolicy: 'archive_first' | 'delete_with_cleanup';
  requiresArchiveFirst: boolean;
  warnings: string[];
}

export interface VideoUploadSessionRecord {
  sessionId: string;
  idempotencyKey?: string;
  assetId: string;
  kind: 'video' | 'image';
  fileName: string;
  byteSize: number;
  adminUid: string;
  status: 'signed' | 'uploading' | 'registered' | 'cancelled' | 'expired';
  mode: 'cloudinary' | 'firestore_chunked';
  videoId?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface VideoIntegrationHealthItem {
  id: string;
  serviceName: string;
  category: 'storage' | 'processing' | 'captions' | 'scheduler' | 'analytics' | 'security';
  status: 'healthy' | 'degraded' | 'unconfigured' | 'error';
  message: string;
  lastCheckedAt: string;
  lastSuccessAt?: string;
  recentError?: string;
  usageSummary?: string;
}

export interface VideoSystemHealthSnapshot {
  checkedAt: string;
  services: VideoIntegrationHealthItem[];
  performance: {
    totalPlaybackErrors: number;
    totalBufferingEvents: number;
    processingFailuresCount: number;
    cancelledOrFailedUploadSessions: number;
    activeUploadSessions: number;
    avgJobDurationMs: number | null;
    deliveryHealthScore: number;
    recentErrors: Array<{ source: string; message: string; timestamp: string }>;
  };
}

export interface StudentVideoPlayerSettings {
  defaultQualityPolicy: VideoQualityLabel;
  adaptiveStreamingEnabled: boolean;
  allowManualQualitySelection: boolean;
  rememberStudentPreferences: boolean;
  mobileQualityCeiling: '360p' | '480p' | '720p' | '1080p';
  lowBandwidthPolicy: 'downgrade_auto' | 'cap_360p' | 'cap_480p';
  hlsEnabled: boolean;
  preloadMode?: 'none' | 'metadata' | 'auto';
  retryNetworkAttempts?: number;
  allowedPlaybackSpeeds: PlaybackSpeedOption[];
  enableFullscreen: boolean;
  enablePictureInPicture: boolean;
  enableKeyboardShortcuts: boolean;
  enableTouchGestures: boolean;
  autoHideControlsMs: number;
  defaultLayout: 'standard' | 'compact' | 'theater';
  autoplayNextInPlaylist: boolean;
  defaultAutoplay: boolean;
  defaultSubtitleBehavior: 'off' | 'default_language' | 'always_on_when_available' | 'auto_preferred';
  defaultSubtitleLanguage: string;
  enableCaptionsByDefault: boolean;
  completionThresholdPercent: number;
  watchHeartbeatIntervalSeconds: number;
}

export interface VideoWatchProgressRecord {
  id: string;
  studentId: string;
  videoId: string;
  playlistId?: string;
  lastPositionSeconds: number;
  totalDurationSeconds: number;
  watchPercentage: number;
  completed: boolean;
  lastQualityUsed: VideoQualityLabel;
  playbackSpeedUsed: PlaybackSpeedOption;
  lastWatchedAt: string;
}

export type VideoTelemetryEventType =
  | 'view_start'
  | 'watch_heartbeat'
  | 'completed'
  | 'buffering'
  | 'playback_error'
  | 'quality_change';

export interface VideoAnalyticsEventRecord {
  id: string;
  videoId: string;
  playlistId?: string;
  studentId: string;
  eventType: VideoTelemetryEventType;
  positionSeconds: number;
  durationSeconds: number;
  quality?: VideoQualityLabel;
  errorMessage?: string;
  watchDeltaSeconds?: number;
  createdAt: string;
}

export interface VideoIssueReportRecord {
  id: string;
  videoId: string;
  videoTitle: string;
  studentId: string;
  reason: 'playback_failed' | 'buffering' | 'audio_sync' | 'subtitle_issue' | 'wrong_chapter' | 'other';
  details: string;
  status: 'open' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
}

export interface CloudinaryInfrastructureSnapshot {
  configured: boolean;
  connected: boolean;
  cloudName: string | null;
  message: string;
  storageUsedBytes: number | null;
  storageLimitBytes: number | null;
  bandwidthUsedBytes: number | null;
  bandwidthLimitBytes: number | null;
  creditsUsed: number | null;
  creditsLimit: number | null;
  planName: string | null;
  adaptiveStreamingSupported: boolean;
  webhookConfigured?: boolean;
  checkedAt: string;
}

export interface VideoAnalyticsReport {
  generatedAt: string;
  totals: {
    totalVideos: number;
    publishedVideos: number;
    draftVideos: number;
    processingVideos: number;
    failedJobs: number;
    totalImages: number;
    totalPlaylists: number;
    totalViews: number;
    uniqueViewers: number;
    totalWatchSeconds: number;
    avgWatchSeconds: number;
    avgCompletionRate: number;
    completionCount: number;
    playbackErrors: number;
    bufferingEvents: number;
    storageUsedBytes: number;
  };
  dropOffBuckets: Array<{ bucketLabel: string; count: number; percentage: number }>;
  qualityDistribution: Array<{ quality: string; count: number; percentage: number }>;
  mostWatchedVideos: Array<{ id: string; title: string; views: number; completionCount: number; avgWatchSeconds: number }>;
  leastWatchedVideos: Array<{ id: string; title: string; views: number; publishedAt?: string }>;
  popularPlaylists: Array<{ id: string; title: string; videoCount: number; views: number }>;
  classUsage: Array<{ classLevel: string; videoCount: number; views: number; watchSeconds: number }>;
  subjectUsage: Array<{ subjectId: string; videoCount: number; views: number; watchSeconds: number }>;
}

export interface StudentVideoCatalogResponse {
  videos: VideoLessonRecord[];
  playlists: VideoPlaylistRecord[];
  progressByVideoId: Record<string, VideoWatchProgressRecord>;
  continueWatching: VideoLessonRecord[];
  recommendedLessons: VideoLessonRecord[];
  popularLessons: VideoLessonRecord[];
  recentlyAdded: VideoLessonRecord[];
  completedVideoIds: string[];
  savedVideoIds: string[];
  qualityConfig: Pick<
    VideoQualityConfig,
    'defaultQualityPolicy' | 'adaptiveStreamingEnabled' | 'allowManualQualitySelection' | 'rememberStudentPreferences'
  >;
  playerSettings: StudentVideoPlayerSettings;
}

export interface AdminOverviewPermissionsPayload extends VideoRolePermissionsMatrix {}
