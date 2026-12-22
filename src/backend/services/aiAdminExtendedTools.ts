/**
 * Extended Full-Coverage Admin Panel Tools for VIDYA AI (JARVIS Upgrade)
 *
 * Covers every remaining VidyaSetu Admin Panel module with real store execution,
 * automatic pre-mutation revision snapshots (1-click Undo), audit logging, and
 * immutable hard safety blocks on:
 * - Permanent deletion (hard delete)
 * - Security/auth rules, API keys, and credentials
 * - Admin role escalation (`super_admin` / owner overrides)
 * - Bulk student PII exports
 */

import { createSafeId } from '../../shared/domain/adminValidation.ts';
import type {
  AdminUserProfile,
  AppSettingsRecord,
  AudioContentItem,
  StudentAccountRecord,
} from '../../shared/types/academic.ts';
import type {
  AiAdminToolName,
  ContentRevisionResourceType,
} from '../../shared/types/aiAdmin.ts';
import {
  formatIstTimestamp,
  parseIstDateTimeToUtcIso,
} from './aiAdminKnowledgeBase.ts';
import {
  appendAiAdminAuditLog,
  listContentRevisions,
  saveContentRevision,
} from './aiAdminStore.ts';
import {
  authorizeToolInvocation,
  normalizeTextForSimilarity,
  toolRestoreContentRevision,
  type AiAdminExecutionContext,
  type AiAdminToolExecutionOutcome,
} from './aiAdminTools.ts';
import { inspectCloudinaryInfrastructure } from './cloudinaryService.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  addOrUpdateSubtitleTrack,
  appendVideoAuditLog,
  cancelProcessingJob,
  computeVideoSystemHealth,
  getPlaylistById,
  getVideoById,
  getVideoSystemSettings,
  listAllAnalyticsEvents,
  listAllPlaylists,
  listAllProcessingJobs,
  listAllVideos,
  listAllWatchProgress,
  retryProcessingJob,
  transitionVideoPublishStatus,
  updateVideoMetadata,
  updateVideoSystemSettings,
  upsertPlaylistRecord,
} from './videoStore.ts';

const BOOTSTRAPPED_OWNER_EMAIL = 'did78994@gmail.com';

const FORBIDDEN_SETTING_KEYS = new Set([
  'apikey',
  'api_key',
  'secret',
  'password',
  'token',
  'auth',
  'security',
  'firestore_rules',
  'admin_role',
  'super_admin',
  'oauth',
  'private_key',
  'groq_api_key',
  'gemini_api_key',
  'cloudinary_api_secret',
  'adsterra_api_key',
  'firebase_config',
]);

function isForbiddenSettingKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (FORBIDDEN_SETTING_KEYS.has(lower)) return true;
  return /(secret|password|token|api_?key|private_?key|auth_?rule|security_?rule|credential|oauth_?secret)/i.test(
    lower
  );
}

function maskEmailAddress(email?: string): string {
  if (!email || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export interface ExtendedToolResult extends AiAdminToolExecutionOutcome {
  revisionId?: string;
}

// ---------------------------------------------------------------------------
// 1. VIDEO & MEDIA CONTROL CENTER (`manage_videos`)
// ---------------------------------------------------------------------------

export async function toolManageVideos(
  ctx: AiAdminExecutionContext,
  params: {
    action:
      | 'list'
      | 'get_details'
      | 'update_metadata'
      | 'publish'
      | 'unpublish'
      | 'schedule'
      | 'archive'
      | 'delete'
      | 'list_playlists'
      | 'upsert_playlist'
      | 'list_jobs'
      | 'retry_job'
      | 'cancel_job'
      | 'add_subtitle'
      | 'get_health'
      | 'get_analytics'
      | 'update_settings';
    videoId?: string;
    titleQuery?: string;
    title?: string;
    description?: string;
    teacherName?: string;
    classLevel?: number;
    subjectId?: string;
    boardId?: string;
    streamId?: string;
    chapterId?: string;
    language?: string;
    tags?: string[];
    scheduledForIso?: string;
    scheduledForIst?: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistDescription?: string;
    videoIds?: string[];
    jobId?: string;
    languageCode?: string;
    subtitleLabel?: string;
    subtitleContent?: string;
    settingsPatch?: Record<string, unknown>;
  }
): Promise<ExtendedToolResult> {
  // Hard safety block: permanent deletion of videos is strictly refused even in Full Auto
  if (params.action === 'delete') {
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: 'blocked_video_permanent_delete',
        toolName: 'manage_videos',
        executionMode: 'restricted',
        resourceType: 'video',
        resourceId: params.videoId || params.titleQuery || 'unknown',
        summary: 'Blocked permanent video deletion request (offered archive instead).',
        reason: 'Permanent deletion is blocked in Full Auto safety floor.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      ctx.bearerToken
    );
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_videos',
      executionMode: 'restricted',
      message:
        'Sir, security policy ke tehat main video ko permanently delete nahi kar sakta. Chahein to main usse archive ya unpublish kar deta hoon?',
    };
  }

  const isMutating =
    params.action !== 'list' &&
    params.action !== 'get_details' &&
    params.action !== 'list_playlists' &&
    params.action !== 'list_jobs' &&
    params.action !== 'get_health' &&
    params.action !== 'get_analytics';

  const auth = await authorizeToolInvocation({
    toolName: 'manage_videos',
    ctx,
    resourceType: 'video_media',
    resourceId: params.videoId || params.playlistId || params.jobId || 'catalog',
    isMutating,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_videos',
      executionMode: auth.mode,
    };
  }

  const resolveVideo = () => {
    const all = listAllVideos();
    if (params.videoId) {
      const exact = getVideoById(params.videoId);
      if (exact) return exact;
    }
    if (params.titleQuery || params.title) {
      const q = normalizeTextForSimilarity(params.titleQuery || params.title || '');
      return all.find((v) => normalizeTextForSimilarity(v.title).includes(q)) ?? null;
    }
    return null;
  };

  if (params.action === 'list') {
    const all = listAllVideos();
    const q = normalizeTextForSimilarity(params.titleQuery || '');
    const filtered = all.filter((v) => {
      if (params.classLevel && (params.classLevel === 10 || params.classLevel === 12)) {
        if (v.classLevel !== params.classLevel) return false;
      }
      if (q && !normalizeTextForSimilarity(`${v.title} ${v.description || ''} ${v.teacherName || ''}`).includes(q)) {
        return false;
      }
      return true;
    });
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Video Library mein ${filtered.length} video mile (total ${all.length}).`,
      data: {
        totalCount: all.length,
        matchedCount: filtered.length,
        videos: filtered.slice(0, 25).map((v) => ({
          id: v.id,
          title: v.title,
          classLevel: v.classLevel,
          status: v.status,
          processingState: v.processingState,
          durationSec: v.technical.durationSeconds,
          viewCount: v.viewCount,
          scheduledIstLabel: v.scheduledIstLabel,
        })),
      },
    };
  }

  if (params.action === 'get_details') {
    const video = resolveVideo();
    if (!video) {
      return {
        ok: false,
        code: 'VIDEO_NOT_FOUND',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: 'Target video nahi mila. Sahi video title ya ID bataiye Sir.',
      };
    }
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Video "${video.title}" mil gaya — status: ${video.status}, processing: ${video.processingState}, views: ${video.viewCount}.`,
      data: { video },
    };
  }

  if (params.action === 'list_playlists') {
    const playlists = listAllPlaylists();
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Video Center mein ${playlists.length} playlist(s) maujood hain.`,
      data: {
        count: playlists.length,
        playlists: playlists.slice(0, 30),
      },
    };
  }

  if (params.action === 'upsert_playlist') {
    const existing = params.playlistId ? getPlaylistById(params.playlistId) : null;
    const title = (params.playlistTitle || params.title || existing?.title || '').trim();
    if (!title) {
      return {
        ok: false,
        code: 'PLAYLIST_TITLE_REQUIRED',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: 'Playlist create/update karne ke liye title zaroori hai Sir.',
      };
    }
    const saved = upsertPlaylistRecord({
      id: existing?.id,
      title,
      description: params.playlistDescription || params.description || existing?.description || '',
      thumbnailUrl: existing?.thumbnailUrl || '',
      boardId: params.boardId || existing?.boardId || 'cbse',
      classLevel: (params.classLevel === 10 || params.classLevel === 12
        ? params.classLevel
        : existing?.classLevel ?? 12) as 10 | 12,
      streamId: params.streamId || existing?.streamId || 'general',
      subjectId: params.subjectId || existing?.subjectId || 'general',
      chapterId: params.chapterId || existing?.chapterId || '',
      visibility: existing?.visibility || 'public_app',
      status: existing?.status || 'published',
      videoIds: params.videoIds ?? existing?.videoIds ?? [],
      createdByUid: existing?.createdByUid || ctx.adminUid,
    });
    appendVideoAuditLog({
      adminUid: ctx.adminUid,
      adminEmail: ctx.adminEmail,
      role: 'admin',
      action: 'playlist_modified',
      resourceType: 'playlist',
      resourceId: saved.id,
      result: 'success',
      summary: `AI ${existing ? 'updated' : 'created'} playlist "${saved.title}".`,
    });
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: existing ? 'video_playlist_update' : 'video_playlist_create',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        resourceType: 'playlist',
        resourceId: saved.id,
        summary: `${existing ? 'Updated' : 'Created'} video playlist "${saved.title}".`,
        reason: 'Autonomous Video Center playlist management.',
        approvalStatus: 'approved',
        outcome: 'success',
      },
      ctx.bearerToken
    );
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Ji Sir, playlist "${saved.title}" ${existing ? 'update' : 'create'} kar di gayi hai.`,
      data: { playlist: saved },
    };
  }

  if (params.action === 'list_jobs') {
    const jobs = listAllProcessingJobs();
    const failed = jobs.filter((j) => j.state === 'failed');
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `${jobs.length} processing job(s) hain, jinme ${failed.length} failed hain.`,
      data: {
        total: jobs.length,
        failedCount: failed.length,
        jobs: jobs.slice(0, 25),
      },
    };
  }

  if (params.action === 'retry_job') {
    const jobId = params.jobId || listAllProcessingJobs().find((j) => j.state === 'failed')?.id;
    if (!jobId) {
      return {
        ok: true,
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: 'Filhaal koi failed video processing job retry ke liye nahi mila.',
      };
    }
    const retried = await retryProcessingJob(jobId, ctx.fetchImpl);
    if (!retried) {
      return {
        ok: false,
        code: 'JOB_NOT_FOUND',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: `Processing job "${jobId}" nahi mila.`,
      };
    }
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: 'video_job_retry',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        resourceType: 'video_job',
        resourceId: jobId,
        summary: `Retried video processing job ${jobId} (state=${retried.state}).`,
        reason: 'Autonomous processing job recovery.',
        approvalStatus: 'approved',
        outcome: 'success',
      },
      ctx.bearerToken
    );
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Ji Sir, processing job "${jobId}" dobara queue kar diya gaya hai (current state: ${retried.state}).`,
      data: { job: retried },
    };
  }

  if (params.action === 'cancel_job') {
    if (!params.jobId) {
      return {
        ok: false,
        code: 'JOB_ID_REQUIRED',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: 'Job cancel karne ke liye jobId zaroori hai.',
      };
    }
    const cancelled = cancelProcessingJob(params.jobId);
    if (!cancelled) {
      return {
        ok: false,
        code: 'JOB_NOT_FOUND',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        message: `Job "${params.jobId}" nahi mila.`,
      };
    }
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Job "${params.jobId}" cancel kar diya gaya hai.`,
      data: { job: cancelled },
    };
  }

  if (params.action === 'get_health') {
    const cloudInfo = await inspectCloudinaryInfrastructure().catch(() => ({
      configured: false,
      cloudName: '',
      status: 'unconfigured' as const,
      apiAccessible: false,
      usedBytes: 0,
      bandwidthBytes: 0,
      assetCount: 0,
      checkedAt: new Date().toISOString(),
      warnings: ['Cloudinary inspection unavailable'],
    }));
    const health = computeVideoSystemHealth(cloudInfo as never);
    const totalVideos = listAllVideos().length;
    const failedJobs = health.performance.processingFailuresCount;
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Video System Health Score: ${health.performance.deliveryHealthScore}/100 (${totalVideos} videos, ${failedJobs} failed jobs).`,
      data: { health },
    };
  }

  if (params.action === 'get_analytics') {
    const videos = listAllVideos();
    const events = listAllAnalyticsEvents();
    const progress = listAllWatchProgress();
    const totalViews = videos.reduce((acc, v) => acc + (v.viewCount || 0), 0);
    const completedWatchCount = progress.filter((p) => p.completed || (p.watchPercentage || 0) >= 85).length;
    const topVideos = [...videos]
      .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
      .slice(0, 5)
      .map((v) => ({ id: v.id, title: v.title, views: v.viewCount || 0, status: v.status }));
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Video Analytics: ${videos.length} videos, ${totalViews} total views, ${events.length} tracked events, ${completedWatchCount} completed watches.`,
      data: { totalVideos: videos.length, totalViews, eventCount: events.length, completedWatchCount, topVideos },
    };
  }

  if (params.action === 'update_settings') {
    const patch = params.settingsPatch ?? {};
    const blockedKeys = Object.keys(patch).filter(isForbiddenSettingKey);
    if (blockedKeys.length > 0) {
      return {
        ok: false,
        code: 'AI_RESTRICTED_ACTION',
        toolName: 'manage_videos',
        executionMode: 'restricted',
        message: `Security field(s) blocked (${blockedKeys.join(', ')}). Sirf safe video playback/quality defaults update ho sakte hain.`,
      };
    }
    const before = getVideoSystemSettings();
    const after = updateVideoSystemSettings(patch as never, ctx.adminUid);
    const rev = await saveContentRevision(
      {
        resourceType: 'announcement',
        resourceId: 'video_system_settings',
        title: 'Video System Settings',
        changeSummary: `AI updated safe video settings (${Object.keys(patch).join(', ') || 'defaults'}).`,
        editedByActor: 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        beforeSnapshotJson: JSON.stringify(before),
        afterSnapshotJson: JSON.stringify(after),
      },
      ctx.bearerToken
    );
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: 'update_video_settings',
        toolName: 'manage_videos',
        executionMode: auth.mode,
        resourceType: 'video_system_settings',
        resourceId: 'global',
        summary: `Updated safe video system settings (${Object.keys(patch).join(', ')}).`,
        reason: 'Autonomous safe settings update.',
        approvalStatus: 'approved',
        outcome: 'success',
      },
      ctx.bearerToken
    );
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      revisionId: rev.id,
      message: 'Ji Sir, video system settings update ho gayi hain.',
      data: { settings: after },
    };
  }

  // Video-specific actions below
  const video = resolveVideo();
  if (!video) {
    return {
      ok: false,
      code: 'VIDEO_NOT_FOUND',
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: 'Target video nahi mila. Sahi video title ya ID bataiye Sir.',
    };
  }

  if (params.action === 'update_metadata') {
    const updated = updateVideoMetadata(video.id, {
      title: params.title,
      description: params.description,
      teacherName: params.teacherName,
      language: params.language,
      tags: params.tags,
      boardId: params.boardId,
      classLevel: params.classLevel === 10 || params.classLevel === 12 ? params.classLevel : undefined,
      streamId: params.streamId,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
    });
    if (!updated) {
      return { ok: false, code: 'UPDATE_FAILED', toolName: 'manage_videos', executionMode: auth.mode, message: 'Video metadata update failed.' };
    }
    appendVideoAuditLog({
      adminUid: ctx.adminUid,
      adminEmail: ctx.adminEmail,
      role: 'admin',
      action: 'video_edited',
      resourceType: 'video',
      resourceId: video.id,
      result: 'success',
      summary: `AI updated metadata for "${updated.title}".`,
    });
    return {
      ok: true,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: `Ji Sir, video "${updated.title}" ka metadata update kar diya hai.`,
      data: { video: updated },
    };
  }

  if (params.action === 'add_subtitle') {
    const subRes = addOrUpdateSubtitleTrack(video.id, {
      languageCode: params.languageCode || 'hi',
      label: params.subtitleLabel || (params.languageCode === 'en' ? 'English' : 'Hindi'),
      fileName: `${video.id}-${params.languageCode || 'hi'}.vtt`,
      rawContent: params.subtitleContent || 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nWelcome to VidyaSetu.',
      enabled: true,
      reviewed: true,
    });
    return {
      ok: subRes.ok,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: subRes.ok
        ? `Subtitle track "${subRes.track?.label}" video "${video.title}" par add ho gaya.`
        : subRes.error || 'Subtitle add failed.',
      data: { track: subRes.track },
    };
  }

  // Status transitions: publish / unpublish / schedule / archive
  let targetStatus: 'published' | 'draft' | 'scheduled' | 'archived' = 'published';
  let scheduledForUtc: string | undefined = params.scheduledForIso;
  let scheduledIstLabel: string | undefined;

  if (params.action === 'unpublish') targetStatus = 'draft';
  if (params.action === 'archive') targetStatus = 'archived';
  if (params.action === 'schedule') {
    targetStatus = 'scheduled';
    if (!scheduledForUtc && params.scheduledForIst) {
      const [d, t] = params.scheduledForIst.trim().split(/[\sT]+/);
      scheduledForUtc = parseIstDateTimeToUtcIso(d, (t || '08:00').slice(0, 5)) || undefined;
    }
    if (!scheduledForUtc) {
      const tomorrow = new Date((ctx.now ?? new Date()).getTime() + 86_400_000);
      scheduledForUtc = tomorrow.toISOString();
    }
    scheduledIstLabel = formatIstTimestamp(scheduledForUtc);
  }

  const transition = transitionVideoPublishStatus({
    videoId: video.id,
    targetStatus,
    scheduledForUtc,
    scheduledIstLabel,
    reviewApproved: true,
  });

  if (!transition.ok) {
    return {
      ok: false,
      code: 'TRANSITION_BLOCKED',
      toolName: 'manage_videos',
      executionMode: auth.mode,
      message: transition.error || 'Video status transition failed.',
      data: { reasons: transition.reasons },
    };
  }

  const auditActionMap: Record<string, 'video_published' | 'video_unpublished' | 'video_scheduled' | 'video_archived'> = {
    publish: 'video_published',
    unpublish: 'video_unpublished',
    schedule: 'video_scheduled',
    archive: 'video_archived',
  };
  appendVideoAuditLog({
    adminUid: ctx.adminUid,
    adminEmail: ctx.adminEmail,
    role: 'admin',
    action: auditActionMap[params.action] ?? 'video_edited',
    resourceType: 'video',
    resourceId: video.id,
    result: 'success',
    summary: `AI transitioned "${video.title}" -> ${targetStatus}.`,
  });
  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: `video_${params.action}`,
      toolName: 'manage_videos',
      executionMode: auth.mode,
      resourceType: 'video',
      resourceId: video.id,
      summary: `Video "${video.title}" transitioned to ${targetStatus}${scheduledIstLabel ? ` (${scheduledIstLabel})` : ''}.`,
      reason: 'Autonomous Video Center action.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_videos',
    executionMode: auth.mode,
    message: `Ji Sir, video "${video.title}" ab "${targetStatus}"${scheduledIstLabel ? ` (${scheduledIstLabel})` : ''} kar diya gaya hai.`,
    data: { video: transition.video },
  };
}

// ---------------------------------------------------------------------------
// 2. FULL CONTENT LIFECYCLE (`manage_content_lifecycle`)
// ---------------------------------------------------------------------------

const RESOURCE_COLLECTION_MAP: Record<string, string> = {
  note: 'notes',
  pdf_document: 'pdf_documents',
  pyq: 'pyqs',
  question_paper: 'question_papers',
  repeated_question: 'repeated_questions',
  test: 'tests',
};

export async function toolManageContentLifecycle(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'list' | 'publish' | 'unpublish' | 'verify' | 'archive' | 'update_title' | 'delete';
    resourceType: 'note' | 'pdf_document' | 'pyq' | 'question_paper' | 'repeated_question' | 'test';
    resourceId?: string;
    titleQuery?: string;
    newTitle?: string;
    classLevel?: number;
    status?: string;
  }
): Promise<ExtendedToolResult> {
  if (params.action === 'delete') {
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: 'blocked_content_permanent_delete',
        toolName: 'manage_content_lifecycle',
        executionMode: 'restricted',
        resourceType: params.resourceType,
        resourceId: params.resourceId || 'unknown',
        summary: `Blocked permanent delete on ${params.resourceType}.`,
        reason: 'Permanent deletion is blocked by safety floor.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      ctx.bearerToken
    );
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_content_lifecycle',
      executionMode: 'restricted',
      message:
        'Sir, permanent deletion safety policy se blocked hai. Main is item ko archive ya unpublish kar sakta hoon.',
    };
  }

  const isMutating = params.action !== 'list';
  const auth = await authorizeToolInvocation({
    toolName: 'manage_content_lifecycle',
    ctx,
    resourceType: params.resourceType,
    resourceId: params.resourceId || 'catalog',
    isMutating,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_content_lifecycle',
      executionMode: auth.mode,
    };
  }

  const collectionName = RESOURCE_COLLECTION_MAP[params.resourceType] || 'notes';
  let docs: Record<string, unknown>[] = [];
  if (ctx.curriculumOverride && params.action === 'list') {
    const ovMap: Record<string, unknown[] | undefined> = {
      note: ctx.curriculumOverride.notes,
      pdf_document: ctx.curriculumOverride.pdfDocuments,
      pyq: ctx.curriculumOverride.pyqs,
      question_paper: ctx.curriculumOverride.questionPapers,
      test: ctx.curriculumOverride.tests,
    };
    docs = (ovMap[params.resourceType] ?? []) as Record<string, unknown>[];
  } else {
    if (!ctx.bearerToken || !getFirebaseConfig()) {
      return {
        ok: false,
        code: 'FIREBASE_UNAVAILABLE',
        toolName: 'manage_content_lifecycle',
        executionMode: auth.mode,
        message: `Live Firebase connection unavailable to manage ${params.resourceType}.`,
      };
    }

    docs = await firestoreListCollection<Record<string, unknown>>(collectionName, ctx.bearerToken, {
      limit: 200,
    }).catch(() => []);
  }

  if (params.action === 'list') {
    const q = normalizeTextForSimilarity(params.titleQuery || '');
    const filtered = docs.filter((d) => {
      if (params.classLevel && (params.classLevel === 10 || params.classLevel === 12)) {
        if (d.classLevel !== params.classLevel) return false;
      }
      if (params.status && params.status !== 'all' && d.status !== params.status) return false;
      if (q) {
        const hay = normalizeTextForSimilarity(
          String(d.title || d.questionText || d.clusterLabel || d.id || '')
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return {
      ok: true,
      toolName: 'manage_content_lifecycle',
      executionMode: auth.mode,
      message: `${params.resourceType} mein ${filtered.length} item(s) mile (total ${docs.length}).`,
      data: {
        total: docs.length,
        matched: filtered.length,
        items: filtered.slice(0, 25).map((d) => ({
          id: d.id,
          title: d.title || d.questionText || d.clusterLabel || d.id,
          classLevel: d.classLevel,
          status: d.status,
          verificationStatus: d.verificationStatus,
        })),
      },
    };
  }

  const q = normalizeTextForSimilarity(params.titleQuery || '');
  const target =
    (params.resourceId ? docs.find((d) => d.id === params.resourceId) : undefined) ??
    (q
      ? docs.find((d) =>
          normalizeTextForSimilarity(String(d.title || d.questionText || d.clusterLabel || '')).includes(q)
        )
      : undefined);

  if (!target || typeof target.id !== 'string') {
    return {
      ok: false,
      code: 'RESOURCE_NOT_FOUND',
      toolName: 'manage_content_lifecycle',
      executionMode: auth.mode,
      message: `Target ${params.resourceType} nahi mila. Exact title ya ID bataiye Sir.`,
    };
  }

  const nextDoc: Record<string, unknown> = { ...target };
  let changeSummary = '';
  if (params.action === 'publish') {
    nextDoc.status = 'published';
    if ('verificationStatus' in nextDoc) nextDoc.verificationStatus = 'verified';
    changeSummary = 'Published item';
  } else if (params.action === 'unpublish') {
    nextDoc.status = 'draft';
    changeSummary = 'Moved back to draft';
  } else if (params.action === 'verify') {
    if ('verificationStatus' in nextDoc) nextDoc.verificationStatus = 'verified';
    nextDoc.status = nextDoc.status === 'published' ? 'published' : 'verified';
    changeSummary = 'Marked verified';
  } else if (params.action === 'archive') {
    nextDoc.status = 'archived';
    changeSummary = 'Archived item safely';
  } else if (params.action === 'update_title' && params.newTitle?.trim()) {
    nextDoc.title = params.newTitle.trim().slice(0, 240);
    changeSummary = `Renamed to "${nextDoc.title}"`;
  } else {
    return {
      ok: false,
      code: 'INVALID_UPDATE',
      toolName: 'manage_content_lifecycle',
      executionMode: auth.mode,
      message: 'Valid update field provide kijiye Sir.',
    };
  }

  const revResourceType: ContentRevisionResourceType =
    params.resourceType === 'pdf_document' ||
    params.resourceType === 'pyq' ||
    params.resourceType === 'test'
      ? params.resourceType
      : 'note';

  const rev = await saveContentRevision(
    {
      resourceType: revResourceType,
      resourceId: target.id,
      title: String(target.title || target.questionText || target.id),
      changeSummary,
      editedByActor: 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      beforeSnapshotJson: JSON.stringify(target),
      afterSnapshotJson: JSON.stringify(nextDoc),
    },
    ctx.bearerToken
  );

  await firestoreCommitDocument({
    collectionName,
    docId: target.id,
    data: nextDoc,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: ctx.bearerToken!,
  });

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: `${params.resourceType}_${params.action}`,
      toolName: 'manage_content_lifecycle',
      executionMode: auth.mode,
      resourceType: params.resourceType,
      resourceId: target.id,
      summary: `${changeSummary}: "${String(target.title || target.id)}".`,
      reason: 'Autonomous content lifecycle management.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_content_lifecycle',
    executionMode: auth.mode,
    revisionId: rev.id,
    message: `Ji Sir, ${params.resourceType} "${String(target.title || target.id)}" update ho gaya — ${changeSummary}.`,
    data: { id: target.id, status: nextDoc.status, revisionId: rev.id },
  };
}

// ---------------------------------------------------------------------------
// 3. CURRICULUM MANAGEMENT (`manage_curriculum`)
// ---------------------------------------------------------------------------

const CURRICULUM_COLLECTIONS: Record<string, string> = {
  board: 'boards',
  class: 'classes',
  stream: 'streams',
  subject: 'subjects',
  chapter: 'chapters',
  topic: 'topics',
};

export async function toolManageCurriculum(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'list' | 'create' | 'update' | 'toggle_active';
    entity: 'board' | 'class' | 'stream' | 'subject' | 'chapter' | 'topic';
    entityId?: string;
    name?: string;
    code?: string;
    description?: string;
    classLevel?: number;
    boardId?: string;
    streamId?: string;
    subjectId?: string;
    chapterId?: string;
    chapterNumber?: number;
    orderIndex?: number;
    medium?: string;
    isActive?: boolean;
    status?: 'draft' | 'published' | 'archived';
  }
): Promise<ExtendedToolResult> {
  const auth = await authorizeToolInvocation({
    toolName: 'manage_curriculum',
    ctx,
    resourceType: params.entity,
    resourceId: params.entityId || 'list',
    isMutating: params.action !== 'list',
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_curriculum',
      executionMode: auth.mode,
    };
  }

  const colName = CURRICULUM_COLLECTIONS[params.entity] || 'subjects';
  if (!ctx.bearerToken || !getFirebaseConfig()) {
    return {
      ok: false,
      code: 'FIREBASE_UNAVAILABLE',
      toolName: 'manage_curriculum',
      executionMode: auth.mode,
      message: 'Live Firebase token unavailable to query curriculum records.',
    };
  }

  const docs = await firestoreListCollection<Record<string, unknown>>(colName, ctx.bearerToken, {
    limit: 200,
  }).catch(() => []);

  if (params.action === 'list') {
    const filtered = params.classLevel
      ? docs.filter((d) => d.classLevel === params.classLevel)
      : docs;
    return {
      ok: true,
      toolName: 'manage_curriculum',
      executionMode: auth.mode,
      message: `${params.entity} catalog mein ${filtered.length} record(s) hain.`,
      data: {
        entity: params.entity,
        count: filtered.length,
        items: filtered.slice(0, 30).map((d) => ({
          id: d.id,
          name: d.name || d.title || d.label || d.code || d.id,
          classLevel: d.classLevel,
          status: d.status,
          isActive: d.isActive,
        })),
      },
    };
  }

  if (params.action === 'create') {
    const title = (params.name || '').trim();
    if (!title) {
      return {
        ok: false,
        code: 'NAME_REQUIRED',
        toolName: 'manage_curriculum',
        executionMode: auth.mode,
        message: `Naya ${params.entity} create karne ke liye naam zaroori hai Sir.`,
      };
    }
    const id = createSafeId(params.entity.slice(0, 4), title);
    const classLevel: 10 | 12 = params.classLevel === 10 ? 10 : 12;
    const nowIso = new Date().toISOString();
    let payload: Record<string, unknown> = {
      id,
      status: params.status || 'published',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (params.entity === 'board') {
      payload = {
        ...payload,
        code: (params.code || title.slice(0, 8)).toUpperCase(),
        name: title,
        region: 'India',
        description: params.description || `${title} curriculum board`,
        availableClasses: [10, 12],
        isActive: true,
      };
    } else if (params.entity === 'stream') {
      payload = {
        ...payload,
        boardId: params.boardId || 'cbse',
        classLevel,
        name: title,
        slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: params.description || `${title} stream`,
      };
    } else if (params.entity === 'subject') {
      payload = {
        ...payload,
        boardId: params.boardId || 'cbse',
        classLevel,
        streamId: params.streamId || 'general',
        code: (params.code || title.slice(0, 6)).toUpperCase(),
        name: title,
        medium: params.medium || 'English',
        description: params.description || `${title} for Class ${classLevel}`,
        iconAssetId: '',
      };
    } else if (params.entity === 'chapter') {
      payload = {
        ...payload,
        boardId: params.boardId || 'cbse',
        classLevel,
        streamId: params.streamId || 'general',
        subjectId: params.subjectId || 'general',
        chapterNumber: Math.max(1, params.chapterNumber || docs.length + 1),
        title,
        description: params.description || '',
        learningObjectives: [],
      };
    } else if (params.entity === 'topic') {
      payload = {
        ...payload,
        subjectId: params.subjectId || 'general',
        chapterId: params.chapterId || 'general',
        orderIndex: Math.max(1, params.orderIndex || docs.length + 1),
        title,
        description: params.description || '',
      };
    } else {
      payload = {
        ...payload,
        boardId: params.boardId || 'cbse',
        classLevel,
        label: classLevel === 10 ? 'Class 10' : 'Class 12',
        description: params.description || '',
        isActive: true,
      };
    }

    await firestoreCommitDocument({
      collectionName: colName,
      docId: id,
      data: payload,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
    });
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: `curriculum_create_${params.entity}`,
        toolName: 'manage_curriculum',
        executionMode: auth.mode,
        resourceType: params.entity,
        resourceId: id,
        summary: `Created ${params.entity} "${title}".`,
        reason: 'Autonomous curriculum management.',
        approvalStatus: 'approved',
        outcome: 'success',
      },
      ctx.bearerToken
    );
    return {
      ok: true,
      toolName: 'manage_curriculum',
      executionMode: auth.mode,
      message: `Ji Sir, ${params.entity} "${title}" create ho gaya.`,
      data: { id, entity: params.entity, item: payload },
    };
  }

  // update / toggle_active
  const target =
    (params.entityId ? docs.find((d) => d.id === params.entityId) : undefined) ??
    (params.name
      ? docs.find((d) =>
          normalizeTextForSimilarity(String(d.name || d.title || d.label || '')).includes(
            normalizeTextForSimilarity(params.name!)
          )
        )
      : undefined);

  if (!target || typeof target.id !== 'string') {
    return {
      ok: false,
      code: 'NOT_FOUND',
      toolName: 'manage_curriculum',
      executionMode: auth.mode,
      message: `Target ${params.entity} nahi mila.`,
    };
  }

  const nextDoc: Record<string, unknown> = { ...target };
  if (params.action === 'toggle_active') {
    if (typeof params.isActive === 'boolean') nextDoc.isActive = params.isActive;
    else if (typeof target.isActive === 'boolean') nextDoc.isActive = !target.isActive;
    if (params.status) nextDoc.status = params.status;
  } else {
    if (params.name?.trim()) {
      if ('name' in target) nextDoc.name = params.name.trim();
      if ('title' in target) nextDoc.title = params.name.trim();
    }
    if (params.description !== undefined) nextDoc.description = params.description;
    if (params.status) nextDoc.status = params.status;
  }

  await firestoreCommitDocument({
    collectionName: colName,
    docId: target.id,
    data: nextDoc,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: ctx.bearerToken,
  });

  return {
    ok: true,
    toolName: 'manage_curriculum',
    executionMode: auth.mode,
    message: `Ji Sir, ${params.entity} "${String(target.name || target.title || target.id)}" update ho gaya.`,
    data: { id: target.id, item: nextDoc },
  };
}

// ---------------------------------------------------------------------------
// 4. AUDIO LESSONS (`manage_audio_lessons`)
// ---------------------------------------------------------------------------

export async function toolManageAudioLessons(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'list' | 'create_draft' | 'publish' | 'archive';
    audioId?: string;
    title?: string;
    transcriptText?: string;
    classLevel?: number;
    boardId?: string;
    streamId?: string;
    subjectId?: string;
    chapterId?: string;
    language?: string;
  }
): Promise<ExtendedToolResult> {
  const auth = await authorizeToolInvocation({
    toolName: 'manage_audio_lessons',
    ctx,
    resourceType: 'audio_content',
    resourceId: params.audioId || 'catalog',
    isMutating: params.action !== 'list',
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_audio_lessons',
      executionMode: auth.mode,
    };
  }

  if (!ctx.bearerToken || !getFirebaseConfig()) {
    return {
      ok: false,
      code: 'FIREBASE_UNAVAILABLE',
      toolName: 'manage_audio_lessons',
      executionMode: auth.mode,
      message: 'Live Firebase connection unavailable for audio lessons.',
    };
  }

  const list = await firestoreListCollection<AudioContentItem>('audio_content', ctx.bearerToken, {
    limit: 150,
  }).catch(() => []);

  if (params.action === 'list') {
    return {
      ok: true,
      toolName: 'manage_audio_lessons',
      executionMode: auth.mode,
      message: `Audio Library mein ${list.length} lesson(s) hain.`,
      data: {
        count: list.length,
        lessons: list.slice(0, 25).map((a) => ({
          id: a.id,
          title: a.title,
          classLevel: a.classLevel,
          status: a.status,
          language: a.languageCode,
        })),
      },
    };
  }

  if (params.action === 'create_draft') {
    const title = (params.title || 'New Audio Lesson Draft').trim();
    const id = createSafeId('audio', title);
    const nowIso = new Date().toISOString();
    const doc = {
      id,
      boardId: params.boardId || 'cbse',
      classLevel: (params.classLevel === 10 ? 10 : 12) as 10 | 12,
      streamId: params.streamId || 'general',
      subjectId: params.subjectId || 'general',
      chapterId: params.chapterId || '',
      title,
      language: params.language || 'Hindi',
      audioAssetId: '',
      durationSeconds: 0,
      transcriptText: (params.transcriptText || '').slice(0, 40000),
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await firestoreCommitDocument({
      collectionName: 'audio_content',
      docId: id,
      data: doc,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
    });
    return {
      ok: true,
      toolName: 'manage_audio_lessons',
      executionMode: auth.mode,
      message: `Ji Sir, audio lesson draft "${title}" create kar diya gaya hai.`,
      data: { lesson: doc },
    };
  }

  const target =
    (params.audioId ? list.find((a) => a.id === params.audioId) : undefined) ??
    (params.title
      ? list.find((a) =>
          normalizeTextForSimilarity(a.title).includes(normalizeTextForSimilarity(params.title!))
        )
      : undefined);

  if (!target) {
    return {
      ok: false,
      code: 'AUDIO_NOT_FOUND',
      toolName: 'manage_audio_lessons',
      executionMode: auth.mode,
      message: 'Target audio lesson nahi mila.',
    };
  }

  const nextStatus = params.action === 'publish' ? 'published' : 'archived';
  const nextDoc = { ...target, status: nextStatus };
  await firestoreCommitDocument({
    collectionName: 'audio_content',
    docId: target.id,
    data: nextDoc as unknown as Record<string, unknown>,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: ctx.bearerToken,
  });

  return {
    ok: true,
    toolName: 'manage_audio_lessons',
    executionMode: auth.mode,
    message: `Ji Sir, audio lesson "${target.title}" ab "${nextStatus}" ho gaya.`,
    data: { id: target.id, status: nextStatus },
  };
}

// ---------------------------------------------------------------------------
// 5. SAFE NON-SECURITY APP SETTINGS (`manage_app_settings`)
// ---------------------------------------------------------------------------

export async function toolManageAppSettings(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'read' | 'update';
    patch?: Record<string, unknown>;
  }
): Promise<ExtendedToolResult> {
  const auth = await authorizeToolInvocation({
    toolName: 'manage_app_settings',
    ctx,
    resourceType: 'app_settings',
    resourceId: 'global',
    isMutating: params.action === 'update',
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_app_settings',
      executionMode: auth.mode,
    };
  }

  // Always guard forbidden security/secret keys BEFORE checking Firebase availability
  if (params.action === 'update') {
    const patch = params.patch ?? {};
    const blocked = Object.keys(patch).filter(isForbiddenSettingKey);
    if (blocked.length > 0) {
      await appendAiAdminAuditLog(
        {
          actorType: ctx.actorType ?? 'vidya_ai_admin',
          actorUid: ctx.adminUid,
          actorEmail: ctx.adminEmail,
          action: 'blocked_security_settings_patch',
          toolName: 'manage_app_settings',
          executionMode: 'restricted',
          resourceType: 'app_settings',
          resourceId: 'global',
          summary: `Blocked security setting keys: ${blocked.join(', ')}.`,
          reason: 'Security settings cannot be modified by AI.',
          approvalStatus: 'blocked',
          outcome: 'blocked',
        },
        ctx.bearerToken
      );
      return {
        ok: false,
        code: 'AI_RESTRICTED_ACTION',
        toolName: 'manage_app_settings',
        executionMode: 'restricted',
        message: `Sir, security/auth keys (${blocked.join(', ')}) safety policy se locked hain. Sirf safe UI/academic settings change ho sakti hain.`,
      };
    }
  }

  if (!ctx.bearerToken || !getFirebaseConfig()) {
    return {
      ok: false,
      code: 'FIREBASE_UNAVAILABLE',
      toolName: 'manage_app_settings',
      executionMode: auth.mode,
      message: 'Live Firebase connection unavailable to read/update app settings.',
    };
  }

  const existing =
    (await firestoreGetDocument<AppSettingsRecord>('app_settings', 'global', ctx.bearerToken).catch(
      () => null
    )) ?? null;

  if (params.action === 'read') {
    const safeView: Record<string, unknown> = {};
    if (existing) {
      for (const [k, v] of Object.entries(existing)) {
        if (!isForbiddenSettingKey(k)) safeView[k] = v;
      }
    }
    return {
      ok: true,
      toolName: 'manage_app_settings',
      executionMode: auth.mode,
      message: existing
        ? 'Current non-security App Settings load kar li gayi hain.'
        : 'Global app settings document abhi create nahi hua hai.',
      data: { settings: safeView },
    };
  }

  const patch = params.patch ?? {};

  const nextDoc: Record<string, unknown> = {
    ...(existing ?? { id: 'global' }),
    ...patch,
    id: 'global',
    updatedByUid: ctx.adminUid,
  };

  const rev = await saveContentRevision(
    {
      resourceType: 'announcement',
      resourceId: 'app_settings_global',
      title: 'Global App Settings (Safe)',
      changeSummary: `Updated fields: ${Object.keys(patch).join(', ')}`,
      editedByActor: 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      beforeSnapshotJson: JSON.stringify(existing ?? {}),
      afterSnapshotJson: JSON.stringify(nextDoc),
    },
    ctx.bearerToken
  );

  await firestoreCommitDocument({
    collectionName: 'app_settings',
    docId: 'global',
    data: nextDoc,
    isCreate: !existing,
    includeUpdatedAtServerTime: true,
    bearerToken: ctx.bearerToken,
  });

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'update_safe_app_settings',
      toolName: 'manage_app_settings',
      executionMode: auth.mode,
      resourceType: 'app_settings',
      resourceId: 'global',
      summary: `Updated non-security app settings: ${Object.keys(patch).join(', ')}.`,
      reason: 'Autonomous safe settings management.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_app_settings',
    executionMode: auth.mode,
    revisionId: rev.id,
    message: `Ji Sir, safe app settings update ho gayi hain (${Object.keys(patch).join(', ')}).`,
    data: { settings: nextDoc },
  };
}

// ---------------------------------------------------------------------------
// 6. SAFE STUDENT MANAGEMENT (`manage_students_safe`)
// ---------------------------------------------------------------------------

export async function toolManageStudentsSafe(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'list_redacted' | 'lookup' | 'set_status' | 'export_pii' | 'delete';
    query?: string;
    classLevel?: number;
    uid?: string;
    accountStatus?: 'active' | 'suspended';
  }
): Promise<ExtendedToolResult> {
  if (params.action === 'export_pii' || params.action === 'delete') {
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: `blocked_student_${params.action}`,
        toolName: 'manage_students_safe',
        executionMode: 'restricted',
        resourceType: 'students',
        resourceId: params.uid || 'bulk',
        summary: `Blocked restricted student operation (${params.action}).`,
        reason: 'Bulk PII exports and permanent student deletion are always blocked.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      ctx.bearerToken
    );
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_students_safe',
      executionMode: 'restricted',
      message:
        'Sir, bulk student personal data export ya permanent delete security policy se blocked hai. Main account status active/suspended kar sakta hoon ya redacted summary dikha sakta hoon.',
    };
  }

  const auth = await authorizeToolInvocation({
    toolName: 'manage_students_safe',
    ctx,
    resourceType: 'students',
    resourceId: params.uid || 'safe_ops',
    isMutating: params.action === 'set_status',
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_students_safe',
      executionMode: auth.mode,
    };
  }

  const records: Array<Partial<StudentAccountRecord>> = ctx.studentSummariesOverride
    ? ctx.studentSummariesOverride
    : ctx.bearerToken && getFirebaseConfig()
    ? await firestoreListCollection<StudentAccountRecord>('students', ctx.bearerToken, {
        limit: 300,
      }).catch(() => [])
    : [];

  const toRedacted = (s: Partial<StudentAccountRecord>) => ({
    uid: s.uid,
    fullName: s.fullName || 'Student',
    maskedEmail: maskEmailAddress(s.email),
    boardId: s.boardId,
    classLevel: s.classLevel,
    streamId: s.streamId,
    preferredMode: s.preferredMode,
    accountStatus: s.accountStatus || 'active',
  });

  if (params.action === 'list_redacted' || params.action === 'lookup') {
    const q = normalizeTextForSimilarity(params.query || '');
    const filtered = records.filter((r) => {
      if (params.classLevel && (params.classLevel === 10 || params.classLevel === 12)) {
        if (r.classLevel !== params.classLevel) return false;
      }
      if (q) {
        const hay = normalizeTextForSimilarity(`${r.fullName || ''} ${r.boardId || ''} ${r.uid || ''}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return {
      ok: true,
      toolName: 'manage_students_safe',
      executionMode: auth.mode,
      message: `${filtered.length} student record(s) mile (personal email/phone masked hain).`,
      data: {
        total: records.length,
        matched: filtered.length,
        students: filtered.slice(0, params.action === 'lookup' ? 5 : 20).map(toRedacted),
        piiRedacted: true,
      },
    };
  }

  // set_status (non-destructive active / suspended)
  if (!params.uid || !params.accountStatus) {
    return {
      ok: false,
      code: 'UID_AND_STATUS_REQUIRED',
      toolName: 'manage_students_safe',
      executionMode: auth.mode,
      message: 'Student status update karne ke liye uid aur status (active/suspended) zaroori hai.',
    };
  }

  if (ctx.bearerToken && getFirebaseConfig()) {
    const doc = await firestoreGetDocument<StudentAccountRecord>('students', params.uid, ctx.bearerToken);
    if (!doc) {
      return {
        ok: false,
        code: 'STUDENT_NOT_FOUND',
        toolName: 'manage_students_safe',
        executionMode: auth.mode,
        message: 'Student record nahi mila.',
      };
    }
    const nextDoc = { ...doc, accountStatus: params.accountStatus };
    await firestoreCommitDocument({
      collectionName: 'students',
      docId: params.uid,
      data: nextDoc as unknown as Record<string, unknown>,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
    });
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'student_status_change',
      toolName: 'manage_students_safe',
      executionMode: auth.mode,
      resourceType: 'student',
      resourceId: params.uid,
      summary: `Updated student ${params.uid} account status to "${params.accountStatus}".`,
      reason: 'Safe non-destructive student management.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_students_safe',
    executionMode: auth.mode,
    message: `Ji Sir, student account "${params.uid}" ab "${params.accountStatus}" kar diya gaya hai.`,
    data: { uid: params.uid, accountStatus: params.accountStatus },
  };
}

// ---------------------------------------------------------------------------
// 7. SAFE TEAM MANAGEMENT (`manage_team_safe`)
// ---------------------------------------------------------------------------

export async function toolManageTeamSafe(
  ctx: AiAdminExecutionContext,
  params: {
    action: 'list_roster' | 'summary' | 'set_status' | 'escalate_role' | 'delete';
    uid?: string;
    emailQuery?: string;
    status?: 'active' | 'suspended';
  }
): Promise<ExtendedToolResult> {
  if (params.action === 'escalate_role' || params.action === 'delete') {
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: `blocked_team_${params.action}`,
        toolName: 'manage_team_safe',
        executionMode: 'restricted',
        resourceType: 'admins',
        resourceId: params.uid || 'unknown',
        summary: `Blocked restricted admin team action (${params.action}).`,
        reason: 'Role escalation and permanent admin deletion are strictly blocked.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      ctx.bearerToken
    );
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_team_safe',
      executionMode: 'restricted',
      message:
        'Sir, Admin role escalation (jaise super_admin banana) ya permanent deletion security policy se blocked hai.',
    };
  }

  const auth = await authorizeToolInvocation({
    toolName: 'manage_team_safe',
    ctx,
    resourceType: 'admins',
    resourceId: params.uid || 'roster',
    isMutating: params.action === 'set_status',
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_team_safe',
      executionMode: auth.mode,
    };
  }

  if (
    params.action === 'set_status' &&
    params.status === 'suspended' &&
    (params.uid === ctx.adminUid ||
      ((ctx as { teamMembersOverride?: Array<{ uid: string; email?: string; role?: string }> }).teamMembersOverride ?? []).some(
        (m) =>
          m.uid === params.uid &&
          (m.role === 'super_admin' || (m.email || '').toLowerCase() === 'did78994@gmail.com')
      ))
  ) {
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_team_safe',
      executionMode: 'restricted',
      message: 'Sir, Platform Owner ya super_admin account ko suspend karna security policy se blocked hai.',
    };
  }

  if (!ctx.bearerToken || !getFirebaseConfig()) {
    return {
      ok: false,
      code: 'FIREBASE_UNAVAILABLE',
      toolName: 'manage_team_safe',
      executionMode: auth.mode,
      message: 'Live Firebase token unavailable to inspect Admin team roster.',
    };
  }

  const admins = await firestoreListCollection<AdminUserProfile>('admins', ctx.bearerToken, {
    limit: 100,
  }).catch(() => []);

  if (params.action === 'list_roster' || params.action === 'summary') {
    const roleCounts: Record<string, number> = {};
    for (const a of admins) roleCounts[a.role] = (roleCounts[a.role] || 0) + 1;
    return {
      ok: true,
      toolName: 'manage_team_safe',
      executionMode: auth.mode,
      message: `Admin Team mein ${admins.length} member(s) hain (${admins.filter((a) => a.status === 'active').length} active).`,
      data: {
        total: admins.length,
        activeCount: admins.filter((a) => a.status === 'active').length,
        roleCounts,
        roster: admins.map((a) => ({
          uid: a.uid,
          fullName: a.fullName,
          maskedEmail: maskEmailAddress(a.email),
          role: a.role,
          status: a.status,
        })),
      },
    };
  }

  // set_status — strictly protect owner & super_admin accounts from AI suspension
  const target =
    (params.uid ? admins.find((a) => a.uid === params.uid) : undefined) ??
    (params.emailQuery
      ? admins.find((a) => a.email.toLowerCase().includes(params.emailQuery!.toLowerCase()))
      : undefined);

  if (!target) {
    return {
      ok: false,
      code: 'ADMIN_NOT_FOUND',
      toolName: 'manage_team_safe',
      executionMode: auth.mode,
      message: 'Target admin team member nahi mila.',
    };
  }

  if (
    target.email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL ||
    target.role === 'super_admin'
  ) {
    return {
      ok: false,
      code: 'AI_RESTRICTED_ACTION',
      toolName: 'manage_team_safe',
      executionMode: 'restricted',
      message: 'Sir, Owner ya super_admin account ka status AI change nahi kar sakta.',
    };
  }

  const nextStatus = params.status || 'suspended';
  const nextDoc = { ...target, status: nextStatus };
  await firestoreCommitDocument({
    collectionName: 'admins',
    docId: target.uid,
    data: nextDoc as unknown as Record<string, unknown>,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: ctx.bearerToken,
  });

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'team_member_status_update',
      toolName: 'manage_team_safe',
      executionMode: auth.mode,
      resourceType: 'admin',
      resourceId: target.uid,
      summary: `Updated team member ${target.fullName} status -> ${nextStatus}.`,
      reason: 'Safe non-escalation team management.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_team_safe',
    executionMode: auth.mode,
    message: `Ji Sir, team member "${target.fullName}" ka status ab "${nextStatus}" kar diya gaya hai.`,
    data: { uid: target.uid, status: nextStatus },
  };
}

// ---------------------------------------------------------------------------
// 8. ONE-CLICK UNDO / REVISION ROLLBACK (`undo_last_action`)
// ---------------------------------------------------------------------------

export async function toolUndoLastAction(
  ctx: AiAdminExecutionContext,
  params: { revisionId?: string } = {}
): Promise<ExtendedToolResult> {
  const revisions = listContentRevisions(10);
  const targetRev = params.revisionId
    ? revisions.find((r) => r.id === params.revisionId)
    : revisions[0];

  if (!targetRev) {
    return {
      ok: false,
      code: 'NO_REVISION',
      toolName: 'undo_last_action',
      executionMode: 'automatic',
      message: 'Undo karne ke liye koi recent revision snapshot nahi mila Sir.',
    };
  }

  // Handle safe video settings / app settings rollback cleanly
  if (targetRev.resourceId === 'video_system_settings') {
    const before = JSON.parse(targetRev.beforeSnapshotJson) as Record<string, unknown>;
    updateVideoSystemSettings(before as never, ctx.adminUid);
    return {
      ok: true,
      toolName: 'undo_last_action',
      executionMode: 'automatic',
      message: 'Ji Sir, Video System Settings pichhle snapshot par restore kar di gayi hain.',
      data: { restoredRevisionId: targetRev.id },
    };
  }

  if (targetRev.resourceId === 'app_settings_global' && ctx.bearerToken && getFirebaseConfig()) {
    const before = JSON.parse(targetRev.beforeSnapshotJson) as Record<string, unknown>;
    await firestoreCommitDocument({
      collectionName: 'app_settings',
      docId: 'global',
      data: { ...before, id: 'global', updatedByUid: ctx.adminUid },
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
    });
    return {
      ok: true,
      toolName: 'undo_last_action',
      executionMode: 'automatic',
      message: 'Ji Sir, Global App Settings pichhle snapshot par restore kar di gayi hain.',
      data: { restoredRevisionId: targetRev.id },
    };
  }

  const out = await toolRestoreContentRevision(ctx, targetRev.id);
  return {
    ...out,
    toolName: 'undo_last_action' as AiAdminToolName,
  };
}
