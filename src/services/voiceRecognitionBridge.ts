/**
 * Explicit Opt-In Voice Recognition Bridge (Web Speech API)
 * Strictly enforces:
 * - NEVER auto-starts on mount or in background.
 * - Releases microphone cleanly when stopped or unmounted.
 * - Handles permission denial, Android WebView native prompt delegation, missing hardware,
 *   and unsupported browsers gracefully while logging failures to Voice Diagnostics.
 */

import { recordVoiceDiagnostic } from './audioPlaybackController.ts';

export interface VoiceRecognitionCallbacks {
  language: 'en-IN' | 'hi-IN';
  onStatusChange: (status: string) => void;
  onResult: (transcript: string) => void;
  onError: (errorMessage: string, denied: boolean) => void;
  onEnd: () => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecCtor = new () => BrowserSpeechRecognition;

let activeRecognition: BrowserSpeechRecognition | null = null;

function getSpeechRecognitionConstructor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionConstructor());
}

export function isSpeechRecognitionActive(): boolean {
  return Boolean(activeRecognition);
}

export function stopExplicitVoiceRecognition(): void {
  if (activeRecognition) {
    try {
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.abort();
    } catch {
      // Ignore cleanup errors
    }
    activeRecognition = null;
  }
}

export async function startExplicitVoiceRecognition(
  callbacks: VoiceRecognitionCallbacks
): Promise<boolean> {
  stopExplicitVoiceRecognition();

  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) {
    const msg =
      'Browser speech recognition (SpeechRecognition API) is not available in this browser. Use the accessible keyboard voice command box or quick buttons below.';
    recordVoiceDiagnostic('speech_recognition', 'warning', msg);
    callbacks.onError(msg, false);
    return false;
  }

  // Optional microphone permission preflight when getUserMedia is exposed; on Android WebViews where
  // getUserMedia throws NotSupportedError/NotReadableError, delegate directly to SpeechRecognition.start().
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        const msg =
          'Microphone permission was denied. Enable microphone permission in browser or app settings or use the keyboard command console.';
        recordVoiceDiagnostic('speech_recognition', 'error', msg, errName);
        callbacks.onError(msg, true);
        return false;
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        const msg =
          'No microphone device was detected on this device. Connect a microphone or use the keyboard command console.';
        recordVoiceDiagnostic('speech_recognition', 'error', msg, errName);
        callbacks.onError(msg, false);
        return false;
      }
      // Continue cleanly for NotSupportedError / SecurityError in embedded WebViews where native SpeechRecognizer handles audio
    }
  }

  try {
    const rec = new Ctor();
    rec.lang = callbacks.language;
    rec.interimResults = false;
    rec.maxAlternatives = 2;
    rec.continuous = false;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      activeRecognition = null;
      if (transcript) {
        callbacks.onResult(transcript);
      } else {
        const msg = 'No clear speech was detected. Please try speaking clearly again.';
        recordVoiceDiagnostic('speech_recognition', 'info', msg, callbacks.language);
        callbacks.onError(msg, false);
      }
    };

    rec.onerror = (event) => {
      activeRecognition = null;
      const code = event?.error ?? 'unknown';
      const denied = code === 'not-allowed' || code === 'service-not-allowed';
      const msgMap: Record<string, string> = {
        'not-allowed':
          'Microphone permission was denied. Allow microphone access or use the accessible keyboard command console.',
        'service-not-allowed':
          'Speech recognition service was blocked by browser policy. Use the accessible command console below.',
        'audio-capture':
          'No working microphone device was detected. Connect a microphone or use the keyboard command console.',
        'no-speech':
          'No speech detected before timeout. Press Start Listening again when ready.',
        network:
          'Speech recognition requires network connectivity in this browser. You can still type your question or command.',
      };
      const resolvedMsg =
        msgMap[code] ?? `Voice recognition stopped (${code}). Try again or type your command below.`;
      if (code !== 'aborted') {
        recordVoiceDiagnostic('speech_recognition', denied ? 'error' : 'warning', resolvedMsg, `${callbacks.language}:${code}`);
      }
      callbacks.onError(resolvedMsg, denied);
    };

    rec.onend = () => {
      if (activeRecognition === rec) {
        activeRecognition = null;
      }
      callbacks.onEnd();
    };

    activeRecognition = rec;
    callbacks.onStatusChange(
      callbacks.language === 'hi-IN'
        ? 'सुन रहे हैं (हिन्दी)... कृपया स्पष्ट बोलें।'
        : `Listening in ${callbacks.language}... Speak clearly.`
    );
    rec.start();
    return true;
  } catch (err: unknown) {
    activeRecognition = null;
    const msg = 'Unable to start browser speech recognition. Use the text input or keyboard command console.';
    recordVoiceDiagnostic(
      'speech_recognition',
      'error',
      err instanceof Error ? `${msg} (${err.message})` : msg,
      callbacks.language
    );
    callbacks.onError(msg, false);
    return false;
  }
}
