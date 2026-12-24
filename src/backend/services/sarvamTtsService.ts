/**
 * Server-Side Sarvam AI Bulbul Text-to-Speech Adapter
 *
 * Uses `SARVAM_API_KEY` strictly on the server via `POST https://api.sarvam.ai/text-to-speech`.
 * Purpose-built for natural Indian Hindi, Hinglish code-switching, and Indian English.
 * Includes a 5-minute circuit breaker on auth/credit/rate-limit errors so fallback stays instant.
 */

import {
  convertHinglishToSpokenHindi,
  resolveJarvisVoiceProfile,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import { containsDevanagariScript, recordAiErrorTelemetry } from './groqAiService.ts';

const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
export const DEFAULT_SARVAM_TTS_MODEL = 'bulbul:v3';
const CIRCUIT_COOLDOWN_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 18_000;

// Verified Sarvam AI bulbul:v3 speakers mapped to VIDYA AI voice personas
const PROFILE_TO_SARVAM_V3_SPEAKER: Record<string, string> = {
  hindi_female_swara: 'kavya',
  smart_female_aoede: 'ishita',
  hindi_male_charon: 'shubh',
  jarvis_male_orus: 'dev',
  smart_female_leda: 'priya',
  jarvis_male_puck: 'kabir',
};

// Verified Sarvam AI bulbul:v4-flash persona IDs if SARVAM_TTS_MODEL=bulbul:v4-flash is configured
const PROFILE_TO_SARVAM_V4_SPEAKER: Record<string, string> = {
  hindi_female_swara: 'simran_en_customer',
  smart_female_aoede: 'ishita_hi_devotional',
  hindi_male_charon: 'shubh_enhi_ads',
  jarvis_male_orus: 'shubh_enhi_ads',
  smart_female_leda: 'simran_en_customer',
  jarvis_male_puck: 'shubh_enhi_ads',
};

interface CircuitState {
  openUntilMs: number;
  lastCode: string;
  lastReason: string;
}

const sarvamCircuit: CircuitState = {
  openUntilMs: 0,
  lastCode: '',
  lastReason: '',
};

export function __resetSarvamCircuitForTests(): void {
  sarvamCircuit.openUntilMs = 0;
  sarvamCircuit.lastCode = '';
  sarvamCircuit.lastReason = '';
}

export function getSarvamTtsCircuitStatus(nowMs = Date.now()): {
  open: boolean;
  code: string;
  reason: string;
  retryAfterMs: number;
} {
  const remaining = Math.max(0, sarvamCircuit.openUntilMs - nowMs);
  return {
    open: remaining > 0,
    code: remaining > 0 ? sarvamCircuit.lastCode : '',
    reason: remaining > 0 ? sarvamCircuit.lastReason : '',
    retryAfterMs: remaining,
  };
}

export function tripSarvamTtsCircuit(code: string, reason: string, nowMs = Date.now()): void {
  sarvamCircuit.openUntilMs = nowMs + CIRCUIT_COOLDOWN_MS;
  sarvamCircuit.lastCode = code;
  sarvamCircuit.lastReason = reason.slice(0, 260);
}

export function getSarvamApiKey(): string {
  return process.env.SARVAM_API_KEY?.trim() || '';
}

export function isSarvamConfigured(): boolean {
  return getSarvamApiKey().length > 0;
}

export function resolveSarvamSpeaker(voiceId?: string, model = DEFAULT_SARVAM_TTS_MODEL): string {
  const profile = resolveJarvisVoiceProfile(voiceId);
  if (model.toLowerCase().includes('v4')) {
    return PROFILE_TO_SARVAM_V4_SPEAKER[profile.id] || 'shubh_enhi_ads';
  }
  return PROFILE_TO_SARVAM_V3_SPEAKER[profile.id] || 'kavya';
}

export function classifySarvamError(status: number, rawMessage: string): {
  code: string;
  reason: string;
  shouldTripCircuit: boolean;
} {
  const lower = (rawMessage || '').toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid api') || lower.includes('unauthorized')) {
    return {
      code: 'AI_KEY_INVALID',
      reason: 'Sarvam API key is invalid or unauthorized. Please check SARVAM_API_KEY in AI Studio Secrets.',
      shouldTripCircuit: true,
    };
  }
  if (status === 402 || lower.includes('credit') || lower.includes('insufficient') || lower.includes('balance')) {
    return {
      code: 'AI_BILLING_REQUIRED',
      reason: 'Sarvam AI free credits exhausted. Switched to device neural voice fallback.',
      shouldTripCircuit: true,
    };
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('quota')) {
    return {
      code: 'AI_RATE_LIMIT',
      reason: 'Sarvam AI rate limit reached; using device neural voice temporarily.',
      shouldTripCircuit: true,
    };
  }
  return {
    code: 'SARVAM_TTS_ERROR',
    reason: rawMessage ? rawMessage.slice(0, 220) : `Sarvam AI TTS returned HTTP ${status}.`,
    shouldTripCircuit: false,
  };
}

function buildSarvamRequestBody(params: {
  text: string;
  languageCode: 'hi-IN' | 'en-IN';
  model: string;
  speaker: string;
  pace: number;
  langFieldName: 'language_code' | 'target_language_code';
}): Record<string, unknown> {
  return {
    text: params.text,
    [params.langFieldName]: params.languageCode,
    model: params.model,
    speaker: params.speaker,
    pace: Math.max(0.7, Math.min(1.5, params.pace)),
    speech_sample_rate: 22050,
  };
}

export async function synthesizeSpeechWithSarvam(params: {
  text: string;
  voice?: string;
  languageHint?: 'hi-IN' | 'en-IN' | 'hinglish';
  pace?: number;
  fetchImpl?: typeof fetch;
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
    .slice(0, 900);

  if (!cleanText) {
    return { ok: false, fallback: 'browser', reason: 'Empty speech text.', code: 'TTS_EMPTY' };
  }

  const circuit = getSarvamTtsCircuitStatus();
  if (circuit.open && !params.fetchImpl) {
    return {
      ok: false,
      fallback: 'browser',
      code: circuit.code || 'AI_BILLING_REQUIRED',
      reason: circuit.reason || 'Sarvam AI cooling down after upstream error.',
      circuitOpen: true,
    };
  }

  const apiKey = getSarvamApiKey();
  if (!apiKey) {
    return {
      ok: false,
      fallback: 'browser',
      code: 'AI_CONFIG_MISSING',
      reason: 'SARVAM_API_KEY not configured on server.',
    };
  }

  const profile = resolveJarvisVoiceProfile(params.voice);
  const model = process.env.SARVAM_TTS_MODEL?.trim() || DEFAULT_SARVAM_TTS_MODEL;
  const speaker = resolveSarvamSpeaker(profile.id, model);
  const shouldUseHindi =
    params.languageHint === 'hi-IN' ||
    containsDevanagariScript(cleanText) ||
    (params.languageHint !== 'en-IN' && profile.preferredLang === 'hi-IN');
  const languageCode: 'hi-IN' | 'en-IN' = shouldUseHindi ? 'hi-IN' : 'en-IN';
  const spokenInput = shouldUseHindi ? convertHinglishToSpokenHindi(cleanText) : cleanText;
  const pace = typeof params.pace === 'number' && Number.isFinite(params.pace) ? params.pace : 1.0;
  const fetchFn = params.fetchImpl ?? fetch;

  const primaryLangField: 'language_code' | 'target_language_code' = 'target_language_code';
  const startedAt = Date.now();

  const performCall = async (langFieldName: 'language_code' | 'target_language_code') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchFn(SARVAM_TTS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify(
          buildSarvamRequestBody({
            text: spokenInput,
            languageCode,
            model,
            speaker,
            pace,
            langFieldName,
          })
        ),
        signal: controller.signal,
      });
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return { response, json };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let { response, json } = await performCall(primaryLangField);

    // Retry cleanly once if Sarvam expects `language_code` instead of `target_language_code`
    if (!response.ok && response.status === 400) {
      const errDetail = JSON.stringify(json).toLowerCase();
      if (errDetail.includes('target_language_code') || errDetail.includes('language_code')) {
        const retried = await performCall('language_code');
        response = retried.response;
        json = retried.json;
      }
    }

    if (!response.ok) {
      const rawErr =
        typeof (json.error as { message?: unknown } | undefined)?.message === 'string'
          ? String((json.error as { message: string }).message)
          : typeof json.message === 'string'
          ? json.message
          : typeof json.detail === 'string'
          ? json.detail
          : `Sarvam HTTP ${response.status}`;
      const classified = classifySarvamError(response.status, rawErr);
      if (classified.shouldTripCircuit && !params.fetchImpl) {
        tripSarvamTtsCircuit(classified.code, classified.reason);
      }
      recordAiErrorTelemetry({
        source: 'sarvam',
        code: `TTS_${classified.code}`,
        message: classified.reason,
        model,
      });
      return {
        ok: false,
        fallback: 'browser',
        code: classified.code,
        reason: classified.reason,
        circuitOpen: classified.shouldTripCircuit,
      };
    }

    const audios = Array.isArray(json.audios) ? json.audios : [];
    const firstBase64 = typeof audios[0] === 'string' ? audios[0].trim() : '';
    if (!firstBase64) {
      return {
        ok: false,
        fallback: 'browser',
        code: 'TTS_EMPTY_AUDIO',
        reason: 'Sarvam AI returned no audio chunks.',
      };
    }

    const audioBuffer = Buffer.from(firstBase64, 'base64');
    if (audioBuffer.byteLength < 64) {
      return {
        ok: false,
        fallback: 'browser',
        code: 'TTS_EMPTY_AUDIO',
        reason: 'Sarvam AI returned an empty audio buffer.',
      };
    }

    return {
      ok: true,
      audioBuffer,
      mimeType: 'audio/wav',
      model,
      voice: speaker,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  } catch (err: unknown) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const message = isTimeout
      ? 'Sarvam AI TTS timed out; falling back to device neural voice.'
      : err instanceof Error
      ? err.message
      : 'Sarvam AI network error.';
    recordAiErrorTelemetry({
      source: 'sarvam',
      code: isTimeout ? 'TTS_TIMEOUT' : 'TTS_NETWORK_ERROR',
      message,
      model,
    });
    return {
      ok: false,
      fallback: 'browser',
      code: isTimeout ? 'TTS_TIMEOUT' : 'TTS_NETWORK_ERROR',
      reason: message,
    };
  }
}
