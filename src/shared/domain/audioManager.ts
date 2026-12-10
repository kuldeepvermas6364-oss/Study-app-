/**
 * Single Coordinated Audio Playback State Machine
 * Guarantees distraction-free listening:
 * - Never plays multiple audio streams simultaneously.
 * - Never autoplays next lesson unless explicitly enabled.
 * - Never interrupts lesson audio with non-critical announcements or unsolicited mic listening.
 */

import type {
  AudioInterruptionPolicy,
  AudioSourceType,
  PlaybackSpeed,
} from '../types/accessibility.ts';

export type AudioPlaybackStatus = 'idle' | 'playing' | 'paused' | 'stopped';

export type VoiceListeningState = 'off' | 'standby' | 'listening';

export interface AudioTrackDescriptor {
  id: string;
  title: string;
  sourceType?: AudioSourceType;
  subjectLabel: string;
  chapterLabel: string;
  topicLabel: string;
  textContent: string;
  audioUrl?: string;
  estimatedDurationSeconds: number;
  languageHint?: 'en-IN' | 'hi-IN';
}

export interface CoordinatedAudioState {
  status: AudioPlaybackStatus;
  activeTrackId: string | null;
  activeSourceType: AudioSourceType;
  queue: AudioTrackDescriptor[];
  activeIndex: number;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  currentSegmentIndex: number;
  totalSegments: number;
  currentSegmentLabel: string;
  activeVoiceNotice: string;
  playbackRate: PlaybackSpeed;
  autoNextLesson: boolean;
  voiceListeningState: VoiceListeningState;
  interruptionPolicy: AudioInterruptionPolicy;
  suppressNonCriticalAnnouncements: boolean;
  lastError: string | null;
}

export function createInitialAudioState(params?: {
  queue?: AudioTrackDescriptor[];
  playbackRate?: PlaybackSpeed;
  autoNextLesson?: boolean;
  interruptionPolicy?: AudioInterruptionPolicy;
  suppressNonCriticalAnnouncements?: boolean;
  volume?: number;
}): CoordinatedAudioState {
  const queue = params?.queue ?? [];
  return {
    status: 'idle',
    activeTrackId: queue[0]?.id ?? null,
    activeSourceType: queue[0]?.sourceType ?? 'audio_lesson',
    queue,
    activeIndex: queue.length > 0 ? 0 : -1,
    positionSeconds: 0,
    durationSeconds: queue[0]?.estimatedDurationSeconds ?? 0,
    volume: typeof params?.volume === 'number' ? Math.max(0, Math.min(100, Math.round(params.volume))) : 90,
    currentSegmentIndex: 0,
    totalSegments: 0,
    currentSegmentLabel: '',
    activeVoiceNotice: '',
    playbackRate: params?.playbackRate ?? 1,
    autoNextLesson: params?.autoNextLesson ?? false,
    voiceListeningState: 'off',
    interruptionPolicy: params?.interruptionPolicy ?? 'never_interrupt_lesson',
    suppressNonCriticalAnnouncements: params?.suppressNonCriticalAnnouncements ?? true,
    lastError: null,
  };
}

export function getActiveTrack(state: CoordinatedAudioState): AudioTrackDescriptor | null {
  if (state.activeIndex < 0 || state.activeIndex >= state.queue.length) {
    return null;
  }
  return state.queue[state.activeIndex];
}

/**
 * Starts a specific track, strictly stopping any previously active stream first
 * so two educational streams can never play at once.
 */
export function startAudioTrack(
  state: CoordinatedAudioState,
  trackId: string
): CoordinatedAudioState {
  const idx = state.queue.findIndex((item) => item.id === trackId);
  if (idx === -1) {
    return {
      ...state,
      lastError: 'Requested audio item was not found in the current queue.',
    };
  }

  const nextTrack = state.queue[idx];
  return {
    ...state,
    status: 'playing',
    activeTrackId: trackId,
    activeSourceType: nextTrack.sourceType ?? 'audio_lesson',
    activeIndex: idx,
    positionSeconds: state.activeTrackId === trackId ? state.positionSeconds : 0,
    durationSeconds: nextTrack.estimatedDurationSeconds || 0,
    currentSegmentIndex: state.activeTrackId === trackId ? state.currentSegmentIndex : 0,
    // Ensure microphone voice listening stands down whenever educational playback starts.
    voiceListeningState:
      state.voiceListeningState === 'listening' ? 'standby' : state.voiceListeningState,
    lastError: null,
  };
}

export function pauseAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  if (state.status !== 'playing') return state;
  return { ...state, status: 'paused' };
}

export function resumeAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  if (!state.activeTrackId) return state;
  return {
    ...state,
    status: 'playing',
    voiceListeningState:
      state.voiceListeningState === 'listening' ? 'standby' : state.voiceListeningState,
    lastError: null,
  };
}

export function seekAudioTrack(
  state: CoordinatedAudioState,
  seconds: number
): CoordinatedAudioState {
  const maxDur = state.durationSeconds > 0 ? state.durationSeconds : Number.MAX_SAFE_INTEGER;
  const clamped = Math.max(0, Math.min(maxDur, Math.floor(seconds)));
  return {
    ...state,
    positionSeconds: clamped,
  };
}

export function stopAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  return {
    ...state,
    status: 'stopped',
    positionSeconds: 0,
    currentSegmentIndex: 0,
  };
}

export function repeatCurrentAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  if (!state.activeTrackId) return state;
  return {
    ...state,
    status: 'playing',
    positionSeconds: 0,
    currentSegmentIndex: 0,
    voiceListeningState:
      state.voiceListeningState === 'listening' ? 'standby' : state.voiceListeningState,
    lastError: null,
  };
}

export function stepNextAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  if (state.queue.length === 0) return state;
  const nextIndex = Math.min(state.queue.length - 1, state.activeIndex + 1);
  const nextTrack = state.queue[nextIndex];
  return {
    ...state,
    activeIndex: nextIndex,
    activeTrackId: nextTrack.id,
    activeSourceType: nextTrack.sourceType ?? 'audio_lesson',
    positionSeconds: 0,
    currentSegmentIndex: 0,
    status: state.status === 'playing' ? 'playing' : 'paused',
    lastError: null,
  };
}

export function stepPreviousAudio(state: CoordinatedAudioState): CoordinatedAudioState {
  if (state.queue.length === 0) return state;
  const prevIndex = Math.max(0, state.activeIndex - 1);
  const prevTrack = state.queue[prevIndex];
  return {
    ...state,
    activeIndex: prevIndex,
    activeTrackId: prevTrack.id,
    activeSourceType: prevTrack.sourceType ?? 'audio_lesson',
    positionSeconds: 0,
    currentSegmentIndex: 0,
    status: state.status === 'playing' ? 'playing' : 'paused',
    lastError: null,
  };
}

/**
 * Handles natural completion of the current lesson audio.
 * Never autoplays the next lesson unless autoNextLesson === true.
 */
export function handleTrackEnded(state: CoordinatedAudioState): CoordinatedAudioState {
  const hasNext = state.activeIndex >= 0 && state.activeIndex < state.queue.length - 1;
  if (state.autoNextLesson && hasNext) {
    const nextIndex = state.activeIndex + 1;
    const nextTrack = state.queue[nextIndex];
    return {
      ...state,
      activeIndex: nextIndex,
      activeTrackId: nextTrack.id,
      activeSourceType: nextTrack.sourceType ?? 'audio_lesson',
      positionSeconds: 0,
      currentSegmentIndex: 0,
      status: 'playing',
    };
  }

  return {
    ...state,
    status: 'stopped',
    positionSeconds: 0,
  };
}

/**
 * User-controlled transition between listening to educational audio and speaking voice commands.
 * Never leaves lesson audio and active microphone command listening colliding.
 */
export function transitionToVoiceCommandListening(
  state: CoordinatedAudioState,
  voiceNavigationEnabled: boolean
): CoordinatedAudioState {
  if (!voiceNavigationEnabled) {
    return {
      ...state,
      voiceListeningState: 'off',
    };
  }

  const nextPlaybackStatus =
    state.status === 'playing' ? 'paused' : state.status;

  return {
    ...state,
    status: nextPlaybackStatus,
    voiceListeningState: 'listening',
    lastError: null,
  };
}

export function stopVoiceCommandListening(
  state: CoordinatedAudioState,
  voiceNavigationEnabled: boolean
): CoordinatedAudioState {
  return {
    ...state,
    voiceListeningState: voiceNavigationEnabled ? 'standby' : 'off',
  };
}

/**
 * Prevents non-essential screen-reader live announcements from interrupting active lesson speech.
 */
export function shouldAllowLiveAnnouncement(
  state: CoordinatedAudioState,
  priority: 'critical' | 'playback' | 'navigation'
): boolean {
  if (priority === 'critical' || priority === 'playback') {
    return true;
  }
  if (state.status === 'playing' && state.suppressNonCriticalAnnouncements) {
    return false;
  }
  return true;
}
