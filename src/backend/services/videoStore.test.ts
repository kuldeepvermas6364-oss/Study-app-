import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  __resetVideoStoreForTests,
  addOrUpdateSubtitleTrack,
  appendVideoAuditLog,
  applyImageCropNonDestructive,
  assignMediaImageToTarget,
  cancelProcessingJob,
  cancelUploadSession,
  computeVideoSystemHealth,
  countActiveUploadSessionsForAdmin,
  createUploadSession,
  executeVideoProcessingPipeline,
  findVideoByIdempotencyKey,
  getVideoById,
  getVideoDeletionImpactSummary,
  getVideoQualityConfig,
  getVideoSystemSettings,
  handleCloudinaryWebhookNotification,
  listAllPlaylists,
  listVideoAuditLogs,
  listWatchProgressForStudent,
  recordVideoAnalyticsEvent,
  registerUploadedVideoAndQueueProcessing,
  safeDeleteVideoWithPolicy,
  saveStudentVideoProgress,
  tickScheduledVideosAndPlaylists,
  transitionVideoPublishStatus,
  updateVideoQualityConfig,
  updateVideoSystemSettings,
  upsertMediaImageRecord,
  upsertPlaylistRecord,
} from './videoStore.ts';
import { verifyCloudinaryWebhookSignature } from './cloudinaryService.ts';
import {
  createSignedPlaybackToken,
  verifySignedPlaybackToken,
} from './videoStreamTokenService.ts';
import {
  selectDeviceAwareAdaptiveQuality,
  validateUploadAgainstSystemSettings,
} from '../../shared/domain/videoSecurity.ts';

test('videoStore: register, execute pipeline without upscaling, and block publish without readiness', async () => {
  __resetVideoStoreForTests();

  const { video, job } = registerUploadedVideoAndQueueProcessing({
    title: 'Electrostatics Lecture 01',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_vid_01',
    fileName: 'electrostatics_01.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_vid_01',
    width: 1280,
    height: 720,
    durationSeconds: 640,
    fileSizeBytes: 18_500_000,
    uploadedByUid: 'admin-1',
  });

  // Before processing finishes, publish must be rejected honestly
  const blockedPublish = transitionVideoPublishStatus({
    videoId: video.id,
    targetStatus: 'published',
  });
  assert.equal(blockedPublish.ok, false);

  const completedJob = await executeVideoProcessingPipeline({
    videoId: video.id,
    jobId: job.id,
  });
  assert.equal(completedJob?.state, 'ready');

  const readyVideo = getVideoById(video.id)!;
  assert.equal(readyVideo.status, 'ready_for_review');
  // Must NOT upscale a 720p video to 1080p
  assert.ok(readyVideo.renditions.every((r) => r.height <= 720));
  assert.ok(readyVideo.renditions.some((r) => r.quality === '720p'));

  // Publish without thumbnail must also be blocked until thumbnail is set
  const blockedNoThumb = transitionVideoPublishStatus({
    videoId: video.id,
    targetStatus: 'published',
  });
  assert.equal(blockedNoThumb.ok, false);

  readyVideo.thumbnailUrl = '/api/files/ast_thumb_01';

  // Now publish succeeds
  const published = transitionVideoPublishStatus({
    videoId: video.id,
    targetStatus: 'published',
  });
  assert.equal(published.ok, true);
  assert.equal(published.video?.status, 'published');
});

test('videoStore: SRT to WebVTT conversion, image crop assignment, playlist linking, and scheduled tick', async () => {
  __resetVideoStoreForTests();

  const { video, job } = registerUploadedVideoAndQueueProcessing({
    title: 'Optics Lecture 02',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-9',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_vid_02',
    fileName: 'optics_02.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_vid_02',
    width: 1920,
    height: 1080,
    durationSeconds: 900,
    fileSizeBytes: 32_000_000,
    uploadedByUid: 'admin-1',
  });
  await executeVideoProcessingPipeline({ videoId: video.id, jobId: job.id });

  const subRes = addOrUpdateSubtitleTrack(video.id, {
    languageCode: 'hi',
    label: 'Hindi',
    fileName: 'optics_hi.srt',
    rawContent: '1\n00:00:01,000 --> 00:00:04,500\nNamaste students\n',
  });
  assert.equal(subRes.ok, true);
  assert.ok(subRes.track?.contentVtt.startsWith('WEBVTT'));

  const img = upsertMediaImageRecord({
    assetId: 'ast_img_1',
    name: 'Optics Thumb',
    fileName: 'optics.jpg',
    fileType: 'image/jpeg',
    folder: 'thumbnails',
    altText: 'Optics lecture thumbnail',
    tags: ['optics'],
    storageProvider: 'firestore_chunked',
    storageUrl: '/api/files/ast_img_1',
    width: 1280,
    height: 720,
    byteSize: 42000,
    uploadedByUid: 'admin-1',
  });
  const cropped = applyImageCropNonDestructive(img.id, {
    xPercent: 5,
    yPercent: 5,
    widthPercent: 90,
    heightPercent: 90,
    aspectRatio: '16:9',
    zoom: 1,
  });
  assert.equal(cropped?.cropConfig?.aspectRatio, '16:9');
  const assigned = assignMediaImageToTarget({
    imageId: img.id,
    targetType: 'video',
    targetId: video.id,
  });
  assert.equal(assigned.ok, true);
  assert.equal(getVideoById(video.id)?.thumbnailAssetId, 'ast_img_1');

  const pl = upsertPlaylistRecord({
    title: 'Ray Optics Full Chapter',
    description: 'Complete series',
    thumbnailUrl: '/api/files/ast_img_1',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    videoIds: [video.id],
    status: 'scheduled',
    visibility: 'logged_in_students',
    scheduledForUtc: new Date(Date.now() - 60_000).toISOString(),
    createdByUid: 'admin-1',
  });
  assert.ok(getVideoById(video.id)?.playlistIds.includes(pl.id));

  const pastUtc = new Date(Date.now() - 60_000).toISOString();
  const schedRes = transitionVideoPublishStatus({
    videoId: video.id,
    targetStatus: 'scheduled',
    scheduledForUtc: pastUtc,
    scheduledIstLabel: 'Past IST Slot',
  });
  assert.equal(schedRes.ok, true);

  const tick = tickScheduledVideosAndPlaylists(new Date());
  assert.ok(tick.publishedVideos.includes(video.id));
  assert.ok(tick.publishedPlaylists.includes(pl.id));
  assert.equal(getVideoById(video.id)?.status, 'published');
  assert.equal(listAllPlaylists()[0].status, 'published');
});

test('videoStore: view deduplication, student resume progress, job cancel, and Cloudinary webhook verification', async () => {
  __resetVideoStoreForTests();

  const { video, job } = registerUploadedVideoAndQueueProcessing({
    title: 'Chemical Kinetics',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-chem',
    chapterId: 'ch-4',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_vid_03',
    fileName: 'kinetics.mp4',
    mimeType: 'video/mp4',
    cloudinaryPublicId: 'vidyasetu/video/2026/ast_vid_03',
    originalPlaybackUrl: '/api/files/ast_vid_03',
    width: 1280,
    height: 720,
    durationSeconds: 300,
    fileSizeBytes: 12_000_000,
    uploadedByUid: 'admin-1',
  });

  // Immediate cancel on pending/uploaded job works
  const cancelled = cancelProcessingJob(job.id);
  assert.equal(cancelled?.state, 'failed');

  // Re-evaluate view deduplication within 30 minutes
  const v1 = recordVideoAnalyticsEvent({
    studentId: 'stu-1',
    videoId: video.id,
    eventType: 'view_start',
  });
  assert.equal(v1.countedNewView, true);

  const v2 = recordVideoAnalyticsEvent({
    studentId: 'stu-1',
    videoId: video.id,
    eventType: 'view_start',
  });
  assert.equal(v2.countedNewView, false);
  assert.equal(getVideoById(video.id)?.viewCount, 1);

  const progress = saveStudentVideoProgress({
    studentId: 'stu-1',
    videoId: video.id,
    lastPositionSeconds: 145,
    totalDurationSeconds: 300,
    playbackSpeedUsed: 1.25,
    lastQualityUsed: '720p',
  });
  assert.equal(progress?.watchPercentage, 48);
  assert.equal(listWatchProgressForStudent('stu-1')[0].playbackSpeedUsed, 1.25);

  // Webhook notification verification
  const webhookRes = handleCloudinaryWebhookNotification({
    public_id: 'vidyasetu/video/2026/ast_vid_03',
    width: 1920,
    height: 1080,
    duration: 305,
  });
  assert.equal(webhookRes.matched, true);
  assert.equal(getVideoById(video.id)?.technical.resolutionLabel, '1080p Full HD');

  // Verify signature validation returns false without credentials and true with matching SHA-1
  const prevCloud = process.env.CLOUDINARY_CLOUD_NAME;
  const prevKey = process.env.CLOUDINARY_API_KEY;
  const prevSec = process.env.CLOUDINARY_API_SECRET;
  process.env.CLOUDINARY_CLOUD_NAME = 'demo_cloud';
  process.env.CLOUDINARY_API_KEY = 'demo_key';
  process.env.CLOUDINARY_API_SECRET = 'demo_secret';

  const rawBody = '{"public_id":"vidyasetu/video/2026/ast_vid_03"}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHash('sha1').update(`${rawBody}${ts}demo_secret`).digest('hex');
  assert.equal(verifyCloudinaryWebhookSignature(rawBody, ts, sig), true);
  assert.equal(verifyCloudinaryWebhookSignature(rawBody, ts, 'badhex'), false);

  const staleTs = '1765000000';
  const staleSig = crypto.createHash('sha1').update(`${rawBody}${staleTs}demo_secret`).digest('hex');
  assert.equal(verifyCloudinaryWebhookSignature(rawBody, staleTs, staleSig), false);

  if (prevCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
  else process.env.CLOUDINARY_CLOUD_NAME = prevCloud;
  if (prevKey === undefined) delete process.env.CLOUDINARY_API_KEY;
  else process.env.CLOUDINARY_API_KEY = prevKey;
  if (prevSec === undefined) delete process.env.CLOUDINARY_API_SECRET;
  else process.env.CLOUDINARY_API_SECRET = prevSec;
});

test('Part 15-16: systemSettings syncs bidirectionally with qualityConfig, enforces upload settings & idempotency', () => {
  __resetVideoStoreForTests();

  const updatedSys = updateVideoSystemSettings(
    {
      upload: {
        ...getVideoSystemSettings().upload,
        allowedFormats: ['mp4'],
        maxUploadSizeMb: 25,
        maxConcurrentUploadsPerAdmin: 1,
        allowMultiUpload: false,
      },
      quality: {
        ...getVideoSystemSettings().quality,
        defaultQualityPolicy: '720p',
        maxProcessingResolution: '720p',
        mobileQualityCeiling: '480p',
      },
    },
    'admin-super'
  );

  assert.equal(updatedSys.upload.maxUploadSizeMb, 25);
  // Synced into VideoQualityConfig
  assert.equal(getVideoQualityConfig().defaultQualityPolicy, '720p');
  assert.equal(getVideoQualityConfig().maxProcessingResolution, '720p');

  // Reverse sync from updateVideoQualityConfig into systemSettings
  updateVideoQualityConfig({ defaultQualityPolicy: '480p' }, 'admin-vm');
  assert.equal(getVideoSystemSettings().quality.defaultQualityPolicy, '480p');

  // Validate upload against settings
  const badFormat = validateUploadAgainstSystemSettings({
    kind: 'video',
    fileName: 'lecture.mkv',
    mimeType: 'video/x-matroska',
    byteSize: 2_000_000,
    adminRole: 'editor',
    cloudinaryEnabled: true,
    settings: getVideoSystemSettings(),
  });
  assert.equal(badFormat.valid, false);
  assert.match(badFormat.reason || '', /\.mkv/i);

  const tooBig = validateUploadAgainstSystemSettings({
    kind: 'video',
    fileName: 'lecture.mp4',
    mimeType: 'video/mp4',
    byteSize: 30 * 1024 * 1024,
    adminRole: 'editor',
    cloudinaryEnabled: true,
    settings: getVideoSystemSettings(),
  });
  assert.equal(tooBig.valid, false);

  const batchBlocked = validateUploadAgainstSystemSettings({
    kind: 'video',
    fileName: 'lecture.mp4',
    mimeType: 'video/mp4',
    byteSize: 5 * 1024 * 1024,
    adminRole: 'editor',
    cloudinaryEnabled: true,
    settings: getVideoSystemSettings(),
    isBatchItem: true,
  });
  assert.equal(batchBlocked.valid, false);

  // Upload session lifecycle + concurrent limit
  const sess = createUploadSession({
    assetId: 'ast_s1',
    kind: 'video',
    fileName: 'lecture.mp4',
    byteSize: 5_000_000,
    adminUid: 'admin-editor',
    mode: 'firestore_chunked',
    idempotencyKey: 'idem-001',
  });
  assert.equal(countActiveUploadSessionsForAdmin('admin-editor'), 1);

  const concurrentBlocked = validateUploadAgainstSystemSettings({
    kind: 'video',
    fileName: 'lecture2.mp4',
    mimeType: 'video/mp4',
    byteSize: 5_000_000,
    adminRole: 'editor',
    cloudinaryEnabled: false,
    settings: getVideoSystemSettings(),
    activeUploadSessionsForAdmin: countActiveUploadSessionsForAdmin('admin-editor'),
  });
  assert.equal(concurrentBlocked.valid, false);

  const cancelled = cancelUploadSession(sess.sessionId, 'admin-editor');
  assert.equal(cancelled?.status, 'cancelled');
  assert.equal(countActiveUploadSessionsForAdmin('admin-editor'), 0);

  // Idempotent video registration
  const reg1 = registerUploadedVideoAndQueueProcessing({
    idempotencyKey: 'idem-video-xyz',
    title: 'Idempotent Lecture',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_idem_1',
    fileName: 'idem.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_idem_1',
    fileSizeBytes: 5_000_000,
    uploadedByUid: 'admin-1',
  });
  const reg2 = registerUploadedVideoAndQueueProcessing({
    idempotencyKey: 'idem-video-xyz',
    title: 'Idempotent Lecture Retry',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_idem_1',
    fileName: 'idem.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_idem_1',
    fileSizeBytes: 5_000_000,
    uploadedByUid: 'admin-1',
  });
  assert.equal(reg1.video.id, reg2.video.id);
  assert.equal(reg2.deduplicated, true);
  assert.equal(findVideoByIdempotencyKey('idem-video-xyz')?.id, reg1.video.id);
});

test('Part 15 & 17: safe deletion policy, audit secret redaction, signed URL verification, health & device quality selection', () => {
  __resetVideoStoreForTests();

  updateVideoSystemSettings(
    {
      general: {
        ...getVideoSystemSettings().general,
        deletionPolicy: 'archive_first',
      },
    },
    'super-1'
  );

  const { video } = registerUploadedVideoAndQueueProcessing({
    title: 'Thermodynamics Part 1',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-12',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_thermo_1',
    fileName: 'thermo.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_thermo_1',
    fileSizeBytes: 8_000_000,
    uploadedByUid: 'admin-1',
  });

  const pl = upsertPlaylistRecord({
    title: 'Physics Playlist',
    description: 'Thermo',
    thumbnailUrl: '/thumb.jpg',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    videoIds: [video.id],
    status: 'draft',
    visibility: 'logged_in_students',
    createdByUid: 'admin-1',
  });
  saveStudentVideoProgress({
    studentId: 'stu-9',
    videoId: video.id,
    lastPositionSeconds: 40,
    totalDurationSeconds: 100,
  });

  const impact = getVideoDeletionImpactSummary(video.id)!;
  assert.equal(impact.linkedPlaylistCount, 1);
  assert.equal(impact.watchProgressCount, 1);
  assert.equal(impact.requiresArchiveFirst, true);

  // Direct delete blocked under archive_first
  const blocked = safeDeleteVideoWithPolicy(video.id);
  assert.equal(blocked.ok, false);

  // Archive first succeeds
  const archived = safeDeleteVideoWithPolicy(video.id, { archiveOnly: true });
  assert.equal(archived.ok, true);
  assert.equal(archived.archivedOnly, true);
  assert.equal(getVideoById(video.id)?.status, 'archived');

  // Now permanent delete succeeds with cascade cleanup on playlist & progress
  const deleted = safeDeleteVideoWithPolicy(video.id);
  assert.equal(deleted.ok, true);
  assert.equal(getVideoById(video.id), null);
  assert.equal(
    listAllPlaylists().find((p) => p.id === pl.id)?.videoIds.includes(video.id),
    false
  );
  assert.equal(listWatchProgressForStudent('stu-9').length, 0);

  // Audit logging redacts secrets/tokens
  appendVideoAuditLog({
    adminUid: 'admin-1',
    adminEmail: 'admin@example.com',
    role: 'super_admin',
    action: 'system_settings_changed',
    resourceType: 'settings',
    resourceId: 'storage',
    result: 'success',
    summary: 'Updated settings cleanly',
    metadata: {
      provider: 'cloudinary',
      apiSecret: 'should_never_persist',
      authToken: 'eyJhbGciOiJSUzI1NiJ9.secret',
      maxUploadMb: 100,
    },
  });
  const logs = listVideoAuditLogs({ search: 'settings' });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].metadata?.provider, 'cloudinary');
  assert.equal('apiSecret' in (logs[0].metadata || {}), false);
  assert.equal('authToken' in (logs[0].metadata || {}), false);

  // Signed playback URL token service (valid, tampered, wrong videoId, expired)
  const token = createSignedPlaybackToken({
    videoId: 'vid_abc',
    viewerUid: 'stu_1',
    accessLevel: 'logged_in_students',
    ttlSeconds: 300,
    nowMs: 1_700_000_000_000,
    secretOverride: 'unit-test-hmac-secret',
  });
  const okCheck = verifySignedPlaybackToken({
    token,
    expectedVideoId: 'vid_abc',
    nowMs: 1_700_000_050_000,
    secretOverride: 'unit-test-hmac-secret',
  });
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.claims?.viewerUid, 'stu_1');

  const wrongVideo = verifySignedPlaybackToken({
    token,
    expectedVideoId: 'vid_other',
    nowMs: 1_700_000_050_000,
    secretOverride: 'unit-test-hmac-secret',
  });
  assert.equal(wrongVideo.valid, false);

  const expired = verifySignedPlaybackToken({
    token,
    expectedVideoId: 'vid_abc',
    nowMs: 1_700_000_400_000,
    secretOverride: 'unit-test-hmac-secret',
  });
  assert.equal(expired.valid, false);

  const tampered = verifySignedPlaybackToken({
    token: `${token}tamper`,
    expectedVideoId: 'vid_abc',
    nowMs: 1_700_000_050_000,
    secretOverride: 'unit-test-hmac-secret',
  });
  assert.equal(tampered.valid, false);

  // Live health computation honestly marks unconfigured Cloudinary
  const health = computeVideoSystemHealth({
    configured: false,
    connected: false,
    cloudName: null,
    planName: null,
    message: 'Cloudinary env variables not configured.',
    storageUsedBytes: 0,
    storageLimitBytes: null,
    bandwidthUsedBytes: null,
    bandwidthLimitBytes: null,
    creditsUsed: null,
    creditsLimit: null,
    adaptiveStreamingSupported: false,
    webhookConfigured: false,
    checkedAt: new Date().toISOString(),
  });
  const cdnItem = health.services.find((s) => s.id === 'cloudinary_cdn');
  assert.equal(cdnItem?.status, 'unconfigured');

  // Device & bandwidth-aware adaptive quality
  const renditions = [
    { quality: '360p' as const, label: '360p', width: 640, height: 360, bitrateKbps: 600, url: '/360', format: 'mp4' as const, deliverable: true },
    { quality: '480p' as const, label: '480p', width: 854, height: 480, bitrateKbps: 1000, url: '/480', format: 'mp4' as const, deliverable: true },
    { quality: '720p' as const, label: '720p', width: 1280, height: 720, bitrateKbps: 2500, url: '/720', format: 'mp4' as const, deliverable: true },
    { quality: '1080p' as const, label: '1080p', width: 1920, height: 1080, bitrateKbps: 4800, url: '/1080', format: 'mp4' as const, deliverable: true },
  ];
  const mobileCapped = selectDeviceAwareAdaptiveQuality({
    renditions,
    preferredQuality: 'auto',
    downlinkMbps: 15,
    isMobileViewport: true,
    screenHeightPx: 1080,
    mobileQualityCeiling: '480p',
  });
  assert.equal(mobileCapped?.quality, '480p');

  const saveDataCapped = selectDeviceAwareAdaptiveQuality({
    renditions,
    preferredQuality: 'auto',
    downlinkMbps: 10,
    saveData: true,
    lowBandwidthPolicy: 'cap_360p',
  });
  assert.equal(saveDataCapped?.quality, '360p');
});

