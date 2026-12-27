/**
 * Dedicated Free-Tier Gemini Service for MCQ Tasks (`MY_PERSONAL_AI`)
 *
 * Handles:
 * - Admin Practice Test MCQ generation (`/api/admin/tests/:testId/generate-mcqs`)
 * - Student AI Study Assistant MCQ practice generation & MCQ explanations (`practice_generator`, MCQ `question_explainer`)
 * - PDF Study Sheet one-tap MCQ Practice Quiz
 *
 * Uses `@google/genai` Interactions API (`ai.interactions.create`) strictly with free-tier Gemini models.
 */

import { GoogleGenAI } from '@google/genai';
import type { AiToolMode, AiPracticeQuestionType } from '../../shared/types/ai.ts';
import { AiConfigurationMissingError, AiProviderRequestError } from './groqAiService.ts';

export const FREE_TIER_GEMINI_MCQ_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

export const CONSUMER_FREE_TIER_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;

export type FreeTierGeminiMcqModel =
  | (typeof FREE_TIER_GEMINI_MCQ_MODELS)[number]
  | (typeof CONSUMER_FREE_TIER_GEMINI_MODELS)[number];

type GeminiKeySourceName = 'MY_PERSONAL_AI' | 'GEMINI_API_KEY';

const REQUEST_TIMEOUT_MS = 35_000;

export function sanitizeGeminiApiKey(raw: string | undefined | null): string {
  if (!raw) return '';
  let val = raw.trim();
  // Remove accidental surrounding single or double quotes copied from .env / Vercel UI
  while (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    val = val.slice(1, -1).trim();
  }
  val = val.replace(/^Bearer\s+/i, '').trim();
  return val;
}

export function getMcqGeminiApiKey(): string | null {
  const dedicated = sanitizeGeminiApiKey(process.env.MY_PERSONAL_AI);
  if (dedicated) return dedicated;
  const fallback = sanitizeGeminiApiKey(process.env.GEMINI_API_KEY);
  return fallback || null;
}

export function getMcqGeminiKeyCandidates(): Array<{ apiKey: string; source: GeminiKeySourceName }> {
  const candidates: Array<{ apiKey: string; source: GeminiKeySourceName }> = [];
  const dedicated = sanitizeGeminiApiKey(process.env.MY_PERSONAL_AI);
  const fallback = sanitizeGeminiApiKey(process.env.GEMINI_API_KEY);
  if (dedicated) {
    candidates.push({ apiKey: dedicated, source: 'MY_PERSONAL_AI' });
  }
  if (fallback && fallback !== dedicated) {
    candidates.push({ apiKey: fallback, source: 'GEMINI_API_KEY' });
  }
  return candidates;
}

export function isDedicatedPersonalMcqKeyConfigured(): boolean {
  return sanitizeGeminiApiKey(process.env.MY_PERSONAL_AI).length > 0;
}

export function isMcqGeminiConfigured(): boolean {
  return Boolean(getMcqGeminiApiKey());
}

export function isMcqTaskForTeacher(params: {
  toolMode: AiToolMode;
  practiceType?: AiPracticeQuestionType;
  prompt?: string;
  hasMcqOptions?: boolean;
}): boolean {
  if (params.toolMode === 'practice_generator') {
    return !params.practiceType || params.practiceType === 'mcq';
  }
  if (params.toolMode === 'question_explainer' && params.hasMcqOptions) {
    return true;
  }
  return false;
}

export function shouldUsePersonalGeminiForTeacher(params: {
  toolMode: AiToolMode;
  practiceType?: AiPracticeQuestionType;
  prompt?: string;
  hasMcqOptions?: boolean;
  hasImage?: boolean;
  sourceContext?: string;
}): boolean {
  if (isMcqTaskForTeacher(params)) return true;
  if (params.sourceContext === 'pdf_study_sheet') return true;
  if (params.hasImage) return true;
  return false;
}

function createMcqGeminiClient(apiKey: string, apiVersion?: 'v1beta'): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractReadableGoogleErrorReason(rawMessage: string): string {
  const cleaned = rawMessage
    // Redact anything resembling a Google API key if echoed back in an error payload
    .replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]')
    .trim();
  try {
    const jsonStart = cleaned.indexOf('{');
    if (jsonStart >= 0) {
      const parsed = JSON.parse(cleaned.slice(jsonStart)) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        return parsed.error.message.replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]').trim();
      }
    }
  } catch {
    // Not JSON-wrapped; return cleaned text
  }
  return cleaned.slice(0, 260);
}

function getNumericStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const candidate = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof candidate === 'number') return candidate;
  }
  return undefined;
}

export function mapPersonalGeminiMcqError(
  err: unknown,
  keySource?: GeminiKeySourceName
): AiProviderRequestError {
  if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
    return err;
  }
  const keyLabel = keySource ?? (isDedicatedPersonalMcqKeyConfigured() ? 'MY_PERSONAL_AI' : 'GEMINI_API_KEY');
  const rawMsg = err instanceof Error ? err.message : String(err);
  const lower = rawMsg.toLowerCase();
  const status = getNumericStatus(err);

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    status === 401 ||
    /\b401\b/.test(rawMsg)
  ) {
    return new AiProviderRequestError(
      `${keyLabel} Gemini API key was rejected by Google (API_KEY_INVALID). Check that the full AIza... key has no typos or quotes in Settings > Secrets / Vercel Environment Variables and redeploy.`,
      401,
      'AI_KEY_INVALID'
    );
  }

  if (
    lower.includes('free tier is not available') ||
    (lower.includes('billing') && (status === 403 || /\b403\b/.test(rawMsg)))
  ) {
    return new AiProviderRequestError(
      `${keyLabel} key is valid, but Google returned 403: Gemini free tier is not available for that Google Cloud project (billing or region eligibility). Create a fresh Google AI Studio free-tier key or also set GROQ_API_KEY on Vercel.`,
      403,
      'AI_FREE_TIER_UNAVAILABLE'
    );
  }

  if (
    lower.includes('requests from referer') ||
    lower.includes('http referrer') ||
    lower.includes('api_key_http_referrer_blocked')
  ) {
    return new AiProviderRequestError(
      `${keyLabel} Gemini API key has HTTP Referrer restrictions enabled. In Google Cloud Console > Credentials, set Application Restrictions to "None" for server/Vercel usage.`,
      403,
      'AI_PERMISSION_DENIED'
    );
  }

  if (
    lower.includes('permission_denied') ||
    status === 403 ||
    /\b403\b/.test(rawMsg)
  ) {
    const reason = extractReadableGoogleErrorReason(rawMsg);
    return new AiProviderRequestError(
      `${keyLabel} Gemini API permission denied (403): ${reason}`,
      403,
      'AI_PERMISSION_DENIED'
    );
  }

  if (
    lower.includes('resource_exhausted') ||
    status === 429 ||
    /\b429\b/.test(rawMsg)
  ) {
    return new AiProviderRequestError(
      'Free-tier Gemini MCQ API quota / rate limit temporarily reached. Please retry in a few seconds.',
      429,
      'AI_RATE_LIMIT'
    );
  }

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new AiProviderRequestError(
      'MCQ Gemini AI request timed out. Please retry with a shorter topic or fewer questions.',
      504,
      'AI_TIMEOUT'
    );
  }

  return new AiProviderRequestError(
    `MCQ Gemini AI service error: ${extractReadableGoogleErrorReason(rawMsg)}`,
    502,
    'AI_UPSTREAM_ERROR'
  );
}

const ADMIN_MCQ_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    mcqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionText: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctOptionIndex: { type: 'integer' },
          explanation: { type: 'string' },
          topicName: { type: 'string' },
          difficulty: { type: 'string' },
          marks: { type: 'integer' },
        },
        required: ['questionText', 'options', 'correctOptionIndex', 'explanation'],
      },
    },
  },
  required: ['mcqs'],
};

const TEACHER_MCQ_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    answerMarkdown: { type: 'string' },
    spokenSummary: { type: 'string' },
    sourceClassification: { type: 'string' },
    isOutOfSyllabus: { type: 'boolean' },
    syllabusNotice: { type: 'string' },
    imageReadable: { type: 'boolean' },
    imageReadabilityNote: { type: 'string' },
    structured: {
      type: 'object',
      properties: {
        definition: { type: 'string' },
        mainIdea: { type: 'string' },
        stepByStepExplanation: { type: 'array', items: { type: 'string' } },
        examples: { type: 'array', items: { type: 'string' } },
        importantPoints: { type: 'array', items: { type: 'string' } },
        formulas: { type: 'array', items: { type: 'string' } },
        accessibleDiagramDescription: { type: 'string' },
        shortSummary: { type: 'string' },
        whyOtherOptionsIncorrect: { type: 'array', items: { type: 'string' } },
        studentMistakeAnalysis: { type: 'string' },
      },
    },
    generatedQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionText: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctAnswer: { type: 'string' },
          explanation: { type: 'string' },
          concept: { type: 'string' },
          relatedChapterOrTopic: { type: 'string' },
        },
        required: ['questionText', 'options', 'correctAnswer', 'explanation'],
      },
    },
  },
  required: ['answerMarkdown', 'spokenSummary', 'sourceClassification', 'isOutOfSyllabus'],
};

function normalizeGeminiThinkingConfig(model: FreeTierGeminiMcqModel) {
  if (model === 'gemini-3.5-flash-lite') {
    return { thinking_level: 'minimal' as const };
  }
  if (model === 'gemini-helium' || model === 'gemini-4-hydrogen') {
    return { thinking_level: 'low' as const };
  }
  return undefined;
}

type InteractionInputPart =
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'text'; text: string };

function isKeyWideBlockingError(mapped: AiProviderRequestError): boolean {
  return (
    mapped.code === 'AI_KEY_INVALID' ||
    mapped.code === 'AI_FREE_TIER_UNAVAILABLE' ||
    (mapped.code === 'AI_PERMISSION_DENIED' && mapped.message.toLowerCase().includes('referrer'))
  );
}

async function runWithTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`TIMEOUT: ${label} exceeded 35 seconds`));
      }, REQUEST_TIMEOUT_MS);
    });
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

async function tryConsumerGenerateContentFallback(params: {
  apiKey: string;
  keySource: GeminiKeySourceName;
  input: string | InteractionInputPart[];
  systemInstruction: string;
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel } | null> {
  const aiBeta = createMcqGeminiClient(params.apiKey, 'v1beta');
  const parts =
    typeof params.input === 'string'
      ? [{ text: params.input }]
      : params.input.map((part) =>
          part.type === 'image'
            ? { inlineData: { mimeType: part.mime_type, data: part.data } }
            : { text: part.text }
        );

  for (const model of CONSUMER_FREE_TIER_GEMINI_MODELS) {
    try {
      const response = await runWithTimeout(
        aiBeta.models.generateContent({
          model,
          contents: { parts },
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
          },
        }),
        `Gemini generateContent (${model})`
      );
      const rawText = (response.text ?? '').trim();
      if (rawText) {
        return { rawText, modelUsed: model };
      }
    } catch (err: unknown) {
      const mapped = mapPersonalGeminiMcqError(err, params.keySource);
      if (isKeyWideBlockingError(mapped)) {
        throw mapped;
      }
      // Try next consumer model on 404/429/transient issues
    }
  }
  return null;
}

async function runFreeTierInteraction(params: {
  input: string | InteractionInputPart[];
  systemInstruction: string;
  schema?: Record<string, unknown>;
  models?: readonly FreeTierGeminiMcqModel[];
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel }> {
  const keyCandidates = getMcqGeminiKeyCandidates();
  if (keyCandidates.length === 0) {
    throw new AiConfigurationMissingError(
      'MCQ AI generation requires MY_PERSONAL_AI (or GEMINI_API_KEY) configured in server Secrets / Vercel Environment Variables.'
    );
  }

  const primaryModels = params.models ?? FREE_TIER_GEMINI_MCQ_MODELS;
  let lastErr: unknown = null;
  let lastSource: GeminiKeySourceName = keyCandidates[0].source;

  for (const { apiKey, source } of keyCandidates) {
    lastSource = source;
    const aiDefault = createMcqGeminiClient(apiKey);
    let keyAborted = false;

    const responseFormat = params.schema
      ? {
          type: 'text' as const,
          mime_type: 'application/json' as const,
          schema: params.schema,
        }
      : {
          type: 'text' as const,
          mime_type: 'application/json' as const,
        };

    for (const model of primaryModels) {
      try {
        const generationConfig = normalizeGeminiThinkingConfig(model);
        const interaction = await runWithTimeout(
          aiDefault.interactions.create({
            model,
            input: params.input as never,
            system_instruction: params.systemInstruction,
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            response_format: responseFormat,
            store: false,
          }),
          `Personal MCQ Gemini interaction (${model})`
        );
        const rawText = (interaction.output_text ?? '').trim();
        if (rawText) {
          return { rawText, modelUsed: model };
        }
        lastErr = new Error(`Model ${model} returned empty output_text.`);
      } catch (err: unknown) {
        lastErr = err;
        const mapped = mapPersonalGeminiMcqError(err, source);
        if (isKeyWideBlockingError(mapped)) {
          keyAborted = true;
          break;
        }
        // On 429 rate-limit, 404 model mismatch, or endpoint-level issue, try next model
      }
    }

    if (keyAborted) {
      continue;
    }

    // For external free-tier Google AI Studio keys (AIza...), also try v1beta interactions & 2.5-flash models
    const aiBeta = createMcqGeminiClient(apiKey, 'v1beta');
    for (const model of [...CONSUMER_FREE_TIER_GEMINI_MODELS, ...primaryModels]) {
      try {
        const generationConfig = normalizeGeminiThinkingConfig(model);
        const interaction = await runWithTimeout(
          aiBeta.interactions.create({
            model,
            input: params.input as never,
            system_instruction: params.systemInstruction,
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            response_format: responseFormat,
            store: false,
          }),
          `Personal MCQ Gemini v1beta interaction (${model})`
        );
        const rawText = (interaction.output_text ?? '').trim();
        if (rawText) {
          return { rawText, modelUsed: model };
        }
      } catch (err: unknown) {
        lastErr = err;
        const mapped = mapPersonalGeminiMcqError(err, source);
        if (isKeyWideBlockingError(mapped)) {
          keyAborted = true;
          break;
        }
      }
    }

    if (keyAborted) {
      continue;
    }

    try {
      const consumerRes = await tryConsumerGenerateContentFallback({
        apiKey,
        keySource: source,
        input: params.input,
        systemInstruction: params.systemInstruction,
      });
      if (consumerRes) {
        return consumerRes;
      }
    } catch (err: unknown) {
      lastErr = err;
    }
  }

  throw mapPersonalGeminiMcqError(
    lastErr ?? new Error('Empty response from free-tier Gemini MCQ API.'),
    lastSource
  );
}

export async function generateAdminMcqsWithPersonalGemini(params: {
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel }> {
  return runFreeTierInteraction({
    input: params.userPrompt,
    systemInstruction: params.systemPrompt,
    schema: ADMIN_MCQ_RESPONSE_SCHEMA,
  });
}

export async function generateStudentMcqTeacherWithPersonalGemini(params: {
  systemInstruction: string;
  fullUserPrompt: string;
  images?: Array<{ base64Data: string; mimeType: string }>;
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel }> {
  const images = (params.images ?? []).slice(0, 4);
  const input: string | InteractionInputPart[] =
    images.length > 0
      ? [
          ...images.map((img) => ({
            type: 'image' as const,
            mime_type: img.mimeType,
            data: img.base64Data,
          })),
          { type: 'text' as const, text: params.fullUserPrompt },
        ]
      : params.fullUserPrompt;

  return runFreeTierInteraction({
    input,
    systemInstruction: params.systemInstruction,
    schema: TEACHER_MCQ_RESPONSE_SCHEMA,
  });
}

export async function generateScannerStructuredWithPersonalGemini(params: {
  systemInstruction: string;
  promptText: string;
  images?: Array<{ base64Data: string; mimeType: string }>;
  jsonTemplateDescription?: string;
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel }> {
  const images = (params.images ?? []).slice(0, 4);
  const fullSystem = params.jsonTemplateDescription
    ? `${params.systemInstruction}\n\nReturn a single valid JSON object matching:\n${params.jsonTemplateDescription}`
    : params.systemInstruction;

  const input: string | InteractionInputPart[] =
    images.length > 0
      ? [
          ...images.map((img) => ({
            type: 'image' as const,
            mime_type: img.mimeType,
            data: img.base64Data,
          })),
          { type: 'text' as const, text: params.promptText },
        ]
      : params.promptText;

  // Omit schema for unconstrained JSON objects (object schemas require non-empty properties)
  return runFreeTierInteraction({
    input,
    systemInstruction: fullSystem,
  });
}
