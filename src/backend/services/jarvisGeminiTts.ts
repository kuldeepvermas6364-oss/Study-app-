/**
 * Server-Side Gemini 3.8 Flash Lite TTS Adapter with Smart Circuit Breaker
 *
 * Uses the modern `@google/genai` Interactions API (`v1beta`) with
 * `generation_config.speech_config` for natural human-like Hindi, Hinglish, and English voice.
 * Includes a 5-minute circuit breaker so missing keys or 403/billing-unavailable responses
 * fail fast (<1ms) instead of adding seconds of latency to every JARVIS turn.
 */

import { GoogleGenAI } from '@google/genai';
import {
  convertHinglishToSpokenHindi,
  resolveJarvisVoiceProfile,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import { containsDevanagariScript, recordAiErrorTelemetry } from './groqAiService.ts';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const CIRCUIT_COOLDOWN_MS = 5 * 60_000;

interface CircuitState {
  openUntilMs: number;
  lastCode: string;
  lastReason: string;
}

const ttsCircuit: CircuitState = {
  openUntilMs: 0,
  lastCode: '',
  lastReason: '',
};

const llmCircuit: CircuitState = {
  openUntilMs: 0,
  lastCode: '',
  lastReason: '',
};

export function __resetGeminiCircuitsForTests(): void {
  ttsCircuit.openUntilMs = 0;
  ttsCircuit.lastCode = '';
  ttsCircuit.lastReason = '';
  llmCircuit.openUntilMs = 0;
  llmCircuit.lastCode = '';
  llmCircuit.lastReason = '';
}

export function isGeminiTtsCircuitOpen(nowMs = Date.now()): boolean {
  return ttsCircuit.openUntilMs > nowMs;
}

export function getGeminiTtsCircuitStatus(nowMs = Date.now()): {
  open: boolean;
  code: string;
  reason: string;
  retryAfterMs: number;
} {
  const remaining = Math.max(0, ttsCircuit.openUntilMs - nowMs);
  return {
    open: remaining > 0,
    code: remaining > 0 ? ttsCircuit.lastCode : '',
    reason: remaining > 0 ? ttsCircuit.lastReason : '',
    retryAfterMs: remaining,
  };
}

export function tripGeminiTtsCircuit(code: string, reason: string, nowMs = Date.now()): void {
  ttsCircuit.openUntilMs = nowMs + CIRCUIT_COOLDOWN_MS;
  ttsCircuit.lastCode = code;
  ttsCircuit.lastReason = reason.slice(0, 260);
}

export function isGeminiLlmCircuitOpen(nowMs = Date.now()): boolean {
  return llmCircuit.openUntilMs > nowMs;
}

export function getGeminiLlmCircuitStatus(nowMs = Date.now()): {
  open: boolean;
  code: string;
  reason: string;
  retryAfterMs: number;
} {
  const remaining = Math.max(0, llmCircuit.openUntilMs - nowMs);
  return {
    open: remaining > 0,
    code: remaining > 0 ? llmCircuit.lastCode : '',
    reason: remaining > 0 ? llmCircuit.lastReason : '',
    retryAfterMs: remaining,
  };
}

export function tripGeminiLlmCircuit(code: string, reason: string, nowMs = Date.now()): void {
  llmCircuit.openUntilMs = nowMs + CIRCUIT_COOLDOWN_MS;
  llmCircuit.lastCode = code;
  llmCircuit.lastReason = reason.slice(0, 260);
}

export function classifyGeminiError(err: unknown): {
  code: string;
  reason: string;
  shouldTripCircuit: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err || 'Gemini API error');
  const lower = msg.toLowerCase();
  if (lower.includes('billing') || lower.includes('free tier is not available')) {
    return {
      code: 'AI_BILLING_REQUIRED',
      reason: 'Gemini API requires billing enabled on the project (or add a free GROQ_API_KEY in Settings > Secrets).',
      shouldTripCircuit: true,
    };
  }
  if (lower.includes('403') || lower.includes('permission') || lower.includes('unauthorized') || lower.includes('api key not valid') || lower.includes('401')) {
    return {
      code: 'AI_KEY_INVALID',
      reason: 'Gemini API key is unauthorized or restricted for this project.',
      shouldTripCircuit: true,
    };
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit')) {
    return {
      code: 'AI_RATE_LIMIT',
      reason: 'Gemini API rate limit reached; switched to fast fallback.',
      shouldTripCircuit: true,
    };
  }
  return {
    code: 'GEMINI_TTS_ERROR',
    reason: msg.slice(0, 220),
    shouldTripCircuit: false,
  };
}

export interface GeminiTtsClientLike {
  interactions: {
    create(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
}

function mapVoiceToGeminiProfile(requestedVoice?: string) {
  return resolveJarvisVoiceProfile(requestedVoice);
}

function extractAudioBase64FromInteraction(interaction: Record<string, unknown>): {
  base64: string;
  mimeType: string;
} | null {
  const candidates: unknown[] = [];
  if (Array.isArray(interaction.outputs)) {
    candidates.push(...interaction.outputs);
  }
  if (Array.isArray(interaction.output)) {
    candidates.push(...interaction.output);
  }
  if (interaction.output && typeof interaction.output === 'object' && !Array.isArray(interaction.output)) {
    candidates.push(interaction.output);
  }

  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.type === 'audio' && typeof obj.data === 'string' && obj.data.length > 0) {
      return {
        base64: obj.data,
        mimeType: typeof obj.mime_type === 'string' ? obj.mime_type : 'audio/mp3',
      };
    }
    const inlineData = obj.inline_data as Record<string, unknown> | undefined;
    if (inlineData && typeof inlineData.data === 'string' && inlineData.data.length > 0) {
      return {
        base64: inlineData.data,
        mimeType: typeof inlineData.mime_type === 'string' ? inlineData.mime_type : 'audio/mp3',
      };
    }
  }
  return null;
}

export async function synthesizeSpeechWithGeminiTts(params: {
  text: string;
  voice?: string;
  languageHint?: 'hi-IN' | 'en-IN' | 'hinglish';
  clientOverride?: GeminiTtsClientLike;
}): Promise<
  | { ok: true; audioBuffer: Buffer; mimeType: string; model: string; voice: string; latencyMs: number }
  | { ok: false; fallback: 'browser'; reason: string; code: string; circuitOpen?: boolean }
> {
  const cleanText = params.text
    .replace(/\[Provider Notice:[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 650);

  if (!cleanText) {
    return { ok: false, fallback: 'browser', reason: 'Empty speech text.', code: 'TTS_EMPTY' };
  }

  const circuit = getGeminiTtsCircuitStatus();
  if (circuit.open && !params.clientOverride) {
    return {
      ok: false,
      fallback: 'browser',
      code: circuit.code || 'AI_BILLING_REQUIRED',
      reason: circuit.reason || 'Gemini TTS cooling down after upstream error.',
      circuitOpen: true,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey && !params.clientOverride) {
    return {
      ok: false,
      fallback: 'browser',
      reason: 'GEMINI_API_KEY not configured on server.',
      code: 'AI_CONFIG_MISSING',
    };
  }

  const voiceProfile = mapVoiceToGeminiProfile(params.voice);
  const geminiVoice = voiceProfile.geminiVoice;
  const shouldUseHindi =
    params.languageHint === 'hi-IN' ||
    containsDevanagariScript(cleanText) ||
    (params.languageHint !== 'en-IN' && voiceProfile.preferredLang === 'hi-IN');
  const langTag = shouldUseHindi ? 'hi-IN' : 'en-IN';
  const spokenInput = shouldUseHindi ? convertHinglishToSpokenHindi(cleanText) : cleanText;

  const startedAt = Date.now();
  try {
    const client: GeminiTtsClientLike =
      params.clientOverride ??
      (new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      }) as unknown as GeminiTtsClientLike);

    const interaction = await client.interactions.create({
      model: GEMINI_TTS_MODEL,
      input: spokenInput,
      response_format: {
        type: 'audio',
        mime_type: 'audio/mp3',
      },
      generation_config: {
        speech_config: [
          {
            voice: geminiVoice,
            language: langTag,
          },
        ],
      },
      store: false,
    });

    const extracted = extractAudioBase64FromInteraction(interaction);
    if (!extracted) {
      return {
        ok: false,
        fallback: 'browser',
        code: 'TTS_EMPTY_AUDIO',
        reason: 'Gemini TTS returned no audio bytes.',
      };
    }

    const audioBuffer = Buffer.from(extracted.base64, 'base64');
    if (audioBuffer.byteLength < 64) {
      return {
        ok: false,
        fallback: 'browser',
        code: 'TTS_EMPTY_AUDIO',
        reason: 'Gemini TTS returned an empty audio stream.',
      };
    }

    return {
      ok: true,
      audioBuffer,
      mimeType: extracted.mimeType,
      model: GEMINI_TTS_MODEL,
      voice: geminiVoice,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  } catch (err: unknown) {
    const classified = classifyGeminiError(err);
    if (classified.shouldTripCircuit && !params.clientOverride) {
      tripGeminiTtsCircuit(classified.code, classified.reason);
    }
    recordAiErrorTelemetry({
      source: 'gemini',
      code: `TTS_${classified.code}`,
      message: classified.reason,
      model: GEMINI_TTS_MODEL,
    });
    return {
      ok: false,
      fallback: 'browser',
      code: classified.code,
      reason: classified.reason,
      circuitOpen: classified.shouldTripCircuit,
    };
  }
}
