/**
 * Browser Audio Playback Controller & Segmented TTS Engine
 * Guarantees at most ONE active educational stream at any moment:
 * - Coordinates uploaded HTML5 audio files and Web SpeechSynthesis TTS.
 * - Supports Chromium / Android WebView voiceschanged warmup, 40ms cancel-before-speak delay,
 *   240-char chunking, Hindi/English voice selection with fallback, volume (0-100), seek,
 *   resume-position persistence, and a client Voice & Audio Diagnostics ring buffer.
 */

import {
  buildSpokenRepresentation,
  detectSpeechLanguage,
  prepareSpeechSegments,
  selectBestSpeechVoice,
  type SpeechSegment,
  type VoiceResolutionResult,
} from '../shared/domain/speechPreparation.ts';
import {
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
} from '../shared/domain/jarvisVoiceProfiles.ts';
import type { PlaybackSpeed, ReadingPreference } from '../shared/types/accessibility.ts';

export interface VoiceOptionSummary {
  name: string;
  lang: string;
  voiceURI?: string;
}

export interface VoiceDiagnosticEntry {
  id: string;
  timestamp: string;
  source: 'tts' | 'html_audio' | 'speech_recognition';
  level: 'error' | 'warning' | 'info';
  message: string;
  context?: string;
}

export interface BrowserTtsProbeResult {
  supported: boolean;
  speechRecognitionSupported: boolean;
  totalVoices: number;
  hindiVoicesCount: number;
  englishVoicesCount: number;
  voiceNamesPreview: string[];
}

export interface SpeakSegmentsParams {
  segments: SpeechSegment[];
  startIndex?: number;
  requestedLang: 'en-IN' | 'hi-IN';
  rate: PlaybackSpeed;
  pitch?: number;
  volume?: number;
  voiceName?: string;
  genderPreference?: 'male' | 'female' | 'auto';
  readingPreference?: ReadingPreference;
  onSegmentChange?: (segment: SpeechSegment, index: number, total: number) => void;
  onVoiceResolved?: (resolution: VoiceResolutionResult) => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}

export interface SpeechSynthesisBridge {
  isSupported(): boolean;
  listVoices(langPrefix?: string): Array<{ name: string; lang: string }>;
  getAllVoices(): Array<{ name: string; lang: string }>;
  resolveVoice(requestedLang: 'en-IN' | 'hi-IN', voiceName?: string): VoiceResolutionResult;
  setVolume(volumePercent: number): void;
  getVolume(): number;
  seekTo(seconds: number): boolean;
  speak(params: {
    text: string;
    lang: string;
    rate: PlaybackSpeed;
    pitch?: number;
    volume?: number;
    voiceName?: string;
    genderPreference?: 'male' | 'female' | 'auto';
    audioUrl?: string;
    startPositionSeconds?: number;
    readingPreference?: ReadingPreference;
    onSegmentChange?: (segment: SpeechSegment, index: number, total: number) => void;
    onTimeUpdate?: (positionSeconds: number, durationSeconds: number) => void;
    onVoiceResolved?: (resolution: VoiceResolutionResult) => void;
    onEnd?: () => void;
    onError?: (err: string) => void;
  }): void;
  speakSegments(params: SpeakSegmentsParams): void;
  nextParagraph(): boolean;
  previousParagraph(): boolean;
  repeatParagraph(): boolean;
  jumpToParagraph(index: number): boolean;
  getSegmentProgress(): {
    index: number;
    total: number;
    activeSegment: SpeechSegment | null;
  };
  pause(): void;
  resume(): void;
  stopAll(): void;
}

const OFFLINE_TEXT_CACHE_KEY = 'vidyasetu_offline_text_cache_v1';
const AUDIO_RESUME_STORAGE_KEY = 'vidyasetu_audio_resume_v1';
const MAX_DIAGNOSTICS = 40;

const diagnosticsBuffer: VoiceDiagnosticEntry[] = [];
const diagnosticListeners = new Set<() => void>();

function notifyDiagnosticListeners(): void {
  diagnosticListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function recordVoiceDiagnostic(
  source: VoiceDiagnosticEntry['source'],
  level: VoiceDiagnosticEntry['level'],
  message: string,
  context?: string
): void {
  const entry: VoiceDiagnosticEntry = {
    id: `vd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    source,
    level,
    message,
    context,
  };
  diagnosticsBuffer.unshift(entry);
  if (diagnosticsBuffer.length > MAX_DIAGNOSTICS) {
    diagnosticsBuffer.length = MAX_DIAGNOSTICS;
  }
  notifyDiagnosticListeners();
}

export function getVoiceDiagnostics(): VoiceDiagnosticEntry[] {
  return [...diagnosticsBuffer];
}

export function clearVoiceDiagnostics(): void {
  diagnosticsBuffer.length = 0;
  notifyDiagnosticListeners();
}

export function subscribeVoiceDiagnostics(cb: () => void): () => void {
  diagnosticListeners.add(cb);
  return () => {
    diagnosticListeners.delete(cb);
  };
}

export function subscribeVoicesChanged(cb: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => cb();
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', handler);
    return () => synth.removeEventListener('voiceschanged', handler);
  }
  const prevHandler = synth.onvoiceschanged;
  synth.onvoiceschanged = handler;
  return () => {
    if (synth.onvoiceschanged === handler) {
      synth.onvoiceschanged = prevHandler ?? null;
    }
  };
}

export function getBrowserTtsProbe(): BrowserTtsProbeResult {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const w =
    typeof window !== 'undefined'
      ? (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
      : {};
  const speechRecognitionSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  const voices = supported ? enumerateBrowserVoices() : [];
  const hindiVoicesCount = voices.filter((v) => v.lang.toLowerCase().startsWith('hi')).length;
  const englishVoicesCount = voices.filter((v) => v.lang.toLowerCase().startsWith('en')).length;
  return {
    supported,
    speechRecognitionSupported,
    totalVoices: voices.length,
    hindiVoicesCount,
    englishVoicesCount,
    voiceNamesPreview: voices.slice(0, 8).map((v) => `${v.name} (${v.lang})`),
  };
}

export interface AudioResumeEntry {
  trackId: string;
  positionSeconds: number;
  segmentIndex?: number;
  updatedAt: string;
}

export function saveAudioResumePosition(
  trackId: string,
  positionSeconds: number,
  segmentIndex?: number
): void {
  if (typeof window === 'undefined' || !trackId) return;
  try {
    const raw = window.localStorage.getItem(AUDIO_RESUME_STORAGE_KEY);
    const map: Record<string, AudioResumeEntry> = raw ? JSON.parse(raw) : {};
    map[trackId] = {
      trackId,
      positionSeconds: Math.max(0, Math.floor(positionSeconds)),
      segmentIndex,
      updatedAt: new Date().toISOString(),
    };
    const entries = Object.values(map)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 40);
    const compacted: Record<string, AudioResumeEntry> = {};
    for (const item of entries) compacted[item.trackId] = item;
    window.localStorage.setItem(AUDIO_RESUME_STORAGE_KEY, JSON.stringify(compacted));
  } catch {
    // Ignore quota errors
  }
}

export function getAudioResumePosition(trackId: string): AudioResumeEntry | null {
  if (typeof window === 'undefined' || !trackId) return null;
  try {
    const raw = window.localStorage.getItem(AUDIO_RESUME_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, AudioResumeEntry>;
    return map[trackId] ?? null;
  } catch {
    return null;
  }
}

export function clearAudioResumePosition(trackId: string): void {
  if (typeof window === 'undefined' || !trackId) return;
  try {
    const raw = window.localStorage.getItem(AUDIO_RESUME_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, AudioResumeEntry>;
    delete map[trackId];
    window.localStorage.setItem(AUDIO_RESUME_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export interface CachedStudyTextEntry {
  id: string;
  title: string;
  textContent: string;
  languageHint?: 'en-IN' | 'hi-IN';
  cachedAt: string;
}

export function cacheOfflineStudyText(entry: Omit<CachedStudyTextEntry, 'cachedAt'>): void {
  if (typeof window === 'undefined' || !entry.textContent.trim()) return;
  try {
    const raw = window.localStorage.getItem(OFFLINE_TEXT_CACHE_KEY);
    const list: CachedStudyTextEntry[] = raw ? JSON.parse(raw) : [];
    const nextEntry: CachedStudyTextEntry = {
      id: entry.id,
      title: entry.title,
      textContent: entry.textContent.slice(0, 14000),
      languageHint: entry.languageHint,
      cachedAt: new Date().toISOString(),
    };
    const merged = [nextEntry, ...list.filter((item) => item.id !== entry.id)].slice(0, 16);
    window.localStorage.setItem(OFFLINE_TEXT_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function listCachedOfflineStudyTexts(): CachedStudyTextEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_TEXT_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CachedStudyTextEntry[]) : [];
  } catch {
    return [];
  }
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioTimeUpdateCb: ((pos: number, dur: number) => void) | null = null;
let runGeneration = 0;
let currentVolumePercent = 90;
let pendingSpeakTimeoutId: number | null = null;
let webViewKeepaliveIntervalId: number | null = null;

interface ActiveSegmentedSession {
  segments: SpeechSegment[];
  currentIndex: number;
  requestedLang: 'en-IN' | 'hi-IN';
  rate: PlaybackSpeed;
  pitch?: number;
  voiceName?: string;
  genderPreference?: 'male' | 'female' | 'auto';
  onSegmentChange?: (segment: SpeechSegment, index: number, total: number) => void;
  onVoiceResolved?: (resolution: VoiceResolutionResult) => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
  pausedByUser: boolean;
}

let activeSession: ActiveSegmentedSession | null = null;

function clearSpeechTimers(): void {
  if (typeof window === 'undefined') return;
  if (pendingSpeakTimeoutId !== null) {
    window.clearTimeout(pendingSpeakTimeoutId);
    pendingSpeakTimeoutId = null;
  }
  if (webViewKeepaliveIntervalId !== null) {
    window.clearInterval(webViewKeepaliveIntervalId);
    webViewKeepaliveIntervalId = null;
  }
}

function stopHtmlAudio() {
  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.ontimeupdate = null;
      activeAudioEl.onloadedmetadata = null;
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl = null;
    activeAudioTimeUpdateCb = null;
  }
}

export function enumerateBrowserVoices(): VoiceOptionSummary[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    const raw = window.speechSynthesis.getVoices();
    const seen = new Set<string>();
    const list: VoiceOptionSummary[] = [];
    for (const v of raw) {
      const sig = v.voiceURI ? `${v.voiceURI}__${v.name}` : `${v.name}__${v.lang}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        list.push({
          name: v.name,
          lang: v.lang,
          voiceURI: v.voiceURI,
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

function startWebViewKeepalive(gen: number): void {
  if (typeof window === 'undefined') return;
  if (webViewKeepaliveIntervalId !== null) {
    window.clearInterval(webViewKeepaliveIntervalId);
  }
  // Android WebView & Chrome occasionally stall long utterances unless pinged periodically when active
  webViewKeepaliveIntervalId = window.setInterval(() => {
    if (gen !== runGeneration || !activeSession || activeSession.pausedByUser) {
      if (webViewKeepaliveIntervalId !== null) {
        window.clearInterval(webViewKeepaliveIntervalId);
        webViewKeepaliveIntervalId = null;
      }
      return;
    }
    if ('speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  }, 10000);
}

function speakSegmentAtIndex(session: ActiveSegmentedSession, index: number, gen: number): void {
  if (gen !== runGeneration) return;
  if (index < 0 || index >= session.segments.length) {
    clearSpeechTimers();
    activeSession = null;
    session.onEnd?.();
    return;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    recordVoiceDiagnostic('tts', 'error', 'Browser SpeechSynthesis API unavailable on this device.');
    session.onError?.('Browser Text-to-Speech is unavailable on this device.');
    return;
  }

  session.currentIndex = index;
  session.pausedByUser = false;
  const seg = session.segments[index];
  session.onSegmentChange?.(seg, index, session.segments.length);

  try {
    clearSpeechTimers();
    const synth = window.speechSynthesis;
    const wasBusy = synth.speaking || synth.pending;
    synth.cancel();

    const triggerSpeak = () => {
      if (gen !== runGeneration || !activeSession) return;
      const textToSpeak = seg.spokenText || buildSpokenRepresentation(seg.displayText, seg.languageHint);
      const effectiveLang = seg.languageHint || session.requestedLang;

      const allVoices = synth.getVoices();
      const resolution = selectBestSpeechVoice(
        allVoices.map((v) => ({ name: v.name, lang: v.lang })),
        effectiveLang,
        session.voiceName,
        { genderPreference: session.genderPreference }
      );
      if (resolution.fallbackUsed && allVoices.length > 0 && effectiveLang === 'hi-IN') {
        recordVoiceDiagnostic('tts', 'warning', resolution.notice, 'voice-fallback');
      }
      session.onVoiceResolved?.(resolution);

      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = resolution.selectedLang || effectiveLang;
      utterance.rate = session.rate;
      utterance.pitch =
        typeof session.pitch === 'number' && Number.isFinite(session.pitch)
          ? Math.max(0.7, Math.min(1.4, session.pitch))
          : 1;
      utterance.volume = Math.max(0, Math.min(1, currentVolumePercent / 100));

      if (resolution.selectedVoiceName) {
        const matched = allVoices.find((v) => v.name === resolution.selectedVoiceName);
        if (matched) utterance.voice = matched;
      }

      utterance.onend = () => {
        if (gen !== runGeneration || !activeSession) return;
        if (activeSession.pausedByUser) return;
        const nextIdx = index + 1;
        if (nextIdx < activeSession.segments.length) {
          speakSegmentAtIndex(activeSession, nextIdx, gen);
        } else {
          clearSpeechTimers();
          const doneCb = activeSession.onEnd;
          activeSession = null;
          doneCb?.();
        }
      };

      utterance.onerror = (event) => {
        if (gen !== runGeneration) return;
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          clearSpeechTimers();
          activeSession = null;
          const errMsg = `Speech synthesis error: ${event.error}`;
          recordVoiceDiagnostic('tts', 'error', errMsg, seg.label);
          session.onError?.(errMsg);
        }
      };

      synth.speak(utterance);
      startWebViewKeepalive(gen);
    };

    // Chrome / Android WebView can swallow an utterance spoken synchronously right after cancel()
    if (wasBusy) {
      pendingSpeakTimeoutId = window.setTimeout(() => {
        pendingSpeakTimeoutId = null;
        triggerSpeak();
      }, 45);
    } else {
      triggerSpeak();
    }
  } catch {
    clearSpeechTimers();
    recordVoiceDiagnostic('tts', 'error', 'Unable to initialize browser speech synthesis.');
    session.onError?.('Unable to initialize browser speech synthesis.');
  }
}

export const coordinatedSpeechBridge: SpeechSynthesisBridge = {
  isSupported() {
    return typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window);
  },

  getAllVoices() {
    return enumerateBrowserVoices();
  },

  listVoices(langPrefix) {
    const voices = enumerateBrowserVoices();
    const filtered = langPrefix
      ? voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix.toLowerCase().slice(0, 2)))
      : voices;
    return filtered;
  },

  resolveVoice(requestedLang, voiceName) {
    return selectBestSpeechVoice(enumerateBrowserVoices(), requestedLang, voiceName);
  },

  setVolume(volumePercent) {
    const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
    currentVolumePercent = clamped;
    if (activeAudioEl) {
      activeAudioEl.volume = clamped / 100;
    }
  },

  getVolume() {
    return currentVolumePercent;
  },

  seekTo(seconds) {
    if (!activeAudioEl || !Number.isFinite(seconds)) return false;
    const duration = Number.isFinite(activeAudioEl.duration) ? activeAudioEl.duration : 0;
    const nextTime = duration > 0 ? Math.max(0, Math.min(duration, seconds)) : Math.max(0, seconds);
    try {
      activeAudioEl.currentTime = nextTime;
      activeAudioTimeUpdateCb?.(Math.floor(nextTime), Math.floor(duration || 0));
      return true;
    } catch {
      return false;
    }
  },

  speakSegments({
    segments,
    startIndex = 0,
    requestedLang,
    rate,
    pitch,
    volume,
    voiceName,
    genderPreference,
    onSegmentChange,
    onVoiceResolved,
    onEnd,
    onError,
  }) {
    this.stopAll();
    if (typeof volume === 'number') {
      this.setVolume(volume);
    }
    if (segments.length === 0) {
      onError?.('No readable text is available for this item.');
      return;
    }

    runGeneration += 1;
    const gen = runGeneration;
    const boundedStart = Math.max(0, Math.min(segments.length - 1, startIndex));

    const session: ActiveSegmentedSession = {
      segments,
      currentIndex: boundedStart,
      requestedLang,
      rate,
      pitch,
      voiceName,
      genderPreference,
      onSegmentChange,
      onVoiceResolved,
      onEnd,
      onError,
      pausedByUser: false,
    };
    activeSession = session;
    speakSegmentAtIndex(session, boundedStart, gen);
  },

  speak({
    text,
    lang,
    rate,
    pitch,
    volume,
    voiceName,
    genderPreference,
    audioUrl,
    startPositionSeconds = 0,
    readingPreference = 'structured_sections',
    onSegmentChange,
    onTimeUpdate,
    onVoiceResolved,
    onEnd,
    onError,
  }) {
    // Strictly stop both speech synthesis and any HTML audio element before starting.
    this.stopAll();
    if (typeof volume === 'number') {
      this.setVolume(volume);
    }

    if (audioUrl && typeof window !== 'undefined' && 'Audio' in window) {
      try {
        runGeneration += 1;
        const gen = runGeneration;
        const audio = new Audio(audioUrl);
        audio.playbackRate = rate;
        audio.volume = Math.max(0, Math.min(1, currentVolumePercent / 100));
        activeAudioTimeUpdateCb = onTimeUpdate ?? null;

        audio.onloadedmetadata = () => {
          if (gen !== runGeneration) return;
          const dur = Number.isFinite(audio.duration) ? Math.floor(audio.duration) : 0;
          if (startPositionSeconds > 0 && dur > 5 && startPositionSeconds < dur - 2) {
            try {
              audio.currentTime = startPositionSeconds;
            } catch {
              // Ignore seek before buffer ready
            }
          }
          onTimeUpdate?.(Math.floor(audio.currentTime || 0), dur);
        };

        audio.ontimeupdate = () => {
          if (gen !== runGeneration) return;
          const dur = Number.isFinite(audio.duration) ? Math.floor(audio.duration) : 0;
          onTimeUpdate?.(Math.floor(audio.currentTime || 0), dur);
        };

        audio.onended = () => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          activeAudioTimeUpdateCb = null;
          onEnd?.();
        };

        audio.onerror = () => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          activeAudioTimeUpdateCb = null;
          const errMsg = 'Unable to play remote audio file (check network or switch to transcript TTS).';
          recordVoiceDiagnostic('html_audio', 'error', errMsg, audioUrl);
          onError?.(errMsg);
        };

        activeAudioEl = audio;
        void audio.play().catch(() => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          activeAudioTimeUpdateCb = null;
          const errMsg = 'Audio playback requires user interaction or network availability.';
          recordVoiceDiagnostic('html_audio', 'warning', errMsg, audioUrl);
          onError?.(errMsg);
        });
        return;
      } catch {
        stopHtmlAudio();
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      recordVoiceDiagnostic('tts', 'error', 'Speech synthesis is unavailable in this browser environment.');
      onError?.('Speech synthesis is unavailable in this browser environment.');
      return;
    }

    const textHasHinglish = hasRomanizedHinglishCues(text);
    const requestedLang: 'en-IN' | 'hi-IN' =
      lang.toLowerCase().startsWith('hi') || textHasHinglish
        ? 'hi-IN'
        : detectSpeechLanguage(text, 'en-IN');

    const speechText =
      requestedLang === 'hi-IN' ? convertHinglishToSpokenHindi(text) : text;

    const segments = prepareSpeechSegments(speechText, {
      preferredLang: requestedLang,
      mode: readingPreference,
    });

    if (segments.length === 0) {
      onError?.('Nothing to read for this item.');
      return;
    }

    this.speakSegments({
      segments,
      startIndex: 0,
      requestedLang,
      rate,
      pitch,
      volume: currentVolumePercent,
      voiceName,
      genderPreference,
      readingPreference,
      onSegmentChange,
      onVoiceResolved,
      onEnd,
      onError,
    });
  },

  nextParagraph() {
    if (!activeSession || activeSession.segments.length === 0) return false;
    const nextIdx = activeSession.currentIndex + 1;
    if (nextIdx >= activeSession.segments.length) return false;
    runGeneration += 1;
    speakSegmentAtIndex(activeSession, nextIdx, runGeneration);
    return true;
  },

  previousParagraph() {
    if (!activeSession || activeSession.segments.length === 0) return false;
    const prevIdx = Math.max(0, activeSession.currentIndex - 1);
    runGeneration += 1;
    speakSegmentAtIndex(activeSession, prevIdx, runGeneration);
    return true;
  },

  repeatParagraph() {
    if (!activeSession || activeSession.segments.length === 0) return false;
    runGeneration += 1;
    speakSegmentAtIndex(activeSession, activeSession.currentIndex, runGeneration);
    return true;
  },

  jumpToParagraph(index) {
    if (!activeSession || activeSession.segments.length === 0) return false;
    if (index < 0 || index >= activeSession.segments.length) return false;
    runGeneration += 1;
    speakSegmentAtIndex(activeSession, index, runGeneration);
    return true;
  },

  getSegmentProgress() {
    if (!activeSession) {
      return { index: 0, total: 0, activeSegment: null };
    }
    return {
      index: activeSession.currentIndex,
      total: activeSession.segments.length,
      activeSegment: activeSession.segments[activeSession.currentIndex] ?? null,
    };
  },

  pause() {
    if (activeAudioEl && !activeAudioEl.paused) {
      activeAudioEl.pause();
    }
    if (activeSession) {
      activeSession.pausedByUser = true;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
    }
  },

  resume() {
    if (activeAudioEl && activeAudioEl.paused) {
      activeAudioEl.volume = Math.max(0, Math.min(1, currentVolumePercent / 100));
      void activeAudioEl.play().catch((err: unknown) => {
        recordVoiceDiagnostic(
          'html_audio',
          'error',
          err instanceof Error ? err.message : 'Unable to resume audio playback.'
        );
      });
      return;
    }
    if (activeSession) {
      activeSession.pausedByUser = false;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      } else if (activeSession && !window.speechSynthesis.speaking) {
        // Recover gracefully if Android WebView / mobile browser dropped the paused utterance
        runGeneration += 1;
        speakSegmentAtIndex(activeSession, activeSession.currentIndex, runGeneration);
      }
    }
  },

  stopAll() {
    runGeneration += 1;
    clearSpeechTimers();
    activeSession = null;
    stopHtmlAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  },
};
