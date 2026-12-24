/**
 * Unified JARVIS Voice Engine Adapter for Vidya AI Admin Operating System
 *
 * Supports:
 * - Groq Orpheus TTS (`canopylabs/orpheus-v1-english`) for crisp human-like English/Romanized Hinglish speech
 * - Automatic seamless Indian browser voice fallback (`en-IN`/`hi-IN`) for Devanagari Hindi or rate-limit events
 * - MediaRecorder -> Groq Whisper Large v3 Turbo STT with real-time AudioContext silence detection
 * - Instant interrupt / barge-in across active audio elements, SpeechSynthesis, and mic streams
 */

import {
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
  resolveJarvisVoiceProfile,
} from '../shared/domain/jarvisVoiceProfiles.ts';
import type { AiVoiceLanguageMode, AiVoiceSettings } from '../shared/types/aiAdmin.ts';
import { synthesizeJarvisSpeechApi, transcribeVoiceWhisperApi } from './apiClient.ts';
import {
  coordinatedSpeechBridge,
  enumerateBrowserVoices,
  subscribeVoicesChanged,
  type VoiceOptionSummary,
} from './audioPlaybackController.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from './voiceRecognitionBridge.ts';

let activeMediaRecorder: MediaRecorder | null = null;
let activeMediaStream: MediaStream | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioObjectUrl: string | null = null;
let activeAudioCtx: AudioContext | null = null;
let silenceCheckRaf: number | null = null;
let activeSpeakSequenceId = 0;

export function getAvailableJarvisVoices(): VoiceOptionSummary[] {
  return enumerateBrowserVoices();
}

export function subscribeJarvisVoices(cb: (voices: VoiceOptionSummary[]) => void): () => void {
  return subscribeVoicesChanged(() => cb(enumerateBrowserVoices()));
}

export function isVoiceRecognitionCapable(): {
  browserSpeechSupported: boolean;
  mediaRecorderSupported: boolean;
} {
  const mediaRecorderSupported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  return {
    browserSpeechSupported: isSpeechRecognitionSupported(),
    mediaRecorderSupported,
  };
}

export function resolveSpeechLangTag(mode: AiVoiceLanguageMode): 'en-IN' | 'hi-IN' {
  return mode === 'hi-IN' ? 'hi-IN' : 'en-IN';
}

function cleanupSilenceDetection(): void {
  if (silenceCheckRaf !== null) {
    cancelAnimationFrame(silenceCheckRaf);
    silenceCheckRaf = null;
  }
  if (activeAudioCtx) {
    try {
      void activeAudioCtx.close();
    } catch {
      // Ignore audio context cleanup error
    }
    activeAudioCtx = null;
  }
}

export function stopAllJarvisListening(): void {
  cleanupSilenceDetection();
  stopExplicitVoiceRecognition();
  if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
    try {
      activeMediaRecorder.stop();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeMediaRecorder = null;
  if (activeMediaStream) {
    activeMediaStream.getTracks().forEach((t) => t.stop());
    activeMediaStream = null;
  }
}

export function stopJarvisSpeaking(): void {
  activeSpeakSequenceId += 1;
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl.src = '';
    } catch {
      // Ignore pause errors
    }
    activeAudioEl = null;
  }
  if (activeAudioObjectUrl) {
    try {
      URL.revokeObjectURL(activeAudioObjectUrl);
    } catch {
      // Ignore revoke errors
    }
    activeAudioObjectUrl = null;
  }
  coordinatedSpeechBridge.stopAll();
}

function toNearestPlaybackSpeed(rate?: number): 0.75 | 1 | 1.25 | 1.5 {
  const val = rate ?? 1;
  if (val <= 0.85) return 0.75;
  if (val <= 1.12) return 1;
  if (val <= 1.37) return 1.25;
  return 1.5;
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/\[Provider Notice:[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export type JarvisVoiceProviderUsed = 'sarvam_bulbul' | 'gemini_tts' | 'groq_orpheus' | 'browser';

let cloudTtsBackoffUntilMs = 0;
let lastCloudTtsFallbackReason = '';
let lastCloudTtsFallbackCode = '';
let lastVoiceProviderUsed: JarvisVoiceProviderUsed | '' = '';

export function getJarvisVoiceEngineStatus(): {
  cloudBackoffActive: boolean;
  fallbackCode: string;
  fallbackReason: string;
  lastProviderUsed: JarvisVoiceProviderUsed | '';
} {
  const active = cloudTtsBackoffUntilMs > Date.now();
  return {
    cloudBackoffActive: active,
    fallbackCode: active ? lastCloudTtsFallbackCode : '',
    fallbackReason: active ? lastCloudTtsFallbackReason : '',
    lastProviderUsed: lastVoiceProviderUsed,
  };
}

export function resetJarvisCloudTtsBackoff(): void {
  cloudTtsBackoffUntilMs = 0;
  lastCloudTtsFallbackReason = '';
  lastCloudTtsFallbackCode = '';
}

function speakWithBrowserFallback(params: {
  text: string;
  voiceSettings: AiVoiceSettings;
  seqId: number;
  onStart?: () => void;
  onEnd?: (providerUsed: JarvisVoiceProviderUsed) => void;
  onError?: (err: string) => void;
}): void {
  if (params.seqId !== activeSpeakSequenceId) return;
  lastVoiceProviderUsed = 'browser';
  params.onStart?.();

  const profile = resolveJarvisVoiceProfile(params.voiceSettings.groqTtsVoice);
  const textHasDevanagari = containsDevanagari(params.text);
  const textHasHinglish = hasRomanizedHinglishCues(params.text);

  // Use native Hindi (hi-IN) + Devanagari conversion whenever the text is Hindi/Hinglish
  // and the user picked a Hindi profile or Hindi/Hinglish mode — prevents English-accented mangled Hindi!
  const shouldSpeakHindi =
    textHasDevanagari ||
    params.voiceSettings.language === 'hi-IN' ||
    (params.voiceSettings.language !== 'en-IN' &&
      (profile.preferredLang === 'hi-IN' || textHasHinglish));

  const preferredLang: 'hi-IN' | 'en-IN' = shouldSpeakHindi ? 'hi-IN' : 'en-IN';
  const spokenText = shouldSpeakHindi
    ? convertHinglishToSpokenHindi(params.text)
    : params.text;

  // Respect explicit user-chosen device voice; otherwise pick best neural voice matching profile gender
  const customDeviceVoice =
    params.voiceSettings.preferredVoiceName &&
    params.voiceSettings.preferredVoiceName !== 'System Default (Academic)'
      ? params.voiceSettings.preferredVoiceName
      : undefined;

  const tunedRate = toNearestPlaybackSpeed(
    (params.voiceSettings.speechRate || 1.0) * profile.browserRateMultiplier
  );

  coordinatedSpeechBridge.speak({
    text: spokenText,
    lang: preferredLang,
    rate: tunedRate,
    pitch: profile.browserPitch,
    volume: 100,
    voiceName: customDeviceVoice,
    genderPreference: profile.gender,
    readingPreference: 'continuous_document',
    onEnd: () => {
      if (params.seqId === activeSpeakSequenceId) params.onEnd?.('browser');
    },
    onError: (msg) => {
      if (params.seqId === activeSpeakSequenceId) {
        params.onError?.(msg);
        params.onEnd?.('browser');
      }
    },
  });
}

export async function speakJarvisResponse(params: {
  text: string;
  token?: string;
  voiceSettings: AiVoiceSettings;
  direction?: 'calm' | 'cheerful' | 'excited' | 'professional';
  forceRetryCloud?: boolean;
  onStart?: (providerUsed: JarvisVoiceProviderUsed) => void;
  onEnd?: (providerUsed: JarvisVoiceProviderUsed) => void;
  onFallbackNotice?: (reason: string, code?: string) => void;
  onError?: (err: string) => void;
}): Promise<void> {
  if (!params.voiceSettings.ttsEnabled) return;
  const cleanText = cleanSpeechText(params.text);
  if (!cleanText) return;

  stopJarvisSpeaking();
  const seqId = activeSpeakSequenceId;

  if (params.forceRetryCloud) {
    resetJarvisCloudTtsBackoff();
  }

  const ttsProvider = params.voiceSettings.ttsProvider || 'auto_groq';
  const backoffActive = cloudTtsBackoffUntilMs > Date.now();
  const tryCloudTts =
    Boolean(params.token) &&
    ttsProvider !== 'browser' &&
    !backoffActive;

  if (tryCloudTts && params.token) {
    try {
      const resolvedProfile = resolveJarvisVoiceProfile(params.voiceSettings.groqTtsVoice);
      const ttsRes = await synthesizeJarvisSpeechApi(params.token, {
        text: cleanText,
        voice: resolvedProfile.id,
        language: params.voiceSettings.language,
        direction: params.direction || 'professional',
      });
      if (seqId !== activeSpeakSequenceId) return;

      if (ttsRes.ok) {
        resetJarvisCloudTtsBackoff();
        const providerUsed: JarvisVoiceProviderUsed =
          ttsRes.provider === 'sarvam_bulbul'
            ? 'sarvam_bulbul'
            : ttsRes.provider === 'gemini_tts'
            ? 'gemini_tts'
            : 'groq_orpheus';
        lastVoiceProviderUsed = providerUsed;
        const url = URL.createObjectURL(ttsRes.audioBlob);
        activeAudioObjectUrl = url;
        const audio = new Audio(url);
        audio.playbackRate = Math.max(0.75, Math.min(1.5, params.voiceSettings.speechRate || 1));
        activeAudioEl = audio;

        await new Promise<void>((resolve) => {
          audio.onplay = () => {
            if (seqId === activeSpeakSequenceId) params.onStart?.(providerUsed);
          };
          audio.onended = () => {
            if (seqId === activeSpeakSequenceId) {
              stopJarvisSpeaking();
              params.onEnd?.(providerUsed);
            }
            resolve();
          };
          audio.onerror = () => {
            if (seqId === activeSpeakSequenceId) {
              stopJarvisSpeaking();
              speakWithBrowserFallback({
                text: cleanText,
                voiceSettings: params.voiceSettings,
                seqId,
                onStart: () => params.onStart?.('browser'),
                onEnd: (p) => params.onEnd?.(p),
                onError: params.onError,
              });
            }
            resolve();
          };
          void audio.play().catch(() => {
            if (seqId === activeSpeakSequenceId) {
              params.onFallbackNotice?.('Audio autoplay blocked — using browser voice fallback.');
              speakWithBrowserFallback({
                text: cleanText,
                voiceSettings: params.voiceSettings,
                seqId,
                onStart: () => params.onStart?.('browser'),
                onEnd: (p) => params.onEnd?.(p),
                onError: params.onError,
              });
            }
            resolve();
          });
        });
        return;
      }

      if (ttsRes.circuitOpen) {
        cloudTtsBackoffUntilMs = Date.now() + 2 * 60_000;
        lastCloudTtsFallbackCode = ttsRes.code || 'AI_CONFIG_MISSING';
        lastCloudTtsFallbackReason = ttsRes.reason;
      }
      if (ttsRes.reason && ttsRes.code !== 'TTS_BROWSER_SELECTED') {
        params.onFallbackNotice?.(ttsRes.reason, ttsRes.code);
      }
    } catch {
      if (seqId !== activeSpeakSequenceId) return;
      cloudTtsBackoffUntilMs = Date.now() + 60_000;
      lastCloudTtsFallbackCode = 'TTS_NETWORK_ERROR';
      lastCloudTtsFallbackReason = 'Cloud voice temporarily unavailable — switched to device neural voice.';
      params.onFallbackNotice?.(lastCloudTtsFallbackReason, lastCloudTtsFallbackCode);
    }
  } else if (backoffActive && lastCloudTtsFallbackReason) {
    params.onFallbackNotice?.(lastCloudTtsFallbackReason, lastCloudTtsFallbackCode);
  }

  speakWithBrowserFallback({
    text: cleanText,
    voiceSettings: params.voiceSettings,
    seqId,
    onStart: () => params.onStart?.('browser'),
    onEnd: (p) => params.onEnd?.(p),
    onError: params.onError,
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma !== -1 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio sample.'));
    reader.readAsDataURL(blob);
  });
}

export async function startJarvisVoiceCapture(params: {
  token: string;
  voiceSettings: AiVoiceSettings;
  handsFreeAutoStop?: boolean;
  onStatusChange: (statusText: string) => void;
  onTranscript: (text: string, source: 'browser' | 'groq_whisper') => void;
  onError: (msg: string, denied: boolean) => void;
  onEnd: () => void;
}): Promise<boolean> {
  stopAllJarvisListening();
  stopJarvisSpeaking();

  const useWhisper =
    params.voiceSettings.sttMode === 'groq_whisper' ||
    (params.voiceSettings.sttMode === 'auto' && !isSpeechRecognitionSupported());

  if (!useWhisper && isSpeechRecognitionSupported()) {
    return startExplicitVoiceRecognition({
      language: resolveSpeechLangTag(params.voiceSettings.language),
      onStatusChange: params.onStatusChange,
      onResult: (transcript) => params.onTranscript(transcript, 'browser'),
      onError: params.onError,
      onEnd: params.onEnd,
    });
  }

  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    params.onError(
      'Voice capture is not supported in this browser environment. Use the command input box below.',
      false
    );
    params.onEnd();
    return false;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    activeMediaStream = stream;
    const chunks: BlobPart[] = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : 'audio/mp4';

    const recorder = new MediaRecorder(stream, { mimeType });
    activeMediaRecorder = recorder;

    let userSpoke = false;
    let lastSoundMs = Date.now();
    const recordStartMs = Date.now();
    const silenceTimeoutMs = Math.max(900, Math.min(4000, params.voiceSettings.silenceTimeoutMs ?? 1600));
    const maxRecordMs = params.handsFreeAutoStop ? 18_000 : 35_000;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = async () => {
      cleanupSilenceDetection();
      const stoppedStream = activeMediaStream;
      activeMediaRecorder = null;
      activeMediaStream = null;
      if (stoppedStream) {
        stoppedStream.getTracks().forEach((t) => t.stop());
      }
      if (chunks.length === 0) {
        params.onEnd();
        return;
      }
      if (params.handsFreeAutoStop && !userSpoke) {
        params.onEnd();
        return;
      }
      try {
        params.onStatusChange('Transcribing via Groq Whisper...');
        const audioBlob = new Blob(chunks, { type: mimeType });
        const base64 = await blobToBase64(audioBlob);
        const langHint =
          params.voiceSettings.language === 'hi-IN'
            ? 'hi'
            : params.voiceSettings.language === 'en-IN'
            ? 'en'
            : 'hinglish';
        const res = await transcribeVoiceWhisperApi(params.token, {
          audioBase64: base64,
          mimeType,
          language: langHint,
        });
        if (res.ok && res.text) {
          params.onTranscript(res.text, 'groq_whisper');
        } else if (res.error) {
          params.onError(res.error, false);
        }
      } catch (err: unknown) {
        params.onError(
          err instanceof Error ? err.message : 'Groq Whisper transcription failed.',
          false
        );
      } finally {
        params.onEnd();
      }
    };

    recorder.onerror = () => {
      stopAllJarvisListening();
      params.onError('Microphone recording encountered a hardware error.', false);
      params.onEnd();
    };

    // Real-time silence detection so hands-free JARVIS automatically sends once the admin stops speaking
    if (params.handsFreeAutoStop && typeof AudioContext !== 'undefined') {
      try {
        const audioCtx = new AudioContext();
        activeAudioCtx = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const monitor = () => {
          if (!activeMediaRecorder || activeMediaRecorder.state !== 'recording') return;
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i += 1) sum += dataArray[i];
          const avg = sum / dataArray.length;
          const now = Date.now();
          if (avg > 14) {
            userSpoke = true;
            lastSoundMs = now;
          }
          const silentFor = now - lastSoundMs;
          const totalElapsed = now - recordStartMs;
          if ((userSpoke && silentFor >= silenceTimeoutMs) || totalElapsed >= maxRecordMs) {
            try {
              activeMediaRecorder.stop();
            } catch {
              // Ignore stop race
            }
            return;
          }
          silenceCheckRaf = requestAnimationFrame(monitor);
        };
        silenceCheckRaf = requestAnimationFrame(monitor);
      } catch {
        // Proceed with manual stop if AudioContext unavailable
      }
    }

    params.onStatusChange(
      params.handsFreeAutoStop
        ? 'JARVIS Live listening... Boliye Sir, pause karte hi send ho jayega.'
        : 'Recording for Groq Whisper STT... Click Stop when finished.'
    );
    recorder.start(250);
    return true;
  } catch (err: unknown) {
    stopAllJarvisListening();
    const errName = err instanceof Error ? err.name : '';
    const denied = errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
    params.onError(
      denied
        ? 'Microphone permission denied. Allow microphone access or type your instruction below.'
        : 'No working microphone device detected. Use the keyboard command console below.',
      denied
    );
    params.onEnd();
    return false;
  }
}
