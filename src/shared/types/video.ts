/**
 * Shared Domain Contracts for VidyaSetu Video & Media Management Ecosystem
 * Covers Admin Video Control Center, Quality/Rendition Management, Playlists,
 * Media Asset Library (with non-destructive crops), Processing Jobs, Subtitles,
 * Access Control, Student Video Player, Watch Progress, and Analytics.
 */

import type { ClassLevel } from './academic.ts';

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
}
