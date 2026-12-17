import {
  Bookmark,
  CheckCircle2,
  Clock,
  Film,
  ListVideo,
  Play,
  Search,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Chapter, ClassLevel, Subject } from '../../../shared/types/academic.ts';
import type {
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoWatchProgressRecord,
} from '../../../shared/types/video.ts';
import {
  fetchStudentVideoCatalog,
  fetchStudentVideoDetail,
  formatDurationClock,
  type StudentVideoCatalogPayload,
} from '../../../services/videoApi.ts';
import { EmptyState } from '../../design-system/EmptyState.tsx';
import { StudentVideoWatchPage } from './StudentVideoWatchPage.tsx';

interface StudentVideoHubProps {
  selectedClass: ClassLevel;
  subjects: Subject[];
  chapters: Chapter[];
  authToken?: string | null;
  defaultAutoplayNext?: boolean;
  savedVideoIds?: string[];
  onToggleSaveVideo?: (video: VideoLessonRecord) => void;
  onAnnounce?: (msg: string) => void;
}

const LS_SAVED_VIDEOS = 'vidyasetu_saved_videos_local';
const LS_GUEST_ID = 'vidyasetu_video_guest_id';

function getGuestSessionId(): string {
  try {
    const existing = localStorage.getItem(LS_GUEST_ID);
    if (existing) return existing;
    const created = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(LS_GUEST_ID, created);
    return created;
  } catch {
    return 'guest_session';
  }
}

export function StudentVideoHub({
  selectedClass,
  subjects,
  chapters,
  authToken,
  defaultAutoplayNext = false,
  savedVideoIds: externalSavedIds,
  onToggleSaveVideo: externalToggleSave,
  onAnnounce,
}: StudentVideoHubProps) {
  const [catalog, setCatalog] = useState<StudentVideoCatalogPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<'discover' | 'playlists' | 'saved' | 'completed'>('discover');
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [sortBy, setSortBy] = useState<'recommended' | 'popular' | 'newest' | 'duration'>('recommended');

  const [activeWatchVideo, setActiveWatchVideo] = useState<
    (VideoLessonRecord & { playbackStreamUrl?: string; signedSubtitleUrls?: Record<string, string> }) | null
  >(null);
  const [activeWatchPlaylist, setActiveWatchPlaylist] = useState<VideoPlaylistRecord | null>(null);
  const [relatedVideos, setRelatedVideos] = useState<VideoLessonRecord[]>([]);

  const [localSavedIds, setLocalSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(LS_SAVED_VIDEOS);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const savedIds = externalSavedIds ?? localSavedIds;
  const guestSessionId = useMemo(() => getGuestSessionId(), []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchStudentVideoCatalog(authToken, selectedClass);
      setCatalog(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load video lessons.');
    } finally {
      setLoading(false);
    }
  }, [authToken, selectedClass]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const progressMap = useMemo(() => {
    const map = new Map<string, VideoWatchProgressRecord>();
    for (const [vid, prog] of Object.entries(catalog?.progressByVideoId ?? {})) {
      map.set(vid, prog);
    }
    return map;
  }, [catalog?.progressByVideoId]);

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s.name])),
    [subjects]
  );

  const openVideo = async (video: VideoLessonRecord, playlist: VideoPlaylistRecord | null = null) => {
    setActiveWatchVideo(video);
    setActiveWatchPlaylist(playlist);
    try {
      const detail = await fetchStudentVideoDetail(video.id, authToken);
      setActiveWatchVideo(detail.video);
      setRelatedVideos(detail.relatedVideos);
    } catch {
      setRelatedVideos([]);
    }
  };

  const handleToggleSave = (video: VideoLessonRecord) => {
    if (externalToggleSave) {
      externalToggleSave(video);
      return;
    }
    setLocalSavedIds((prev) => {
      const next = prev.includes(video.id)
        ? prev.filter((id) => id !== video.id)
        : [video.id, ...prev];
      try {
        localStorage.setItem(LS_SAVED_VIDEOS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleProgressUpdated = (
    videoId: string,
    pos: number,
    dur: number,
    completed: boolean
  ) => {
    setCatalog((prev) => {
      if (!prev) return prev;
      const pct = Math.min(100, Math.round((pos / Math.max(1, dur)) * 100));
      const nextProg: VideoWatchProgressRecord = {
        id: `local_${videoId}`,
        studentId: 'current',
        videoId,
        lastPositionSeconds: pos,
        totalDurationSeconds: dur,
        watchPercentage: completed ? 100 : pct,
        completed,
        lastQualityUsed: 'auto',
        playbackSpeedUsed: 1,
        lastWatchedAt: new Date().toISOString(),
      };
      const nextCompleted =
        completed && !prev.completedVideoIds.includes(videoId)
          ? [...prev.completedVideoIds, videoId]
          : prev.completedVideoIds;
      return {
        ...prev,
        progressByVideoId: {
          ...prev.progressByVideoId,
          [videoId]: nextProg,
        },
        completedVideoIds: nextCompleted,
      };
    });
  };

  const videoById = useMemo(() => {
    const map = new Map<string, VideoLessonRecord>();
    for (const v of catalog?.videos ?? []) map.set(v.id, v);
    return map;
  }, [catalog?.videos]);

  const filteredVideos = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    let list = catalog.videos.filter((v) => {
      if (tab === 'saved' && !savedIds.includes(v.id)) return false;
      if (tab === 'completed' && !progressMap.get(v.id)?.completed) return false;
      if (subjectFilter && v.subjectId !== subjectFilter) return false;
      if (q) {
        const subName = subjectNameById.get(v.subjectId)?.toLowerCase() || '';
        const match =
          v.title.toLowerCase().includes(q) ||
          v.teacherName.toLowerCase().includes(q) ||
          subName.includes(q) ||
          v.tags.some((t) => t.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });

    if (sortBy === 'popular') {
      list = [...list].sort((a, b) => b.viewCount - a.viewCount);
    } else if (sortBy === 'newest') {
      list = [...list].sort((a, b) =>
        (b.publishedAt || b.uploadedAt).localeCompare(a.publishedAt || a.uploadedAt)
      );
    } else if (sortBy === 'duration') {
      list = [...list].sort((a, b) => a.technical.durationSeconds - b.technical.durationSeconds);
    } else {
      const recRank = new Map(catalog.recommendedLessons.map((v, i) => [v.id, i]));
      list = [...list].sort(
        (a, b) => (recRank.get(a.id) ?? 999) - (recRank.get(b.id) ?? 999)
      );
    }
    return list;
  }, [catalog, progressMap, savedIds, search, sortBy, subjectFilter, subjectNameById, tab]);

  if (activeWatchVideo && catalog) {
    const plVideos = activeWatchPlaylist
      ? activeWatchPlaylist.videoIds
          .map((id) => videoById.get(id))
          .filter((v): v is VideoLessonRecord => Boolean(v))
      : [];
    return (
      <StudentVideoWatchPage
        video={activeWatchVideo}
        playlist={activeWatchPlaylist}
        playlistVideos={plVideos}
        relatedVideos={relatedVideos}
        progressMap={progressMap}
        subjects={subjects}
        chapters={chapters}
        savedVideoIds={savedIds}
        defaultAutoplayNext={defaultAutoplayNext || catalog.playerSettings.autoplayNextInPlaylist}
        playerSettings={catalog.playerSettings}
        authToken={authToken}
        guestSessionId={guestSessionId}
        onSelectVideo={(vid, pl) => void openVideo(vid, pl)}
        onToggleSaveVideo={handleToggleSave}
        onBack={() => {
          setActiveWatchVideo(null);
          void loadCatalog();
        }}
        onProgressUpdated={handleProgressUpdated}
        onAnnounce={onAnnounce}
      />
    );
  }

  const renderVideoCard = (v: VideoLessonRecord, playlistContext: VideoPlaylistRecord | null = null) => {
    const prog = progressMap.get(v.id);
    const saved = savedIds.includes(v.id);
    return (
      <div
        key={v.id}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col hover:border-blue-400 transition-colors"
      >
        <button
          type="button"
          onClick={() => void openVideo(v, playlistContext)}
          className="text-left group flex-1 flex flex-col"
        >
          <div className="aspect-video bg-slate-100 dark:bg-slate-800 relative w-full overflow-hidden">
            {v.thumbnailUrl ? (
              <img
                src={v.thumbnailUrl}
                alt={v.title}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Film className="w-8 h-8 text-slate-400" />
              </div>
            )}
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-semibold tabular-nums">
              {formatDurationClock(v.technical.durationSeconds)}
            </span>
            {prog && prog.watchPercentage > 0 && (
              <div className="absolute bottom-0 inset-x-0 h-1 bg-black/40">
                <div
                  className={`h-full ${prog.completed ? 'bg-emerald-500' : 'bg-blue-500'}`}
                  style={{ width: `${prog.watchPercentage}%` }}
                />
              </div>
            )}
          </div>

          <div className="p-3.5 space-y-1.5 flex-1">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-blue-700 dark:text-blue-400">
              <span className="truncate">
                Class {v.classLevel} · {subjectNameById.get(v.subjectId) || 'Lesson'}
              </span>
              {prog?.completed && (
                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  Done
                </span>
              )}
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
              {v.title}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {v.teacherName} · {v.technical.resolutionLabel}
            </p>
          </div>
        </button>

        <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500 tabular-nums">{v.viewCount} views</span>
          <button
            type="button"
            onClick={() => handleToggleSave(v)}
            className={`inline-flex items-center gap-1 font-medium ${
              saved ? 'text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            {saved ? 'Saved' : 'Save'}
          </button>
        </div>
      </div>
    );
  };

  const continueVideos = (catalog?.continueWatching ?? []).filter((v) =>
    videoById.has(v.id)
  );

  return (
    <div className="space-y-5">
      {/* Header & Navigation */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Video Lessons & Playlists
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Recorded lectures, chapter series, saved videos, and automatic resume watching for Class {selectedClass}.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['discover', 'All Videos'],
                ['playlists', 'Playlists'],
                ['saved', `Saved (${savedIds.length})`],
                ['completed', 'Completed'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`min-h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  tab === id
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="relative block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search video lessons, teachers, topics..."
              className="w-full min-h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </label>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="">All Subjects</option>
            {subjects
              .filter((s) => s.classLevel === selectedClass)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            <option value="recommended">Recommended</option>
            <option value="popular">Most Popular</option>
            <option value="newest">Recently Added</option>
            <option value="duration">Shortest First</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-56 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
            />
          ))}
        </div>
      ) : errorMsg ? (
        <EmptyState
          icon={<Film className="w-6 h-6" />}
          readinessLabel="Video Library Unavailable"
          title="Unable to load video library"
          description={errorMsg}
          actionLabel="Try Again"
          onAction={() => void loadCatalog()}
        />
      ) : tab === 'playlists' ? (
        (catalog?.playlists.length ?? 0) === 0 ? (
          <EmptyState
            icon={<ListVideo className="w-6 h-6" />}
            readinessLabel="Video Playlists: 0 Published"
            title="No video playlists published yet"
            description="Structured chapter playlists will appear here once published by educators."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {catalog!.playlists.map((pl) => {
              const firstVid = pl.videoIds
                .map((id) => videoById.get(id))
                .find((v): v is VideoLessonRecord => Boolean(v));
              const completedCount = pl.videoIds.filter(
                (id) => progressMap.get(id)?.completed
              ).length;
              return (
                <div
                  key={pl.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between p-4 space-y-3"
                >
                  <div>
                    <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-400 font-semibold">
                      <span>
                        Class {pl.classLevel} · {subjectNameById.get(pl.subjectId) || 'Course'}
                      </span>
                      <span className="tabular-nums">{pl.videoIds.length} lessons</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {pl.title}
                    </h3>
                    {pl.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                        {pl.description}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>Course Progress</span>
                      <span>
                        {completedCount} / {pl.videoIds.length} completed
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!firstVid}
                      onClick={() => firstVid && void openVideo(firstVid, pl)}
                      className="w-full min-h-10 rounded-lg bg-blue-700 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {firstVid ? 'Watch Playlist' : 'No accessible videos'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-6">
          {/* Continue Watching Shelf */}
          {tab === 'discover' && !search && !subjectFilter && continueVideos.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                Continue Watching
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {continueVideos.slice(0, 4).map((v) => renderVideoCard(v))}
              </div>
            </section>
          )}

          {/* Main Grid */}
          <section className="space-y-3">
            {tab === 'discover' && (
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                Video Library ({filteredVideos.length})
              </h3>
            )}

            {filteredVideos.length === 0 ? (
              <EmptyState
                icon={<Film className="w-6 h-6" />}
                readinessLabel={
                  tab === 'saved'
                    ? 'Saved Videos: 0'
                    : tab === 'completed'
                    ? 'Completed Videos: 0'
                    : 'Video Lessons: 0 Published'
                }
                title={
                  tab === 'saved'
                    ? 'No saved video lessons'
                    : tab === 'completed'
                    ? 'No completed videos yet'
                    : 'No published video lessons available'
                }
                description={
                  tab === 'saved'
                    ? 'Tap Save Video on any lesson to build your quick revision watchlist.'
                    : tab === 'completed'
                    ? 'Complete watching lessons to track finished chapters here.'
                    : 'Published video lessons for your class and subject will appear here once uploaded by VidyaSetu educators.'
                }
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {filteredVideos.map((v) => renderVideoCard(v))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
