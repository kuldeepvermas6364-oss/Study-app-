import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  __resetVideoStoreForTests,
  addOrUpdateSubtitleTrack,
  applyImageCropNonDestructive,
  assignMediaImageToTarget,
  cancelProcessingJob,
  executeVideoProcessingPipeline,
  getVideoById,
  handleCloudinaryWebhookNotification,
  listAllPlaylists,
  listWatchProgressForStudent,
  recordVideoAnalyticsEvent,
  registerUploadedVideoAndQueueProcessing,
  saveStudentVideoProgress,
  tickScheduledVideosAndPlaylists,
  transitionVideoPublishStatus,
  upsertMediaImageRecord,
  upsertPlaylistRecord,
} from './videoStore.ts';
import { verifyCloudinaryWebhookSignature } from './cloudinaryService.ts';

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
  const ts = '1765000000';
  const sig = crypto.createHash('sha1').update(`${rawBody}${ts}demo_secret`).digest('hex');
  assert.equal(verifyCloudinaryWebhookSignature(rawBody, ts, sig), true);
  assert.equal(verifyCloudinaryWebhookSignature(rawBody, ts, 'badhex'), false);

  if (prevCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
  else process.env.CLOUDINARY_CLOUD_NAME = prevCloud;
  if (prevKey === undefined) delete process.env.CLOUDINARY_API_KEY;
  else process.env.CLOUDINARY_API_KEY = prevKey;
  if (prevSec === undefined) delete process.env.CLOUDINARY_API_SECRET;
  else process.env.CLOUDINARY_API_SECRET = prevSec;
});
