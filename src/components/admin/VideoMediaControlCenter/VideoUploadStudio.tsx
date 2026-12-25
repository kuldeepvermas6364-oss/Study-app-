import { AlertTriangle, CheckCircle2, FileVideo, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import type {
  AcademicStream,
  Chapter,
  ClassLevel,
  EducationBoard,
  Subject,
  Topic,
} from '../../../shared/types/academic.ts';
import type {
  VideoAccessLevel,
  VideoLessonRecord,
  VideoSystemSettings,
} from '../../../shared/types/video.ts';
import {
  cancelVideoUploadSession,
  checkVideoUploadSignature,
  formatBytesCompact,
  formatDurationClock,
  registerUploadedVideo,
  transitionAdminVideoStatus,
  uploadMediaBinaryWithTelemetry,
  VIDEO_ACCESS_LEVEL_LABELS,
  type VideoUploadTelemetry,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface UploadQueueItem {
  localId: string;
  file: File;
  title: string;
  description: string;
  teacherName: string;
  language: string;
  tagsText: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  accessLevel: VideoAccessLevel;
  publishImmediately: boolean;
  width: number;
  height: number;
  durationSeconds: number;
  localThumbDataUrl: string;
  duplicateWarning: string | null;
  status: 'queued' | 'uploading' | 'registering' | 'done' | 'failed' | 'cancelled';
  telemetry: VideoUploadTelemetry;
  errorMessage?: string;
  registeredVideoId?: string;
  uploadSessionId?: string;
  idempotencyKey: string;
}

interface VideoUploadStudioProps {
  token: string;
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  systemSettings?: VideoSystemSettings;
  canUpload?: boolean;
  onVideoRegistered: (video: VideoLessonRecord) => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

async function probeLocalVideoMetadata(file: File): Promise<{
  width: number;
  height: number;
  durationSeconds: number;
  thumbnailDataUrl: string;
}> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    vid.playsInline = true;

    let settled = false;
    const finish = (meta: {
      width: number;
      height: number;
      durationSeconds: number;
      thumbnailDataUrl: string;
    }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(meta);
    };

    const timeout = window.setTimeout(() => {
      finish({ width: 1280, height: 720, durationSeconds: 0, thumbnailDataUrl: '' });
    }, 6000);

    vid.onloadedmetadata = () => {
      const width = vid.videoWidth || 1280;
      const height = vid.videoHeight || 720;
      const durationSeconds = Number.isFinite(vid.duration) ? Math.round(vid.duration) : 0;
      const seekTarget = durationSeconds > 2 ? Math.min(2, Math.floor(durationSeconds * 0.2)) : 0.2;
      try {
        vid.currentTime = seekTarget;
      } catch {
        window.clearTimeout(timeout);
        finish({ width, height, durationSeconds, thumbnailDataUrl: '' });
      }
    };

    vid.onseeked = () => {
      window.clearTimeout(timeout);
      let thumb = '';
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = Math.max(270, Math.round((480 * (vid.videoHeight || 720)) / (vid.videoWidth || 1280)));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          thumb = canvas.toDataURL('image/jpeg', 0.8);
        }
      } catch {
        thumb = '';
      }
      finish({
        width: vid.videoWidth || 1280,
        height: vid.videoHeight || 720,
        durationSeconds: Number.isFinite(vid.duration) ? Math.round(vid.duration) : 0,
        thumbnailDataUrl: thumb,
      });
    };

    vid.onerror = () => {
      window.clearTimeout(timeout);
      finish({ width: 1280, height: 720, durationSeconds: 0, thumbnailDataUrl: '' });
    };

    vid.src = url;
  });
}

export function VideoUploadStudio({
  token,
  boards,
  streams,
  subjects,
  chapters,
  topics,
  systemSettings,
  canUpload = true,
  onVideoRegistered,
  onFeedback,
}: VideoUploadStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllersRef = useRef<Record<string, AbortController>>({});

  const defaultBoardId = boards[0]?.id || 'board-cbse';
  const defaultClassLevel: ClassLevel = 12;
  const defaultStreamId =
    streams.find((s) => s.boardId === defaultBoardId && s.classLevel === defaultClassLevel)?.id ||
    'board-cbse-12-science';

  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [dragging, setDragging] = useState(false);

  const enqueueFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (!canUpload) {
        onFeedback('Your administrator role cannot upload videos.', true);
        return;
      }
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const isBatchItem = files.length > 1;
      for (const file of files) {
        const localId = `upq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const idempotencyKey = `videm_${file.name.slice(0, 24)}_${file.size}_${file.lastModified}_${Math.random().toString(36).slice(2, 6)}`;
        const cleanBaseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const probed = await probeLocalVideoMetadata(file);

        let duplicateWarning: string | null = null;
        let uploadSessionId: string | undefined;
        try {
          const check = await checkVideoUploadSignature(token, {
            kind: 'video',
            fileName: file.name,
            mimeType: file.type || 'video/mp4',
            byteSize: file.size,
            title: cleanBaseTitle,
            idempotencyKey,
            isBatchItem,
          });
          uploadSessionId = check.sessionId;
          if (check.duplicateMatch) {
            duplicateWarning = `Possible duplicate: "${check.duplicateMatch.title}" (${check.duplicateMatch.fileName}) already exists.`;
          }
        } catch (err) {
          onFeedback(
            err instanceof Error ? err.message : `Validation warning for ${file.name}`,
            true
          );
          continue;
        }

        const item: UploadQueueItem = {
          localId,
          file,
          title: cleanBaseTitle || file.name,
          description: '',
          teacherName: 'VidyaSetu Faculty',
          language: 'en',
          tagsText: '',
          boardId: defaultBoardId,
          classLevel: defaultClassLevel,
          streamId: defaultStreamId,
          subjectId: '',
          chapterId: '',
          topicId: '',
          accessLevel: systemSettings?.access.defaultNewVideoVisibility || 'logged_in_students',
          publishImmediately: false,
          width: probed.width,
          height: probed.height,
          durationSeconds: probed.durationSeconds,
          localThumbDataUrl: probed.thumbnailDataUrl,
          duplicateWarning,
          status: 'queued',
          uploadSessionId,
          idempotencyKey,
          telemetry: {
            percent: 0,
            loadedBytes: 0,
            totalBytes: file.size,
            speedBps: 0,
            remainingBytes: file.size,
          },
        };
        setQueue((prev) => [...prev, item]);
      }
    },
    [canUpload, defaultBoardId, defaultClassLevel, defaultStreamId, onFeedback, systemSettings?.access.defaultNewVideoVisibility, token]
  );

  const patchItem = useCallback((localId: string, patch: Partial<UploadQueueItem>) => {
    setQueue((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  }, []);

  const uploadSingleItem = useCallback(
    async (item: UploadQueueItem) => {
      if (!item.title.trim()) {
        onFeedback('Please enter a video title before uploading.', true);
        return;
      }

      const controller = new AbortController();
      abortControllersRef.current[item.localId] = controller;
      patchItem(item.localId, { status: 'uploading', errorMessage: undefined });

      try {
        const uploadedAsset = await uploadMediaBinaryWithTelemetry({
          token,
          kind: 'video',
          file: item.file,
          signal: controller.signal,
          onTelemetry: (t) => {
            setQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, telemetry: t } : q))
            );
          },
        });

        // Upload captured video frame as thumbnail if generated cleanly
        let thumbnailUrl = '';
        let thumbnailAssetId: string | undefined;
        if (item.localThumbDataUrl) {
          try {
            const thumbBlob = await (await fetch(item.localThumbDataUrl)).blob();
            const thumbFile = new File([thumbBlob], `${item.title.slice(0, 32)}_thumb.jpg`, {
              type: 'image/jpeg',
            });
            const thumbRes = await uploadMediaBinaryWithTelemetry({
              token,
              kind: 'image',
              file: thumbFile,
            });
            thumbnailAssetId = thumbRes.assetId;
            thumbnailUrl =
              thumbRes.cloudinarySecureUrl || `/api/files/${encodeURIComponent(thumbRes.assetId)}`;
          } catch {
            // Non-blocking: Cloudinary video frame generation may also populate thumbnail
          }
        }

        patchItem(item.localId, { status: 'registering' });
        const playbackUrl =
          uploadedAsset.cloudinarySecureUrl ||
          `/api/files/${encodeURIComponent(uploadedAsset.assetId)}`;

        const regRes = await registerUploadedVideo(token, {
          idempotencyKey: item.idempotencyKey,
          uploadSessionId: item.uploadSessionId,
          title: item.title.trim(),
          description: item.description.trim(),
          teacherName: item.teacherName.trim() || 'VidyaSetu Faculty',
          language: item.language,
          tags: item.tagsText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          boardId: item.boardId,
          classLevel: item.classLevel,
          streamId: item.streamId,
          subjectId: item.subjectId,
          chapterId: item.chapterId,
          topicId: item.topicId || undefined,
          storageProvider:
            uploadedAsset.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked',
          originalAssetId: uploadedAsset.assetId,
          fileName: uploadedAsset.fileName || item.file.name,
          mimeType: item.file.type || 'video/mp4',
          cloudinaryPublicId: uploadedAsset.cloudinaryPublicId,
          originalPlaybackUrl: playbackUrl,
          width: item.width,
          height: item.height,
          durationSeconds: item.durationSeconds,
          fileSizeBytes: item.file.size,
          accessLevel: item.accessLevel,
          thumbnailUrl: thumbnailUrl || undefined,
          thumbnailAssetId,
          awaitProcessing: true,
        });

        let finalVideo = regRes.video;
        if (item.publishImmediately && regRes.video.subjectId && regRes.video.chapterId && regRes.video.thumbnailUrl) {
          try {
            const pubRes = await transitionAdminVideoStatus(token, regRes.video.id, {
              status: 'published',
            });
            finalVideo = pubRes.video;
          } catch (pubErr) {
            onFeedback(
              `Uploaded cleanly, saved as Ready for Review: ${
                pubErr instanceof Error ? pubErr.message : 'Publish gate check failed'
              }`,
              false
            );
          }
        }

        patchItem(item.localId, {
          status: 'done',
          registeredVideoId: finalVideo.id,
          telemetry: {
            percent: 100,
            loadedBytes: item.file.size,
            totalBytes: item.file.size,
            speedBps: item.telemetry.speedBps,
            remainingBytes: 0,
          },
        });
        onVideoRegistered(finalVideo);
        onFeedback(`Uploaded & processed "${finalVideo.title}" (${finalVideo.technical.resolutionLabel}).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Video upload failed.';
        const cancelled = controller.signal.aborted || /cancelled/i.test(msg);
        patchItem(item.localId, {
          status: cancelled ? 'cancelled' : 'failed',
          errorMessage: msg,
        });
        onFeedback(msg, !cancelled);
      } finally {
        delete abortControllersRef.current[item.localId];
      }
    },
    [onFeedback, onVideoRegistered, patchItem, token]
  );

  const handleCancelUpload = (localId: string) => {
    abortControllersRef.current[localId]?.abort();
    const target = queue.find((q) => q.localId === localId);
    if (target?.uploadSessionId) {
      void cancelVideoUploadSession(token, target.uploadSessionId).catch(() => {});
    }
    patchItem(localId, { status: 'cancelled', errorMessage: 'Upload cancelled by administrator.' });
  };

  const handleUploadAllQueued = async () => {
    for (const item of queue) {
      if (item.status === 'queued' || item.status === 'failed' || item.status === 'cancelled') {
        await uploadSingleItem(item);
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Drag & Drop Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) {
            void enqueueFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
          dragging
            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.m4v,.mkv"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void enqueueFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center mb-3">
          <Upload className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Drag &amp; drop lesson videos here
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-xl mx-auto">
          Allowed: {(systemSettings?.upload.allowedFormats ?? ['mp4', 'webm', 'mov', 'mkv']).map((f) => f.toUpperCase()).join(', ')} · Max {systemSettings?.upload.maxUploadSizeMb ?? 500} MB per upload · Multi-upload: {systemSettings?.upload.allowMultiUpload === false ? 'Single file' : 'Enabled'}.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Button variant="primary" disabled={!canUpload} onClick={() => fileInputRef.current?.click()}>
            <FileVideo className="w-4 h-4 mr-2" />
            Select Video Files
          </Button>
          {queue.some((q) => q.status === 'queued' || q.status === 'failed') && (
            <Button variant="secondary" disabled={!canUpload} onClick={() => void handleUploadAllQueued()}>
              Start All Queued ({queue.filter((q) => q.status === 'queued' || q.status === 'failed').length})
            </Button>
          )}
        </div>
      </div>

      {/* Upload Queue List */}
      {queue.length > 0 && (
        <div className="space-y-4">
          {queue.map((item) => {
            const filteredStreams = streams.filter(
              (s) => s.boardId === item.boardId && s.classLevel === item.classLevel
            );
            const filteredSubjects = subjects.filter(
              (sub) =>
                sub.boardId === item.boardId &&
                sub.classLevel === item.classLevel &&
                (!item.streamId || sub.streamId === item.streamId)
            );
            const filteredChapters = chapters.filter((ch) => ch.subjectId === item.subjectId);
            const filteredTopics = topics.filter((tp) => tp.chapterId === item.chapterId);

            return (
              <div
                key={item.localId}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {item.localThumbDataUrl ? (
                      <img
                        src={item.localThumbDataUrl}
                        alt={item.title ? `${item.title} thumbnail preview` : 'Uploaded video thumbnail preview'}
                        className="w-24 h-14 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-24 h-14 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <FileVideo className="w-5 h-5 text-slate-500" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {item.file.name}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                        {formatBytesCompact(item.file.size)} · {item.width}x{item.height} ({item.height}p) ·{' '}
                        {item.durationSeconds > 0 ? formatDurationClock(item.durationSeconds) : 'Duration probing...'}
                      </p>
                      {item.duplicateWarning && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-md">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.duplicateWarning}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'uploading' || item.status === 'registering' ? (
                      <Button variant="secondary" size="sm" onClick={() => handleCancelUpload(item.localId)}>
                        <X className="w-3.5 h-3.5 mr-1" />
                        Cancel
                      </Button>
                    ) : item.status === 'done' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-md">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Ready
                      </span>
                    ) : (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void uploadSingleItem(item)}
                        >
                          {item.status === 'failed' || item.status === 'cancelled' ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 mr-1" />
                              Retry Upload
                            </>
                          ) : (
                            <>
                              <Upload className="w-3.5 h-3.5 mr-1" />
                              Upload Video
                            </>
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Remove from queue"
                          onClick={() =>
                            setQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                          }
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Telemetry Progress Bar */}
                {(item.status === 'uploading' ||
                  item.status === 'registering' ||
                  item.status === 'done' ||
                  item.status === 'failed') && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      <span className="flex items-center gap-1.5">
                        {(item.status === 'uploading' || item.status === 'registering') && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                        )}
                        {item.status === 'uploading'
                          ? `Uploading (${item.telemetry.percent}%)`
                          : item.status === 'registering'
                          ? 'Running pipeline: Validating -> Thumbnail -> Renditions...'
                          : item.status === 'done'
                          ? 'Uploaded & processed successfully'
                          : item.errorMessage || 'Upload failed'}
                      </span>
                      <span>
                        {formatBytesCompact(item.telemetry.loadedBytes)} /{' '}
                        {formatBytesCompact(item.telemetry.totalBytes)}
                        {item.status === 'uploading' && item.telemetry.speedBps > 0
                          ? ` · ${formatBytesCompact(item.telemetry.speedBps)}/s · ${formatBytesCompact(
                              item.telemetry.remainingBytes
                            )} left`
                          : ''}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          item.status === 'failed'
                            ? 'bg-red-600'
                            : item.status === 'done'
                            ? 'bg-emerald-600'
                            : 'bg-blue-600'
                        }`}
                        style={{ width: `${item.telemetry.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Editable Educational Metadata Before/During Upload */}
                {item.status !== 'done' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="block sm:col-span-2">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Lesson Title *
                      </span>
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => patchItem(item.localId, { title: e.target.value })}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                        placeholder="e.g., Electrostatics Lecture 1 — Coulomb's Law"
                      />
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Teacher / Instructor
                      </span>
                      <input
                        type="text"
                        value={item.teacherName}
                        onChange={(e) => patchItem(item.localId, { teacherName: e.target.value })}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Language
                      </span>
                      <select
                        value={item.language}
                        onChange={(e) => patchItem(item.localId, { language: e.target.value })}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value="en">English</option>
                        <option value="hi">Hindi</option>
                        <option value="hinglish">Hinglish (Bilingual)</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Board
                      </span>
                      <select
                        value={item.boardId}
                        onChange={(e) => {
                          const nextBoard = e.target.value;
                          const nextStream =
                            streams.find(
                              (s) => s.boardId === nextBoard && s.classLevel === item.classLevel
                            )?.id || '';
                          patchItem(item.localId, {
                            boardId: nextBoard,
                            streamId: nextStream,
                            subjectId: '',
                            chapterId: '',
                            topicId: '',
                          });
                        }}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        {boards.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Class
                      </span>
                      <select
                        value={item.classLevel}
                        onChange={(e) => {
                          const nextClass = Number(e.target.value) === 10 ? 10 : 12;
                          const nextStream =
                            streams.find(
                              (s) => s.boardId === item.boardId && s.classLevel === nextClass
                            )?.id || '';
                          patchItem(item.localId, {
                            classLevel: nextClass,
                            streamId: nextStream,
                            subjectId: '',
                            chapterId: '',
                            topicId: '',
                          });
                        }}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value={10}>Class 10</option>
                        <option value={12}>Class 12</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Stream
                      </span>
                      <select
                        value={item.streamId}
                        onChange={(e) =>
                          patchItem(item.localId, {
                            streamId: e.target.value,
                            subjectId: '',
                            chapterId: '',
                            topicId: '',
                          })
                        }
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value="">All / General</option>
                        {filteredStreams.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Subject
                      </span>
                      <select
                        value={item.subjectId}
                        onChange={(e) =>
                          patchItem(item.localId, {
                            subjectId: e.target.value,
                            chapterId: '',
                            topicId: '',
                          })
                        }
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value="">Select Subject</option>
                        {filteredSubjects.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Chapter
                      </span>
                      <select
                        value={item.chapterId}
                        onChange={(e) =>
                          patchItem(item.localId, { chapterId: e.target.value, topicId: '' })
                        }
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value="">Select Chapter</option>
                        {filteredChapters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.chapterNumber}. {ch.title}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Topic (Optional)
                      </span>
                      <select
                        value={item.topicId}
                        onChange={(e) => patchItem(item.localId, { topicId: e.target.value })}
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        <option value="">All Topics</option>
                        {filteredTopics.map((tp) => (
                          <option key={tp.id} value={tp.id}>
                            {tp.title}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Visibility & Access
                      </span>
                      <select
                        value={item.accessLevel}
                        onChange={(e) =>
                          patchItem(item.localId, { accessLevel: e.target.value as VideoAccessLevel })
                        }
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        {Object.entries(VIDEO_ACCESS_LEVEL_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tags (comma-separated)
                      </span>
                      <input
                        type="text"
                        value={item.tagsText}
                        onChange={(e) => patchItem(item.localId, { tagsText: e.target.value })}
                        placeholder="board exam, derivations, ncert"
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </label>

                    <label className="block sm:col-span-2 lg:col-span-3">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Description
                      </span>
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => patchItem(item.localId, { description: e.target.value })}
                        placeholder="Summary of concepts covered in this video lesson..."
                        className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </label>

                    <label className="flex items-center gap-2 self-end min-h-10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.publishImmediately}
                        onChange={(e) =>
                          patchItem(item.localId, { publishImmediately: e.target.checked })
                        }
                        className="w-4 h-4 rounded"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Auto-publish if ready
                      </span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
