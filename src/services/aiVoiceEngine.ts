/**
 * Unified JARVIS Voice Engine Adapter for Vidya AI Admin Operating System
 *
 * Bridges explicit opt-in Web Speech API recognition (`voiceRecognitionBridge.ts`),
 * optional MediaRecorder -> Groq Whisper fallback (`/api/admin/ai-manager/voice/transcribe`),
 * and coordinated TTS speech output (`audioPlaybackController.ts`) with instant interrupt,
 * mute/unmute, speed adjustment, and Hindi/English/Hinglish voice selection.
 */

import type { AiVoiceLanguageMode, AiVoiceSettings } from '../shared/types/aiAdmin.ts';
import { transcribeVoiceWhisperApi } from './apiClient.ts';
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

export function stopAllJarvisListening(): void {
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
  coordinatedSpeechBridge.stopAll();
}

function toNearestPlaybackSpeed(rate?: number): 0.75 | 1 | 1.25 | 1.5 {
  const val = rate ?? 1;
  if (val <= 0.85) return 0.75;
  if (val <= 1.12) return 1;
  if (val <= 1.37) return 1.25;
  return 1.5;
}

export function speakJarvisResponse(params: {
  text: string;
  voiceSettings: AiVoiceSettings;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}): void {
  if (!params.voiceSettings.ttsEnabled) return;
  const cleanText = params.text
    .replace(/\[Provider Notice:[^\]]+\]/g, '')
    .replace(/[*_`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanText) return;

  params.onStart?.();
  coordinatedSpeechBridge.speak({
    text: cleanText,
    lang: resolveSpeechLangTag(params.voiceSettings.language),
    rate: toNearestPlaybackSpeed(params.voiceSettings.speechRate),
    volume: 100,
    voiceName: params.voiceSettings.preferredVoiceName || undefined,
    readingPreference: 'continuous_document',
    onEnd: () => params.onEnd?.(),
    onError: (msg) => {
      params.onError?.(msg);
      params.onEnd?.();
    },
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

  // Fallback or explicit Groq Whisper recording via MediaRecorder
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    params.onError(
      'Voice capture is not supported in this browser environment. Use the command input box or quick voice chips below.',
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

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = async () => {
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
      try {
        params.onStatusChange('Transcribing speech with Groq Whisper...');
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
        } else {
          params.onError(res.error || 'No speech recognized by Whisper.', false);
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

    params.onStatusChange('Recording for Groq Whisper STT... Click Stop when finished.');
    recorder.start();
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
