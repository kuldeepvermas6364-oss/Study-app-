import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVideoAnalyticsCsv,
  canStudentAccessVideo,
  computeAspectRatioLabel,
  computeGenuineRenditionsForSource,
  computeVideoAnalyticsReport,
  convertSrtToVtt,
  formatByteSizeHuman,
  formatDurationClock,
  recommendLessonsForStudent,
  selectAdaptiveQuality,
  shouldCountAsNewView,
  validateVideoPublishReadiness,
} from './videoEngine.ts';
import type { VideoLessonRecord, VideoQualityConfig } from '../types/video.ts';

function makeVideo(overrides: Partial<VideoLessonRecord> = {}): VideoLessonRecord {
  return {
    id: 'vid_1',
    title: 'Electrostatics Part 1',
    description: 'Coulomb law and electric charges',
    teacherName: 'Prof. Sharma',
    language: 'en',
    tags: ['electrostatics'],
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'chap-1',
    orderIndex: 1,
    playlistIds: [],
    storageProvider: 'cloudinary',
    originalAssetId: 'ast_1',
    fileName: 'electrostatics.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: 'https://res.cloudinary.com/demo/video/upload/v1/electrostatics.mp4',
    renditions: [
      { quality: '360p', label: '360p', width: 640, height: 360, bitrateKbps: 700, format: 'mp4', url: 'https://cdn/360.mp4', deliverable: true },
      { quality: '720p', label: '720p HD', width: 1280, height: 720, bitrateKbps: 2500, format: 'mp4', url: 'https://cdn/720.mp4', deliverable: true },
    ],
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/so_auto/v1/electrostatics.jpg',
    subtitles: [],
    technical: {
      durationSeconds: 600,
      width: 1280,
      height: 720,
      resolutionLabel: '720p HD',
      fileSizeBytes: 24_000_000,
      aspectRatio: '16:9',
      hasAudio: true,
      format: 'mp4',
    },
    processingState: 'ready',
    status: 'published',
    accessLevel: 'logged_in_students',
    viewCount: 15,
    uniqueViewerCount: 10,
    totalWatchSeconds: 3600,
    completionCount: 6,
    bufferingEvents: 1,
    playbackErrors: 0,
    uploadedByUid: 'admin_1',
    uploadedAt: '2026-12-10T10:00:00.000Z',
    publishedAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
    ...overrides,
  };
}

test('computeGenuineRenditionsForSource strictly caps renditions and never upscales', () => {
  const qualityConfig: Pick<VideoQualityConfig, 'maxProcessingResolution' | 'targetRenditions'> = {
    maxProcessingResolution: '2160p',
    targetRenditions: ['144p', '240p', '360p', '480p', '720p', '1080p', '1440p', '2160p'],
  };

  const renditions720 = computeGenuineRenditionsForSource({
    sourceHeight: 720,
    sourceWidth: 1280,
    originalUrl: 'https://cdn/orig.mp4',
    qualityConfig,
  });
  const labels = renditions720.map((r) => r.quality);
  assert.deepEqual(labels, ['144p', '240p', '360p', '480p', '720p']);
  assert.equal(labels.includes('1080p'), false);
  assert.equal(labels.includes('2160p'), false);

  const renditionsMaxed = computeGenuineRenditionsForSource({
    sourceHeight: 2160,
    sourceWidth: 3840,
    originalUrl: 'https://cdn/4k.mp4',
    qualityConfig: { ...qualityConfig, maxProcessingResolution: '1080p' },
  });
  assert.equal(renditionsMaxed.some((r) => r.quality === '1080p'), true);
  assert.equal(renditionsMaxed.some((r) => r.quality === '1440p'), false);
});

test('selectAdaptiveQuality respects manual selection, slow network downgrade, and stalls', () => {
  const renditions = computeGenuineRenditionsForSource({
    sourceHeight: 1080,
    sourceWidth: 1920,
    originalUrl: 'https://cdn/orig.mp4',
    qualityConfig: {
      maxProcessingResolution: '1080p',
      targetRenditions: ['144p', '240p', '360p', '480p', '720p', '1080p'],
    },
  });

  const fastAuto = selectAdaptiveQuality({
    renditions,
    preferredQuality: 'auto',
    downlinkMbps: 10,
    screenHeightPx: 1080,
  });
  assert.equal(fastAuto?.quality, '1080p');

  const slowAuto = selectAdaptiveQuality({
    renditions,
    preferredQuality: 'auto',
    downlinkMbps: 0.7,
    screenHeightPx: 1080,
  });
  assert.equal(slowAuto?.quality, '360p');

  const stalledAuto = selectAdaptiveQuality({
    renditions,
    preferredQuality: 'auto',
    downlinkMbps: 4.5,
    screenHeightPx: 1080,
    bufferStallCount: 3,
  });
  assert.equal(stalledAuto?.quality, '720p');

  const manual = selectAdaptiveQuality({
    renditions,
    preferredQuality: '480p',
    downlinkMbps: 12,
  });
  assert.equal(manual?.quality, '480p');
});

test('convertSrtToVtt converts SRT timestamps to standard WebVTT cues', () => {
  const srt = `1\n00:00:01,500 --> 00:00:04,250\nWelcome to Physics\n\n2\n00:00:05,000 --> 00:00:08,100\nElectric charges`;
  const result = convertSrtToVtt(srt);
  assert.equal(result.format, 'srt');
  assert.match(result.vttText, /^WEBVTT/);
  assert.match(result.vttText, /00:00:01\.500 --> 00:00:04\.250/);
});

test('validateVideoPublishReadiness enforces processing, thumbnail, URL, and educational fields', () => {
  const valid = makeVideo();
  assert.equal(validateVideoPublishReadiness(valid).ready, true);

  const incomplete = makeVideo({
    processingState: 'processing',
    thumbnailUrl: '',
    chapterId: '',
  });
  const check = validateVideoPublishReadiness(incomplete);
  assert.equal(check.ready, false);
  assert.equal(check.reasons.length >= 3, true);
});

test('canStudentAccessVideo enforces backend RBAC for class, stream, and login requirements', () => {
  const class12Only = makeVideo({
    accessLevel: 'selected_classes',
    allowedClassLevels: [12],
  });
  assert.equal(canStudentAccessVideo({ video: class12Only, isSignedIn: false }).allowed, false);
  assert.equal(
    canStudentAccessVideo({ video: class12Only, isSignedIn: true, studentProfile: { classLevel: 10 } }).allowed,
    false
  );
  assert.equal(
    canStudentAccessVideo({ video: class12Only, isSignedIn: true, studentProfile: { classLevel: 12 } }).allowed,
    true
  );

  const draft = makeVideo({ status: 'draft' });
  assert.equal(canStudentAccessVideo({ video: draft, isSignedIn: true }).allowed, false);
  assert.equal(canStudentAccessVideo({ video: draft, isSignedIn: true, isAdmin: true }).allowed, true);
});

test('view deduplication window ignores repeated plays inside 30 minutes', () => {
  const now = Date.parse('2026-12-17T10:30:00.000Z');
  assert.equal(shouldCountAsNewView(undefined, now), true);
  assert.equal(shouldCountAsNewView('2026-12-17T10:20:00.000Z', now), false);
  assert.equal(shouldCountAsNewView('2026-12-17T09:50:00.000Z', now), true);
});

test('recommendLessonsForStudent orders continue watching and class-relevant lessons accurately', () => {
  const v1 = makeVideo({ id: 'v1', classLevel: 10, viewCount: 2 });
  const v2 = makeVideo({ id: 'v2', classLevel: 12, viewCount: 5 });
  const v3 = makeVideo({ id: 'v3', classLevel: 12, viewCount: 20 });

  const rec = recommendLessonsForStudent({
    accessibleVideos: [v1, v2, v3],
    progressByVideoId: {
      v2: {
        id: 'p1',
        studentId: 's1',
        videoId: 'v2',
        lastPositionSeconds: 120,
        totalDurationSeconds: 600,
        watchPercentage: 20,
        completed: false,
        lastQualityUsed: '720p',
        playbackSpeedUsed: 1,
        lastWatchedAt: '2026-12-17T09:00:00.000Z',
      },
    },
    studentClassLevel: 12,
  });

  assert.deepEqual(rec.continueWatching.map((v) => v.id), ['v2']);
  assert.equal(rec.popularLessons[0].id, 'v3');
  assert.equal(rec.recommendedLessons[0].classLevel, 12);
});

test('computeVideoAnalyticsReport and CSV export summarize real records cleanly', () => {
  const v1 = makeVideo({ id: 'v1', viewCount: 20, completionCount: 10, totalWatchSeconds: 4000 });
  const v2 = makeVideo({ id: 'v2', classLevel: 10, subjectId: 'sub-math', viewCount: 5, completionCount: 2, totalWatchSeconds: 500 });
  const report = computeVideoAnalyticsReport({
    videos: [v1, v2],
    playlists: [],
    events: [
      {
        id: 'ev1',
        videoId: 'v1',
        studentId: 'stu1',
        eventType: 'view_start',
        positionSeconds: 0,
        durationSeconds: 600,
        quality: '720p',
        createdAt: '2026-12-17T10:00:00.000Z',
      },
    ],
    progressList: [
      {
        id: 'pr1',
        studentId: 'stu1',
        videoId: 'v1',
        lastPositionSeconds: 500,
        totalDurationSeconds: 600,
        watchPercentage: 83,
        completed: true,
        lastQualityUsed: '720p',
        playbackSpeedUsed: 1,
        lastWatchedAt: '2026-12-17T10:08:00.000Z',
      },
    ],
    totalImages: 4,
    failedJobsCount: 1,
  });

  assert.equal(report.totals.totalViews, 25);
  assert.equal(report.totals.completionCount, 12);
  assert.equal(report.totals.failedJobs, 1);
  assert.equal(report.qualityDistribution[0].quality, '720p');
  assert.equal(computeAspectRatioLabel(1920, 1080), '16:9');
  assert.equal(formatDurationClock(3665), '1:01:05');
  assert.equal(formatByteSizeHuman(5_242_880), '5.00 MB');

  const csv = buildVideoAnalyticsCsv([v1, v2]);
  assert.match(csv, /Video ID,Title,Class/);
  assert.match(csv, /Electrostatics Part 1/);
});
