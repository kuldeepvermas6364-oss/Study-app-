/**
 * Explicit Opt-In Voice Recognition Bridge (Web Speech API)
 * Strictly enforces:
 * - NEVER auto-starts on mount or in background.
 * - Releases microphone cleanly when stopped or disabled.
 * - Handles permission denial, missing hardware, and unsupported browsers gracefully.
 */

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
    callbacks.onError(
      'Browser speech recognition (SpeechRecognition API) is not available in this browser. Use the accessible keyboard voice command box or quick buttons below.',
      false
    );
    return false;
  }

  // Optional microphone permission preflight when getUserMedia is exposed (and release immediately)
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      callbacks.onError(
        'Microphone permission was denied or no microphone is connected. Enable microphone permission in browser settings or use the keyboard command console.',
        true
      );
      return false;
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
        callbacks.onError('No clear speech was detected. Please try speaking your command again.', false);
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
          'Speech recognition requires network connectivity in this browser. You can still enter commands via keyboard.',
      };
      callbacks.onError(
        msgMap[code] ?? `Voice recognition stopped (${code}). Try again or enter a command below.`,
        denied
      );
    };

    rec.onend = () => {
      if (activeRecognition === rec) {
        activeRecognition = null;
      }
      callbacks.onEnd();
    };

    activeRecognition = rec;
    callbacks.onStatusChange(`Listening in ${callbacks.language}... Speak a command cleanly.`);
    rec.start();
    return true;
  } catch {
    activeRecognition = null;
    callbacks.onError(
      'Unable to start browser speech recognition. Use the accessible keyboard command console below.',
      false
    );
    return false;
  }
}
