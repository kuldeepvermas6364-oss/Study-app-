/**
 * Central Server-Side Groq Free AI Service (Primary AI Provider)
 *
 * Uses Groq OpenAI-compatible Chat Completions & Models REST APIs via native `fetch`.
 * Keeps `GROQ_API_KEY` strictly on the server (never logged or returned to clients).
 */

import crypto from 'node:crypto';
import {
  DEFAULT_JARVIS_VOICE_PROFILE_ID,
  JARVIS_VOICE_PROFILES,
  resolveJarvisVoiceProfile,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import type { AiErrorLogEntry, AiProviderTelemetrySnapshot } from '../../shared/types/aiAdmin.ts';

export const DEFAULT_GROQ_TEXT_MODEL = 'llama-3.3-70b-versatile';
export const DEFAULT_ADMIN_JARVIS_MODEL = 'openai/gpt-oss-20b';
export const FREE_FALLBACK_TEXT_MODEL = 'llama-3.1-8b-instant';
export const DEFAULT_GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
export const DEFAULT_GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const DEFAULT_GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
export const DEFAULT_GROQ_TTS_VOICE = DEFAULT_JARVIS_VOICE_PROFILE_ID;

export const SUPPORTED_GROQ_TTS_VOICES = JARVIS_VOICE_PROFILES.map((p) => ({
  id: p.id,
  label: p.label,
}));

export function containsDevanagariScript(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export const DEPRECATED_GROQ_MODELS = new Set<string>([
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.2-11b-vision-preview',
  'llama-3.2-90b-vision-preview',
  'gemma2-9b-it',
  'mixtral-8x7b-32768',
]);

export function isDeprecatedGroqModel(modelId?: string | null): boolean {
  if (!modelId) return false;
  return DEPRECATED_GROQ_MODELS.has(modelId.trim());
}

export const SUPPORTED_GROQ_MODELS = [
  {
    id: 'openai/gpt-oss-20b',
    label: 'GPT OSS 20B (Recommended JARVIS Brain · Fast Structured Tool Reasoning)',
    vision: false,
  },
  {
    id: 'llama-3.3-70b-versatile',
    label: 'Llama 3.3 70B Versatile (Free Tier · Recommended Hindi & English)',
    vision: false,
  },
  {
    id: 'llama-3.1-8b-instant',
    label: 'Llama 3.1 8B Instant (Free Tier · High Quota Fast Fallback)',
    vision: false,
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'GPT OSS 120B (Free Tier · Heavy Reasoning)',
    vision: false,
  },
  {
    id: 'qwen/qwen3-32b',
    label: 'Qwen 3 32B (Free Tier · Multilingual)',
    vision: false,
  },
  {
    id: 'qwen/qwen3.8-27b',
    label: 'Qwen 3.8 27B Vision (Free Tier · Multimodal Text + OCR & Image Doubts)',
    vision: true,
  },
] as const;

export const SUPPORTED_GROQ_WHISPER_MODELS = [
  { id: 'whisper-large-v3-turbo', label: 'Whisper Large v3 Turbo (Fast Hindi/English/Hinglish STT)' },
  { id: 'whisper-large-v3', label: 'Whisper Large v3 (High-Accuracy Multilingual STT)' },
] as const;

const FREE_TEXT_MODEL_PRIORITY = [
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'qwen/qwen3.8-27b',
];

const FREE_VISION_MODEL_PRIORITY = [
  'qwen/qwen3.8-27b',
  'meta-models/muse-spark-open',
];

const cachedModelsByKeyHash = new Map<string, { fetchedAt: number; models: string[] }>();

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const GROQ_AUDIO_TRANSCRIPTIONS_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_AUDIO_SPEECH_URL = 'https://api.groq.com/openai/v1/audio/speech';
const REQUEST_TIMEOUT_MS = 35_000;

interface RuntimeTelemetryState {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitCount: number;
  totalLatencyMs: number;
  lastLatencyMs: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  voiceTranscriptionsCount: number;
  ttsSynthesesCount: number;
  ttsFallbackCount: number;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastErrorMessage?: string;
  lastCheckedAt?: string;
  lastKnownAvailableModels: string[];
  recentErrors: AiErrorLogEntry[];
}

const telemetryState: RuntimeTelemetryState = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  rateLimitCount: 0,
  totalLatencyMs: 0,
  lastLatencyMs: 0,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalTokens: 0,
  voiceTranscriptionsCount: 0,
  ttsSynthesesCount: 0,
  ttsFallbackCount: 0,
  lastKnownAvailableModels: [],
  recentErrors: [],
};

function formatNowIstForError(): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
    return `${formatted} IST`;
  } catch {
    return new Date().toISOString();
  }
}

export function recordAiErrorTelemetry(params: {
  source: AiErrorLogEntry['source'];
  code: string;
  message: string;
  model?: string;
}): void {
  const now = new Date().toISOString();
  telemetryState.lastErrorAt = now;
  telemetryState.lastErrorMessage = params.message;
  telemetryState.recentErrors.unshift({
    id: `aierr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    istTimestamp: formatNowIstForError(),
    source: params.source,
    code: params.code,
    message: params.message.slice(0, 400),
    model: params.model,
  });
  if (telemetryState.recentErrors.length > 50) {
    telemetryState.recentErrors.length = 50;
  }
}

export function __resetGroqTelemetryForTests(): void {
  telemetryState.totalRequests = 0;
  telemetryState.successfulRequests = 0;
  telemetryState.failedRequests = 0;
  telemetryState.rateLimitCount = 0;
  telemetryState.totalLatencyMs = 0;
  telemetryState.lastLatencyMs = 0;
  telemetryState.totalPromptTokens = 0;
  telemetryState.totalCompletionTokens = 0;
  telemetryState.totalTokens = 0;
  telemetryState.voiceTranscriptionsCount = 0;
  telemetryState.ttsSynthesesCount = 0;
  telemetryState.ttsFallbackCount = 0;
  telemetryState.lastSuccessAt = undefined;
  telemetryState.lastErrorAt = undefined;
  telemetryState.lastErrorMessage = undefined;
  telemetryState.lastCheckedAt = undefined;
  telemetryState.lastKnownAvailableModels = [];
  telemetryState.recentErrors = [];
  cachedModelsByKeyHash.clear();
}

export class AiConfigurationMissingError extends Error {
  readonly code = 'AI_CONFIG_MISSING';
  readonly statusCode = 503;
  constructor(
    message = 'Groq AI service is not configured on the server. Add GROQ_API_KEY in environment variables to enable AI features.'
  ) {
    super(message);
    this.name = 'AiConfigurationMissingError';
  }
}

export class AiProviderRequestError extends Error {
  readonly statusCode: number;
  readonly code: string;
  constructor(message: string, statusCode = 502, code = 'AI_PROVIDER_ERROR') {
    super(message);
    this.name = 'AiProviderRequestError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface GroqTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GroqCompletionResult {
  rawText: string;
  model: string;
  latencyMs?: number;
  tokenUsage: GroqTokenUsage;
}

export type GroqMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | GroqMessageContentPart[];
}

const inFlightDedupMap = new Map<string, Promise<GroqCompletionResult>>();

export function getGroqApiKey(): string {
  return process.env.GROQ_API_KEY?.trim() || '';
}

export function isGroqConfigured(): boolean {
  return getGroqApiKey().length > 0;
}

export function isVisionCapableGroqModelId(modelId: string): boolean {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized || isDeprecatedGroqModel(normalized)) return false;
  if (SUPPORTED_GROQ_MODELS.some((m) => m.id === normalized && m.vision)) return true;
  if (FREE_VISION_MODEL_PRIORITY.includes(normalized)) return true;
  return (
    normalized.includes('qwen3.8') ||
    normalized.includes('muse-spark') ||
    normalized.includes('vision') ||
    normalized.includes('-vl') ||
    normalized.includes('omni')
  );
}

export function getActiveGroqModel(preferredModel?: string, hasVisionAttachment = false): string {
  const cleanPreferred =
    preferredModel && !isDeprecatedGroqModel(preferredModel) ? preferredModel.trim() : '';
  if (hasVisionAttachment) {
    const envVision = process.env.GROQ_VISION_MODEL?.trim() || '';
    if (envVision && !isDeprecatedGroqModel(envVision)) {
      return envVision;
    }
    if (cleanPreferred && isVisionCapableGroqModelId(cleanPreferred)) {
      return cleanPreferred;
    }
    return DEFAULT_GROQ_VISION_MODEL;
  }
  const rawEnvModel = process.env.GROQ_MODEL?.trim() || '';
  const envModel = rawEnvModel && !isDeprecatedGroqModel(rawEnvModel) ? rawEnvModel : '';
  if (cleanPreferred && SUPPORTED_GROQ_MODELS.some((m) => m.id === cleanPreferred)) {
    return cleanPreferred;
  }
  return envModel || cleanPreferred || DEFAULT_GROQ_TEXT_MODEL;
}

export function getActiveAdminJarvisModel(preferredModel?: string): string {
  const cleanPreferred =
    preferredModel && !isDeprecatedGroqModel(preferredModel) ? preferredModel.trim() : '';
  if (cleanPreferred) return cleanPreferred;
  const rawEnv = process.env.GROQ_JARVIS_MODEL?.trim() || process.env.GROQ_MODEL?.trim() || '';
  if (rawEnv && !isDeprecatedGroqModel(rawEnv)) return rawEnv;
  return DEFAULT_ADMIN_JARVIS_MODEL;
}

export function getGroqStatus(preferredModel?: string) {
  const configured = isGroqConfigured();
  const activeModel = getActiveGroqModel(preferredModel, false);
  const visionModel = getActiveGroqModel(preferredModel, true);
  return {
    configured,
    provider: 'groq' as const,
    activeModel,
    visionModel,
    supportedModels: SUPPORTED_GROQ_MODELS,
  };
}

export function getGroqTelemetrySnapshot(
  preferredModel?: string,
  fallbackModel?: string
): AiProviderTelemetrySnapshot {
  const completedCount = telemetryState.successfulRequests + telemetryState.failedRequests;
  return {
    configured: isGroqConfigured(),
    activeModel: getActiveAdminJarvisModel(preferredModel),
    fallbackModel:
      fallbackModel && !isDeprecatedGroqModel(fallbackModel)
        ? fallbackModel
        : FREE_FALLBACK_TEXT_MODEL,
    lastCheckedAt: telemetryState.lastCheckedAt,
    lastKnownAvailableModels: [...telemetryState.lastKnownAvailableModels],
    totalRequests: telemetryState.totalRequests,
    successfulRequests: telemetryState.successfulRequests,
    failedRequests: telemetryState.failedRequests,
    rateLimitCount: telemetryState.rateLimitCount,
    avgLatencyMs:
      completedCount > 0 ? Math.round(telemetryState.totalLatencyMs / completedCount) : 0,
    lastLatencyMs: telemetryState.lastLatencyMs,
    totalPromptTokens: telemetryState.totalPromptTokens,
    totalCompletionTokens: telemetryState.totalCompletionTokens,
    totalTokens: telemetryState.totalTokens,
    voiceTranscriptionsCount: telemetryState.voiceTranscriptionsCount,
    ttsSynthesesCount: telemetryState.ttsSynthesesCount,
    ttsFallbackCount: telemetryState.ttsFallbackCount,
    lastSuccessAt: telemetryState.lastSuccessAt,
    lastErrorAt: telemetryState.lastErrorAt,
    lastErrorMessage: telemetryState.lastErrorMessage,
    recentErrors: [...telemetryState.recentErrors],
  };
}

export function extractJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const direct = JSON.parse(trimmed);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Try fenced code block or first balanced JSON object
  }

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    try {
      const inner = JSON.parse(fencedMatch[1].trim());
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        return inner as Record<string, unknown>;
      }
    } catch {
      // Fall through
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const sliced = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }

  return null;
}

function mapGroqHttpError(status: number, body: Record<string, unknown>, model: string): AiProviderRequestError {
  const errObj = (body.error && typeof body.error === 'object' ? body.error : {}) as Record<string, unknown>;
  const errMsg = typeof errObj.message === 'string' ? errObj.message : '';
  const errCode = typeof errObj.code === 'string' ? errObj.code : '';
  const lower = `${errMsg} ${errCode}`.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('invalid_api_key') || lower.includes('invalid api key')) {
    return new AiProviderRequestError(
      'Groq API key is invalid or unauthorized. Please verify GROQ_API_KEY in server environment settings.',
      401,
      'AI_KEY_INVALID'
    );
  }

  if (
    status === 429 ||
    lower.includes('rate_limit') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('tokens per minute') ||
    lower.includes('requests per day')
  ) {
    return new AiProviderRequestError(
      'Groq free-tier rate limit or daily token quota reached. Please wait a few seconds and try again.',
      429,
      'AI_RATE_LIMIT'
    );
  }

  if (
    status === 404 ||
    lower.includes('model_not_found') ||
    lower.includes('decommissioned') ||
    lower.includes('does not exist')
  ) {
    return new AiProviderRequestError(
      errMsg
        ? `Selected Groq model "${model}" is currently unavailable (${errMsg}). Please choose another supported free model in Admin AI Settings.`
        : `Selected Groq model "${model}" is currently unavailable. Please choose another supported free model in Admin AI Settings.`,
      400,
      'AI_MODEL_UNAVAILABLE'
    );
  }

  if (status === 400) {
    return new AiProviderRequestError(
      errMsg || 'Groq rejected the request payload. Please simplify your prompt or image size.',
      400,
      'AI_BAD_REQUEST'
    );
  }

  return new AiProviderRequestError(
    errMsg || `Groq AI service returned HTTP ${status}. Please retry shortly.`,
    502,
    'AI_UPSTREAM_ERROR'
  );
}

function isSupportedChatModelId(id: string): boolean {
  const lower = id.toLowerCase();
  if (isDeprecatedGroqModel(lower)) return false;
  return (
    !lower.includes('whisper') &&
    !lower.includes('tts') &&
    !lower.includes('orpheus') &&
    !lower.includes('guard') &&
    !lower.includes('safeguard')
  );
}

async function fetchAvailableGroqChatModels(
  apiKey: string,
  fetchFn: typeof fetch,
  useCache: boolean
): Promise<string[]> {
  const keyHash = crypto.createHash('sha1').update(apiKey).digest('hex').slice(0, 12);
  if (useCache) {
    const cached = cachedModelsByKeyHash.get(keyHash);
    if (cached && Date.now() - cached.fetchedAt < 5 * 60_000) {
      return cached.models;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(GROQ_MODELS_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const body = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };
    const rawIds = Array.isArray(body.data)
      ? body.data
          .filter((m) => m.active !== false)
          .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
          .filter((id) => id.length > 0 && isSupportedChatModelId(id))
      : [];

    const ranked = [
      ...FREE_TEXT_MODEL_PRIORITY.filter((id) => rawIds.includes(id)),
      ...rawIds.filter((id) => !FREE_TEXT_MODEL_PRIORITY.includes(id)),
    ];

    if (useCache && ranked.length > 0) {
      cachedModelsByKeyHash.set(keyHash, { fetchedAt: Date.now(), models: ranked });
    }
    return ranked;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function callGroqChatCompletion(params: {
  messages: GroqChatMessage[];
  model?: string;
  fallbackModel?: string;
  hasVisionAttachment?: boolean;
  expectJsonObject?: boolean;
  temperature?: number;
  maxTokens?: number;
  dedupKeySeed?: string;
  fetchImpl?: typeof fetch;
}): Promise<GroqCompletionResult> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    recordAiErrorTelemetry({
      source: 'groq',
      code: 'AI_CONFIG_MISSING',
      message: 'GROQ_API_KEY missing in server environment.',
      model: params.model,
    });
    throw new AiConfigurationMissingError();
  }

  const primaryModel = getActiveGroqModel(params.model, Boolean(params.hasVisionAttachment));
  const configuredFallback =
    params.fallbackModel && !isDeprecatedGroqModel(params.fallbackModel)
      ? params.fallbackModel.trim()
      : '';
  const fetchFn = params.fetchImpl ?? fetch;

  const dedupKey = params.dedupKeySeed
    ? crypto
        .createHash('sha1')
        .update(`${primaryModel}:${params.dedupKeySeed}`)
        .digest('hex')
    : null;

  if (dedupKey && inFlightDedupMap.has(dedupKey)) {
    return inFlightDedupMap.get(dedupKey)!;
  }

  const prepareMessagesForModel = (targetModel: string): GroqChatMessage[] => {
    // Groq Qwen multimodal models cap requests at 3 images per chat completion call
    if (!params.hasVisionAttachment || !targetModel.toLowerCase().startsWith('qwen/')) {
      return params.messages;
    }
    return params.messages.map((msg) => {
      if (!Array.isArray(msg.content)) return msg;
      let imageSeen = 0;
      const cappedParts = msg.content.filter((part) => {
        if (part.type !== 'image_url') return true;
        imageSeen += 1;
        return imageSeen <= 3;
      });
      return { ...msg, content: cappedParts };
    });
  };

  const isGptOssReasoningModel = (modelId: string) =>
    modelId.trim().toLowerCase().startsWith('openai/gpt-oss');

  const isReasoningModel = (modelId: string) => {
    const lower = modelId.trim().toLowerCase();
    return (
      lower.startsWith('openai/gpt-oss') ||
      lower.includes('qwen3') ||
      lower.includes('deepseek-r1')
    );
  };

  const stripThinkBlocks = (text: string): string =>
    text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const runForModel = async (
    targetModel: string,
    allowJsonResponseFormat = Boolean(params.expectJsonObject && !params.hasVisionAttachment),
    allowReasoningEffort = isGptOssReasoningModel(targetModel),
    minTokensOverride?: number,
    allowEmptyRetry = true
  ): Promise<GroqCompletionResult> => {
    const baseMaxTokens = params.maxTokens ?? 2048;
    const effectiveMaxTokens = minTokensOverride
      ? Math.max(baseMaxTokens, minTokensOverride)
      : isReasoningModel(targetModel)
      ? Math.max(baseMaxTokens, 2048)
      : baseMaxTokens;

    const requestPayload: Record<string, unknown> = {
      model: targetModel,
      messages: prepareMessagesForModel(targetModel),
      temperature: params.temperature ?? 0.35,
      max_tokens: effectiveMaxTokens,
    };

    if (allowReasoningEffort) {
      requestPayload.reasoning_effort = 'low';
    }

    if (allowJsonResponseFormat) {
      requestPayload.response_format = { type: 'json_object' };
    }

    let lastErr: AiProviderRequestError | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetchFn(GROQ_CHAT_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        });

        const parsedBody = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok) {
          const mapped = mapGroqHttpError(response.status, parsedBody, targetModel);
          const lowerMsg = mapped.message.toLowerCase();
          if (mapped.code === 'AI_RATE_LIMIT') {
            telemetryState.rateLimitCount += 1;
          }
          if (
            allowReasoningEffort &&
            mapped.code === 'AI_BAD_REQUEST' &&
            (lowerMsg.includes('reasoning') || lowerMsg.includes('unsupported parameter'))
          ) {
            return runForModel(targetModel, allowJsonResponseFormat, false, minTokensOverride, allowEmptyRetry);
          }
          if (
            allowJsonResponseFormat &&
            mapped.code === 'AI_BAD_REQUEST' &&
            (lowerMsg.includes('json') ||
              lowerMsg.includes('response_format') ||
              lowerMsg.includes('failed_generation') ||
              lowerMsg.includes('schema'))
          ) {
            return runForModel(targetModel, false, allowReasoningEffort, minTokensOverride, allowEmptyRetry);
          }
          if (mapped.statusCode === 401 || mapped.statusCode === 429 || mapped.statusCode === 400) {
            throw mapped;
          }
          lastErr = mapped;
          if (attempt === 0) continue;
          throw mapped;
        }

        const choices = Array.isArray(parsedBody.choices) ? parsedBody.choices : [];
        const firstChoice = (choices[0] ?? {}) as Record<string, unknown>;
        const messageObj = (firstChoice.message ?? {}) as Record<string, unknown>;
        const rawContent = typeof messageObj.content === 'string' ? messageObj.content : '';
        const rawText = stripThinkBlocks(rawContent);
        if (!rawText) {
          const hasReasoning =
            typeof messageObj.reasoning === 'string' && messageObj.reasoning.trim().length > 0;
          if (allowEmptyRetry && (hasReasoning || isReasoningModel(targetModel) || allowJsonResponseFormat)) {
            return runForModel(targetModel, false, allowReasoningEffort, 3072, false);
          }
          throw new AiProviderRequestError(
            hasReasoning
              ? 'Groq reasoning model used its token limit before replying.'
              : 'Groq returned an empty response. Please retry.',
            502,
            'AI_EMPTY_RESPONSE'
          );
        }

        const usageRaw = (parsedBody.usage ?? {}) as Record<string, unknown>;
        const promptTokens = Number(usageRaw.prompt_tokens ?? 0) || 0;
        const completionTokens = Number(usageRaw.completion_tokens ?? 0) || 0;
        const totalTokens = Number(usageRaw.total_tokens ?? promptTokens + completionTokens) || 0;
        const latencyMs = Math.max(1, Date.now() - startedAt);

        return {
          rawText,
          model: typeof parsedBody.model === 'string' ? parsedBody.model : targetModel,
          latencyMs,
          tokenUsage: {
            promptTokens,
            completionTokens,
            totalTokens,
          },
        };
      } catch (err: unknown) {
        if (err instanceof AiProviderRequestError || err instanceof AiConfigurationMissingError) {
          throw err;
        }
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        const mapped = isTimeout
          ? new AiProviderRequestError(
              'Groq AI request timed out after 35 seconds. Please retry with a shorter question.',
              504,
              'AI_TIMEOUT'
            )
          : new AiProviderRequestError(
              `Network failure communicating with Groq AI: ${err instanceof Error ? err.message : 'Unknown error'}`,
              502,
              'AI_NETWORK_ERROR'
            );
        lastErr = mapped;
        if (attempt === 0 && !isTimeout) continue;
        throw mapped;
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastErr ?? new AiProviderRequestError('Groq AI request failed.', 502);
  };

  const isFallbackableGroqError = (err: unknown): boolean =>
    err instanceof AiProviderRequestError &&
    err.code !== 'AI_KEY_INVALID' &&
    err.statusCode !== 401 &&
    err.statusCode !== 403 &&
    (err.code === 'AI_RATE_LIMIT' ||
      err.code === 'AI_MODEL_UNAVAILABLE' ||
      err.code === 'AI_EMPTY_RESPONSE' ||
      err.code === 'AI_BAD_REQUEST' ||
      err.code === 'AI_UPSTREAM_ERROR' ||
      err.code === 'AI_TIMEOUT');

  const execute = async (): Promise<GroqCompletionResult> => {
    const overallStart = Date.now();
    telemetryState.totalRequests += 1;
    const triedModels = new Set<string>([primaryModel]);

    const finalizeSuccess = (res: GroqCompletionResult): GroqCompletionResult => {
      const elapsed = res.latencyMs ?? Math.max(1, Date.now() - overallStart);
      telemetryState.successfulRequests += 1;
      telemetryState.totalLatencyMs += elapsed;
      telemetryState.lastLatencyMs = elapsed;
      telemetryState.totalPromptTokens += res.tokenUsage.promptTokens;
      telemetryState.totalCompletionTokens += res.tokenUsage.completionTokens;
      telemetryState.totalTokens += res.tokenUsage.totalTokens;
      telemetryState.lastSuccessAt = new Date().toISOString();
      return { ...res, latencyMs: elapsed };
    };

    const finalizeError = (err: unknown): never => {
      const elapsed = Math.max(1, Date.now() - overallStart);
      telemetryState.failedRequests += 1;
      telemetryState.totalLatencyMs += elapsed;
      telemetryState.lastLatencyMs = elapsed;
      const code = err instanceof AiProviderRequestError ? err.code : 'AI_PROVIDER_ERROR';
      const msg = err instanceof Error ? err.message : 'Groq AI request failed.';
      recordAiErrorTelemetry({
        source: 'groq',
        code,
        message: msg,
        model: primaryModel,
      });
      throw err;
    };

    try {
      return finalizeSuccess(await runForModel(primaryModel));
    } catch (primaryErr: unknown) {
      if (!isFallbackableGroqError(primaryErr)) {
        return finalizeError(primaryErr);
      }

      let lastErr: unknown = primaryErr;

      if (params.hasVisionAttachment) {
        const liveModels = await fetchAvailableGroqChatModels(apiKey, fetchFn, !params.fetchImpl);
        const discoveredVision = liveModels.filter((m) => isVisionCapableGroqModelId(m));
        const visionCandidates = [
          ...discoveredVision,
          ...FREE_VISION_MODEL_PRIORITY,
        ].filter((m, idx, arr) => !triedModels.has(m) && arr.indexOf(m) === idx).slice(0, 3);

        for (const candidate of visionCandidates) {
          triedModels.add(candidate);
          try {
            return finalizeSuccess(await runForModel(candidate));
          } catch (candidateErr: unknown) {
            lastErr = candidateErr;
            if (!isFallbackableGroqError(candidateErr)) {
              return finalizeError(candidateErr);
            }
          }
        }
        return finalizeError(lastErr);
      }

      const staticTextFallbacks = [
        configuredFallback,
        DEFAULT_GROQ_TEXT_MODEL,
        FREE_FALLBACK_TEXT_MODEL,
      ].filter((m, idx, arr) => Boolean(m) && !triedModels.has(m) && arr.indexOf(m) === idx);

      for (const fallbackCandidate of staticTextFallbacks) {
        triedModels.add(fallbackCandidate);
        try {
          return finalizeSuccess(await runForModel(fallbackCandidate));
        } catch (fallbackErr: unknown) {
          lastErr = fallbackErr;
          if (!isFallbackableGroqError(fallbackErr)) {
            return finalizeError(fallbackErr);
          }
        }
      }

      const liveModels = await fetchAvailableGroqChatModels(apiKey, fetchFn, !params.fetchImpl);
      const candidates = liveModels.filter((m) => !triedModels.has(m)).slice(0, 3);
      for (const candidate of candidates) {
        triedModels.add(candidate);
        try {
          return finalizeSuccess(await runForModel(candidate));
        } catch (candidateErr: unknown) {
          lastErr = candidateErr;
          if (!isFallbackableGroqError(candidateErr)) {
            return finalizeError(candidateErr);
          }
        }
      }

      return finalizeError(lastErr);
    }
  };

  const promise = execute();
  if (dedupKey) {
    inFlightDedupMap.set(dedupKey, promise);
    promise.finally(() => {
      inFlightDedupMap.delete(dedupKey);
    }).catch(() => {});
  }
  return promise;
}

export async function transcribeAudioWithGroqWhisper(params: {
  audioBuffer: Buffer;
  mimeType: string;
  fileName?: string;
  languageHint?: 'hi' | 'en' | 'hinglish';
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ text: string; model: string; latencyMs: number }> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    recordAiErrorTelemetry({
      source: 'whisper',
      code: 'AI_CONFIG_MISSING',
      message: 'GROQ_API_KEY missing for Whisper voice transcription.',
    });
    throw new AiConfigurationMissingError();
  }

  if (!params.audioBuffer || params.audioBuffer.byteLength < 64) {
    throw new AiProviderRequestError('Audio sample is empty or too short.', 400, 'AI_AUDIO_EMPTY');
  }
  if (params.audioBuffer.byteLength > 8 * 1024 * 1024) {
    throw new AiProviderRequestError('Audio recording exceeds 8 MB limit.', 400, 'AI_AUDIO_TOO_LARGE');
  }

  const targetModel =
    params.model && SUPPORTED_GROQ_WHISPER_MODELS.some((m) => m.id === params.model)
      ? params.model
      : DEFAULT_GROQ_WHISPER_MODEL;
  const fetchFn = params.fetchImpl ?? fetch;
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const ext = cleanMime.includes('wav')
    ? 'wav'
    : cleanMime.includes('mp4') || cleanMime.includes('m4a')
    ? 'm4a'
    : cleanMime.includes('ogg')
    ? 'ogg'
    : cleanMime.includes('mpeg') || cleanMime.includes('mp3')
    ? 'mp3'
    : 'webm';
  const fileName = params.fileName || `vidya-voice-command.${ext}`;

  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.audioBuffer)], { type: cleanMime });
  form.append('file', blob, fileName);
  form.append('model', targetModel);
  form.append('response_format', 'json');
  if (params.languageHint === 'hi') {
    form.append('language', 'hi');
  } else if (params.languageHint === 'en') {
    form.append('language', 'en');
  }
  form.append(
    'prompt',
    'VidyaSetu educational platform voice command in Hindi, English, or Hinglish: notes, PDF, PYQ, physics, chemistry, maths, tests, notification, dashboard, integrations.'
  );

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetchFn(GROQ_AUDIO_TRANSCRIPTIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const mapped = mapGroqHttpError(res.status, body, targetModel);
      recordAiErrorTelemetry({
        source: 'whisper',
        code: mapped.code,
        message: mapped.message,
        model: targetModel,
      });
      throw mapped;
    }

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    telemetryState.voiceTranscriptionsCount += 1;
    telemetryState.lastSuccessAt = new Date().toISOString();
    return { text, model: targetModel, latencyMs };
  } catch (err: unknown) {
    if (err instanceof AiProviderRequestError || err instanceof AiConfigurationMissingError) {
      throw err;
    }
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const mapped = new AiProviderRequestError(
      isTimeout
        ? 'Groq Whisper voice transcription timed out.'
        : `Voice transcription error: ${err instanceof Error ? err.message : 'Unknown error'}`,
      isTimeout ? 504 : 502,
      isTimeout ? 'AI_TIMEOUT' : 'AI_WHISPER_ERROR'
    );
    recordAiErrorTelemetry({
      source: 'whisper',
      code: mapped.code,
      message: mapped.message,
      model: targetModel,
    });
    throw mapped;
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeSpeechWithGroqOrpheus(params: {
  text: string;
  voice?: string;
  direction?: 'calm' | 'cheerful' | 'excited' | 'professional';
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; audioBuffer: Buffer; mimeType: string; model: string; voice: string; latencyMs: number }
  | { ok: false; fallback: 'browser'; reason: string; code: string }
> {
  const cleanText = params.text
    .replace(/\[Provider Notice:[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 650);

  if (!cleanText) {
    telemetryState.ttsFallbackCount += 1;
    return { ok: false, fallback: 'browser', reason: 'Empty speech text.', code: 'TTS_EMPTY' };
  }

  // Groq Orpheus English natively voices English / Romanized Hinglish; gracefully fall back for Devanagari script
  if (containsDevanagariScript(cleanText)) {
    telemetryState.ttsFallbackCount += 1;
    return {
      ok: false,
      fallback: 'browser',
      reason: 'Devanagari Hindi script routed to Indian browser voice for clear pronunciation.',
      code: 'TTS_DEVANAGARI_FALLBACK',
    };
  }

  const apiKey = getGroqApiKey();
  if (!apiKey) {
    telemetryState.ttsFallbackCount += 1;
    return {
      ok: false,
      fallback: 'browser',
      reason: 'GROQ_API_KEY not configured on server; using browser voice fallback.',
      code: 'AI_CONFIG_MISSING',
    };
  }

  const safeVoice = resolveJarvisVoiceProfile(params.voice || DEFAULT_GROQ_TTS_VOICE).groqVoice;
  const targetModel =
    params.model && params.model.includes('orpheus') ? params.model.trim() : DEFAULT_GROQ_TTS_MODEL;

  const directionTag =
    params.direction === 'cheerful'
      ? '[cheerful] '
      : params.direction === 'excited'
      ? '[excited] '
      : '';
  const directedInput = `${directionTag}${cleanText}`.slice(0, 700);
  const fetchFn = params.fetchImpl ?? fetch;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16_000);
  try {
    const res = await fetchFn(GROQ_AUDIO_SPEECH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: targetModel,
        voice: safeVoice,
        input: directedInput,
        response_format: 'wav',
      }),
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const mapped = mapGroqHttpError(res.status, errBody, targetModel);
      if (mapped.code === 'AI_RATE_LIMIT') {
        telemetryState.rateLimitCount += 1;
      }
      telemetryState.ttsFallbackCount += 1;
      recordAiErrorTelemetry({
        source: 'groq',
        code: `TTS_${mapped.code}`,
        message: mapped.message,
        model: targetModel,
      });
      return {
        ok: false,
        fallback: 'browser',
        reason: mapped.message,
        code: mapped.code,
      };
    }

    const arrayBuf = await res.arrayBuffer();
    if (!arrayBuf || arrayBuf.byteLength < 128) {
      telemetryState.ttsFallbackCount += 1;
      return {
        ok: false,
        fallback: 'browser',
        reason: 'Groq TTS returned an empty audio stream.',
        code: 'TTS_EMPTY_AUDIO',
      };
    }

    telemetryState.ttsSynthesesCount += 1;
    telemetryState.lastSuccessAt = new Date().toISOString();
    return {
      ok: true,
      audioBuffer: Buffer.from(arrayBuf),
      mimeType: res.headers.get('content-type') || 'audio/wav',
      model: targetModel,
      voice: safeVoice,
      latencyMs,
    };
  } catch (err: unknown) {
    telemetryState.ttsFallbackCount += 1;
    const msg = err instanceof Error ? err.message : 'Groq TTS network failure.';
    return {
      ok: false,
      fallback: 'browser',
      reason: msg,
      code: 'TTS_NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testGroqConnection(
  preferredModel?: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  latencyMs: number;
  activeModel: string;
  availableModelsCount: number;
  availableModels: string[];
  message: string;
}> {
  const apiKey = getGroqApiKey();
  const activeModel = getActiveGroqModel(preferredModel, false);
  telemetryState.lastCheckedAt = new Date().toISOString();
  if (!apiKey) {
    return {
      ok: false,
      latencyMs: 0,
      activeModel,
      availableModelsCount: 0,
      availableModels: [],
      message: 'GROQ_API_KEY is missing in the server environment. Add it in Vercel/server settings.',
    };
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchImpl(GROQ_MODELS_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const mapped = mapGroqHttpError(res.status, body, activeModel);
      recordAiErrorTelemetry({
        source: 'groq',
        code: mapped.code,
        message: mapped.message,
        model: activeModel,
      });
      return {
        ok: false,
        latencyMs,
        activeModel,
        availableModelsCount: 0,
        availableModels: [],
        message: mapped.message,
      };
    }

    const models = Array.isArray(body.data) ? (body.data as Array<{ id?: string }>) : [];
    const modelIds = models
      .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
      .filter(Boolean);
    telemetryState.lastKnownAvailableModels = modelIds;
    const visionModel = getActiveGroqModel(preferredModel, true);
    const modelAvailable = modelIds.includes(activeModel);
    const visionAvailable = modelIds.includes(visionModel);
    return {
      ok: true,
      latencyMs,
      activeModel,
      availableModelsCount: modelIds.length,
      availableModels: modelIds,
      message: modelAvailable
        ? `Connected to Groq (${modelIds.length} models ready, active text: ${activeModel}, vision: ${visionModel}${visionAvailable ? '' : ' [not listed in account]'}, ${latencyMs} ms).`
        : `Connected to Groq (${modelIds.length} models), note: configured model "${activeModel}" was not listed in account models.`,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Unable to reach Groq API.';
    recordAiErrorTelemetry({
      source: 'groq',
      code: 'AI_NETWORK_ERROR',
      message: msg,
      model: activeModel,
    });
    return {
      ok: false,
      latencyMs,
      activeModel,
      availableModelsCount: 0,
      availableModels: [],
      message: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
