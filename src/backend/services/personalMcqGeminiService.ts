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

export type FreeTierGeminiMcqModel = (typeof FREE_TIER_GEMINI_MCQ_MODELS)[number];

const REQUEST_TIMEOUT_MS = 35_000;

export function getMcqGeminiApiKey(): string | null {
  const dedicated = process.env.MY_PERSONAL_AI?.trim();
  if (dedicated) return dedicated;
  const fallback = process.env.GEMINI_API_KEY?.trim();
  return fallback || null;
}

export function isDedicatedPersonalMcqKeyConfigured(): boolean {
  return Boolean(process.env.MY_PERSONAL_AI && process.env.MY_PERSONAL_AI.trim().length > 0);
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

function createMcqGeminiClient(): GoogleGenAI {
  const apiKey = getMcqGeminiApiKey();
  if (!apiKey) {
    throw new AiConfigurationMissingError(
      'MCQ AI generation requires MY_PERSONAL_AI (or GEMINI_API_KEY) configured in server Secrets / Vercel Environment Variables.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function mapPersonalGeminiMcqError(err: unknown): AiProviderRequestError {
  if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
    return err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return new AiProviderRequestError(
      'MY_PERSONAL_AI Gemini API key is invalid or unauthorized. Please verify it in Settings > Secrets and Vercel Environment Variables.',
      401,
      'AI_KEY_INVALID'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return new AiProviderRequestError(
      'Free-tier Gemini MCQ API quota / rate limit temporarily reached. Please retry in a few seconds.',
      429,
      'AI_RATE_LIMIT'
    );
  }
  if (msg.includes('TIMEOUT') || msg.includes('aborted')) {
    return new AiProviderRequestError(
      'MCQ Gemini AI request timed out. Please retry with a shorter topic or fewer questions.',
      504,
      'AI_TIMEOUT'
    );
  }
  return new AiProviderRequestError(`MCQ Gemini AI service error: ${msg}`, 502, 'AI_UPSTREAM_ERROR');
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
  return { thinking_level: 'low' as const };
}

type InteractionInputPart =
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'text'; text: string };

async function runFreeTierInteraction(params: {
  input: string | InteractionInputPart[];
  systemInstruction: string;
  schema: Record<string, unknown>;
  models?: readonly FreeTierGeminiMcqModel[];
}): Promise<{ rawText: string; modelUsed: FreeTierGeminiMcqModel }> {
  const ai = createMcqGeminiClient();
  const candidates = params.models ?? FREE_TIER_GEMINI_MCQ_MODELS;
  let lastErr: unknown = null;

  for (const model of candidates) {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const interactionPromise = ai.interactions.create({
        model,
        input: params.input as never,
        system_instruction: params.systemInstruction,
        generation_config: normalizeGeminiThinkingConfig(model),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
        store: false,
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error('TIMEOUT: Personal MCQ Gemini request exceeded 35 seconds'));
        }, REQUEST_TIMEOUT_MS);
      });

      const interaction = await Promise.race([interactionPromise, timeoutPromise]);
      const rawText = (interaction.output_text ?? '').trim();
      if (rawText) {
        return { rawText, modelUsed: model };
      }
      lastErr = new Error(`Model ${model} returned empty output_text.`);
    } catch (err: unknown) {
      lastErr = err;
      const mapped = mapPersonalGeminiMcqError(err);
      // Do not burn remaining models if API key itself is invalid/unauthorized
      if (mapped.statusCode === 401) {
        throw mapped;
      }
      // On 429 rate-limit, 404 model mismatch, or transient error, try next free-tier Gemini model
      continue;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  throw mapPersonalGeminiMcqError(lastErr ?? new Error('Empty response from free-tier Gemini MCQ API.'));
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

  return runFreeTierInteraction({
    input,
    systemInstruction: fullSystem,
    schema: { type: 'object', additionalProperties: true },
  });
}
