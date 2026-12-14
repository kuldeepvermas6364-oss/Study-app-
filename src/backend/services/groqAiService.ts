/**
 * Central Server-Side Groq Free AI Service (Primary AI Provider)
 *
 * Uses Groq OpenAI-compatible Chat Completions & Models REST APIs via native `fetch`.
 * Keeps `GROQ_API_KEY` strictly on the server (never logged or returned to clients).
 */

import crypto from 'node:crypto';

export const DEFAULT_GROQ_TEXT_MODEL = 'llama-3.3-70b-versatile';
export const FREE_FALLBACK_TEXT_MODEL = 'llama-3.1-8b-instant';
export const DEFAULT_GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';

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
    id: 'llama-3.3-70b-versatile',
    label: 'Llama 3.3 70B Versatile (Free Tier · Recommended Hindi & English)',
    vision: false,
  },
  {
    id: 'llama-3.1-8b-instant',
    label: 'Llama 3.1 8B Instant (Free Tier · High Quota Fast)',
    vision: false,
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'GPT OSS 120B (Free Tier · Heavy Reasoning)',
    vision: false,
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'GPT OSS 20B (Free Tier · Fast Reasoning)',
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

const FREE_TEXT_MODEL_PRIORITY = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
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
const REQUEST_TIMEOUT_MS = 35_000;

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
  hasVisionAttachment?: boolean;
  expectJsonObject?: boolean;
  temperature?: number;
  maxTokens?: number;
  dedupKeySeed?: string;
  fetchImpl?: typeof fetch;
}): Promise<GroqCompletionResult> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new AiConfigurationMissingError();
  }

  const primaryModel = getActiveGroqModel(params.model, Boolean(params.hasVisionAttachment));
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

  const runForModel = async (
    targetModel: string,
    allowJsonResponseFormat = Boolean(params.expectJsonObject && !params.hasVisionAttachment)
  ): Promise<GroqCompletionResult> => {
    const requestPayload: Record<string, unknown> = {
      model: targetModel,
      messages: prepareMessagesForModel(targetModel),
      temperature: params.temperature ?? 0.25,
      max_tokens: params.maxTokens ?? 2048,
    };

    if (allowJsonResponseFormat) {
      requestPayload.response_format = { type: 'json_object' };
    }

    let lastErr: AiProviderRequestError | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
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
          if (
            allowJsonResponseFormat &&
            mapped.code === 'AI_BAD_REQUEST' &&
            (mapped.message.toLowerCase().includes('json') ||
              mapped.message.toLowerCase().includes('response_format'))
          ) {
            return runForModel(targetModel, false);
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
        const rawText = typeof messageObj.content === 'string' ? messageObj.content.trim() : '';
        if (!rawText) {
          throw new AiProviderRequestError('Groq returned an empty response. Please retry.', 502, 'AI_EMPTY_RESPONSE');
        }

        const usageRaw = (parsedBody.usage ?? {}) as Record<string, unknown>;
        const promptTokens = Number(usageRaw.prompt_tokens ?? 0) || 0;
        const completionTokens = Number(usageRaw.completion_tokens ?? 0) || 0;
        const totalTokens = Number(usageRaw.total_tokens ?? promptTokens + completionTokens) || 0;

        return {
          rawText,
          model: typeof parsedBody.model === 'string' ? parsedBody.model : targetModel,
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

  const execute = async (): Promise<GroqCompletionResult> => {
    const triedModels = new Set<string>([primaryModel]);
    try {
      return await runForModel(primaryModel);
    } catch (primaryErr: unknown) {
      const canFallback =
        primaryErr instanceof AiProviderRequestError &&
        (primaryErr.code === 'AI_RATE_LIMIT' || primaryErr.code === 'AI_MODEL_UNAVAILABLE');
      if (!canFallback) {
        throw primaryErr;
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
            return await runForModel(candidate);
          } catch (candidateErr: unknown) {
            lastErr = candidateErr;
            if (
              candidateErr instanceof AiProviderRequestError &&
              candidateErr.code !== 'AI_RATE_LIMIT' &&
              candidateErr.code !== 'AI_MODEL_UNAVAILABLE'
            ) {
              throw candidateErr;
            }
          }
        }
        throw lastErr;
      }

      if (!triedModels.has(FREE_FALLBACK_TEXT_MODEL)) {
        triedModels.add(FREE_FALLBACK_TEXT_MODEL);
        try {
          return await runForModel(FREE_FALLBACK_TEXT_MODEL);
        } catch (fallbackErr: unknown) {
          lastErr = fallbackErr;
          if (
            !(fallbackErr instanceof AiProviderRequestError) ||
            (fallbackErr.code !== 'AI_RATE_LIMIT' && fallbackErr.code !== 'AI_MODEL_UNAVAILABLE')
          ) {
            throw fallbackErr;
          }
        }
      }

      const liveModels = await fetchAvailableGroqChatModels(apiKey, fetchFn, !params.fetchImpl);
      const candidates = liveModels.filter((m) => !triedModels.has(m)).slice(0, 3);
      for (const candidate of candidates) {
        triedModels.add(candidate);
        try {
          return await runForModel(candidate);
        } catch (candidateErr: unknown) {
          lastErr = candidateErr;
          if (
            candidateErr instanceof AiProviderRequestError &&
            candidateErr.code !== 'AI_RATE_LIMIT' &&
            candidateErr.code !== 'AI_MODEL_UNAVAILABLE'
          ) {
            throw candidateErr;
          }
        }
      }

      throw lastErr;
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

export async function testGroqConnection(
  preferredModel?: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  latencyMs: number;
  activeModel: string;
  availableModelsCount: number;
  message: string;
}> {
  const apiKey = getGroqApiKey();
  const activeModel = getActiveGroqModel(preferredModel, false);
  if (!apiKey) {
    return {
      ok: false,
      latencyMs: 0,
      activeModel,
      availableModelsCount: 0,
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
      return {
        ok: false,
        latencyMs,
        activeModel,
        availableModelsCount: 0,
        message: mapped.message,
      };
    }

    const models = Array.isArray(body.data) ? (body.data as Array<{ id?: string }>) : [];
    const visionModel = getActiveGroqModel(preferredModel, true);
    const modelAvailable = models.some((m) => m.id === activeModel);
    const visionAvailable = models.some((m) => m.id === visionModel);
    return {
      ok: true,
      latencyMs,
      activeModel,
      availableModelsCount: models.length,
      message: modelAvailable
        ? `Connected to Groq (${models.length} models ready, active text: ${activeModel}, vision: ${visionModel}${visionAvailable ? '' : ' [not listed in account]'}, ${latencyMs} ms).`
        : `Connected to Groq (${models.length} models), note: configured model "${activeModel}" was not listed in account models.`,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - start;
    return {
      ok: false,
      latencyMs,
      activeModel,
      availableModelsCount: 0,
      message: err instanceof Error ? err.message : 'Unable to reach Groq API.',
    };
  } finally {
    clearTimeout(timer);
  }
}
