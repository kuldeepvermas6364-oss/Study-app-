/**
 * VidyaSetu Video & Media Management API Routes
 *
 * Exports:
 * - `adminVideosRouter` mounted at `/api/admin/videos`
 * - `videosRouter` mounted at `/api/videos`
 */

import { Router, type NextFunction, type Request, type Response } from 'express';
import { createSafeId, isValidEntityId } from '../../shared/domain/adminValidation.ts';
import {
  canConfigureVideoQuality,
  canDeleteVideos,
  canEditVideos,
  canManageMediaImages,
  canManagePlaylists,
  canManageProcessingJobs,
  canManageStorageConfig,
  canManageSubtitles,
  canManageVideoSettings,
  canPublishVideos,
  canReplaceVideos,
  canUploadVideos,
  canViewVideoAuditLogs,
  getVideoPermissionsForRole,
} from '../../shared/domain/rbac.ts';
import {
  buildVideoAnalyticsCsv,
  canStudentAccessVideo,
  computeVideoAnalyticsReport,
  recommendLessonsForStudent,
} from '../../shared/domain/videoEngine.ts';
import { validateUploadAgainstSystemSettings } from '../../shared/domain/videoSecurity.ts';
import type { AdminRole, StudentAccountRecord, UploadedAssetRecord } from '../../shared/types/academic.ts';
import type {
  CloudinaryInfrastructureSnapshot,
  PlaybackSpeedOption,
  StudentVideoCatalogResponse,
  VideoAccessLevel,
  VideoAnalyticsEventRecord,
  VideoAuditAction,
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoQualityLabel,
  VideoSystemSettings,
} from '../../shared/types/video.ts';
import {
  extractBearerToken,
  requireAdminAuth,
  resolveAdminRole,
  verifyFirebaseIdToken,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { parseIstDateTimeToUtcIso } from '../services/aiAdminKnowledgeBase.ts';
import {
  createSignedCloudinaryUploadPayload,
  deleteFromCloudinary,
  inspectCloudinaryInfrastructure,
  isCloudinaryConfigured,
  verifyCloudinaryWebhookSignature,
} from '../services/cloudinaryService.ts';
import { firestoreGetDocument, firestoreListCollection, firestoreQueryPublished } from '../services/firestoreRest.ts';
import { getStudentProfileDocCached } from '../services/publishedContentCache.ts';
import {
  addOrUpdateSubtitleTrack,
  appendVideoAuditLog,
  applyImageCropNonDestructive,
  assignMediaImageToTarget,
  buildStudentPlayerSettingsPayload,
  cancelProcessingJob,
  cancelUploadSession,
  computeVideoSystemHealth,
  countActiveUploadSessionsForAdmin,
  createUploadSession,
  createVideoIssueReport,
  deleteMediaImageRecord,
  deletePlaylistRecord,
  deleteSubtitleTrack,
  deleteVideoRecord,
  executeVideoProcessingPipeline,
  findDuplicateVideoByTitleOrFile,
  findVideoByIdempotencyKey,
  getPlaylistById,
  getProcessingJobById,
  getVideoById,
  getVideoDeletionImpactSummary,
  getVideoQualityConfig,
  getVideoSystemSettings,
  handleCloudinaryWebhookNotification,
  listAllAnalyticsEvents,
  listAllIssueReports,
  listAllMediaImages,
  listAllPlaylists,
  listAllProcessingJobs,
  listAllVideos,
  listAllWatchProgress,
  listVideoAuditLogs,
  listWatchProgressForStudent,
  markUploadSessionRegistered,
  recordVideoAnalyticsEvent,
  registerUploadedVideoAndQueueProcessing,
  retryProcessingJob,
  safeDeleteVideoWithPolicy,
  saveStudentVideoProgress,
  tickScheduledVideosAndPlaylists,
  toggleOrUpdateSubtitleMeta,
  transitionVideoPublishStatus,
  updateVideoMetadata,
  updateVideoQualityConfig,
  updateVideoSystemSettings,
  upsertMediaImageRecord,
  upsertPlaylistRecord,
} from '../services/videoStore.ts';
import { createSignedPlaybackToken, verifySignedPlaybackToken } from '../services/videoStreamTokenService.ts';

function requireVideoPerm(
  checkFn: (role: AdminRole) => boolean,
  denialMessage: string
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = req.adminContext;
    if (!ctx || !checkFn(ctx.role)) {
      if (ctx) {
        appendVideoAuditLog({
          adminUid: ctx.uid,
          adminEmail: ctx.email,
          role: ctx.role,
          action: 'permission_denied',
          resourceType: 'system',
          resourceId: req.path || 'unknown',
          result: 'rejected',
          summary: `Role "${ctx.role}" denied access to ${req.method} ${req.path}: ${denialMessage}`,
        });
      }
      res.status(403).json({
        error: 'Insufficient administrator permissions',
        code: 'VIDEO_RBAC_FORBIDDEN',
        message: denialMessage,
      });
      return;
    }
    next();
  };
}

const requireUploadPerm = requireVideoPerm(
  canUploadVideos,
  'Your administrator role is not permitted to upload videos.'
);
const requireEditPerm = requireVideoPerm(
  canEditVideos,
  'Your administrator role does not have permission to edit video metadata or status.'
);
const requireReplacePerm = requireVideoPerm(
  canReplaceVideos,
  'Your administrator role does not have permission to replace video binaries.'
);
const requireDeletePerm = requireVideoPerm(
  canDeleteVideos,
  'Your administrator role cannot permanently delete videos, playlists, or media images.'
);
const requirePlaylistPerm = requireVideoPerm(
  canManagePlaylists,
  'Your administrator role cannot modify video playlists.'
);
const requireImagesPerm = requireVideoPerm(
  canManageMediaImages,
  'Your administrator role cannot manage media images.'
);
const requireSubtitlesPerm = requireVideoPerm(
  canManageSubtitles,
  'Your administrator role cannot manage subtitles.'
);
const requireJobsPerm = requireVideoPerm(
  canManageProcessingJobs,
  'Your administrator role cannot retry or cancel processing jobs.'
);
const requireQualityPerm = requireVideoPerm(
  canConfigureVideoQuality,
  'Your administrator role cannot configure video quality or streaming policies.'
);
const requireAuditViewPerm = requireVideoPerm(
  canViewVideoAuditLogs,
  'Your administrator role does not have access to video audit logs.'
);

function asyncHandler(fn: (req: AuthenticatedRequest, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res)).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Unexpected video API error.';
      res.status(500).json({ error: msg });
      void next;
    });
  };
}

interface ResolvedViewerContext {
  studentUid?: string;
  bearerToken?: string;
  isLoggedIn: boolean;
  isAdmin: boolean;
  classLevel?: 10 | 12;
  streamId?: string;
  enrolledSubjectIds: string[];
}

async function resolveOptionalViewerContext(req: Request): Promise<ResolvedViewerContext> {
  const bearer = extractBearerToken(req.headers.authorization);
  if (!bearer) {
    const qClass = Number(req.query.classLevel);
    return {
      isLoggedIn: false,
      isAdmin: false,
      classLevel: qClass === 10 || qClass === 12 ? qClass : undefined,
      enrolledSubjectIds: [],
    };
  }

  try {
    const identity = await verifyFirebaseIdToken(bearer);
    const adminRole = await resolveAdminRole(identity);
    let classLevel: 10 | 12 | undefined;
    let streamId: string | undefined;
    const enrolledSubjectIds: string[] = [];

    try {
      const studentDoc = await getStudentProfileDocCached(
        identity.uid,
        identity.bearerToken
      );
      if (studentDoc) {
        if (studentDoc.classLevel === 10 || studentDoc.classLevel === 12) {
          classLevel = studentDoc.classLevel;
        }
        if (studentDoc.streamId) {
          streamId = studentDoc.streamId;
        }
      }
    } catch {
      // Student profile lookup optional; fallback to query hints if needed
    }

    const qClass = Number(req.query.classLevel);
    if (!classLevel && (qClass === 10 || qClass === 12)) {
      classLevel = qClass;
    }

    return {
      studentUid: identity.uid,
      bearerToken: identity.bearerToken,
      isLoggedIn: true,
      isAdmin: Boolean(adminRole),
      classLevel,
      streamId,
      enrolledSubjectIds,
    };
  } catch {
    return {
      isLoggedIn: false,
      isAdmin: false,
      enrolledSubjectIds: [],
    };
  }
}

function buildStudentPlaybackUrls(
  video: VideoLessonRecord,
  viewerUid: string | undefined,
  tokenTtlSeconds: number
): {
  streamUrl: string;
  renditions: VideoLessonRecord['renditions'];
  signedSubtitleUrls: Record<string, string>;
} {
  const signedToken = createSignedPlaybackToken({
    videoId: video.id,
    viewerUid,
    accessLevel: video.accessLevel,
    ttlSeconds: tokenTtlSeconds,
  });
  const tokenParam = `st=${encodeURIComponent(signedToken)}`;

  const buildStreamPath = (quality?: string) => {
    const parts: string[] = [];
    if (quality) parts.push(`quality=${encodeURIComponent(quality)}`);
    parts.push(tokenParam);
    return `/api/videos/${encodeURIComponent(video.id)}/stream?${parts.join('&')}`;
  };

  const streamUrl = buildStreamPath();
  const renditions = (video.renditions || []).map((r) => ({
    ...r,
    url: buildStreamPath(r.quality),
  }));

  const signedSubtitleUrls: Record<string, string> = {};
  for (const s of video.subtitles || []) {
    if (s.enabled) {
      signedSubtitleUrls[s.id] = `/api/videos/${encodeURIComponent(video.id)}/subtitles/${encodeURIComponent(s.id)}.vtt?${tokenParam}`;
    }
  }

  return { streamUrl, renditions, signedSubtitleUrls };
}

function sanitizeVideoForStudent(
  video: VideoLessonRecord,
  viewerUid: string | undefined,
  tokenTtlSeconds: number
): VideoLessonRecord & { playbackStreamUrl: string; signedSubtitleUrls: Record<string, string> } {
  const { streamUrl, renditions, signedSubtitleUrls } = buildStudentPlaybackUrls(
    video,
    viewerUid,
    tokenTtlSeconds
  );
  return {
    ...video,
    originalPlaybackUrl: streamUrl,
    renditions,
    subtitles: video.subtitles.filter((s) => s.enabled),
    playbackStreamUrl: streamUrl,
    signedSubtitleUrls,
  };
}

// ===========================================================================
// 1. ADMIN VIDEO & MEDIA CONTROL CENTER ROUTER (/api/admin/videos)
// ===========================================================================

export const adminVideosRouter = Router();

/**
 * Verified Cloudinary Processing Webhook (Signature Authenticated via Cloudinary X-Cld-* headers).
 * Registered BEFORE requireAdminAuth so Cloudinary servers can push processing updates securely.
 */
adminVideosRouter.post(
  '/cloudinary/webhook',
  asyncHandler(async (req, res) => {
    if (!isCloudinaryConfigured()) {
      res.status(503).json({ error: 'Cloudinary integration is not configured.' });
      return;
    }

    const timestampHeader =
      typeof req.headers['x-cld-timestamp'] === 'string' ? req.headers['x-cld-timestamp'] : undefined;
    const signatureHeader =
      typeof req.headers['x-cld-signature'] === 'string' ? req.headers['x-cld-signature'] : undefined;
    const rawBody = JSON.stringify(req.body ?? {});

    if (!verifyCloudinaryWebhookSignature(rawBody, timestampHeader, signatureHeader)) {
      appendVideoAuditLog({
        adminUid: 'cloudinary_webhook',
        adminEmail: 'webhook@cloudinary.com',
        role: 'super_admin',
        action: 'webhook_received',
        resourceType: 'system',
        resourceId: 'cloudinary',
        result: 'rejected',
        summary: 'Rejected Cloudinary webhook with invalid or missing SHA-1 signature.',
      });
      res.status(401).json({ error: 'Invalid or missing Cloudinary webhook signature.' });
      return;
    }

    const result = handleCloudinaryWebhookNotification((req.body ?? {}) as Record<string, unknown>);
    appendVideoAuditLog({
      adminUid: 'cloudinary_webhook',
      adminEmail: 'webhook@cloudinary.com',
      role: 'super_admin',
      action: 'webhook_received',
      resourceType: 'job',
      resourceId: result.jobId || 'unmatched',
      result: 'success',
      summary: result.matched
        ? `Processed verified Cloudinary webhook for job ${result.jobId}.`
        : 'Verified Cloudinary webhook received (no matching pending job).',
    });
    res.json({ ok: true, ...result });
  })
);

adminVideosRouter.use(requireAdminAuth);

adminVideosRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    tickScheduledVideosAndPlaylists();
    const videos = listAllVideos();
    const playlists = listAllPlaylists();
    const images = listAllMediaImages();
    const jobs = listAllProcessingJobs();
    const reports = listAllIssueReports();
    const qualityConfig = getVideoQualityConfig();
    const systemSettings = getVideoSystemSettings();
    const cloudInfo = await inspectCloudinaryInfrastructure();

    const totalWatchSeconds = videos.reduce((acc, v) => acc + v.totalWatchSeconds, 0);
    const totalViews = videos.reduce((acc, v) => acc + v.viewCount, 0);
    const totalStorageBytes =
      videos.reduce((acc, v) => acc + (v.technical.fileSizeBytes || 0), 0) +
      images.reduce((acc, i) => acc + (i.byteSize || 0), 0);

    const infrastructure: CloudinaryInfrastructureSnapshot = {
      configured: cloudInfo.configured,
      connected: cloudInfo.connected,
      cloudName: cloudInfo.cloudName,
      planName: cloudInfo.planName,
      message: cloudInfo.message,
      storageUsedBytes: cloudInfo.storageUsedBytes ?? totalStorageBytes,
      storageLimitBytes: cloudInfo.storageLimitBytes,
      bandwidthUsedBytes: cloudInfo.bandwidthUsedBytes,
      bandwidthLimitBytes: cloudInfo.bandwidthLimitBytes,
      creditsUsed: cloudInfo.creditsUsed,
      creditsLimit: cloudInfo.creditsLimit,
      adaptiveStreamingSupported: cloudInfo.adaptiveStreamingSupported,
      webhookConfigured: cloudInfo.configured,
      checkedAt: new Date().toISOString(),
    };

    const health = computeVideoSystemHealth(infrastructure);

    res.json({
      overview: {
        totalVideos: videos.length,
        publishedVideos: videos.filter((v) => v.status === 'published').length,
        draftVideos: videos.filter((v) => v.status === 'draft' || v.status === 'ready_for_review').length,
        scheduledVideos: videos.filter((v) => v.status === 'scheduled').length,
        processingVideos: videos.filter((v) => v.status === 'processing').length,
        failedVideos: videos.filter((v) => v.status === 'failed').length,
        totalPlaylists: playlists.length,
        publishedPlaylists: playlists.filter((p) => p.status === 'published').length,
        totalImages: images.length,
        activeJobsCount: jobs.filter((j) => j.state !== 'ready' && j.state !== 'failed').length,
        failedJobsCount: jobs.filter((j) => j.state === 'failed').length,
        totalViews,
        totalWatchHours: Number((totalWatchSeconds / 3600).toFixed(2)),
        openIssueReports: reports.filter((r) => r.status === 'open').length,
        localTrackedBytes: totalStorageBytes,
      },
      infrastructure,
      qualityConfig,
      systemSettings,
      health,
      permissions: getVideoPermissionsForRole(ctx.role),
    });
  })
);

adminVideosRouter.get(
  '/list',
  asyncHandler(async (req, res) => {
    tickScheduledVideosAndPlaylists();
    let videos = listAllVideos();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const classLevel = Number(req.query.classLevel);
    const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const accessLevel = typeof req.query.accessLevel === 'string' ? req.query.accessLevel.trim() : '';

    if (search) {
      videos = videos.filter(
        (v) =>
          v.title.toLowerCase().includes(search) ||
          v.teacherName.toLowerCase().includes(search) ||
          v.fileName.toLowerCase().includes(search) ||
          v.tags.some((t) => t.toLowerCase().includes(search))
      );
    }
    if (classLevel === 10 || classLevel === 12) {
      videos = videos.filter((v) => v.classLevel === classLevel);
    }
    if (subjectId) {
      videos = videos.filter((v) => v.subjectId === subjectId);
    }
    if (status) {
      videos = videos.filter((v) => v.status === status);
    }
    if (accessLevel) {
      videos = videos.filter((v) => v.accessLevel === accessLevel);
    }

    res.json({ videos });
  })
);

adminVideosRouter.post(
  '/upload/sign',
  requireUploadPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    const kind: 'video' | 'image' = req.body?.kind === 'image' ? 'image' : 'video';
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const byteSize = Number(req.body?.byteSize ?? 0);
    const title = typeof req.body?.title === 'string' ? req.body.title : fileName;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : undefined;
    const isBatchItem = Boolean(req.body?.isBatchItem);

    const cloudinaryReady = isCloudinaryConfigured() && sysSettings.storage.primaryProvider === 'cloudinary';
    const activeSessions = countActiveUploadSessionsForAdmin(ctx.uid);

    const validation = validateUploadAgainstSystemSettings({
      kind,
      fileName,
      mimeType,
      byteSize,
      adminRole: ctx.role,
      cloudinaryEnabled: cloudinaryReady,
      settings: sysSettings,
      activeUploadSessionsForAdmin: activeSessions,
      isBatchItem,
    });

    if (!validation.valid) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'video_upload_signed',
        resourceType: kind === 'image' ? 'image' : 'video',
        resourceId: fileName || 'unknown',
        result: 'rejected',
        summary: `Rejected upload sign for ${fileName}: ${validation.reason}`,
        metadata: { byteSize, mimeType, kind },
      });
      res.status(400).json({ error: validation.reason, maxAllowedBytes: validation.maxAllowedBytes });
      return;
    }

    const duplicate = kind === 'video' ? findDuplicateVideoByTitleOrFile(title, fileName) : null;
    const assetId = createSafeId('ast', kind);
    const mode: 'cloudinary' | 'firestore_chunked' = cloudinaryReady ? 'cloudinary' : 'firestore_chunked';

    const session = createUploadSession({
      assetId,
      kind,
      fileName: validation.sanitizedFileName || fileName,
      byteSize,
      adminUid: ctx.uid,
      mode,
      idempotencyKey,
    });

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'video_upload_signed',
      resourceType: kind === 'image' ? 'image' : 'video',
      resourceId: session.sessionId,
      result: 'success',
      summary: `Signed ${kind} upload session (${mode}) for ${validation.sanitizedFileName || fileName}.`,
      metadata: { assetId, byteSize, mode },
    });

    if (!cloudinaryReady) {
      res.json({
        mode: 'firestore_chunked',
        assetId,
        sessionId: session.sessionId,
        sanitizedFileName: validation.sanitizedFileName,
        maxAllowedBytes: validation.maxAllowedBytes,
        duplicateMatch: duplicate
          ? { id: duplicate.id, title: duplicate.title, fileName: duplicate.fileName }
          : null,
      });
      return;
    }

    const signed = createSignedCloudinaryUploadPayload({
      kind,
      assetId,
      accessLevel: 'public',
    });

    res.json({
      mode: 'cloudinary',
      assetId,
      sessionId: session.sessionId,
      sanitizedFileName: validation.sanitizedFileName,
      maxAllowedBytes: validation.maxAllowedBytes,
      duplicateMatch: duplicate
        ? { id: duplicate.id, title: duplicate.title, fileName: duplicate.fileName }
        : null,
      ...signed,
    });
  })
);

adminVideosRouter.post(
  '/upload/session/:sessionId/cancel',
  requireUploadPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const cancelled = cancelUploadSession(req.params.sessionId, ctx.uid);
    if (!cancelled) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'video_upload_cancelled',
      resourceType: 'video',
      resourceId: cancelled.sessionId,
      result: 'success',
      summary: `Cancelled upload session ${cancelled.sessionId} (${cancelled.fileName}).`,
    });
    res.json({ ok: true, session: cancelled });
  })
);

adminVideosRouter.post(
  '/upload/register',
  requireUploadPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : undefined;
    const uploadSessionId =
      typeof body.uploadSessionId === 'string' && body.uploadSessionId.trim()
        ? body.uploadSessionId.trim()
        : undefined;

    if (idempotencyKey) {
      const existingByIdem = findVideoByIdempotencyKey(idempotencyKey);
      if (existingByIdem) {
        const job = getProcessingJobById(
          listAllProcessingJobs().find((j) => j.videoId === existingByIdem.id)?.id || ''
        );
        res.status(200).json({ video: existingByIdem, job, deduplicated: true });
        return;
      }
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const originalAssetId = typeof body.originalAssetId === 'string' ? body.originalAssetId.trim() : '';
    const originalPlaybackUrl =
      typeof body.originalPlaybackUrl === 'string' ? body.originalPlaybackUrl.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'video/mp4';
    const fileSizeBytes = typeof body.fileSizeBytes === 'number' ? body.fileSizeBytes : 1024;

    if (!title || !fileName || !originalAssetId || !originalPlaybackUrl) {
      res.status(400).json({
        error: 'Title, fileName, originalAssetId, and originalPlaybackUrl are required to register a video.',
      });
      return;
    }

    const storageProvider: 'cloudinary' | 'firestore_chunked' =
      body.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked';

    const validation = validateUploadAgainstSystemSettings({
      kind: 'video',
      fileName,
      mimeType,
      byteSize: fileSizeBytes,
      adminRole: ctx.role,
      cloudinaryEnabled: storageProvider === 'cloudinary' || isCloudinaryConfigured(),
      settings: sysSettings,
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason });
      return;
    }

    const classLevel: 10 | 12 = Number(body.classLevel) === 10 ? 10 : 12;

    const { video, job, deduplicated } = registerUploadedVideoAndQueueProcessing({
      idempotencyKey,
      title,
      description: typeof body.description === 'string' ? body.description : '',
      teacherName: typeof body.teacherName === 'string' ? body.teacherName : undefined,
      language: typeof body.language === 'string' ? body.language : 'en',
      tags: Array.isArray(body.tags)
        ? body.tags.filter((t): t is string => typeof t === 'string')
        : [],
      boardId: typeof body.boardId === 'string' && body.boardId ? body.boardId : 'board-cbse',
      classLevel,
      streamId:
        typeof body.streamId === 'string' && body.streamId
          ? body.streamId
          : classLevel === 10
          ? 'board-cbse-10-general'
          : 'board-cbse-12-science',
      subjectId: typeof body.subjectId === 'string' ? body.subjectId : '',
      chapterId: typeof body.chapterId === 'string' ? body.chapterId : '',
      topicId: typeof body.topicId === 'string' && body.topicId ? body.topicId : undefined,
      storageProvider,
      originalAssetId,
      fileName,
      mimeType,
      cloudinaryPublicId:
        typeof body.cloudinaryPublicId === 'string' && body.cloudinaryPublicId
          ? body.cloudinaryPublicId
          : undefined,
      originalPlaybackUrl,
      width: typeof body.width === 'number' ? body.width : undefined,
      height: typeof body.height === 'number' ? body.height : undefined,
      durationSeconds: typeof body.durationSeconds === 'number' ? body.durationSeconds : undefined,
      fileSizeBytes,
      hasAudio: typeof body.hasAudio === 'boolean' ? body.hasAudio : true,
      frameRate: typeof body.frameRate === 'number' ? body.frameRate : undefined,
      codec: typeof body.codec === 'string' ? body.codec : undefined,
      bitrateKbps: typeof body.bitrateKbps === 'number' ? body.bitrateKbps : undefined,
      uploadedByUid: ctx.uid,
    });

    markUploadSessionRegistered(uploadSessionId, video.id);

    if (typeof body.accessLevel === 'string') {
      updateVideoMetadata(video.id, {
        accessLevel: body.accessLevel as VideoAccessLevel,
      });
    }
    if (typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.trim()) {
      updateVideoMetadata(video.id, {
        thumbnailUrl: body.thumbnailUrl.trim(),
        thumbnailAssetId:
          typeof body.thumbnailAssetId === 'string' ? body.thumbnailAssetId : undefined,
      });
    }

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'video_uploaded',
      resourceType: 'video',
      resourceId: video.id,
      result: 'success',
      summary: `Registered video "${video.title}" (${storageProvider}) and queued processing job ${job.id}.`,
      metadata: { storageProvider, fileSizeBytes, deduplicated: Boolean(deduplicated) },
    });

    if (body.awaitProcessing === true) {
      const doneJob = await executeVideoProcessingPipeline({ videoId: video.id, jobId: job.id });
      res.status(deduplicated ? 200 : 201).json({
        video: getVideoById(video.id),
        job: doneJob ?? job,
        deduplicated: Boolean(deduplicated),
      });
      return;
    }

    if (sysSettings.processing.autoStartOnUpload) {
      void executeVideoProcessingPipeline({ videoId: video.id, jobId: job.id });
    }
    res.status(deduplicated ? 200 : 201).json({ video, job, deduplicated: Boolean(deduplicated) });
  })
);

adminVideosRouter.patch(
  '/:id',
  requireEditPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    const videoId = req.params.id;
    if (!isValidEntityId(videoId)) {
      res.status(400).json({ error: 'Invalid video ID.' });
      return;
    }
    const existing = getVideoById(videoId);
    if (!existing) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof body.thumbnailUrl === 'string' &&
      existing.thumbnailUrl &&
      body.thumbnailUrl.trim() !== existing.thumbnailUrl &&
      !sysSettings.thumbnails.allowThumbnailReplacement
    ) {
      res.status(403).json({
        error: 'Thumbnail replacement is currently disabled in Admin Video Settings.',
      });
      return;
    }

    const accessChanged =
      (typeof body.accessLevel === 'string' && body.accessLevel !== existing.accessLevel) ||
      Array.isArray(body.allowedClassLevels) ||
      Array.isArray(body.allowedStreamIds) ||
      Array.isArray(body.allowedSubjectIds);

    const updated = updateVideoMetadata(videoId, {
      title: typeof body.title === 'string' ? body.title.trim().slice(0, 220) : undefined,
      description:
        typeof body.description === 'string' ? body.description.trim().slice(0, 4000) : undefined,
      teacherName:
        typeof body.teacherName === 'string' ? body.teacherName.trim().slice(0, 140) : undefined,
      language: typeof body.language === 'string' ? body.language.trim().slice(0, 32) : undefined,
      tags: Array.isArray(body.tags)
        ? body.tags.filter((t): t is string => typeof t === 'string').slice(0, 20)
        : undefined,
      boardId: typeof body.boardId === 'string' ? body.boardId : undefined,
      classLevel: body.classLevel === 10 || body.classLevel === 12 ? body.classLevel : undefined,
      streamId: typeof body.streamId === 'string' ? body.streamId : undefined,
      subjectId: typeof body.subjectId === 'string' ? body.subjectId : undefined,
      chapterId: typeof body.chapterId === 'string' ? body.chapterId : undefined,
      topicId: typeof body.topicId === 'string' ? body.topicId : undefined,
      orderIndex: typeof body.orderIndex === 'number' ? body.orderIndex : undefined,
      thumbnailUrl: typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl : undefined,
      thumbnailAssetId: typeof body.thumbnailAssetId === 'string' ? body.thumbnailAssetId : undefined,
      accessLevel: typeof body.accessLevel === 'string' ? (body.accessLevel as VideoAccessLevel) : undefined,
      allowedClassLevels: Array.isArray(body.allowedClassLevels)
        ? body.allowedClassLevels.filter((c): c is 10 | 12 => c === 10 || c === 12)
        : undefined,
      allowedStreamIds: Array.isArray(body.allowedStreamIds)
        ? body.allowedStreamIds.filter((s): s is string => typeof s === 'string')
        : undefined,
      allowedSubjectIds: Array.isArray(body.allowedSubjectIds)
        ? body.allowedSubjectIds.filter((s): s is string => typeof s === 'string')
        : undefined,
    });

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: accessChanged ? 'access_rules_changed' : 'video_edited',
      resourceType: 'video',
      resourceId: videoId,
      result: 'success',
      summary: accessChanged
        ? `Updated access visibility rules on "${updated?.title || videoId}".`
        : `Edited metadata on "${updated?.title || videoId}".`,
      metadata: { accessLevel: updated?.accessLevel },
    });

    res.json({ video: updated });
  })
);

adminVideosRouter.post(
  '/:id/status',
  requireEditPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const videoId = req.params.id;
    const targetStatus = req.body?.status as VideoLessonRecord['status'];
    const allowed: VideoLessonRecord['status'][] = [
      'draft',
      'ready_for_review',
      'published',
      'scheduled',
      'unpublished',
      'archived',
    ];
    if (!allowed.includes(targetStatus)) {
      res.status(400).json({ error: 'Invalid target video status.' });
      return;
    }

    if ((targetStatus === 'published' || targetStatus === 'scheduled') && !canPublishVideos(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'video',
        resourceId: videoId,
        result: 'rejected',
        summary: `Role "${ctx.role}" denied video publish/schedule action.`,
      });
      res.status(403).json({
        error: 'Only Video Manager, Content Manager, Admin, or Super Admin can publish or schedule videos.',
      });
      return;
    }

    let scheduledForUtc =
      typeof req.body?.scheduledForUtc === 'string' ? req.body.scheduledForUtc.trim() : undefined;
    let scheduledIstLabel =
      typeof req.body?.scheduledIstLabel === 'string' ? req.body.scheduledIstLabel.trim() : undefined;

    if (targetStatus === 'scheduled') {
      if (!scheduledForUtc && typeof req.body?.dateIst === 'string') {
        const parsedUtc = parseIstDateTimeToUtcIso(
          req.body.dateIst,
          typeof req.body?.timeIst === 'string' ? req.body.timeIst : '08:00'
        );
        if (parsedUtc) {
          scheduledForUtc = parsedUtc;
          scheduledIstLabel = `${req.body.dateIst} ${req.body?.timeIst || '08:00'} IST`;
        }
      }
      if (!scheduledForUtc || Number.isNaN(new Date(scheduledForUtc).getTime())) {
        res.status(400).json({ error: 'Valid scheduled IST date and time are required.' });
        return;
      }
    }

    const result = transitionVideoPublishStatus({
      videoId,
      targetStatus,
      scheduledForUtc,
      scheduledIstLabel,
      reviewApproved: Boolean(req.body?.reviewApproved),
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error, reasons: result.reasons ?? [] });
      return;
    }

    const actionMap: Record<VideoLessonRecord['status'], VideoAuditAction> = {
      published: 'video_published',
      unpublished: 'video_unpublished',
      scheduled: 'video_scheduled',
      archived: 'video_archived',
      draft: 'video_edited',
      ready_for_review: 'video_edited',
      processing: 'video_edited',
      failed: 'video_edited',
    };

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: actionMap[targetStatus],
      resourceType: 'video',
      resourceId: videoId,
      result: 'success',
      summary: `Transitioned "${result.video?.title || videoId}" to status "${targetStatus}".`,
    });

    res.json({ video: result.video });
  })
);

adminVideosRouter.post(
  '/:id/replace',
  requireReplacePerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    const videoId = req.params.id;
    const existing = getVideoById(videoId);
    if (!existing) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const originalAssetId = typeof body.originalAssetId === 'string' ? body.originalAssetId : '';
    const originalPlaybackUrl =
      typeof body.originalPlaybackUrl === 'string' ? body.originalPlaybackUrl : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName : existing.fileName;
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : existing.mimeType;
    const fileSizeBytes =
      typeof body.fileSizeBytes === 'number' ? body.fileSizeBytes : existing.technical.fileSizeBytes;

    if (!originalAssetId || !originalPlaybackUrl) {
      res.status(400).json({ error: 'New file originalAssetId and originalPlaybackUrl are required.' });
      return;
    }

    const validation = validateUploadAgainstSystemSettings({
      kind: 'video',
      fileName,
      mimeType,
      byteSize: fileSizeBytes,
      adminRole: ctx.role,
      cloudinaryEnabled: body.storageProvider === 'cloudinary' || isCloudinaryConfigured(),
      settings: sysSettings,
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason });
      return;
    }

    if (existing.storageProvider === 'cloudinary' && existing.cloudinaryPublicId) {
      await deleteFromCloudinary({
        publicId: existing.cloudinaryPublicId,
        resourceType: 'video',
      }).catch(() => {});
    }

    existing.storageProvider =
      body.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked';
    existing.originalAssetId = originalAssetId;
    existing.originalPlaybackUrl = originalPlaybackUrl;
    existing.cloudinaryPublicId =
      typeof body.cloudinaryPublicId === 'string' ? body.cloudinaryPublicId : undefined;
    existing.fileName = fileName;
    existing.renditions = [];
    existing.hlsUrl = undefined;
    existing.dashUrl = undefined;
    existing.status = 'processing';
    existing.processingState = 'uploaded';

    const replaced = registerUploadedVideoAndQueueProcessing({
      id: existing.id,
      title: existing.title,
      description: existing.description,
      teacherName: existing.teacherName,
      language: existing.language,
      tags: existing.tags,
      boardId: existing.boardId,
      classLevel: existing.classLevel,
      streamId: existing.streamId,
      subjectId: existing.subjectId,
      chapterId: existing.chapterId,
      topicId: existing.topicId,
      storageProvider: existing.storageProvider,
      originalAssetId,
      fileName,
      mimeType,
      cloudinaryPublicId: existing.cloudinaryPublicId,
      originalPlaybackUrl,
      width: typeof body.width === 'number' ? body.width : existing.technical.width,
      height: typeof body.height === 'number' ? body.height : existing.technical.height,
      durationSeconds:
        typeof body.durationSeconds === 'number'
          ? body.durationSeconds
          : existing.technical.durationSeconds,
      fileSizeBytes,
      uploadedByUid: ctx.uid,
    });

    deleteVideoRecord(existing.id);
    const updated = updateVideoMetadata(replaced.video.id, {});
    if (updated) {
      updated.viewCount = existing.viewCount;
      updated.uniqueViewerCount = existing.uniqueViewerCount;
      updated.totalWatchSeconds = existing.totalWatchSeconds;
      updated.completionCount = existing.completionCount;
      updated.subtitles = existing.subtitles;
      updated.playlistIds = existing.playlistIds;
      updated.accessLevel = existing.accessLevel;
    }

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'video_replaced',
      resourceType: 'video',
      resourceId: replaced.video.id,
      result: 'success',
      summary: `Replaced binary video source for "${existing.title}" with "${fileName}".`,
    });

    if (sysSettings.processing.autoStartOnUpload) {
      void executeVideoProcessingPipeline({
        videoId: replaced.video.id,
        jobId: replaced.job.id,
      });
    }
    res.json({ video: getVideoById(replaced.video.id), job: replaced.job });
  })
);

adminVideosRouter.get(
  '/:id/delete-impact',
  requireEditPerm,
  asyncHandler(async (req, res) => {
    const impact = getVideoDeletionImpactSummary(req.params.id);
    if (!impact) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }
    res.json({ impact });
  })
);

adminVideosRouter.post(
  '/bulk',
  requireEditPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const action = req.body?.action as 'publish' | 'unpublish' | 'archive' | 'delete';
    const archiveOnly = Boolean(req.body?.archiveOnly);
    const videoIds = Array.isArray(req.body?.videoIds)
      ? req.body.videoIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    if (!videoIds.length || !['publish', 'unpublish', 'archive', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Valid bulk action and videoIds array are required.' });
      return;
    }
    if (action === 'publish' && !canPublishVideos(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'video',
        resourceId: 'bulk',
        result: 'rejected',
        summary: `Role "${ctx.role}" denied bulk publish.`,
      });
      res.status(403).json({ error: 'Insufficient permission to bulk-publish videos.' });
      return;
    }
    if (action === 'delete' && !canDeleteVideos(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'video',
        resourceId: 'bulk',
        result: 'rejected',
        summary: `Role "${ctx.role}" denied bulk delete.`,
      });
      res.status(403).json({ error: 'Insufficient permission to bulk-delete videos.' });
      return;
    }

    let updatedCount = 0;
    const failed: Array<{ id: string; reason: string }> = [];

    for (const vid of videoIds) {
      if (action === 'delete') {
        const target = getVideoById(vid);
        const delResult = safeDeleteVideoWithPolicy(vid, { archiveOnly });
        if (!delResult.ok) {
          failed.push({ id: vid, reason: delResult.error || 'Deletion blocked by safe deletion policy.' });
          continue;
        }
        if (!delResult.archivedOnly && target?.storageProvider === 'cloudinary' && target.cloudinaryPublicId) {
          await deleteFromCloudinary({
            publicId: target.cloudinaryPublicId,
            resourceType: 'video',
          }).catch(() => {});
        }
        updatedCount += 1;
      } else {
        const targetStatus =
          action === 'publish'
            ? 'published'
            : action === 'unpublish'
            ? 'unpublished'
            : 'archived';
        const resTransition = transitionVideoPublishStatus({ videoId: vid, targetStatus });
        if (resTransition.ok) updatedCount += 1;
        else failed.push({ id: vid, reason: resTransition.error || 'Transition failed.' });
      }
    }

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action:
        action === 'delete'
          ? 'video_deleted'
          : action === 'publish'
          ? 'video_published'
          : action === 'unpublish'
          ? 'video_unpublished'
          : 'video_archived',
      resourceType: 'video',
      resourceId: videoIds.slice(0, 5).join(','),
      result: updatedCount > 0 ? 'success' : 'failed',
      summary: `Bulk "${action}" affected ${updatedCount}/${videoIds.length} video(s).`,
      metadata: { updatedCount, failedCount: failed.length },
    });

    res.json({ updatedCount, failed });
  })
);

adminVideosRouter.delete(
  '/:id',
  requireDeletePerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const videoId = req.params.id;
    const existing = getVideoById(videoId);
    if (!existing) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }

    const archiveOnly =
      req.query.archiveOnly === 'true' || Boolean(req.body?.archiveOnly);
    const delResult = safeDeleteVideoWithPolicy(videoId, { archiveOnly });
    if (!delResult.ok) {
      res.status(409).json({
        error: delResult.error,
        impact: delResult.impact,
      });
      return;
    }

    if (!delResult.archivedOnly && existing.storageProvider === 'cloudinary' && existing.cloudinaryPublicId) {
      await deleteFromCloudinary({
        publicId: existing.cloudinaryPublicId,
        resourceType: 'video',
      }).catch(() => {});
    }

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: delResult.archivedOnly ? 'video_archived' : 'video_deleted',
      resourceType: 'video',
      resourceId: videoId,
      result: 'success',
      summary: delResult.archivedOnly
        ? `Archived "${existing.title}" via safe deletion policy.`
        : `Permanently deleted "${existing.title}" with playlist/progress/job cleanup.`,
      metadata: {
        linkedPlaylistCount: delResult.impact?.linkedPlaylistCount ?? 0,
        watchProgressCount: delResult.impact?.watchProgressCount ?? 0,
      },
    });

    res.json({
      ok: true,
      deletedId: videoId,
      archivedOnly: Boolean(delResult.archivedOnly),
      impact: delResult.impact,
    });
  })
);

// ---------------------------------------------------------------------------
// Subtitles & Captions Manager
// ---------------------------------------------------------------------------

adminVideosRouter.post(
  '/:id/subtitles',
  requireSubtitlesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    if (ctx.role === 'editor' && !sysSettings.subtitles.allowEditorSubtitleUpload) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'subtitle',
        resourceId: req.params.id,
        result: 'rejected',
        summary: 'Editor subtitle upload denied by Subtitle Settings policy.',
      });
      res.status(403).json({
        error: 'Editor subtitle upload is disabled in Admin Video Settings.',
      });
      return;
    }

    const videoId = req.params.id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = addOrUpdateSubtitleTrack(videoId, {
      trackId: typeof body.trackId === 'string' ? body.trackId : undefined,
      languageCode: typeof body.languageCode === 'string' ? body.languageCode : sysSettings.subtitles.defaultLanguageCode || 'en',
      label: typeof body.label === 'string' ? body.label : 'English',
      fileName: typeof body.fileName === 'string' ? body.fileName : 'subtitles.vtt',
      rawContent: typeof body.rawContent === 'string' ? body.rawContent : '',
      enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
      aiGenerated: typeof body.aiGenerated === 'boolean' ? body.aiGenerated : false,
      reviewed: typeof body.reviewed === 'boolean' ? body.reviewed : true,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'subtitle_modified',
      resourceType: 'subtitle',
      resourceId: `${videoId}:${result.track?.id}`,
      result: 'success',
      summary: `Attached subtitle track "${result.track?.label}" (${result.track?.languageCode}) to video ${videoId}.`,
    });
    res.status(201).json({ track: result.track, video: getVideoById(videoId) });
  })
);

adminVideosRouter.patch(
  '/:id/subtitles/:trackId',
  requireSubtitlesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = toggleOrUpdateSubtitleMeta(req.params.id, req.params.trackId, {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      label: typeof body.label === 'string' ? body.label : undefined,
      languageCode: typeof body.languageCode === 'string' ? body.languageCode : undefined,
      reviewed: typeof body.reviewed === 'boolean' ? body.reviewed : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Subtitle track or video not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'subtitle_modified',
      resourceType: 'subtitle',
      resourceId: `${req.params.id}:${req.params.trackId}`,
      result: 'success',
      summary: `Updated subtitle track "${updated.label}" (enabled=${updated.enabled}).`,
    });
    res.json({ track: updated, video: getVideoById(req.params.id) });
  })
);

adminVideosRouter.delete(
  '/:id/subtitles/:trackId',
  requireSubtitlesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const deleted = deleteSubtitleTrack(req.params.id, req.params.trackId);
    if (!deleted) {
      res.status(404).json({ error: 'Subtitle track or video not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'subtitle_modified',
      resourceType: 'subtitle',
      resourceId: `${req.params.id}:${req.params.trackId}`,
      result: 'success',
      summary: `Deleted subtitle track ${req.params.trackId} from video ${req.params.id}.`,
    });
    res.json({ ok: true, video: getVideoById(req.params.id) });
  })
);

// ---------------------------------------------------------------------------
// Playlists / Courses Manager
// ---------------------------------------------------------------------------

adminVideosRouter.get(
  '/playlists',
  asyncHandler(async (_req, res) => {
    tickScheduledVideosAndPlaylists();
    res.json({ playlists: listAllPlaylists() });
  })
);

adminVideosRouter.post(
  '/playlists',
  requirePlaylistPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      res.status(400).json({ error: 'Playlist title is required.' });
      return;
    }
    const status = (typeof body.status === 'string' ? body.status : 'draft') as VideoPlaylistRecord['status'];
    if ((status === 'published' || status === 'scheduled') && !canPublishVideos(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'playlist',
        resourceId: typeof body.id === 'string' ? body.id : 'new',
        result: 'rejected',
        summary: `Role "${ctx.role}" denied playlist publish.`,
      });
      res.status(403).json({ error: 'Insufficient permission to publish or schedule playlists.' });
      return;
    }
    const classLevel: 10 | 12 = Number(body.classLevel) === 10 ? 10 : 12;
    const saved = upsertPlaylistRecord({
      id: typeof body.id === 'string' ? body.id : undefined,
      title: title.slice(0, 200),
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 3000) : '',
      boardId: typeof body.boardId === 'string' && body.boardId ? body.boardId : 'board-cbse',
      classLevel,
      streamId:
        typeof body.streamId === 'string' && body.streamId
          ? body.streamId
          : classLevel === 10
          ? 'board-cbse-10-general'
          : 'board-cbse-12-science',
      subjectId: typeof body.subjectId === 'string' ? body.subjectId : '',
      chapterId: typeof body.chapterId === 'string' ? body.chapterId : undefined,
      thumbnailUrl: typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl : '',
      thumbnailAssetId: typeof body.thumbnailAssetId === 'string' ? body.thumbnailAssetId : undefined,
      videoIds: Array.isArray(body.videoIds)
        ? body.videoIds.filter((id): id is string => typeof id === 'string')
        : [],
      status,
      visibility: (typeof body.visibility === 'string'
        ? body.visibility
        : typeof body.accessLevel === 'string'
        ? body.accessLevel
        : 'logged_in_students') as VideoAccessLevel,
      scheduledForUtc: typeof body.scheduledForUtc === 'string' ? body.scheduledForUtc : undefined,
      scheduledIstLabel: typeof body.scheduledIstLabel === 'string' ? body.scheduledIstLabel : undefined,
      createdByUid: ctx.uid,
    });
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'playlist_modified',
      resourceType: 'playlist',
      resourceId: saved.id,
      result: 'success',
      summary: `Saved playlist "${saved.title}" (${saved.videoIds.length} video(s)).`,
    });
    res.status(201).json({ playlist: saved });
  })
);

adminVideosRouter.patch(
  '/playlists/:playlistId',
  requirePlaylistPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const existing = getPlaylistById(req.params.playlistId);
    if (!existing) {
      res.status(404).json({ error: 'Playlist not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = upsertPlaylistRecord({
      ...existing,
      id: existing.id,
      title: typeof body.title === 'string' ? body.title.trim().slice(0, 200) : existing.title,
      description:
        typeof body.description === 'string'
          ? body.description.trim().slice(0, 3000)
          : existing.description,
      boardId: typeof body.boardId === 'string' ? body.boardId : existing.boardId,
      classLevel: body.classLevel === 10 || body.classLevel === 12 ? body.classLevel : existing.classLevel,
      streamId: typeof body.streamId === 'string' ? body.streamId : existing.streamId,
      subjectId: typeof body.subjectId === 'string' ? body.subjectId : existing.subjectId,
      chapterId: typeof body.chapterId === 'string' ? body.chapterId : existing.chapterId,
      thumbnailUrl: typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl : existing.thumbnailUrl,
      thumbnailAssetId:
        typeof body.thumbnailAssetId === 'string' ? body.thumbnailAssetId : existing.thumbnailAssetId,
      videoIds: Array.isArray(body.videoIds)
        ? body.videoIds.filter((id): id is string => typeof id === 'string')
        : existing.videoIds,
      visibility:
        typeof body.visibility === 'string'
          ? (body.visibility as VideoAccessLevel)
          : typeof body.accessLevel === 'string'
          ? (body.accessLevel as VideoAccessLevel)
          : existing.visibility,
    });
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'playlist_modified',
      resourceType: 'playlist',
      resourceId: updated.id,
      result: 'success',
      summary: `Updated playlist "${updated.title}".`,
    });
    res.json({ playlist: updated });
  })
);

adminVideosRouter.post(
  '/playlists/:playlistId/status',
  requirePlaylistPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const existing = getPlaylistById(req.params.playlistId);
    if (!existing) {
      res.status(404).json({ error: 'Playlist not found.' });
      return;
    }
    const targetStatus = req.body?.status as VideoPlaylistRecord['status'];
    if (!['draft', 'published', 'scheduled', 'archived'].includes(targetStatus)) {
      res.status(400).json({ error: 'Invalid playlist status.' });
      return;
    }
    if ((targetStatus === 'published' || targetStatus === 'scheduled') && !canPublishVideos(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'playlist',
        resourceId: existing.id,
        result: 'rejected',
        summary: `Role "${ctx.role}" denied playlist publish.`,
      });
      res.status(403).json({ error: 'Insufficient permission to publish playlists.' });
      return;
    }

    let scheduledForUtc =
      typeof req.body?.scheduledForUtc === 'string' ? req.body.scheduledForUtc : undefined;
    let scheduledIstLabel =
      typeof req.body?.scheduledIstLabel === 'string' ? req.body.scheduledIstLabel : undefined;

    if (targetStatus === 'scheduled' && !scheduledForUtc && typeof req.body?.dateIst === 'string') {
      scheduledForUtc =
        parseIstDateTimeToUtcIso(
          req.body.dateIst,
          typeof req.body?.timeIst === 'string' ? req.body.timeIst : '08:00'
        ) ?? undefined;
      if (scheduledForUtc) {
        scheduledIstLabel = `${req.body.dateIst} ${req.body?.timeIst || '08:00'} IST`;
      }
    }

    const updated = upsertPlaylistRecord({
      ...existing,
      id: existing.id,
      status: targetStatus,
      scheduledForUtc: targetStatus === 'scheduled' ? scheduledForUtc : undefined,
      scheduledIstLabel: targetStatus === 'scheduled' ? scheduledIstLabel : undefined,
    });
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'playlist_modified',
      resourceType: 'playlist',
      resourceId: updated.id,
      result: 'success',
      summary: `Playlist "${updated.title}" status changed to "${targetStatus}".`,
    });
    res.json({ playlist: updated });
  })
);

adminVideosRouter.delete(
  '/playlists/:playlistId',
  requireDeletePerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const deleted = deletePlaylistRecord(req.params.playlistId);
    if (!deleted) {
      res.status(404).json({ error: 'Playlist not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'playlist_deleted',
      resourceType: 'playlist',
      resourceId: req.params.playlistId,
      result: 'success',
      summary: `Deleted playlist ${req.params.playlistId}.`,
    });
    res.json({ ok: true, deletedId: req.params.playlistId });
  })
);

// ---------------------------------------------------------------------------
// Media Image Library & Non-Destructive Crop / Thumbnail Assignment
// ---------------------------------------------------------------------------

adminVideosRouter.get(
  '/images',
  asyncHandler(async (_req, res) => {
    res.json({ images: listAllMediaImages() });
  })
);

adminVideosRouter.post(
  '/images',
  requireImagesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const storageUrl = typeof body.storageUrl === 'string' ? body.storageUrl.trim() : '';
    const assetId = typeof body.assetId === 'string' ? body.assetId.trim() : createSafeId('mimg', 'img');
    if (!fileName || !storageUrl) {
      res.status(400).json({ error: 'fileName and storageUrl are required.' });
      return;
    }
    const imageName =
      (typeof body.name === 'string' && body.name.trim()) ||
      (typeof body.title === 'string' && body.title.trim()) ||
      fileName;
    const saved = upsertMediaImageRecord({
      assetId,
      name: imageName,
      fileName,
      fileType:
        typeof body.fileType === 'string'
          ? body.fileType
          : typeof body.mimeType === 'string'
          ? body.mimeType
          : 'image/jpeg',
      folder:
        typeof body.folder === 'string' && body.folder.trim()
          ? body.folder.trim()
          : 'thumbnails',
      altText: typeof body.altText === 'string' ? body.altText : imageName,
      tags: Array.isArray(body.tags)
        ? body.tags.filter((t): t is string => typeof t === 'string')
        : [],
      storageProvider: body.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked',
      storageUrl,
      cloudinaryPublicId:
        typeof body.cloudinaryPublicId === 'string' ? body.cloudinaryPublicId : undefined,
      width: typeof body.width === 'number' && body.width > 0 ? body.width : 1280,
      height: typeof body.height === 'number' && body.height > 0 ? body.height : 720,
      byteSize:
        typeof body.byteSize === 'number'
          ? body.byteSize
          : typeof body.fileSizeBytes === 'number'
          ? body.fileSizeBytes
          : 1024,
      uploadedByUid: ctx.uid,
    });
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'image_uploaded',
      resourceType: 'image',
      resourceId: saved.id,
      result: 'success',
      summary: `Registered media image "${saved.name}" in folder "${saved.folder}".`,
    });
    res.status(201).json({ image: saved });
  })
);

adminVideosRouter.post(
  '/images/:imageId/crop',
  requireImagesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = applyImageCropNonDestructive(req.params.imageId, {
      xPercent: Math.max(0, Math.min(95, Number(body.xPercent ?? 0))),
      yPercent: Math.max(0, Math.min(95, Number(body.yPercent ?? 0))),
      widthPercent: Math.max(5, Math.min(100, Number(body.widthPercent ?? 100))),
      heightPercent: Math.max(5, Math.min(100, Number(body.heightPercent ?? 100))),
      aspectRatio:
        body.aspectRatio === '16:9' || body.aspectRatio === '4:3' || body.aspectRatio === '1:1'
          ? body.aspectRatio
          : 'free',
      zoom: Math.max(1, Math.min(3, Number(body.zoom ?? 1))),
    });
    if (!updated) {
      res.status(404).json({ error: 'Image asset not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'image_replaced',
      resourceType: 'image',
      resourceId: updated.id,
      result: 'success',
      summary: `Applied non-destructive crop on image "${updated.name}".`,
    });
    res.json({ image: updated });
  })
);

adminVideosRouter.post(
  '/images/:imageId/assign',
  requireImagesPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const targetType = req.body?.targetType === 'playlist' ? 'playlist' : 'video';
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : '';
    if (!targetId) {
      res.status(400).json({ error: 'targetId is required.' });
      return;
    }
    const result = assignMediaImageToTarget({
      imageId: req.params.imageId,
      targetType,
      targetId,
    });
    if (!result.ok) {
      res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'image_replaced',
      resourceType: 'image',
      resourceId: req.params.imageId,
      result: 'success',
      summary: `Assigned image ${req.params.imageId} as ${targetType} thumbnail (${targetId}).`,
    });
    res.json({ ok: true, thumbnailUrl: result.url });
  })
);

adminVideosRouter.delete(
  '/images/:imageId',
  requireDeletePerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const ok = deleteMediaImageRecord(req.params.imageId);
    if (!ok) {
      res.status(404).json({ error: 'Image asset not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'image_deleted',
      resourceType: 'image',
      resourceId: req.params.imageId,
      result: 'success',
      summary: `Deleted media image asset ${req.params.imageId}.`,
    });
    res.json({ ok: true, deletedId: req.params.imageId });
  })
);

// ---------------------------------------------------------------------------
// Jobs, System Settings (16.1-16.14), Audit Logs, Health & Analytics
// ---------------------------------------------------------------------------

adminVideosRouter.get(
  '/jobs',
  asyncHandler(async (_req, res) => {
    res.json({ jobs: listAllProcessingJobs() });
  })
);

adminVideosRouter.post(
  '/jobs/:jobId/retry',
  requireJobsPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const sysSettings = getVideoSystemSettings();
    const existing = getProcessingJobById(req.params.jobId);
    if (!existing) {
      res.status(404).json({ error: 'Processing job not found.' });
      return;
    }
    if (!req.body?.force && existing.retryCount >= sysSettings.processing.retryMaxAttempts) {
      res.status(400).json({
        error: `Retry limit (${sysSettings.processing.retryMaxAttempts}) reached under Processing Settings.`,
      });
      return;
    }

    const job = await retryProcessingJob(req.params.jobId);
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'processing_retried',
      resourceType: 'job',
      resourceId: req.params.jobId,
      result: job?.state === 'ready' ? 'success' : 'failed',
      summary: `Retried processing job ${req.params.jobId} (attempt ${job?.retryCount ?? 1}).`,
    });
    res.json({ job, video: job ? getVideoById(job.videoId) : null });
  })
);

adminVideosRouter.post(
  '/jobs/:jobId/cancel',
  requireJobsPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const job = cancelProcessingJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Processing job not found.' });
      return;
    }
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'processing_cancelled',
      resourceType: 'job',
      resourceId: job.id,
      result: 'success',
      summary: `Cancelled processing job ${job.id} (${job.videoTitle}).`,
    });
    res.json({ job, video: getVideoById(job.videoId) });
  })
);

adminVideosRouter.get(
  '/quality-config',
  asyncHandler(async (_req, res) => {
    res.json({ qualityConfig: getVideoQualityConfig() });
  })
);

adminVideosRouter.put(
  '/quality-config',
  requireQualityPerm,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = updateVideoQualityConfig(
      body as Parameters<typeof updateVideoQualityConfig>[0],
      ctx.uid
    );
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'quality_settings_changed',
      resourceType: 'settings',
      resourceId: 'quality_config',
      result: 'success',
      summary: `Updated quality policy (${updated.defaultQualityPolicy}, max ${updated.maxProcessingResolution}).`,
    });
    res.json({ qualityConfig: updated });
  })
);

adminVideosRouter.get(
  '/system-settings',
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    res.json({
      systemSettings: getVideoSystemSettings(),
      permissions: getVideoPermissionsForRole(ctx.role),
    });
  })
);

adminVideosRouter.put(
  '/system-settings',
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const patch = (req.body ?? {}) as Partial<VideoSystemSettings>;
    const touchedKeys = Object.keys(patch).filter(
      (k) => k !== 'updatedAt' && k !== 'updatedByUid'
    );

    const sensitiveGlobalKeys = new Set([
      'general',
      'upload',
      'storage',
      'streaming',
      'access',
      'publishing',
      'analytics',
    ]);
    const touchesGlobal = touchedKeys.some((k) => sensitiveGlobalKeys.has(k));
    const touchesStorage = touchedKeys.includes('storage');

    if (touchesStorage && !canManageStorageConfig(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'settings',
        resourceId: 'storage',
        result: 'rejected',
        summary: `Role "${ctx.role}" denied storage settings modification.`,
      });
      res.status(403).json({
        error: 'Only Admin or Super Admin can modify Storage settings.',
      });
      return;
    }

    if (touchesGlobal && !canManageVideoSettings(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'settings',
        resourceId: touchedKeys.join(','),
        result: 'rejected',
        summary: `Role "${ctx.role}" denied global video settings modification.`,
      });
      res.status(403).json({
        error: 'Only Admin or Super Admin can modify global video system settings.',
      });
      return;
    }

    if (!touchesGlobal && !canConfigureVideoQuality(ctx.role) && !canManageVideoSettings(ctx.role)) {
      appendVideoAuditLog({
        adminUid: ctx.uid,
        adminEmail: ctx.email,
        role: ctx.role,
        action: 'permission_denied',
        resourceType: 'settings',
        resourceId: touchedKeys.join(',') || 'video_settings',
        result: 'rejected',
        summary: `Role "${ctx.role}" denied video quality/player settings modification.`,
      });
      res.status(403).json({
        error: 'Your administrator role cannot modify video system settings.',
      });
      return;
    }

    const updated = updateVideoSystemSettings(patch, ctx.uid);
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: touchesStorage ? 'storage_settings_changed' : 'system_settings_changed',
      resourceType: 'settings',
      resourceId: touchedKeys.join(',') || 'all',
      result: 'success',
      summary: `Updated Video System Settings sections: ${touchedKeys.join(', ') || 'global'}.`,
    });

    res.json({
      systemSettings: updated,
      qualityConfig: getVideoQualityConfig(),
    });
  })
);

adminVideosRouter.get(
  '/audit-logs',
  requireAuditViewPerm,
  asyncHandler(async (req, res) => {
    const action = typeof req.query.action === 'string' && req.query.action ? (req.query.action as VideoAuditAction) : undefined;
    const resourceType =
      typeof req.query.resourceType === 'string' && req.query.resourceType
        ? (req.query.resourceType as 'video' | 'playlist' | 'image' | 'subtitle' | 'job' | 'settings' | 'system')
        : undefined;
    const result =
      req.query.result === 'success' || req.query.result === 'rejected' || req.query.result === 'failed'
        ? req.query.result
        : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

    const logs = listVideoAuditLogs({
      action,
      resourceType,
      result,
      search,
      limit: Number.isFinite(limit) ? limit : 150,
    });
    res.json({ logs });
  })
);

async function buildLiveHealthResponse() {
  const cloudInfo = await inspectCloudinaryInfrastructure();
  const videos = listAllVideos();
  const images = listAllMediaImages();
  const localTrackedBytes =
    videos.reduce((acc, v) => acc + (v.technical.fileSizeBytes || 0), 0) +
    images.reduce((acc, i) => acc + (i.byteSize || 0), 0);

  const infrastructure: CloudinaryInfrastructureSnapshot = {
    configured: cloudInfo.configured,
    connected: cloudInfo.connected,
    cloudName: cloudInfo.cloudName,
    planName: cloudInfo.planName,
    message: cloudInfo.message,
    storageUsedBytes: cloudInfo.storageUsedBytes ?? localTrackedBytes,
    storageLimitBytes: cloudInfo.storageLimitBytes,
    bandwidthUsedBytes: cloudInfo.bandwidthUsedBytes,
    bandwidthLimitBytes: cloudInfo.bandwidthLimitBytes,
    creditsUsed: cloudInfo.creditsUsed,
    creditsLimit: cloudInfo.creditsLimit,
    adaptiveStreamingSupported: cloudInfo.adaptiveStreamingSupported,
    webhookConfigured: cloudInfo.configured,
    checkedAt: new Date().toISOString(),
  };

  const health = computeVideoSystemHealth(infrastructure);
  return { infrastructure, health };
}

adminVideosRouter.get(
  '/performance-health',
  asyncHandler(async (_req, res) => {
    res.json(await buildLiveHealthResponse());
  })
);

adminVideosRouter.post(
  '/health/test',
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const payload = await buildLiveHealthResponse();
    appendVideoAuditLog({
      adminUid: ctx.uid,
      adminEmail: ctx.email,
      role: ctx.role,
      action: 'system_settings_changed',
      resourceType: 'system',
      resourceId: 'integration_health_check',
      result: 'success',
      summary: `Executed live integration health test (Cloudinary: ${payload.infrastructure.connected ? 'connected' : payload.infrastructure.configured ? 'error' : 'unconfigured'}).`,
    });
    res.json(payload);
  })
);

adminVideosRouter.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const videos = listAllVideos();
    const playlists = listAllPlaylists();
    const events = listAllAnalyticsEvents();
    const progressList = listAllWatchProgress();
    const images = listAllMediaImages();
    const jobs = listAllProcessingJobs();
    const reports = listAllIssueReports();
    const videoId = typeof req.query.videoId === 'string' && req.query.videoId ? req.query.videoId : undefined;
    const classLevel = Number(req.query.classLevel);
    const subjectId = typeof req.query.subjectId === 'string' && req.query.subjectId ? req.query.subjectId : undefined;

    const report = computeVideoAnalyticsReport({
      videos,
      playlists,
      events,
      progressList,
      totalImages: images.length,
      failedJobsCount: jobs.filter((j) => j.state === 'failed').length,
      filters: {
        videoId,
        classLevel: classLevel === 10 || classLevel === 12 ? classLevel : undefined,
        subjectId,
        startDate: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        endDate: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
      },
    });
    res.json({ report, issueReports: reports });
  })
);

adminVideosRouter.get(
  '/analytics/export.csv',
  asyncHandler(async (_req, res) => {
    const csv = buildVideoAnalyticsCsv(listAllVideos());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vidyasetu-video-analytics.csv"');
    res.send(csv);
  })
);

adminVideosRouter.post(
  '/reports/:reportId/resolve',
  requireEditPerm,
  asyncHandler(async (req, res) => {
    const reports = listAllIssueReports();
    const target = reports.find((r) => r.id === req.params.reportId);
    if (!target) {
      res.status(404).json({ error: 'Issue report not found.' });
      return;
    }
    target.status = 'resolved';
    target.resolvedAt = new Date().toISOString();
    res.json({ report: target });
  })
);

adminVideosRouter.post(
  '/scheduler/tick',
  asyncHandler(async (_req, res) => {
    const result = tickScheduledVideosAndPlaylists();
    res.json({ ok: true, ...result });
  })
);

// ===========================================================================
// 2. STUDENT VIDEO LEARNING EXPERIENCE ROUTER (/api/videos)
// ===========================================================================

export const videosRouter = Router();

videosRouter.get(
  '/catalog',
  asyncHandler(async (req, res) => {
    tickScheduledVideosAndPlaylists();
    const sysSettings = getVideoSystemSettings();
    const viewer = await resolveOptionalViewerContext(req);

    if (!sysSettings.access.allowPublicCatalogBrowsing && !viewer.isLoggedIn && !viewer.isAdmin) {
      res.status(401).json({ error: 'Sign in required to browse VidyaSetu video lessons.' });
      return;
    }

    const allVideos = listAllVideos();
    const allPlaylists = listAllPlaylists();
    const qCfg = getVideoQualityConfig();
    const ttlSeconds = sysSettings.streaming.signedStreamTokenTtlSeconds;

    const studentProfile =
      viewer.classLevel || viewer.streamId || viewer.enrolledSubjectIds.length > 0
        ? {
            classLevel: viewer.classLevel,
            streamId: viewer.streamId,
            enrolledSubjectIds: viewer.enrolledSubjectIds,
          }
        : null;

    const accessibleVideos = allVideos.filter(
      (v) =>
        canStudentAccessVideo({
          video: v,
          isSignedIn: viewer.isLoggedIn,
          isAdmin: viewer.isAdmin,
          studentProfile,
          accessPolicy: sysSettings.access,
        }).allowed
    );

    const accessibleVideoIds = new Set(accessibleVideos.map((v) => v.id));
    const playlists = allPlaylists
      .filter((pl) => pl.status === 'published')
      .filter(
        (pl) =>
          pl.visibility === 'public_app' ||
          viewer.isAdmin ||
          (viewer.isLoggedIn &&
            (!sysSettings.access.enforceClassRestrictions ||
              pl.visibility !== 'selected_classes' ||
              !viewer.classLevel ||
              pl.classLevel === viewer.classLevel))
      )
      .map((pl) => ({
        ...pl,
        videoIds: pl.videoIds.filter((vid) => accessibleVideoIds.has(vid)),
      }));

    const watchProgressList = viewer.studentUid
      ? listWatchProgressForStudent(viewer.studentUid)
      : [];
    const progressByVideoId: StudentVideoCatalogResponse['progressByVideoId'] = {};
    for (const p of watchProgressList) {
      if (accessibleVideoIds.has(p.videoId)) {
        progressByVideoId[p.videoId] = p;
      }
    }

    const sanitizedVideos = accessibleVideos.map((v) =>
      sanitizeVideoForStudent(v, viewer.studentUid, ttlSeconds)
    );

    const recs = recommendLessonsForStudent({
      accessibleVideos: sanitizedVideos,
      progressByVideoId,
      studentClassLevel: viewer.classLevel,
      preferredSubjectId: viewer.enrolledSubjectIds[0],
    });

    const payload: StudentVideoCatalogResponse = {
      videos: sanitizedVideos,
      playlists,
      progressByVideoId,
      continueWatching: recs.continueWatching,
      recommendedLessons: recs.recommendedLessons,
      popularLessons: recs.popularLessons,
      recentlyAdded: recs.recentlyAdded,
      completedVideoIds: recs.completedVideoIds,
      savedVideoIds: [],
      qualityConfig: {
        adaptiveStreamingEnabled: qCfg.adaptiveStreamingEnabled,
        allowManualQualitySelection: qCfg.allowManualQualitySelection,
        defaultQualityPolicy: qCfg.defaultQualityPolicy,
        rememberStudentPreferences: qCfg.rememberStudentPreferences,
      },
      playerSettings: buildStudentPlayerSettingsPayload(),
    };

    res.json(payload);
  })
);

videosRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    tickScheduledVideosAndPlaylists();
    const sysSettings = getVideoSystemSettings();
    const video = getVideoById(req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }

    const viewer = await resolveOptionalViewerContext(req);
    const studentProfile =
      viewer.classLevel || viewer.streamId || viewer.enrolledSubjectIds.length > 0
        ? {
            classLevel: viewer.classLevel,
            streamId: viewer.streamId,
            enrolledSubjectIds: viewer.enrolledSubjectIds,
          }
        : null;
    const access = canStudentAccessVideo({
      video,
      isSignedIn: viewer.isLoggedIn,
      isAdmin: viewer.isAdmin,
      studentProfile,
      accessPolicy: sysSettings.access,
    });

    if (!access.allowed) {
      res.status(viewer.isLoggedIn ? 403 : 401).json({
        error:
          access.reason ||
          (viewer.isLoggedIn
            ? 'You do not have access to this video lesson.'
            : 'Please sign in to watch this video lesson.'),
      });
      return;
    }

    const ttlSeconds = sysSettings.streaming.signedStreamTokenTtlSeconds;
    const progress = viewer.studentUid
      ? listWatchProgressForStudent(viewer.studentUid).find((p) => p.videoId === video.id) ?? null
      : null;

    const relatedVideos = listAllVideos()
      .filter(
        (v) =>
          v.id !== video.id &&
          canStudentAccessVideo({
            video: v,
            isSignedIn: viewer.isLoggedIn,
            isAdmin: viewer.isAdmin,
            studentProfile,
            accessPolicy: sysSettings.access,
          }).allowed
      )
      .sort((a, b) => {
        const aScore = (a.subjectId === video.subjectId ? 2 : 0) + (a.chapterId === video.chapterId ? 2 : 0);
        const bScore = (b.subjectId === video.subjectId ? 2 : 0) + (b.chapterId === video.chapterId ? 2 : 0);
        return bScore - aScore;
      })
      .slice(0, 8)
      .map((v) => sanitizeVideoForStudent(v, viewer.studentUid, ttlSeconds));

    res.json({
      video: sanitizeVideoForStudent(video, viewer.studentUid, ttlSeconds),
      progress,
      relatedVideos,
      playerSettings: buildStudentPlayerSettingsPayload(),
    });
  })
);

videosRouter.get(
  '/:id/subtitles/:trackId.vtt',
  asyncHandler(async (req, res) => {
    const sysSettings = getVideoSystemSettings();
    const video = getVideoById(req.params.id);
    if (!video) {
      res.status(404).send('Subtitle not found');
      return;
    }

    const stParam = typeof req.query.st === 'string' ? req.query.st.trim() : '';
    const viewer = await resolveOptionalViewerContext(req);
    let signedAccessOk = false;

    if (stParam) {
      const check = verifySignedPlaybackToken({
        token: stParam,
        expectedVideoId: video.id,
      });
      if (!check.valid) {
        res.status(401).send(check.reason || 'Invalid or expired signed subtitle URL.');
        return;
      }
      signedAccessOk = video.status === 'published' || viewer.isAdmin;
    } else {
      if (sysSettings.streaming.requireSignedUrlsForRestricted && video.accessLevel !== 'public_app' && !viewer.isAdmin) {
        res.status(401).send('Signed playback token required.');
        return;
      }
      const studentProfile =
        viewer.classLevel || viewer.streamId || viewer.enrolledSubjectIds.length > 0
          ? {
              classLevel: viewer.classLevel,
              streamId: viewer.streamId,
              enrolledSubjectIds: viewer.enrolledSubjectIds,
            }
          : null;
      const access = canStudentAccessVideo({
        video,
        isSignedIn: viewer.isLoggedIn,
        isAdmin: viewer.isAdmin,
        studentProfile,
        accessPolicy: sysSettings.access,
      });
      signedAccessOk = access.allowed;
    }

    if (!signedAccessOk) {
      res.status(viewer.isLoggedIn ? 403 : 401).send('Forbidden');
      return;
    }

    const track = video.subtitles.find((s) => s.id === req.params.trackId && (s.enabled || viewer.isAdmin));
    if (!track) {
      res.status(404).send('Track not found');
      return;
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(track.contentVtt);
  })
);

videosRouter.get(
  '/:id/stream',
  asyncHandler(async (req, res) => {
    const sysSettings = getVideoSystemSettings();
    const video = getVideoById(req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }

    const stParam = typeof req.query.st === 'string' ? req.query.st.trim() : '';
    const viewer = await resolveOptionalViewerContext(req);
    let streamAllowed = false;

    if (stParam) {
      const check = verifySignedPlaybackToken({
        token: stParam,
        expectedVideoId: video.id,
      });
      if (!check.valid) {
        res.status(401).json({ error: check.reason || 'Invalid or expired signed playback URL.' });
        return;
      }
      streamAllowed = video.status === 'published' || viewer.isAdmin;
      if (!streamAllowed) {
        res.status(403).json({ error: 'This video is not published for playback.' });
        return;
      }
    } else {
      if (
        sysSettings.streaming.requireSignedUrlsForRestricted &&
        video.accessLevel !== 'public_app' &&
        !viewer.isAdmin
      ) {
        res.status(401).json({ error: 'Signed playback token (?st=...) is required for this video.' });
        return;
      }
      const studentProfile =
        viewer.classLevel || viewer.streamId || viewer.enrolledSubjectIds.length > 0
          ? {
              classLevel: viewer.classLevel,
              streamId: viewer.streamId,
              enrolledSubjectIds: viewer.enrolledSubjectIds,
            }
          : null;
      const access = canStudentAccessVideo({
        video,
        isSignedIn: viewer.isLoggedIn,
        isAdmin: viewer.isAdmin,
        studentProfile,
        accessPolicy: sysSettings.access,
      });
      if (!access.allowed) {
        res.status(viewer.isLoggedIn ? 403 : 401).json({
          error:
            access.reason ||
            (viewer.isLoggedIn ? 'Access denied.' : 'Sign in required to stream this video.'),
        });
        return;
      }
    }

    const requestedQuality = typeof req.query.quality === 'string' ? req.query.quality : undefined;
    const matchedRendition = requestedQuality
      ? video.renditions.find((r) => r.quality === requestedQuality)
      : undefined;

    if (video.storageProvider === 'cloudinary') {
      const targetUrl = matchedRendition?.url || video.originalPlaybackUrl;
      let parsedTarget: URL;
      try {
        parsedTarget = new URL(targetUrl);
      } catch {
        res.status(400).json({ error: 'Invalid video media URL.' });
        return;
      }
      const host = parsedTarget.hostname.toLowerCase();
      const isAllowedCloudinaryHost =
        parsedTarget.protocol === 'https:' &&
        (host === 'res.cloudinary.com' || host.endsWith('.cloudinary.com'));
      if (!isAllowedCloudinaryHost) {
        res.status(403).json({ error: 'Disallowed upstream media host.' });
        return;
      }
      if (video.accessLevel === 'public_app') {
        res.redirect(302, parsedTarget.toString());
        return;
      }
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const upstream = await fetch(parsedTarget.toString(), {
        headers: rangeHeader ? { Range: rangeHeader } : undefined,
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({ error: `Unable to stream video (${upstream.status}).` });
        return;
      }
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || video.mimeType || 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.setHeader('Cache-Control', 'private, no-store');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
      return;
    }

    // Firestore chunked playback with genuine HTTP Range support
    const assetId = video.originalAssetId;
    let asset: UploadedAssetRecord | null = null;
    try {
      asset = await firestoreGetDocument<UploadedAssetRecord>('uploaded_assets', assetId, viewer.bearerToken);
    } catch {
      asset = null;
    }

    let chunks: Array<{ assetId: string; chunkIndex: number; dataBase64: string }> = [];
    if (asset && typeof asset.chunkCount === 'number' && asset.chunkCount > 0) {
      for (let start = 0; start < asset.chunkCount; start += 16) {
        const batchIndices = Array.from(
          { length: Math.min(16, asset.chunkCount - start) },
          (_, off) => start + off
        );
        const docs = await Promise.all(
          batchIndices.map((idx) =>
            firestoreGetDocument<{ assetId: string; chunkIndex: number; dataBase64: string }>(
              'uploaded_assets_chunks',
              `${assetId}_c${idx}`,
              viewer.bearerToken
            )
          )
        );
        for (const d of docs) {
          if (d?.dataBase64) chunks.push(d);
        }
      }
    } else {
      const list = viewer.bearerToken
        ? await firestoreListCollection<{ assetId: string; chunkIndex: number; dataBase64: string }>(
            'uploaded_assets_chunks',
            viewer.bearerToken,
            { where: { fieldPath: 'assetId', value: assetId } }
          )
        : await firestoreQueryPublished<{ assetId: string; chunkIndex: number; dataBase64: string }>(
            'uploaded_assets_chunks'
          );
      chunks = list.filter((c) => c.assetId === assetId);
    }

    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (chunks.length === 0) {
      res.status(404).json({ error: 'Video media chunks not found.' });
      return;
    }

    const fullBuffer = Buffer.from(chunks.map((c) => c.dataBase64).join(''), 'base64');
    const totalLength = fullBuffer.byteLength;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';

    res.setHeader('Content-Type', video.mimeType || 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = Math.max(0, Number.parseInt(startStr || '0', 10) || 0);
      const end = endStr ? Math.min(totalLength - 1, Number.parseInt(endStr, 10)) : totalLength - 1;
      if (start >= totalLength || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${totalLength}`).end();
        return;
      }
      const chunk = fullBuffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
      res.setHeader('Content-Length', String(chunk.byteLength));
      res.send(chunk);
      return;
    }

    res.setHeader('Content-Length', String(totalLength));
    res.send(fullBuffer);
  })
);

videosRouter.post(
  '/:id/progress',
  asyncHandler(async (req, res) => {
    const viewer = await resolveOptionalViewerContext(req);
    const studentId =
      viewer.studentUid ||
      (typeof req.body?.guestSessionId === 'string' && req.body.guestSessionId.trim()
        ? `guest_${req.body.guestSessionId.trim().slice(0, 48)}`
        : '');
    if (!studentId) {
      res.status(400).json({ error: 'Authenticated user or guestSessionId is required.' });
      return;
    }

    const saved = saveStudentVideoProgress({
      studentId,
      videoId: req.params.id,
      playlistId: typeof req.body?.playlistId === 'string' ? req.body.playlistId : undefined,
      lastPositionSeconds: Number(req.body?.lastPositionSeconds ?? 0),
      totalDurationSeconds: Number(req.body?.totalDurationSeconds ?? 0),
      completed: Boolean(req.body?.completed),
      lastQualityUsed: typeof req.body?.lastQualityUsed === 'string'
        ? (req.body.lastQualityUsed as VideoQualityLabel)
        : undefined,
      playbackSpeedUsed: typeof req.body?.playbackSpeedUsed === 'number'
        ? (req.body.playbackSpeedUsed as PlaybackSpeedOption)
        : undefined,
    });
    if (!saved) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }
    res.json({ progress: saved });
  })
);

videosRouter.post(
  '/:id/telemetry',
  asyncHandler(async (req, res) => {
    const viewer = await resolveOptionalViewerContext(req);
    const studentId =
      viewer.studentUid ||
      (typeof req.body?.guestSessionId === 'string' && req.body.guestSessionId.trim()
        ? `guest_${req.body.guestSessionId.trim().slice(0, 48)}`
        : 'anonymous');

    const eventType = req.body?.eventType as VideoAnalyticsEventRecord['eventType'];
    const allowed: VideoAnalyticsEventRecord['eventType'][] = [
      'view_start',
      'watch_heartbeat',
      'completed',
      'buffering',
      'playback_error',
      'quality_change',
    ];
    if (!allowed.includes(eventType)) {
      res.status(400).json({ error: 'Invalid telemetry event type.' });
      return;
    }

    const outcome = recordVideoAnalyticsEvent({
      studentId,
      videoId: req.params.id,
      playlistId: typeof req.body?.playlistId === 'string' ? req.body.playlistId : undefined,
      eventType,
      positionSeconds: typeof req.body?.positionSeconds === 'number' ? req.body.positionSeconds : undefined,
      durationSeconds: typeof req.body?.durationSeconds === 'number' ? req.body.durationSeconds : undefined,
      quality: typeof req.body?.quality === 'string' ? (req.body.quality as VideoQualityLabel) : undefined,
      errorMessage: typeof req.body?.errorMessage === 'string' ? req.body.errorMessage : undefined,
      watchDeltaSeconds:
        typeof req.body?.watchDeltaSeconds === 'number' ? req.body.watchDeltaSeconds : undefined,
    });

    res.json({ ok: true, ...outcome });
  })
);

videosRouter.post(
  '/:id/report',
  asyncHandler(async (req, res) => {
    const viewer = await resolveOptionalViewerContext(req);
    const studentId = viewer.studentUid || 'anonymous';
    const reason = (req.body?.reason ?? 'other') as VideoIssueReportRecord['reason'];
    const details = typeof req.body?.details === 'string' ? req.body.details : '';
    const allowedReasons: VideoIssueReportRecord['reason'][] = [
      'playback_failed',
      'buffering',
      'audio_sync',
      'wrong_chapter',
      'subtitle_issue',
      'other',
    ];
    if (!allowedReasons.includes(reason)) {
      res.status(400).json({ error: 'Invalid report reason.' });
      return;
    }
    const report = createVideoIssueReport({
      videoId: req.params.id,
      studentId,
      reason,
      details,
    });
    if (!report) {
      res.status(404).json({ error: 'Video lesson not found.' });
      return;
    }
    res.status(201).json({ report });
  })
);
