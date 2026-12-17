/**
 * Browser & Server Safe Video Security & Device Compatibility Domain Helpers
 * - Upload validation against VideoSystemSettings
 * - Deletion impact analysis (playlist & image references, archive-first gate)
 * - Audit metadata secret redaction
 * - Mobile/desktop device capability & network ceiling helpers
 */

import type { AdminRole } from '../types/academic.ts';
import type {
  MediaImageRecord,
  VideoDeletionImpact,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoProcessingJobRecord,
  VideoQualityLabel,
  VideoRendition,
  VideoSystemSettings,
  VideoWatchProgressRecord,
} from '../types/video.ts';
import { QUALITY_HEIGHT_MAP, selectAdaptiveQuality } from './videoEngine.ts';
import {
  getMaxAllowedBytesForKind,
  MAX_VIDEO_BYTES,
  validateUploadMetadata,
} from './uploadSecurity.ts';

export function sanitizeAuditMetadata(
  raw?: Record<string, unknown>
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const BLOCKED_KEYS = /secret|apikey|api_key|token|signature|password|authorization/i;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (BLOCKED_KEYS.test(k)) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 200);
    else if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
    else if (typeof v === 'boolean') clean[k] = v;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function validateUploadAgainstSystemSettings(params: {
  kind: 'video' | 'image';
  fileName: string;
  mimeType: string;
  byteSize: number;
  adminRole: AdminRole;
  cloudinaryEnabled: boolean;
  settings: VideoSystemSettings;
  activeUploadSessionsForAdmin?: number;
  isBatchItem?: boolean;
}): { valid: boolean; reason?: string; maxAllowedBytes: number; sanitizedFileName?: string } {
  const maxAllowedBytes =
    params.kind === 'video'
      ? Math.min(
          MAX_VIDEO_BYTES,
          Math.max(1, Math.round(params.settings.upload.maxUploadSizeMb || 100)) * 1024 * 1024
        )
      : getMaxAllowedBytesForKind(
          params.kind,
          params.cloudinaryEnabled,
          params.settings.upload.maxUploadSizeMb
        );

  if (
    params.settings.upload.allowedUploadRoles.length > 0 &&
    !params.settings.upload.allowedUploadRoles.includes(params.adminRole)
  ) {
    return {
      valid: false,
      reason: `Administrator role "${params.adminRole}" is not permitted to upload media in Video Settings.`,
      maxAllowedBytes,
    };
  }

  if (params.isBatchItem && !params.settings.upload.allowMultiUpload) {
    return {
      valid: false,
      reason: 'Multi-file video upload is currently disabled in Admin Video Settings.',
      maxAllowedBytes,
    };
  }

  if (
    typeof params.activeUploadSessionsForAdmin === 'number' &&
    params.activeUploadSessionsForAdmin >= params.settings.upload.maxConcurrentUploadsPerAdmin
  ) {
    return {
      valid: false,
      reason: `Concurrent upload limit (${params.settings.upload.maxConcurrentUploadsPerAdmin}) reached. Finish or cancel an active upload session first.`,
      maxAllowedBytes,
    };
  }

  const baseCheck = validateUploadMetadata({
    kind: params.kind,
    fileName: params.fileName,
    mimeType: params.mimeType,
    byteSize: params.byteSize,
    maxBytesOverride: maxAllowedBytes,
  });
  if (!baseCheck.valid) {
    return { valid: false, reason: baseCheck.reason, maxAllowedBytes };
  }

  if (params.kind === 'video') {
    const ext = params.fileName.trim().split('.').pop()?.toLowerCase() ?? '';
    if (
      params.settings.upload.allowedFormats.length > 0 &&
      !params.settings.upload.allowedFormats.includes(
        ext as VideoSystemSettings['upload']['allowedFormats'][number]
      )
    ) {
      return {
        valid: false,
        reason: `Format ".${ext}" is disabled in Video Upload Settings. Allowed: ${params.settings.upload.allowedFormats.join(', ')}.`,
        maxAllowedBytes,
      };
    }
  }

  return {
    valid: true,
    maxAllowedBytes,
    sanitizedFileName: baseCheck.sanitizedFileName,
  };
}

export function computeVideoDeletionImpact(params: {
  video: VideoLessonRecord;
  playlists: VideoPlaylistRecord[];
  images: MediaImageRecord[];
  progressList: VideoWatchProgressRecord[];
  jobs: VideoProcessingJobRecord[];
  deletionPolicy: 'archive_first' | 'delete_with_cleanup';
}): VideoDeletionImpact {
  const linkedPlaylists = params.playlists
    .filter((pl) => pl.videoIds.includes(params.video.id) || params.video.playlistIds.includes(pl.id))
    .map((pl) => ({ id: pl.id, title: pl.title }));

  const linkedImages = params.images.filter(
    (img) =>
      img.usageVideoIds.includes(params.video.id) ||
      (params.video.thumbnailAssetId && img.assetId === params.video.thumbnailAssetId)
  );

  const watchProgressCount = params.progressList.filter((p) => p.videoId === params.video.id).length;
  const activeJobs = params.jobs.filter(
    (j) => j.videoId === params.video.id && j.state !== 'ready' && j.state !== 'failed'
  );

  const requiresArchiveFirst =
    params.deletionPolicy === 'archive_first' && params.video.status !== 'archived';

  const warnings: string[] = [];
  if (linkedPlaylists.length > 0) {
    warnings.push(`Referenced in ${linkedPlaylists.length} playlist(s).`);
  }
  if (linkedImages.length > 0) {
    warnings.push(`Uses ${linkedImages.length} media library thumbnail reference(s).`);
  }
  if (watchProgressCount > 0) {
    warnings.push(`${watchProgressCount} student watch progress record(s) exist for this lesson.`);
  }
  if (activeJobs.length > 0) {
    warnings.push(`${activeJobs.length} active processing job(s) are running.`);
  }
  if (requiresArchiveFirst) {
    warnings.push(
      'Deletion policy is set to "Archive First": archive this video before permanent deletion, or confirm archival.'
    );
  }

  return {
    videoId: params.video.id,
    title: params.video.title,
    status: params.video.status,
    linkedPlaylistCount: linkedPlaylists.length,
    linkedPlaylists,
    linkedImageCount: linkedImages.length,
    linkedImageIds: linkedImages.map((i) => i.id),
    watchProgressCount,
    activeProcessingJobsCount: activeJobs.length,
    viewCount: params.video.viewCount,
    configuredPolicy: params.deletionPolicy,
    requiresArchiveFirst,
    warnings,
  };
}

export function selectDeviceAwareAdaptiveQuality(params: {
  renditions: VideoRendition[];
  preferredQuality: VideoQualityLabel;
  downlinkMbps?: number;
  effectiveType?: string;
  saveData?: boolean;
  isMobileViewport?: boolean;
  screenHeightPx?: number;
  bufferStallCount?: number;
  mobileQualityCeiling?: '360p' | '480p' | '720p' | '1080p';
  lowBandwidthPolicy?: 'downgrade_auto' | 'cap_360p' | 'cap_480p';
}): VideoRendition | null {
  if (params.preferredQuality !== 'auto') {
    return selectAdaptiveQuality({
      renditions: params.renditions,
      preferredQuality: params.preferredQuality,
      downlinkMbps: params.downlinkMbps,
      screenHeightPx: params.screenHeightPx,
      bufferStallCount: params.bufferStallCount,
    });
  }

  let effectiveDownlink = params.downlinkMbps;
  if (params.saveData || params.effectiveType === '2g' || params.effectiveType === 'slow-2g') {
    effectiveDownlink = Math.min(effectiveDownlink ?? 0.5, 0.45);
  } else if (params.effectiveType === '3g') {
    effectiveDownlink = Math.min(effectiveDownlink ?? 1.2, 1.2);
  }

  let maxScreenH = params.screenHeightPx ?? 1080;
  if (params.isMobileViewport && params.mobileQualityCeiling) {
    maxScreenH = Math.min(maxScreenH, QUALITY_HEIGHT_MAP[params.mobileQualityCeiling] ?? 720);
  }

  const isConstrained =
    Boolean(params.saveData) ||
    params.effectiveType === '2g' ||
    params.effectiveType === 'slow-2g' ||
    params.effectiveType === '3g' ||
    (typeof params.downlinkMbps === 'number' && params.downlinkMbps < 1.5);

  if (isConstrained) {
    if (params.lowBandwidthPolicy === 'cap_360p') maxScreenH = Math.min(maxScreenH, 360);
    if (params.lowBandwidthPolicy === 'cap_480p') maxScreenH = Math.min(maxScreenH, 480);
  }

  return selectAdaptiveQuality({
    renditions: params.renditions,
    preferredQuality: 'auto',
    downlinkMbps: effectiveDownlink,
    screenHeightPx: maxScreenH,
    bufferStallCount: params.bufferStallCount,
  });
}
