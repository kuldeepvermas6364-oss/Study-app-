import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Play,
  Share2,
} from 'lucide-react';
import { useState } from 'react';
import type { Chapter, Subject } from '../../../shared/types/academic.ts';
import type {
  VideoIssueReportRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
  VideoWatchProgressRecord,
} from '../../../shared/types/video.ts';
import {
  formatDurationClock,
  reportStudentVideoIssue,
  type StudentVideoPlayerSettings,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';
import { VidyaVideoPlayer } from './VidyaVideoPlayer.tsx';

interface StudentVideoWatchPageProps {
  video: VideoLessonRecord & {
    playbackStreamUrl?: string;
    signedSubtitleUrls?: Record<string, string>;
  };
  playlist: VideoPlaylistRecord | null;
  playlistVideos: Array<
    VideoLessonRecord & {
      playbackStreamUrl?: string;
      signedSubtitleUrls?: Record<string, string>;
    }
  >;
  relatedVideos: Array<
    VideoLessonRecord & {
      playbackStreamUrl?: string;
      signedSubtitleUrls?: Record<string, string>;
    }
  >;
  progressMap: Map<string, VideoWatchProgressRecord>;
  subjects: Subject[];
  chapters: Chapter[];
  savedVideoIds: string[];
  defaultAutoplayNext: boolean;
  playerSettings: StudentVideoPlayerSettings;
  authToken?: string | null;
  guestSessionId?: string;
  onSelectVideo: (video: VideoLessonRecord, playlist: VideoPlaylistRecord | null) => void;
  onToggleSaveVideo: (video: VideoLessonRecord) => void;
  onBack: () => void;
  onProgressUpdated: (videoId: string, pos: number, dur: number, completed: boolean) => void;
  onAnnounce?: (msg: string) => void;
}

export function StudentVideoWatchPage({
  video,
  playlist,
  playlistVideos,
  relatedVideos,
  progressMap,
  subjects,
  chapters,
  savedVideoIds,
  defaultAutoplayNext,
  playerSettings,
  authToken,
  guestSessionId,
  onSelectVideo,
  onToggleSaveVideo,
  onBack,
  onProgressUpdated,
  onAnnounce,
}: StudentVideoWatchPageProps) {
  const [autoplayNext, setAutoplayNext] = useState(
    defaultAutoplayNext || Boolean(playerSettings.autoplayNextInPlaylist)
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] =
    useState<VideoIssueReportRecord['reason']>('playback_failed');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const subjectName = subjects.find((s) => s.id === video.subjectId)?.name;
  const chapterObj = chapters.find((c) => c.id === video.chapterId);
  const chapterLabel = chapterObj ? `Ch. ${chapterObj.chapterNumber}: ${chapterObj.title}` : '';

  const currentIdx = playlistVideos.findIndex((v) => v.id === video.id);
  const prevLesson = currentIdx > 0 ? playlistVideos[currentIdx - 1] : null;
  const nextLesson =
    currentIdx >= 0 && currentIdx < playlistVideos.length - 1
      ? playlistVideos[currentIdx + 1]
      : null;

  const isSaved = savedVideoIds.includes(video.id);
  const initialPos = progressMap.get(video.id)?.lastPositionSeconds || 0;

  const handleReportSubmit = async () => {
    setReportSubmitting(true);
    try {
      await reportStudentVideoIssue(
        video.id,
        { reason: reportReason, details: reportDetails.trim() },
        authToken
      );
      setReportOpen(false);
      setReportDetails('');
      onAnnounce?.('Issue reported to VidyaSetu academic team.');
    } catch {
      onAnnounce?.('Unable to submit video report right now.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleShare = async () => {
    const shareText = `${video.title} — VidyaSetu Class ${video.classLevel}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: shareText, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(window.location.href);
        onAnnounce?.('Lesson link copied to clipboard.');
      }
    } catch {
      // User dismissed share
    }
  };

  const useTheaterFullSpan = !playlist || playerSettings.defaultLayout === 'theater';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="secondary" size="sm" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Video Lessons
        </Button>

        {playlist && (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!prevLesson}
              onClick={() => prevLesson && onSelectVideo(prevLesson, playlist)}
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!nextLesson}
              onClick={() => nextLesson && onSelectVideo(nextLesson, playlist)}
            >
              Next
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Video Player & Details */}
        <div className={`${useTheaterFullSpan ? 'lg:col-span-12' : 'lg:col-span-8'} space-y-4`}>
          <VidyaVideoPlayer
            video={video}
            playlistId={playlist?.id}
            initialPositionSeconds={initialPos}
            authToken={authToken}
            guestSessionId={guestSessionId}
            playerSettings={playerSettings}
            onProgressSaved={(pos, dur, comp) => onProgressUpdated(video.id, pos, dur, comp)}
            onCompleted={() => {
              if (autoplayNext && nextLesson) {
                onSelectVideo(nextLesson, playlist);
              }
            }}
          />

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Class {video.classLevel}
                  {subjectName ? ` · ${subjectName}` : ''}
                  {chapterLabel ? ` · ${chapterLabel}` : ''}
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {video.title}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
                  {video.teacherName} · {video.technical.resolutionLabel} ·{' '}
                  {formatDurationClock(video.technical.durationSeconds)} · {video.viewCount} views
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant={isSaved ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => onToggleSaveVideo(video)}
                >
                  <Bookmark className="w-3.5 h-3.5 mr-1.5" />
                  {isSaved ? 'Saved' : 'Save Video'}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void handleShare()}>
                  <Share2 className="w-3.5 h-3.5 mr-1.5" />
                  Share
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setReportOpen((o) => !o)}>
                  <Flag className="w-3.5 h-3.5 mr-1.5" />
                  Report
                </Button>
              </div>
            </div>

            {video.description && (
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800">
                {video.description}
              </p>
            )}

            {reportOpen && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Report a Video Lesson Issue
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={reportReason}
                    onChange={(e) =>
                      setReportReason(e.target.value as VideoIssueReportRecord['reason'])
                    }
                    className="min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="playback_failed">Playback / Loading Error</option>
                    <option value="buffering">Frequent Buffering</option>
                    <option value="audio_sync">Audio Out of Sync / Missing</option>
                    <option value="subtitle_issue">Subtitle / Caption Error</option>
                    <option value="wrong_chapter">Wrong Chapter / Subject Mapping</option>
                    <option value="other">Other Issue</option>
                  </select>
                  <input
                    type="text"
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Briefly describe the timestamp or issue..."
                    className="min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={reportSubmitting}
                    onClick={() => void handleReportSubmit()}
                  >
                    {reportSubmitting ? 'Submitting...' : 'Submit Report'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setReportOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Playlist Sidebar */}
        {playlist && (
          <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {playlist.title}
                </h3>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  Lesson {Math.max(1, currentIdx + 1)} of {playlistVideos.length}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={autoplayNext}
                  onChange={(e) => setAutoplayNext(e.target.checked)}
                />
                <span>Autoplay</span>
              </label>
            </div>

            <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {playlistVideos.map((pv, i) => {
                const active = pv.id === video.id;
                const prog = progressMap.get(pv.id);
                return (
                  <button
                    key={pv.id}
                    type="button"
                    onClick={() => onSelectVideo(pv, playlist)}
                    className={`w-full text-left p-3 flex items-start gap-2.5 transition-colors ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-500 tabular-nums mt-0.5 w-5 shrink-0">
                      {active ? <Play className="w-3.5 h-3.5 text-blue-600 fill-current" /> : i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-semibold line-clamp-2 ${
                          active
                            ? 'text-blue-800 dark:text-blue-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {pv.title}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5 flex items-center gap-1.5">
                        <span>{formatDurationClock(pv.technical.durationSeconds)}</span>
                        {prog?.completed && (
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 inline" />
                        )}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Related Video Lessons */}
      {relatedVideos.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Related Lessons
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {relatedVideos.map((rv) => (
              <button
                key={rv.id}
                type="button"
                onClick={() => onSelectVideo(rv, null)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-blue-400 transition-colors"
              >
                <div className="aspect-video bg-slate-100 dark:bg-slate-800 relative">
                  {rv.thumbnailUrl ? (
                    <img
                      src={rv.thumbnailUrl}
                      alt={rv.title ? `${rv.title} video thumbnail` : 'Related video thumbnail'}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Play className="w-7 h-7 text-slate-400" />
                    </div>
                  )}
                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-semibold tabular-nums">
                    {formatDurationClock(rv.technical.durationSeconds)}
                  </span>
                </div>
                <div className="p-3">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
                    {rv.title}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {rv.teacherName} · {rv.technical.resolutionLabel}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
