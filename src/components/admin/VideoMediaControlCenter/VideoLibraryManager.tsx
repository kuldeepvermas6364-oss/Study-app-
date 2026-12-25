import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Eye,
  Film,
  Lock,
  RefreshCw,
  Search,
  Subtitles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type {
  AcademicStream,
  Chapter,
  EducationBoard,
  Subject,
  Topic,
} from '../../../shared/types/academic.ts';
import type {
  AdminOverviewPermissionsPayload,
  VideoAccessLevel,
  VideoDeletionImpact,
  VideoLessonRecord,
} from '../../../shared/types/video.ts';
import {
  deleteAdminVideoSafe,
  deleteAdminVideoSubtitle,
  fetchStudentVideoDetail,
  fetchVideoDeletionImpact,
  formatBytesCompact,
  formatDurationClock,
  replaceAdminVideoFile,
  runAdminVideoBulkAction,
  transitionAdminVideoStatus,
  updateAdminVideoMetadata,
  updateAdminVideoSubtitle,
  uploadAdminVideoSubtitle,
  uploadMediaBinaryWithTelemetry,
  VIDEO_ACCESS_LEVEL_LABELS,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface VideoLibraryManagerProps {
  token: string;
  videos: VideoLessonRecord[];
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  permissions?: AdminOverviewPermissionsPayload;
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const PAGE_SIZE = 10;

export function VideoLibraryManager({
  token,
  videos,
  boards,
  streams,
  subjects,
  chapters,
  topics,
  permissions,
  onRefresh,
  onFeedback,
}: VideoLibraryManagerProps) {
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const subFileInputRef = useRef<HTMLInputElement | null>(null);
  const canEdit = permissions?.editVideos ?? true;
  const canPublish = permissions?.publishVideos ?? true;
  const canReplace = permissions?.replaceVideos ?? true;
  const canDelete = permissions?.deleteVideos ?? true;
  const canManageSubs = permissions?.manageSubtitles ?? true;

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<'' | '10' | '12'>('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [accessFilter, setAccessFilter] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'views' | 'watch_time' | 'title'>('newest');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingVideo, setEditingVideo] = useState<VideoLessonRecord | null>(null);
  const [inspectorSignedUrl, setInspectorSignedUrl] = useState<string>('');
  const [inspectorSignedSubtitles, setInspectorSignedSubtitles] = useState<Record<string, string>>({});
  const [deleteImpactModal, setDeleteImpactModal] = useState<VideoDeletionImpact | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Subtitle creation state inside inspector
  const [subLang, setSubLang] = useState('en');
  const [subLabel, setSubLabel] = useState('English');
  const [subFileName, setSubFileName] = useState('subtitles.vtt');
  const [subText, setSubText] = useState('');
  const [subUploading, setSubUploading] = useState(false);

  // Schedule state inside inspector
  const [scheduleDateIst, setScheduleDateIst] = useState('');
  const [scheduleTimeIst, setScheduleTimeIst] = useState('08:00');
  const [savingEdit, setSavingEdit] = useState(false);

  const openInspector = async (v: VideoLessonRecord) => {
    setEditingVideo(v);
    setInspectorSignedUrl(`/api/videos/${encodeURIComponent(v.id)}/stream`);
    setInspectorSignedSubtitles({});
    try {
      const detail = await fetchStudentVideoDetail(v.id, token);
      if (detail.video.playbackStreamUrl) {
        setInspectorSignedUrl(detail.video.playbackStreamUrl);
      }
      if (detail.video.signedSubtitleUrls) {
        setInspectorSignedSubtitles(detail.video.signedSubtitleUrls);
      }
    } catch {
      // Fallback to base route if draft detail check fails
    }
  };

  const openSafeDeleteDialog = async (videoId: string) => {
    try {
      const { impact } = await fetchVideoDeletionImpact(token, videoId);
      setDeleteImpactModal(impact);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to check deletion impact.', true);
    }
  };

  const executeSafeDelete = async (archiveOnly: boolean) => {
    if (!deleteImpactModal) return;
    setDeletingBusy(true);
    try {
      const res = await deleteAdminVideoSafe(token, deleteImpactModal.videoId, { archiveOnly });
      if (editingVideo?.id === deleteImpactModal.videoId) setEditingVideo(null);
      setDeleteImpactModal(null);
      onFeedback(
        res.archivedOnly
          ? 'Video archived cleanly per Safe Deletion Policy.'
          : 'Video permanently deleted and references cleaned.'
      );
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Deletion action blocked.', true);
    } finally {
      setDeletingBusy(false);
    }
  };

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s.name])),
    [subjects]
  );
  const chapterTitleById = useMemo(
    () => new Map(chapters.map((c) => [c.id, `${c.chapterNumber}. ${c.title}`])),
    [chapters]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = videos.filter((v) => {
      if (classFilter && String(v.classLevel) !== classFilter) return false;
      if (subjectFilter && v.subjectId !== subjectFilter) return false;
      if (statusFilter && v.status !== statusFilter) return false;
      if (accessFilter && v.accessLevel !== accessFilter) return false;
      if (q) {
        const hit =
          v.title.toLowerCase().includes(q) ||
          v.teacherName.toLowerCase().includes(q) ||
          v.fileName.toLowerCase().includes(q) ||
          v.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'views') return b.viewCount - a.viewCount;
      if (sortBy === 'watch_time') return b.totalWatchSeconds - a.totalWatchSeconds;
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return list;
  }, [accessFilter, classFilter, search, sortBy, statusFilter, subjectFilter, videos]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulk = async (action: 'publish' | 'unpublish' | 'archive' | 'delete') => {
    if (!selectedIds.length) return;
    try {
      const res = await runAdminVideoBulkAction(token, action, selectedIds);
      const failNote =
        res.failed.length > 0 ? ` (${res.failed.length} skipped: ${res.failed[0].reason})` : '';
      onFeedback(`Bulk ${action}: updated ${res.updatedCount} video(s)${failNote}.`, res.failed.length > 0 && res.updatedCount === 0);
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Bulk action failed.', true);
    }
  };

  const handleSaveMetadata = async () => {
    if (!editingVideo) return;
    setSavingEdit(true);
    try {
      const { video } = await updateAdminVideoMetadata(token, editingVideo.id, {
        title: editingVideo.title,
        description: editingVideo.description,
        teacherName: editingVideo.teacherName,
        language: editingVideo.language,
        tags: editingVideo.tags,
        boardId: editingVideo.boardId,
        classLevel: editingVideo.classLevel,
        streamId: editingVideo.streamId,
        subjectId: editingVideo.subjectId,
        chapterId: editingVideo.chapterId,
        topicId: editingVideo.topicId,
        thumbnailUrl: editingVideo.thumbnailUrl,
        accessLevel: editingVideo.accessLevel,
      });
      setEditingVideo(video);
      onFeedback('Video metadata and access control saved cleanly.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save video details.', true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatus = async (
    videoId: string,
    targetStatus: VideoLessonRecord['status'],
    sched?: { dateIst: string; timeIst: string }
  ) => {
    try {
      const { video } = await transitionAdminVideoStatus(token, videoId, {
        status: targetStatus,
        dateIst: sched?.dateIst,
        timeIst: sched?.timeIst,
      });
      if (editingVideo?.id === videoId) setEditingVideo(video);
      onFeedback(`Video status updated to "${video.status}".`);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Status update rejected.', true);
    }
  };

  const handleReplaceFile = async (file: File) => {
    if (!editingVideo) return;
    try {
      const uploaded = await uploadMediaBinaryWithTelemetry({
        token,
        kind: 'video',
        file,
      });
      const url =
        uploaded.cloudinarySecureUrl || `/api/files/${encodeURIComponent(uploaded.assetId)}`;
      const res = await replaceAdminVideoFile(token, editingVideo.id, {
        originalAssetId: uploaded.assetId,
        originalPlaybackUrl: url,
        fileName: uploaded.fileName || file.name,
        mimeType: file.type || 'video/mp4',
        storageProvider:
          uploaded.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked',
        cloudinaryPublicId: uploaded.cloudinaryPublicId,
        fileSizeBytes: file.size,
      });
      setEditingVideo(res.video);
      onFeedback('Replacement video uploaded and queued for processing.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Replace video upload failed.', true);
    }
  };

  const handleUploadSubtitle = async () => {
    if (!editingVideo || !subText.trim()) {
      onFeedback('Please select a .vtt/.srt file or paste subtitle cues.', true);
      return;
    }
    setSubUploading(true);
    try {
      const res = await uploadAdminVideoSubtitle(token, editingVideo.id, {
        languageCode: subLang,
        label: subLabel,
        fileName: subFileName,
        rawContent: subText,
        enabled: true,
        reviewed: true,
      });
      setEditingVideo(res.video);
      setSubText('');
      onFeedback(`Subtitle track "${res.track.label}" attached and normalized to WebVTT.`);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Subtitle upload failed.', true);
    } finally {
      setSubUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <label className="relative lg:col-span-2 block">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search title, teacher, tag, file..."
            className="w-full min-h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
        </label>

        <select
          value={classFilter}
          onChange={(e) => {
            setClassFilter(e.target.value as '' | '10' | '12');
            setPage(1);
          }}
          className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="">All Classes (10 & 12)</option>
          <option value="10">Class 10</option>
          <option value="12">Class 12</option>
        </select>

        <select
          value={subjectFilter}
          onChange={(e) => {
            setSubjectFilter(e.target.value);
            setPage(1);
          }}
          className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="">All Subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              Class {s.classLevel} · {s.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="published">Published</option>
          <option value="ready_for_review">Ready for Review</option>
          <option value="draft">Draft</option>
          <option value="scheduled">Scheduled</option>
          <option value="processing">Processing</option>
          <option value="unpublished">Unpublished</option>
          <option value="failed">Failed</option>
          <option value="archived">Archived</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="newest">Sort: Recently Updated</option>
          <option value="views">Sort: Most Viewed</option>
          <option value="watch_time">Sort: Total Watch Time</option>
          <option value="title">Sort: Title A–Z</option>
        </select>
      </div>

      {/* Safe Deletion Impact Confirmation Modal */}
      {deleteImpactModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Video Deletion Impact"
          className="rounded-xl border-2 border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/30 p-5 space-y-3 text-xs"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Safe Deletion Impact Preview — {deleteImpactModal.title}
              </h4>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                Current Status: <strong>{deleteImpactModal.status}</strong> · Active Policy:{' '}
                <strong>{deleteImpactModal.configuredPolicy}</strong>
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setDeleteImpactModal(null)}>
              Cancel
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Linked Playlists</p>
              <p className="font-bold text-sm">{deleteImpactModal.linkedPlaylistCount}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Watch Progress</p>
              <p className="font-bold text-sm">{deleteImpactModal.watchProgressCount}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Linked Images</p>
              <p className="font-bold text-sm">{deleteImpactModal.linkedImageCount}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Total Views</p>
              <p className="font-bold text-sm">{deleteImpactModal.viewCount}</p>
            </div>
          </div>

          {deleteImpactModal.warnings.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-amber-800 dark:text-amber-300">
              {deleteImpactModal.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {deleteImpactModal.status !== 'archived' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={deletingBusy}
                onClick={() => void executeSafeDelete(true)}
              >
                <Archive className="w-3.5 h-3.5 mr-1.5" />
                Archive Safely First
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              disabled={deletingBusy || deleteImpactModal.requiresArchiveFirst || !canDelete}
              onClick={() => void executeSafeDelete(false)}
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              {deleteImpactModal.requiresArchiveFirst
                ? 'Archive Required Before Permanent Delete'
                : 'Permanently Delete & Clean References'}
            </Button>
          </div>
        </div>
      )}

      {/* Bulk Operations Bar */}
      {selectedIds.length > 0 && (canEdit || canPublish || canDelete) && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold text-blue-900 dark:text-blue-200 tabular-nums">
            {selectedIds.length} video(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {canPublish && (
              <Button variant="primary" size="sm" onClick={() => void handleBulk('publish')}>
                Publish
              </Button>
            )}
            {canEdit && (
              <>
                <Button variant="secondary" size="sm" onClick={() => void handleBulk('unpublish')}>
                  Unpublish
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void handleBulk('archive')}>
                  Archive
                </Button>
              </>
            )}
            {canDelete && (
              <Button variant="secondary" size="sm" onClick={() => void handleBulk('delete')}>
                Delete
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Inspector / Edit Modal */}
      {editingVideo && (
        <div className="rounded-xl border-2 border-blue-600/30 dark:border-blue-500/40 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Video Inspector &amp; Studio Editor — {editingVideo.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                Status: <strong>{editingVideo.status}</strong> · Resolution:{' '}
                <strong>{editingVideo.technical.resolutionLabel}</strong> · Renditions:{' '}
                {editingVideo.renditions.map((r) => r.quality).join(', ') || 'Pending'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={replaceInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.mkv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleReplaceFile(f);
                  e.target.value = '';
                }}
              />
              {canReplace && (
                <Button variant="secondary" size="sm" onClick={() => replaceInputRef.current?.click()}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Replace File
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setEditingVideo(null)}>
                Close Editor
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Preview Player + Status Actions */}
            <div className="lg:col-span-5 space-y-3">
              <div className="aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
                <video
                  controls
                  poster={editingVideo.thumbnailUrl || undefined}
                  src={inspectorSignedUrl || `/api/videos/${encodeURIComponent(editingVideo.id)}/stream`}
                  className="w-full h-full"
                >
                  {editingVideo.subtitles
                    .filter((s) => s.enabled)
                    .map((track) => (
                      <track
                        key={track.id}
                        kind="subtitles"
                        srcLang={track.languageCode}
                        label={track.label}
                        src={
                          inspectorSignedSubtitles[track.id] ||
                          `/api/videos/${encodeURIComponent(editingVideo.id)}/subtitles/${encodeURIComponent(track.id)}.vtt`
                        }
                      />
                    ))}
                </video>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canPublish &&
                  (editingVideo.status !== 'published' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleStatus(editingVideo.id, 'published')}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                      Publish Video
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleStatus(editingVideo.id, 'unpublished')}
                    >
                      Unpublish
                    </Button>
                  ))}
                {canEdit && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleStatus(editingVideo.id, 'archived')}
                  >
                    <Archive className="w-3.5 h-3.5 mr-1.5" />
                    Archive
                  </Button>
                )}
              </div>

              {canPublish && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5" />
                    Schedule Publication (IST)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={scheduleDateIst}
                      onChange={(e) => setScheduleDateIst(e.target.value)}
                      className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      type="time"
                      value={scheduleTimeIst}
                      onChange={(e) => setScheduleTimeIst(e.target.value)}
                      className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!scheduleDateIst}
                      onClick={() =>
                        void handleStatus(editingVideo.id, 'scheduled', {
                          dateIst: scheduleDateIst,
                          timeIst: scheduleTimeIst,
                        })
                      }
                    >
                      Schedule IST
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Metadata + Access Control Form */}
            <div className="lg:col-span-7 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block sm:col-span-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Title</span>
                  <input
                    type="text"
                    value={editingVideo.title}
                    onChange={(e) =>
                      setEditingVideo((p) => (p ? { ...p, title: e.target.value } : null))
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Teacher</span>
                  <input
                    type="text"
                    value={editingVideo.teacherName}
                    onChange={(e) =>
                      setEditingVideo((p) => (p ? { ...p, teacherName: e.target.value } : null))
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Access Control
                  </span>
                  <select
                    value={editingVideo.accessLevel}
                    onChange={(e) =>
                      setEditingVideo((p) =>
                        p ? { ...p, accessLevel: e.target.value as VideoAccessLevel } : null
                      )
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {Object.entries(VIDEO_ACCESS_LEVEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Board</span>
                  <select
                    value={editingVideo.boardId}
                    onChange={(e) =>
                      setEditingVideo((p) => (p ? { ...p, boardId: e.target.value } : null))
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Class</span>
                  <select
                    value={editingVideo.classLevel}
                    onChange={(e) =>
                      setEditingVideo((p) =>
                        p ? { ...p, classLevel: Number(e.target.value) === 10 ? 10 : 12 } : null
                      )
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value={10}>Class 10</option>
                    <option value={12}>Class 12</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Subject</span>
                  <select
                    value={editingVideo.subjectId}
                    onChange={(e) =>
                      setEditingVideo((p) =>
                        p ? { ...p, subjectId: e.target.value, chapterId: '', topicId: '' } : null
                      )
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Subject</option>
                    {subjects
                      .filter((s) => s.classLevel === editingVideo.classLevel)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Chapter</span>
                  <select
                    value={editingVideo.chapterId}
                    onChange={(e) =>
                      setEditingVideo((p) =>
                        p ? { ...p, chapterId: e.target.value, topicId: '' } : null
                      )
                    }
                    className="mt-1 w-full min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Chapter</option>
                    {chapters
                      .filter((c) => c.subjectId === editingVideo.subjectId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.chapterNumber}. {c.title}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Description
                  </span>
                  <textarea
                    rows={2}
                    value={editingVideo.description}
                    onChange={(e) =>
                      setEditingVideo((p) => (p ? { ...p, description: e.target.value } : null))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="flex items-center gap-3">
                {canEdit && (
                  <Button variant="primary" size="sm" onClick={() => void handleSaveMetadata()} disabled={savingEdit}>
                    {savingEdit ? 'Saving...' : 'Save Metadata & Access'}
                  </Button>
                )}
              </div>

              {/* Subtitles / Captions Manager */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Subtitles className="w-4 h-4 text-blue-600" />
                  Subtitles & Captions (.vtt / .srt)
                </h4>

                {editingVideo.subtitles.length > 0 && (
                  <div className="space-y-1.5">
                    {editingVideo.subtitles.map((tr) => (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60"
                      >
                        <div>
                          <span className="font-semibold">{tr.label}</span> ({tr.languageCode}) ·{' '}
                          <span className="text-slate-500">{tr.fileName}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={tr.enabled}
                              onChange={(e) =>
                                void updateAdminVideoSubtitle(token, editingVideo.id, tr.id, {
                                  enabled: e.target.checked,
                                }).then((r) => {
                                  setEditingVideo(r.video);
                                  onRefresh();
                                })
                              }
                            />
                            <span>Active</span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              void deleteAdminVideoSubtitle(token, editingVideo.id, tr.id).then(
                                (r) => {
                                  setEditingVideo(r.video);
                                  onRefresh();
                                }
                              )
                            }
                            className="text-red-600 hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={subLang}
                    onChange={(e) => {
                      const code = e.target.value;
                      setSubLang(code);
                      setSubLabel(code === 'hi' ? 'Hindi' : code === 'en' ? 'English' : 'Other');
                    }}
                    className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="en">English (en)</option>
                    <option value="hi">Hindi (hi)</option>
                  </select>
                  <input
                    type="text"
                    value={subLabel}
                    onChange={(e) => setSubLabel(e.target.value)}
                    placeholder="Track Label"
                    className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div>
                    <input
                      ref={subFileInputRef}
                      type="file"
                      accept=".vtt,.srt,text/vtt,application/x-subrip"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setSubFileName(f.name);
                        setSubText(await f.text());
                        e.target.value = '';
                      }}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => subFileInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5 mr-1" />
                      Load .VTT / .SRT File
                    </Button>
                  </div>
                </div>
                {canManageSubs && (
                  <>
                    <textarea
                      rows={2}
                      value={subText}
                      onChange={(e) => setSubText(e.target.value)}
                      placeholder="WEBVTT or SRT cue text (e.g. 00:00:01,000 --> 00:00:04,000)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={subUploading || !subText.trim()}
                      onClick={() => void handleUploadSubtitle()}
                    >
                      {subUploading ? 'Saving Track...' : 'Attach Subtitle Track'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Library Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <Film className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No matching video lessons
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Upload new videos in Upload Studio or adjust your filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                  <th className="p-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={
                        pageItems.length > 0 && pageItems.every((v) => selectedIds.includes(v.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(Array.from(new Set([...selectedIds, ...pageItems.map((v) => v.id)])));
                        } else {
                          const pageSet = new Set(pageItems.map((v) => v.id));
                          setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
                        }
                      }}
                    />
                  </th>
                  <th className="p-3 font-semibold">Video Lesson</th>
                  <th className="p-3 font-semibold">Syllabus</th>
                  <th className="p-3 font-semibold">Technical</th>
                  <th className="p-3 font-semibold">Visibility</th>
                  <th className="p-3 font-semibold">Views & Status</th>
                  <th className="p-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="p-3 align-top">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(v.id)}
                        onChange={() => toggleSelect(v.id)}
                        aria-label={`Select ${v.title}`}
                      />
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-3 min-w-[220px]">
                        {v.thumbnailUrl ? (
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title ? `${v.title} video thumbnail` : 'Video thumbnail'}
                            loading="lazy"
                            className="w-20 h-11 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="w-20 h-11 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                            <Film className="w-4 h-4 text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {v.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{v.teacherName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-300">
                      <p className="font-medium">
                        Class {v.classLevel} · {subjectNameById.get(v.subjectId) || 'Unassigned'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate max-w-[180px]">
                        {chapterTitleById.get(v.chapterId) || 'No Chapter'}
                      </p>
                    </td>
                    <td className="p-3 tabular-nums text-slate-700 dark:text-slate-300">
                      <p className="font-medium">
                        {v.technical.resolutionLabel} · {formatDurationClock(v.technical.durationSeconds)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatBytesCompact(v.technical.fileSizeBytes)} · {v.renditions.length} rendition(s)
                      </p>
                    </td>
                    <td className="p-3">
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300">
                        <Lock className="w-3 h-3" />
                        {VIDEO_ACCESS_LEVEL_LABELS[v.accessLevel]}
                      </span>
                    </td>
                    <td className="p-3 tabular-nums">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-semibold text-[11px] ${
                          v.status === 'published'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : v.status === 'failed'
                            ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {v.status}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {v.viewCount} views · {v.subtitles.length} caption(s)
                      </p>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void openInspector(v)}
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" />
                          Manage
                        </Button>
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void openSafeDeleteDialog(v.id)}
                            aria-label={`Delete ${v.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-600" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-600 dark:text-slate-400 tabular-nums">
              Page {safePage} of {totalPages} ({filtered.length} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
