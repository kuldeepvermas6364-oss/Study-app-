/**
 * Browser Audio Playback Controller & Segmented TTS Engine
 * Guarantees at most ONE active educational stream at any moment:
 * - Coordinates uploaded HTML5 audio files and Web SpeechSynthesis TTS.
 * - Supports paragraph-by-paragraph chunking, Repeat Paragraph, Previous/Next Paragraph,
 *   Hindi/English voice selection with graceful device fallback, and safe cancellation.
 */

import {
  buildSpokenRepresentation,
  detectSpeechLanguage,
  prepareSpeechSegments,
  selectBestSpeechVoice,
  type SpeechSegment,
  type VoiceResolutionResult,
} from '../shared/domain/speechPreparation.ts';
import type { PlaybackSpeed, ReadingPreference } from '../shared/types/accessibility.ts';

export interface SpeakSegmentsParams {
  segments: SpeechSegment[];
  startIndex?: number;
  requestedLang: 'en-IN' | 'hi-IN';
  rate: PlaybackSpeed;
  voiceName?: string;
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
  speak(params: {
    text: string;
    lang: string;
    rate: PlaybackSpeed;
    voiceName?: string;
    audioUrl?: string;
    readingPreference?: ReadingPreference;
    onSegmentChange?: (segment: SpeechSegment, index: number, total: number) => void;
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
let runGeneration = 0;

interface ActiveSegmentedSession {
  segments: SpeechSegment[];
  currentIndex: number;
  requestedLang: 'en-IN' | 'hi-IN';
  rate: PlaybackSpeed;
  voiceName?: string;
  onSegmentChange?: (segment: SpeechSegment, index: number, total: number) => void;
  onVoiceResolved?: (resolution: VoiceResolutionResult) => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
  pausedByUser: boolean;
}

let activeSession: ActiveSegmentedSession | null = null;

function stopHtmlAudio() {
  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl = null;
  }
}

function enumerateBrowserVoices(): Array<{ name: string; lang: string }> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis.getVoices().map((v) => ({ name: v.name, lang: v.lang }));
  } catch {
    return [];
  }
}

function speakSegmentAtIndex(session: ActiveSegmentedSession, index: number, gen: number): void {
  if (gen !== runGeneration) return;
  if (index < 0 || index >= session.segments.length) {
    activeSession = null;
    session.onEnd?.();
    return;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    session.onError?.('Browser Text-to-Speech is unavailable on this device.');
    return;
  }

  session.currentIndex = index;
  session.pausedByUser = false;
  const seg = session.segments[index];
  session.onSegmentChange?.(seg, index, session.segments.length);

  try {
    window.speechSynthesis.cancel();
    const textToSpeak = seg.spokenText || buildSpokenRepresentation(seg.displayText, seg.languageHint);
    const effectiveLang = seg.languageHint || session.requestedLang;

    const allVoices = window.speechSynthesis.getVoices();
    const resolution = selectBestSpeechVoice(
      allVoices.map((v) => ({ name: v.name, lang: v.lang })),
      effectiveLang,
      session.voiceName
    );
    session.onVoiceResolved?.(resolution);

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = resolution.selectedLang || effectiveLang;
    utterance.rate = session.rate;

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
        const doneCb = activeSession.onEnd;
        activeSession = null;
        doneCb?.();
      }
    };

    utterance.onerror = (event) => {
      if (gen !== runGeneration) return;
      if (event.error !== 'interrupted' && event.error !== 'canceled') {
        activeSession = null;
        session.onError?.(`Speech synthesis error: ${event.error}`);
      }
    };

    window.speechSynthesis.speak(utterance);
  } catch {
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

  speakSegments({
    segments,
    startIndex = 0,
    requestedLang,
    rate,
    voiceName,
    onSegmentChange,
    onVoiceResolved,
    onEnd,
    onError,
  }) {
    this.stopAll();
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
      voiceName,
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
    voiceName,
    audioUrl,
    readingPreference = 'structured_sections',
    onSegmentChange,
    onVoiceResolved,
    onEnd,
    onError,
  }) {
    // Strictly stop both speech synthesis and any HTML audio element before starting.
    this.stopAll();

    if (audioUrl && typeof window !== 'undefined' && 'Audio' in window) {
      try {
        runGeneration += 1;
        const gen = runGeneration;
        const audio = new Audio(audioUrl);
        audio.playbackRate = rate;
        audio.onended = () => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          onEnd?.();
        };
        audio.onerror = () => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          onError?.('Unable to play remote audio file (check network or switch to transcript TTS).');
        };
        activeAudioEl = audio;
        void audio.play().catch(() => {
          if (gen !== runGeneration) return;
          activeAudioEl = null;
          onError?.('Audio playback requires user interaction or network availability.');
        });
        return;
      } catch {
        stopHtmlAudio();
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onError?.('Speech synthesis is unavailable in this browser environment.');
      return;
    }

    const requestedLang: 'en-IN' | 'hi-IN' =
      lang.toLowerCase().startsWith('hi') ? 'hi-IN' : detectSpeechLanguage(text, 'en-IN');

    const segments = prepareSpeechSegments(text, {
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
      voiceName,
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
      void activeAudioEl.play().catch(() => {});
      return;
    }
    if (activeSession) {
      activeSession.pausedByUser = false;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      } else if (activeSession && !window.speechSynthesis.speaking) {
        // Recover gracefully if mobile browser dropped the paused utterance
        runGeneration += 1;
        speakSegmentAtIndex(activeSession, activeSession.currentIndex, runGeneration);
      }
    }
  },

  stopAll() {
    runGeneration += 1;
    activeSession = null;
    stopHtmlAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  },
};
