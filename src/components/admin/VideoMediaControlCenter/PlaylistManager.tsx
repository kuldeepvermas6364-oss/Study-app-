import { ArrowDown, ArrowUp, CalendarClock, ListVideo, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { AcademicStream, EducationBoard, Subject } from '../../../shared/types/academic.ts';
import type {
  VideoAccessLevel,
  VideoLessonRecord,
  VideoPlaylistRecord,
} from '../../../shared/types/video.ts';
import {
  deleteAdminPlaylist,
  saveAdminPlaylist,
  transitionAdminPlaylistStatus,
  VIDEO_ACCESS_LEVEL_LABELS,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface PlaylistManagerProps {
  token: string;
  playlists: VideoPlaylistRecord[];
  videos: VideoLessonRecord[];
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function PlaylistManager({
  token,
  playlists,
  videos,
  boards,
  streams,
  subjects,
  onRefresh,
  onFeedback,
}: PlaylistManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [boardId, setBoardId] = useState(boards[0]?.id || 'board-cbse');
  const [classLevel, setClassLevel] = useState<10 | 12>(12);
  const [streamId, setStreamId] = useState(streams[0]?.id || 'board-cbse-12-science');
  const [subjectId, setSubjectId] = useState('');
  const [accessLevel, setAccessLevel] = useState<VideoAccessLevel>('logged_in_students');
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [scheduleTargetId, setScheduleTargetId] = useState<string | null>(null);
  const [dateIst, setDateIst] = useState('');
  const [timeIst, setTimeIst] = useState('08:00');

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setSubjectId('');
    setAccessLevel('logged_in_students');
    setSelectedVideoIds([]);
  };

  const loadForEdit = (pl: VideoPlaylistRecord) => {
    setEditingId(pl.id);
    setTitle(pl.title);
    setDescription(pl.description);
    setBoardId(pl.boardId);
    setClassLevel(pl.classLevel);
    setStreamId(pl.streamId);
    setSubjectId(pl.subjectId);
    setAccessLevel(pl.visibility);
    setSelectedVideoIds(pl.videoIds);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      onFeedback('Playlist title is required.', true);
      return;
    }
    setSaving(true);
    try {
      await saveAdminPlaylist(token, {
        id: editingId || undefined,
        title: title.trim(),
        description: description.trim(),
        boardId,
        classLevel,
        streamId,
        subjectId,
        visibility: accessLevel,
        videoIds: selectedVideoIds,
      });
      onFeedback(editingId ? 'Playlist updated cleanly.' : 'Course playlist created.');
      resetForm();
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save playlist.', true);
    } finally {
      setSaving(false);
    }
  };

  const moveVideoOrder = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= selectedVideoIds.length) return;
    const copy = [...selectedVideoIds];
    const [picked] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, picked);
    setSelectedVideoIds(copy);
  };

  const handleStatusChange = async (
    playlistId: string,
    status: VideoPlaylistRecord['status'],
    sched?: { dateIst: string; timeIst: string }
  ) => {
    try {
      await transitionAdminPlaylistStatus(token, playlistId, {
        status,
        dateIst: sched?.dateIst,
        timeIst: sched?.timeIst,
      });
      setScheduleTargetId(null);
      onFeedback(`Playlist status updated to ${status}.`);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Status transition failed.', true);
    }
  };

  const handleDelete = async (playlistId: string) => {
    try {
      await deleteAdminPlaylist(token, playlistId);
      if (editingId === playlistId) resetForm();
      onFeedback('Playlist deleted.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to delete playlist.', true);
    }
  };

  const subjectNameById = new Map(subjects.map((s) => [s.id, s.name]));
  const videoById = new Map(videos.map((v) => [v.id, v]));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Create / Edit Form */}
      <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {editingId ? 'Edit Course Playlist' : 'Create Course Playlist'}
          </h3>
          {editingId && (
            <Button variant="ghost" size="sm" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <label className="block">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Playlist Title *
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Class 12 Physics Chapter 1 Complete Series"
            className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Description
          </span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Class
            </span>
            <select
              value={classLevel}
              onChange={(e) => setClassLevel(Number(e.target.value) === 10 ? 10 : 12)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Subject
            </span>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="">All / Multi-Subject</option>
              {subjects
                .filter((s) => s.classLevel === classLevel)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Access Level
          </span>
          <select
            value={accessLevel}
            onChange={(e) => setAccessLevel(e.target.value as VideoAccessLevel)}
            className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            {Object.entries(VIDEO_ACCESS_LEVEL_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </label>

        {/* Lesson Selection & Ordering */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Ordered Lessons ({selectedVideoIds.length})
          </span>
          {selectedVideoIds.length > 0 && (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {selectedVideoIds.map((vidId, idx) => {
                const v = videoById.get(vidId);
                return (
                  <div
                    key={vidId}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-xs"
                  >
                    <span className="truncate font-medium">
                      {idx + 1}. {v?.title || vidId}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveVideoOrder(idx, -1)}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        aria-label="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveVideoOrder(idx, 1)}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        aria-label="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedVideoIds((prev) => prev.filter((id) => id !== vidId))
                        }
                        className="p-1 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        aria-label="Remove lesson"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <select
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (id && !selectedVideoIds.includes(id)) {
                setSelectedVideoIds((prev) => [...prev, id]);
              }
            }}
            className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="">+ Add video lesson to playlist...</option>
            {videos
              .filter((v) => !selectedVideoIds.includes(v.id))
              .map((v) => (
                <option key={v.id} value={v.id}>
                  Class {v.classLevel} · {v.title} ({v.status})
                </option>
              ))}
          </select>
        </div>

        <Button variant="primary" onClick={() => void handleSave()} disabled={saving} className="w-full">
          <Plus className="w-4 h-4 mr-1.5" />
          {saving ? 'Saving...' : editingId ? 'Update Playlist' : 'Create Playlist'}
        </Button>
      </div>

      {/* Playlists List */}
      <div className="lg:col-span-7 space-y-3">
        {playlists.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <ListVideo className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No video playlists created yet
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Group related lessons into ordered chapter series or board exam revision courses.
            </p>
          </div>
        ) : (
          playlists.map((pl) => (
            <div
              key={pl.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {pl.thumbnailUrl ? (
                    <img
                      src={pl.thumbnailUrl}
                      alt={pl.title ? `${pl.title} playlist thumbnail` : 'Playlist thumbnail'}
                      loading="lazy"
                      className="w-24 h-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-24 h-14 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      <ListVideo className="w-5 h-5 text-slate-500" />
                    </div>
                  )}
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {pl.title}
                      </h4>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {pl.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Class {pl.classLevel} · {subjectNameById.get(pl.subjectId) || 'All Subjects'} ·{' '}
                      <span className="tabular-nums">{pl.videoIds.length} lessons</span> ·{' '}
                      <span className="tabular-nums">{pl.viewCount} views</span>
                    </p>
                    {pl.scheduledIstLabel && (
                      <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                        Scheduled: {pl.scheduledIstLabel}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button variant="secondary" size="sm" onClick={() => loadForEdit(pl)}>
                    Edit
                  </Button>
                  {pl.status !== 'published' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleStatusChange(pl.id, 'published')}
                    >
                      Publish
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleStatusChange(pl.id, 'draft')}
                    >
                      Unpublish
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setScheduleTargetId(scheduleTargetId === pl.id ? null : pl.id)
                    }
                  >
                    <CalendarClock className="w-3.5 h-3.5 mr-1" />
                    Schedule
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDelete(pl.id)}
                    aria-label="Delete playlist"
                  >
                    <Trash2 className="w-4 h-4 text-red-600" />
                  </Button>
                </div>
              </div>

              {scheduleTargetId === pl.id && (
                <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Date (IST)
                    </span>
                    <input
                      type="date"
                      value={dateIst}
                      onChange={(e) => setDateIst(e.target.value)}
                      className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Time (IST)
                    </span>
                    <input
                      type="time"
                      value={timeIst}
                      onChange={(e) => setTimeIst(e.target.value)}
                      className="min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </label>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      if (!dateIst) return;
                      void handleStatusChange(pl.id, 'scheduled', { dateIst, timeIst });
                    }}
                  >
                    Confirm IST Schedule
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
