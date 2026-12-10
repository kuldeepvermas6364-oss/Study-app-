/**
 * Browser Audio Playback Controller
 * Single coordinated wrapper around Web Speech API and HTMLAudioElement.
 * Guarantees at most ONE active educational stream at any moment and never auto-plays.
 */

import type { PlaybackSpeed } from '../shared/types/accessibility.ts';

export interface SpeechSynthesisBridge {
  isSupported(): boolean;
  listVoices(langPrefix?: string): Array<{ name: string; lang: string }>;
  speak(params: {
    text: string;
    lang: string;
    rate: PlaybackSpeed;
    voiceName?: string;
    audioUrl?: string;
    onEnd?: () => void;
    onError?: (err: string) => void;
  }): void;
  pause(): void;
  resume(): void;
  stopAll(): void;
}

let activeAudioEl: HTMLAudioElement | null = null;

function stopHtmlAudio() {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl = null;
  }
}

export const coordinatedSpeechBridge: SpeechSynthesisBridge = {
  isSupported() {
    return typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window);
  },

  listVoices(langPrefix) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const voices = window.speechSynthesis.getVoices();
    const filtered = langPrefix
      ? voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix.toLowerCase().slice(0, 2)))
      : voices;
    return filtered.map((v) => ({ name: v.name, lang: v.lang }));
  },

  speak({ text, lang, rate, voiceName, audioUrl, onEnd, onError }) {
    // Strictly stop both speech synthesis and any HTML audio element before starting.
    this.stopAll();

    if (audioUrl && typeof window !== 'undefined' && 'Audio' in window) {
      try {
        const audio = new Audio(audioUrl);
        audio.playbackRate = rate;
        audio.onended = () => {
          activeAudioEl = null;
          onEnd?.();
        };
        audio.onerror = () => {
          activeAudioEl = null;
          onError?.('Unable to play uploaded audio file.');
        };
        activeAudioEl = audio;
        void audio.play().catch(() => {
          activeAudioEl = null;
          onError?.('Audio playback requires user interaction.');
        });
        return;
      } catch {
        stopHtmlAudio();
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = rate;

      if (voiceName) {
        const matched = window.speechSynthesis.getVoices().find((v) => v.name === voiceName);
        if (matched) utterance.voice = matched;
      }

      utterance.onend = () => onEnd?.();
      utterance.onerror = (event) => {
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          onError?.(`Speech synthesis error: ${event.error}`);
        }
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      onError?.('Unable to initialize browser speech synthesis.');
    }
  },

  pause() {
    if (activeAudioEl && !activeAudioEl.paused) {
      activeAudioEl.pause();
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
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  },

  stopAll() {
    stopHtmlAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  },
};
