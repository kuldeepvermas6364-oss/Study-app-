import {
  AlertTriangle,
  Captions,
  Check,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { selectDeviceAwareAdaptiveQuality } from '../../../shared/domain/videoSecurity.ts';
import type {
  PlaybackSpeedOption,
  VideoLessonRecord,
  VideoPlayerStatus,
  VideoQualityLabel,
} from '../../../shared/types/video.ts';
import {
  formatDurationClock,
  saveStudentWatchProgress,
  sendVideoTelemetryEvent,
  type StudentVideoPlayerSettings,
} from '../../../services/videoApi.ts';

const DEFAULT_SPEED_OPTIONS: PlaybackSpeedOption[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const LS_SPEED_KEY = 'vidyasetu_video_speed';
const LS_QUALITY_KEY = 'vidyasetu_video_quality';

interface NetworkConnectionLike {
  downlink?: number;
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: string, cb: () => void) => void;
  removeEventListener?: (type: string, cb: () => void) => void;
}

interface WebkitFullscreenVideoEl extends HTMLVideoElement {
  webkitSupportsFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
}

export interface PlayerCapabilities {
  supportsFullscreen: boolean;
  supportsWebkitVideoFullscreen: boolean;
  supportsPiP: boolean;
  supportsMediaSession: boolean;
  supportsOrientationLock: boolean;
  isMobileViewport: boolean;
  isOnline: boolean;
  downlinkMbps?: number;
  effectiveType?: string;
  saveData?: boolean;
}

export function detectPlayerCapabilities(videoEl?: HTMLVideoElement | null): PlayerCapabilities {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      supportsFullscreen: false,
      supportsWebkitVideoFullscreen: false,
      supportsPiP: false,
      supportsMediaSession: false,
      supportsOrientationLock: false,
      isMobileViewport: false,
      isOnline: true,
    };
  }
  const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
  const doc = document as Document & { webkitFullscreenEnabled?: boolean };
  const webkitVid = videoEl as WebkitFullscreenVideoEl | null | undefined;
  const supportsStdFullscreen = Boolean(document.fullscreenEnabled || doc.webkitFullscreenEnabled);
  const supportsWebkitVideoFullscreen = Boolean(webkitVid?.webkitSupportsFullscreen || webkitVid?.webkitEnterFullscreen);
  const scrOrientation = (screen as Screen & { orientation?: { lock?: unknown } }).orientation;

  return {
    supportsFullscreen: supportsStdFullscreen || supportsWebkitVideoFullscreen,
    supportsWebkitVideoFullscreen,
    supportsPiP: Boolean(document.pictureInPictureEnabled && !videoEl?.disablePictureInPicture),
    supportsMediaSession: 'mediaSession' in navigator,
    supportsOrientationLock: Boolean(scrOrientation && typeof scrOrientation.lock === 'function'),
    isMobileViewport: window.innerWidth < 768,
    isOnline: navigator.onLine !== false,
    downlinkMbps: nav.connection?.downlink,
    effectiveType: nav.connection?.effectiveType,
    saveData: nav.connection?.saveData,
  };
}

interface VidyaVideoPlayerProps {
  video: VideoLessonRecord & {
    playbackStreamUrl?: string;
    signedSubtitleUrls?: Record<string, string>;
  };
  playlistId?: string;
  initialPositionSeconds?: number;
  authToken?: string | null;
  guestSessionId?: string;
  playerSettings: StudentVideoPlayerSettings;
  onCompleted?: () => void;
  onProgressSaved?: (positionSec: number, durationSec: number, completed: boolean) => void;
}

export function VidyaVideoPlayer({
  video,
  playlistId,
  initialPositionSeconds = 0,
  authToken,
  guestSessionId,
  playerSettings,
  onCompleted,
  onProgressSaved,
}: VidyaVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const allowedSpeeds = useMemo(
    () =>
      playerSettings.allowedPlaybackSpeeds?.length
        ? playerSettings.allowedPlaybackSpeeds
        : DEFAULT_SPEED_OPTIONS,
    [playerSettings.allowedPlaybackSpeeds]
  );

  const [capabilities, setCapabilities] = useState<PlayerCapabilities>(() => detectPlayerCapabilities());
  const [playerStatus, setPlayerStatus] = useState<VideoPlayerStatus>('loading');
  const [errorText, setErrorText] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<number>(initialPositionSeconds);
  const [duration, setDuration] = useState<number>(video.technical.durationSeconds || 0);
  const [bufferedEnd, setBufferedEnd] = useState<number>(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState<'none' | 'speed' | 'quality' | 'captions'>('none');
  const [seekToast, setSeekToast] = useState<string | null>(null);
  const [stallTick, setStallTick] = useState(0);

  const [speed, setSpeed] = useState<PlaybackSpeedOption>(() => {
    if (!playerSettings.rememberStudentPreferences) return 1;
    try {
      const saved = Number(localStorage.getItem(LS_SPEED_KEY));
      if (allowedSpeeds.includes(saved as PlaybackSpeedOption)) {
        return saved as PlaybackSpeedOption;
      }
    } catch {
      // ignore
    }
    return allowedSpeeds.includes(1) ? 1 : allowedSpeeds[0];
  });

  const [selectedQuality, setSelectedQuality] = useState<VideoQualityLabel>(() => {
    if (playerSettings.rememberStudentPreferences) {
      try {
        const saved = localStorage.getItem(LS_QUALITY_KEY) as VideoQualityLabel | null;
        if (saved && (saved === 'auto' || video.renditions.some((r) => r.quality === saved))) {
          return saved;
        }
      } catch {
        // ignore
      }
    }
    return playerSettings.defaultQualityPolicy || 'auto';
  });

  const stallCountRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const viewSentRef = useRef(false);
  const pendingResumeTimeRef = useRef<number | null>(
    initialPositionSeconds > 3 ? initialPositionSeconds : null
  );
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const heartbeatElapsedRef = useRef(0);

  // Listen to online/offline, viewport resize, network connection change, and OS fullscreen changes
  useEffect(() => {
    const refreshCaps = () => setCapabilities(detectPlayerCapabilities(videoRef.current));
    refreshCaps();

    const handleOnline = () => {
      refreshCaps();
      const el = videoRef.current;
      if (el && playerStatus === 'error') {
        setErrorText('');
        setPlayerStatus('recovering');
        el.load();
        void el.play().catch(() => {});
      }
    };
    const handleOffline = () => {
      refreshCaps();
    };
    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };

    const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('resize', refreshCaps);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    nav.connection?.addEventListener?.('change', refreshCaps);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('resize', refreshCaps);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      nav.connection?.removeEventListener?.('change', refreshCaps);
    };
  }, [playerStatus]);

  const activeAutoQuality = useMemo<VideoQualityLabel>(() => {
    if (selectedQuality !== 'auto') return selectedQuality;
    const chosen = selectDeviceAwareAdaptiveQuality({
      renditions: video.renditions,
      preferredQuality: 'auto',
      downlinkMbps: capabilities.downlinkMbps,
      effectiveType: capabilities.effectiveType,
      saveData: capabilities.saveData,
      isMobileViewport: capabilities.isMobileViewport,
      screenHeightPx: typeof window !== 'undefined' ? window.screen.height : 1080,
      bufferStallCount: stallTick,
      mobileQualityCeiling: playerSettings.mobileQualityCeiling,
      lowBandwidthPolicy: playerSettings.lowBandwidthPolicy,
    });
    return chosen?.quality ?? 'auto';
  }, [
    capabilities.downlinkMbps,
    capabilities.effectiveType,
    capabilities.isMobileViewport,
    capabilities.saveData,
    playerSettings.lowBandwidthPolicy,
    playerSettings.mobileQualityCeiling,
    selectedQuality,
    stallTick,
    video.renditions,
  ]);

  const activeSrc = useMemo(() => {
    const targetQuality = selectedQuality === 'auto' ? activeAutoQuality : selectedQuality;
    const match = video.renditions.find((r) => r.quality === targetQuality);
    return match?.url || video.playbackStreamUrl || video.originalPlaybackUrl;
  }, [activeAutoQuality, selectedQuality, video.originalPlaybackUrl, video.playbackStreamUrl, video.renditions]);

  const enabledSubtitles = useMemo(
    () => video.subtitles.filter((s) => s.enabled),
    [video.subtitles]
  );

  const [activeSubtitleId, setActiveSubtitleId] = useState<string>(() => {
    if (!playerSettings.enableCaptionsByDefault && playerSettings.defaultSubtitleBehavior === 'off') {
      return 'off';
    }
    const targetLang =
      playerSettings.defaultSubtitleBehavior === 'auto_preferred'
        ? video.language || playerSettings.defaultSubtitleLanguage || 'en'
        : playerSettings.defaultSubtitleLanguage || 'en';
    const match =
      video.subtitles.find((s) => s.enabled && s.languageCode === targetLang) ||
      video.subtitles.find((s) => s.enabled);
    return match?.id ?? 'off';
  });

  const autoHideDelayMs = Math.max(1000, playerSettings.autoHideControlsMs || 3000);
  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (videoRef.current && !videoRef.current.paused && settingsOpen === 'none') {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, autoHideDelayMs);
    }
  }, [autoHideDelayMs, settingsOpen]);

  const persistProgress = useCallback(
    (completedFlag = false) => {
      const el = videoRef.current;
      if (!el) return;
      const pos = Math.round(el.currentTime || 0);
      const dur = Math.round(el.duration || video.technical.durationSeconds || 1);
      onProgressSaved?.(pos, dur, completedFlag);
      void saveStudentWatchProgress(
        video.id,
        {
          guestSessionId,
          playlistId,
          lastPositionSeconds: pos,
          totalDurationSeconds: dur,
          completed: completedFlag,
          lastQualityUsed: selectedQuality,
          playbackSpeedUsed: speed,
        },
        authToken
      ).catch(() => {});
    },
    [authToken, guestSessionId, onProgressSaved, playlistId, selectedQuality, speed, video.id, video.technical.durationSeconds]
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    viewSentRef.current = false;
    stallCountRef.current = 0;
    setStallTick(0);
    pendingResumeTimeRef.current = initialPositionSeconds > 3 ? initialPositionSeconds : null;
    setPlayerStatus('loading');
    setErrorText('');
    setCurrentTime(initialPositionSeconds);
  }, [initialPositionSeconds, video.id]);

  // MediaSession integration for mobile lock-screen / OS media controls
  useEffect(() => {
    if (!capabilities.supportsMediaSession) return;
    try {
      const ms = navigator.mediaSession;
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: video.title,
          artist: video.teacherName || 'VidyaSetu Faculty',
          album: `Class ${video.classLevel} · VidyaSetu`,
          artwork: video.thumbnailUrl ? [{ src: video.thumbnailUrl, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
      }
      ms.setActionHandler('play', () => void videoRef.current?.play().catch(() => {}));
      ms.setActionHandler('pause', () => videoRef.current?.pause());
      ms.setActionHandler('seekbackward', () => {
        if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
      });
      ms.setActionHandler('seekforward', () => {
        if (videoRef.current) videoRef.current.currentTime = Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + 10);
      });
    } catch {
      // Unsupported action handler in current browser
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
      } catch {
        // ignore
      }
    };
  }, [capabilities.supportsMediaSession, video.classLevel, video.teacherName, video.thumbnailUrl, video.title]);

  useEffect(() => {
    return () => {
      persistProgress(false);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [persistProgress]);

  const heartbeatCadenceSec = Math.max(5, playerSettings.watchHeartbeatIntervalSeconds || 10);
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.ended) return;
      heartbeatElapsedRef.current += 5;
      if (heartbeatElapsedRef.current >= heartbeatCadenceSec) {
        persistProgress(false);
        void sendVideoTelemetryEvent(
          video.id,
          {
            guestSessionId,
            playlistId,
            eventType: 'watch_heartbeat',
            positionSeconds: Math.round(el.currentTime),
            durationSeconds: Math.round(el.duration || 0),
            quality: selectedQuality === 'auto' ? activeAutoQuality : selectedQuality,
            watchDeltaSeconds: heartbeatElapsedRef.current,
          },
          authToken
        ).catch(() => {});
        heartbeatElapsedRef.current = 0;
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [activeAutoQuality, authToken, guestSessionId, heartbeatCadenceSec, persistProgress, playlistId, selectedQuality, video.id]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const tracks = el.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const t = tracks[i];
      t.mode = t.id === activeSubtitleId || t.label === activeSubtitleId ? 'showing' : 'hidden';
    }
  }, [activeSubtitleId, enabledSubtitles]);

  const togglePlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused || el.ended) {
      try {
        await el.play();
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Unable to start playback.');
        setPlayerStatus('error');
      }
    } else {
      el.pause();
    }
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const el = videoRef.current;
      if (!el) return;
      const target = Math.max(0, Math.min(el.duration || duration || 0, el.currentTime + deltaSeconds));
      el.currentTime = target;
      setCurrentTime(target);
      setSeekToast(deltaSeconds > 0 ? `+${deltaSeconds}s` : `${deltaSeconds}s`);
      window.setTimeout(() => setSeekToast(null), 700);
      scheduleAutoHide();
    },
    [duration, scheduleAutoHide]
  );

  const handleSpeedChange = (nextSpeed: PlaybackSpeedOption) => {
    setSpeed(nextSpeed);
    if (videoRef.current) videoRef.current.playbackRate = nextSpeed;
    if (playerSettings.rememberStudentPreferences) {
      try {
        localStorage.setItem(LS_SPEED_KEY, String(nextSpeed));
      } catch {
        // ignore
      }
    }
    setSettingsOpen('none');
  };

  const handleQualityChange = (nextQ: VideoQualityLabel) => {
    const el = videoRef.current;
    const resumePos = el ? el.currentTime : 0;
    const wasPlaying = el ? !el.paused : false;
    pendingResumeTimeRef.current = resumePos;
    setSelectedQuality(nextQ);
    if (playerSettings.rememberStudentPreferences) {
      try {
        localStorage.setItem(LS_QUALITY_KEY, nextQ);
      } catch {
        // ignore
      }
    }
    setPlayerStatus('recovering');
    setSettingsOpen('none');
    void sendVideoTelemetryEvent(
      video.id,
      {
        guestSessionId,
        playlistId,
        eventType: 'quality_change',
        positionSeconds: Math.round(resumePos),
        quality: nextQ,
      },
      authToken
    ).catch(() => {});
    if (wasPlaying && el) {
      window.setTimeout(() => {
        void el.play().catch(() => {});
      }, 150);
    }
  };

  const toggleFullscreen = useCallback(async () => {
    if (!playerSettings.enableFullscreen) return;
    const host = containerRef.current;
    const vid = videoRef.current as WebkitFullscreenVideoEl | null;
    if (!host && !vid) return;

    const scrOrientation = (screen as Screen & {
      orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void };
    }).orientation;

    try {
      if (!document.fullscreenElement) {
        if (host && typeof host.requestFullscreen === 'function') {
          await host.requestFullscreen();
          setIsFullscreen(true);
          if (capabilities.isMobileViewport && scrOrientation?.lock) {
            void scrOrientation.lock('landscape').catch(() => {});
          }
        } else if (vid?.webkitEnterFullscreen) {
          vid.webkitEnterFullscreen();
          setIsFullscreen(true);
        }
      } else {
        if (typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        } else if (vid?.webkitExitFullscreen) {
          vid.webkitExitFullscreen();
        }
        setIsFullscreen(false);
        scrOrientation?.unlock?.();
      }
    } catch {
      if (vid?.webkitEnterFullscreen && !isFullscreen) {
        try {
          vid.webkitEnterFullscreen();
          setIsFullscreen(true);
        } catch {
          // Blocked by OS policy
        }
      }
    }
  }, [capabilities.isMobileViewport, isFullscreen, playerSettings.enableFullscreen]);

  const togglePiP = async () => {
    if (!playerSettings.enablePictureInPicture) return;
    const el = videoRef.current;
    if (!el || !capabilities.supportsPiP) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // PiP not supported on element state
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!playerSettings.enableKeyboardShortcuts) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    switch (e.key.toLowerCase()) {
      case ' ':
      case 'k':
        e.preventDefault();
        void togglePlay();
        break;
      case 'arrowleft':
      case 'j':
        e.preventDefault();
        seekBy(-10);
        break;
      case 'arrowright':
      case 'l':
        e.preventDefault();
        seekBy(10);
        break;
      case 'm':
        e.preventDefault();
        setMuted((m) => {
          if (videoRef.current) videoRef.current.muted = !m;
          return !m;
        });
        break;
      case 'f':
        e.preventDefault();
        void toggleFullscreen();
        break;
    }
  };

  const handleVideoSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (playerSettings.enableTouchGestures) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const side: 'left' | 'right' = relX < rect.width / 2 ? 'left' : 'right';
      const now = Date.now();
      if (lastTapRef.current && lastTapRef.current.side === side && now - lastTapRef.current.time < 300) {
        seekBy(side === 'left' ? -10 : 10);
        lastTapRef.current = null;
        return;
      }
      lastTapRef.current = { time: now, side };
    }
    void togglePlay();
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPercent = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={scheduleAutoHide}
      onTouchStart={scheduleAutoHide}
      aria-label={`Video player for ${video.title}`}
      className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 select-none focus:outline-none focus:ring-2 focus:ring-blue-500 aspect-video group"
    >
      <video
        ref={videoRef}
        src={activeSrc}
        poster={video.thumbnailUrl || undefined}
        playsInline
        preload="metadata"
        autoPlay={Boolean(playerSettings.defaultAutoplay)}
        crossOrigin="anonymous"
        className="w-full h-full object-contain bg-black"
        onLoadStart={() => setPlayerStatus('loading')}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setCapabilities(detectPlayerCapabilities(el));
          setDuration(el.duration || video.technical.durationSeconds || 0);
          el.playbackRate = speed;
          if (pendingResumeTimeRef.current !== null && el.duration > pendingResumeTimeRef.current) {
            el.currentTime = pendingResumeTimeRef.current;
            setCurrentTime(pendingResumeTimeRef.current);
          }
          pendingResumeTimeRef.current = null;
          setPlayerStatus(el.paused ? 'paused' : 'playing');
        }}
        onPlay={() => {
          setPlayerStatus('playing');
          scheduleAutoHide();
          if (!viewSentRef.current) {
            viewSentRef.current = true;
            void sendVideoTelemetryEvent(
              video.id,
              {
                guestSessionId,
                playlistId,
                eventType: 'view_start',
                positionSeconds: Math.round(videoRef.current?.currentTime || 0),
                durationSeconds: Math.round(duration || video.technical.durationSeconds || 0),
                quality: selectedQuality === 'auto' ? activeAutoQuality : selectedQuality,
              },
              authToken
            ).catch(() => {});
          }
        }}
        onPause={() => {
          setPlayerStatus('paused');
          setControlsVisible(true);
          persistProgress(false);
        }}
        onWaiting={() => {
          setPlayerStatus('buffering');
          stallCountRef.current += 1;
          setStallTick((n) => n + 1);
          void sendVideoTelemetryEvent(
            video.id,
            {
              guestSessionId,
              playlistId,
              eventType: 'buffering',
              positionSeconds: Math.round(videoRef.current?.currentTime || 0),
              quality: selectedQuality === 'auto' ? activeAutoQuality : selectedQuality,
            },
            authToken
          ).catch(() => {});
        }}
        onSeeking={() => setPlayerStatus('seeking')}
        onSeeked={() => {
          const el = videoRef.current;
          setPlayerStatus(el && !el.paused ? 'playing' : 'paused');
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          if (el.buffered.length > 0) {
            setBufferedEnd(el.buffered.end(el.buffered.length - 1));
          }
        }}
        onEnded={() => {
          setPlayerStatus('completed');
          setControlsVisible(true);
          persistProgress(true);
          void sendVideoTelemetryEvent(
            video.id,
            {
              guestSessionId,
              playlistId,
              eventType: 'completed',
              positionSeconds: Math.round(duration),
              durationSeconds: Math.round(duration),
              quality: selectedQuality === 'auto' ? activeAutoQuality : selectedQuality,
            },
            authToken
          ).catch(() => {});
          onCompleted?.();
        }}
        onError={() => {
          const mediaErr = videoRef.current?.error;
          const msg =
            !capabilities.isOnline
              ? 'You appear to be offline. Waiting for connection to resume playback.'
              : mediaErr?.message || 'Unable to stream video playback. Check network connection and retry.';
          setErrorText(msg);
          setPlayerStatus('error');
          setControlsVisible(true);
          void sendVideoTelemetryEvent(
            video.id,
            {
              guestSessionId,
              playlistId,
              eventType: 'playback_error',
              errorMessage: msg,
              positionSeconds: Math.round(currentTime),
            },
            authToken
          ).catch(() => {});
        }}
      >
        {enabledSubtitles.map((track) => (
          <track
            key={track.id}
            id={track.id}
            kind="subtitles"
            srcLang={track.languageCode}
            label={track.label}
            src={
              video.signedSubtitleUrls?.[track.id] ||
              `/api/videos/${encodeURIComponent(video.id)}/subtitles/${encodeURIComponent(track.id)}.vtt`
            }
          />
        ))}
      </video>

      {/* Interactive Surface Overlay */}
      <div
        onClick={handleVideoSurfaceClick}
        className="absolute inset-0 cursor-pointer"
        aria-hidden="true"
      />

      {/* Offline Banner Overlay */}
      {!capabilities.isOnline && (
        <div className="pointer-events-none absolute top-3 inset-x-3 flex justify-center z-20">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-950/90 border border-amber-600 text-amber-200 text-xs font-semibold">
            <WifiOff className="w-3.5 h-3.5" />
            Offline — waiting for network recovery
          </span>
        </div>
      )}

      {/* Buffering / Loading / Recovering Spinner */}
      {(playerStatus === 'loading' || playerStatus === 'buffering' || playerStatus === 'recovering') && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-slate-900/90 text-white text-xs font-semibold">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
            <span>
              {playerStatus === 'recovering'
                ? 'Switching quality...'
                : playerStatus === 'buffering'
                ? 'Buffering...'
                : 'Loading lesson...'}
            </span>
          </div>
        </div>
      )}

      {/* Seek Toast */}
      {seekToast && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="px-4 py-2 rounded-full bg-slate-900/85 text-white text-sm font-bold tabular-nums">
            {seekToast}
          </span>
        </div>
      )}

      {/* Playback Error Recovery Banner */}
      {playerStatus === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-white p-6 text-center z-20">
          <AlertTriangle className="w-9 h-9 text-amber-400 mb-2" />
          <p className="text-sm font-bold">Playback interrupted</p>
          <p className="text-xs text-slate-300 mt-1 max-w-md">{errorText}</p>
          <button
            type="button"
            onClick={() => {
              setErrorText('');
              setPlayerStatus('recovering');
              if (videoRef.current) {
                videoRef.current.load();
                void videoRef.current.play().catch(() => {});
              }
            }}
            className="mt-4 min-h-10 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold"
          >
            Retry Playback
          </button>
        </div>
      )}

      {/* Controls Bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 sm:px-4 pt-8 pb-3 transition-opacity duration-200 ${
          controlsVisible || playerStatus === 'paused' || playerStatus === 'completed'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="relative flex items-center mb-2.5 group/bar">
          <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden relative">
            <div
              className="absolute inset-y-0 left-0 bg-white/35"
              style={{ width: `${bufferedPercent}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-blue-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.5}
            value={currentTime}
            aria-label="Seek video timeline"
            onChange={(e) => {
              const next = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = next;
              setCurrentTime(next);
            }}
            className="absolute inset-0 w-full opacity-0 cursor-pointer h-6 -top-2"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={playerStatus === 'playing' ? 'Pause' : 'Play'}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg hover:bg-white/15 flex items-center justify-center"
            >
              {playerStatus === 'playing' ? (
                <Pause className="w-5 h-5" />
              ) : (
                <Play className="w-5 h-5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Rewind 10 seconds"
              className="w-8 h-8 rounded-lg hover:bg-white/15 hidden sm:flex items-center justify-center"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              className="w-8 h-8 rounded-lg hover:bg-white/15 hidden sm:flex items-center justify-center"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  if (videoRef.current) videoRef.current.muted = next;
                }}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setMuted(v === 0);
                  if (videoRef.current) {
                    videoRef.current.volume = v;
                    videoRef.current.muted = v === 0;
                  }
                }}
                className="w-16 hidden md:block accent-blue-500 cursor-pointer"
              />
            </div>

            <span className="text-xs font-medium tabular-nums ml-1">
              {formatDurationClock(currentTime)} / {formatDurationClock(duration)}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((p) => (p === 'speed' ? 'none' : 'speed'))}
              className="min-h-8 px-2 py-1 rounded-md hover:bg-white/15 text-xs font-semibold tabular-nums"
              aria-label="Playback speed"
            >
              {speed}x
            </button>

            {enabledSubtitles.length > 0 && (
              <button
                type="button"
                onClick={() => setSettingsOpen((p) => (p === 'captions' ? 'none' : 'captions'))}
                className={`w-9 h-9 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center ${
                  activeSubtitleId !== 'off' ? 'text-blue-400' : ''
                }`}
                aria-label="Subtitles and captions"
              >
                <Captions className="w-4 h-4" />
              </button>
            )}

            {playerSettings.allowManualQualitySelection && (
              <button
                type="button"
                onClick={() => setSettingsOpen((p) => (p === 'quality' ? 'none' : 'quality'))}
                className="min-h-8 px-2 py-1 rounded-md hover:bg-white/15 text-xs font-semibold inline-flex items-center gap-1"
                aria-label="Video quality settings"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>
                  {selectedQuality === 'auto' ? `Auto (${activeAutoQuality})` : selectedQuality}
                </span>
              </button>
            )}

            {playerSettings.enablePictureInPicture && capabilities.supportsPiP && (
              <button
                type="button"
                onClick={() => void togglePiP()}
                aria-label="Picture in Picture"
                className="w-8 h-8 rounded-lg hover:bg-white/15 hidden sm:flex items-center justify-center"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}

            {playerSettings.enableFullscreen && capabilities.supportsFullscreen && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            )}

            {/* Popover Menus */}
            {settingsOpen === 'speed' && (
              <div className="absolute right-0 bottom-11 w-36 rounded-xl bg-slate-900/95 border border-slate-700 p-1.5 shadow-xl text-xs">
                <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Speed</p>
                {allowedSpeeds.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => handleSpeedChange(sp)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                  >
                    <span>{sp === 1 ? 'Normal (1x)' : `${sp}x`}</span>
                    {speed === sp && <Check className="w-3.5 h-3.5 text-blue-400" />}
                  </button>
                ))}
              </div>
            )}

            {settingsOpen === 'quality' && (
              <div className="absolute right-0 bottom-11 w-44 rounded-xl bg-slate-900/95 border border-slate-700 p-1.5 shadow-xl text-xs">
                <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">
                  Quality (Source Max {video.technical.height}p)
                </p>
                <button
                  type="button"
                  onClick={() => handleQualityChange('auto')}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                >
                  <span>Auto ({activeAutoQuality})</span>
                  {selectedQuality === 'auto' && <Check className="w-3.5 h-3.5 text-blue-400" />}
                </button>
                {video.renditions.map((r) => (
                  <button
                    key={r.quality}
                    type="button"
                    onClick={() => handleQualityChange(r.quality)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                  >
                    <span>{r.label}</span>
                    {selectedQuality === r.quality && <Check className="w-3.5 h-3.5 text-blue-400" />}
                  </button>
                ))}
              </div>
            )}

            {settingsOpen === 'captions' && (
              <div className="absolute right-0 bottom-11 w-44 rounded-xl bg-slate-900/95 border border-slate-700 p-1.5 shadow-xl text-xs">
                <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">
                  Subtitles
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubtitleId('off');
                    setSettingsOpen('none');
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                >
                  <span>Off</span>
                  {activeSubtitleId === 'off' && <Check className="w-3.5 h-3.5 text-blue-400" />}
                </button>
                {enabledSubtitles.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => {
                      setActiveSubtitleId(tr.id);
                      setSettingsOpen('none');
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                  >
                    <span>{tr.label}</span>
                    {activeSubtitleId === tr.id && <Check className="w-3.5 h-3.5 text-blue-400" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
