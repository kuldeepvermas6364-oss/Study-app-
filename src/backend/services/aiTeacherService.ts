/**
 * Server-Side Gemini AI Study Assistant & Personalized AI Teacher Service
 *
 * Uses @google/genai server-side exclusively with GEMINI_API_KEY from process.env.
 * Never returns simulated/hardcoded model outputs if configuration or API fails.
 */

import { GoogleGenAI, ThinkingLevel, Type, type ContentListUnion, type Schema } from '@google/genai';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import { buildTeacherSystemInstruction } from '../../shared/domain/aiTeacher.ts';
import type { DifficultyLevel } from '../../shared/types/academic.ts';
import type {
  AiAcademicContext,
  AiChatMessage,
  AiGeneratedPracticeItem,
  AiNotesFormat,
  AiPracticeQuestionType,
  AiSourceClassification,
  AiTeacherResponsePayload,
  AiToolMode,
  AiVerifiedSourceRef,
} from '../../shared/types/ai.ts';

export class AiConfigurationMissingError extends Error {
  readonly code = 'AI_CONFIG_MISSING';
  readonly statusCode = 503;
  constructor(
    message = 'Gemini AI service is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable the AI Study Assistant.'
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

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const REQUEST_TIMEOUT_MS = 35000;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiConfigurationMissingError();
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

const TEACHER_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    answerMarkdown: {
      type: Type.STRING,
      description: 'Complete student-facing educational response in clean readable text/Markdown.',
    },
    spokenSummary: {
      type: Type.STRING,
      description: 'Plain natural-speech summary suitable for Text-to-Speech without Markdown.',
    },
    sourceClassification: {
      type: Type.STRING,
      description:
        'Must be one of: verified_vidyasetu, mixed_verified_and_general, or general_knowledge_out_of_syllabus.',
    },
    isOutOfSyllabus: {
      type: Type.BOOLEAN,
      description: 'True when the question falls outside the student selected board/class/chapter syllabus.',
    },
    syllabusNotice: {
      type: Type.STRING,
      description: 'Optional notice clarifying syllabus alignment or missing verified board sources.',
    },
    imageReadable: {
      type: Type.BOOLEAN,
      description: 'When an image was provided, true if legible and clearly readable, else false.',
    },
    imageReadabilityNote: {
      type: Type.STRING,
      description: 'If imageReadable is false, explain why and ask for a clearer photo or typed text.',
    },
    structured: {
      type: Type.OBJECT,
      properties: {
        definition: { type: Type.STRING },
        mainIdea: { type: Type.STRING },
        stepByStepExplanation: { type: Type.ARRAY, items: { type: Type.STRING } },
        examples: { type: Type.ARRAY, items: { type: Type.STRING } },
        importantPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
        formulas: { type: Type.ARRAY, items: { type: Type.STRING } },
        accessibleDiagramDescription: { type: Type.STRING },
        shortSummary: { type: Type.STRING },
        whyOtherOptionsIncorrect: { type: Type.ARRAY, items: { type: Type.STRING } },
        studentMistakeAnalysis: { type: Type.STRING },
      },
    },
    generatedQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctAnswer: { type: Type.STRING },
          explanation: { type: Type.STRING },
          concept: { type: Type.STRING },
          relatedChapterOrTopic: { type: Type.STRING },
        },
      },
    },
  },
  required: ['answerMarkdown', 'spokenSummary', 'sourceClassification', 'isOutOfSyllabus'],
};

export interface GenerateTeacherParams {
  context: AiAcademicContext;
  toolMode: AiToolMode;
  prompt: string;
  groundingTextBlock: string;
  verifiedSourcesUsed: AiVerifiedSourceRef[];
  notesFormat?: AiNotesFormat;
  practiceType?: AiPracticeQuestionType;
  difficulty?: DifficultyLevel;
  studentProgressSummary?: string;
  recentMessages?: AiChatMessage[];
  imageAttachment?: {
    base64Data: string;
    mimeType: string;
  };
}

function normalizeSourceClassification(
  raw: unknown,
  hasVerified: boolean,
  isOutOfSyllabus: boolean
): AiSourceClassification {
  if (isOutOfSyllabus && !hasVerified) return 'general_knowledge_out_of_syllabus';
  if (
    raw === 'verified_vidyasetu' ||
    raw === 'mixed_verified_and_general' ||
    raw === 'general_knowledge_out_of_syllabus'
  ) {
    if (raw === 'verified_vidyasetu' && !hasVerified) {
      return 'mixed_verified_and_general';
    }
    return raw;
  }
  return hasVerified ? 'mixed_verified_and_general' : 'general_knowledge_out_of_syllabus';
}

function mapProviderError(err: unknown): AiProviderRequestError {
  if (err instanceof AiConfigurationMissingError) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('401') || msg.includes('403')) {
    return new AiProviderRequestError(
      'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.',
      401,
      'AI_KEY_INVALID'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return new AiProviderRequestError(
      'Gemini AI rate limit or quota reached. Please wait a moment and try again.',
      429,
      'AI_RATE_LIMIT'
    );
  }
  if (msg.includes('TIMEOUT') || msg.includes('aborted')) {
    return new AiProviderRequestError(
      'The AI Teacher request timed out. Please retry with a shorter question.',
      504,
      'AI_TIMEOUT'
    );
  }
  return new AiProviderRequestError(`AI Teacher service error: ${msg}`, 502, 'AI_UPSTREAM_ERROR');
}

export async function generateAiTeacherResponse(
  params: GenerateTeacherParams
): Promise<AiTeacherResponsePayload> {
  const ai = getGeminiClient();
  const systemInstruction = buildTeacherSystemInstruction({
    context: params.context,
    toolMode: params.toolMode,
    notesFormat: params.notesFormat,
    practiceType: params.practiceType,
    difficulty: params.difficulty,
    studentProgressSummary: params.studentProgressSummary,
  });

  const historyLines = (params.recentMessages ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'student' ? 'Student' : 'Teacher'}: ${m.text.slice(0, 600)}`)
    .join('\n');

  const fullUserPrompt = [
    params.groundingTextBlock,
    historyLines ? `Recent Conversation Context:\n${historyLines}` : '',
    `Student Request (${params.toolMode}):\n${params.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.imageAttachment) {
    parts.push({
      inlineData: {
        mimeType: params.imageAttachment.mimeType,
        data: params.imageAttachment.base64Data,
      },
    });
  }
  parts.push({ text: fullUserPrompt });

  const contents: ContentListUnion = { parts };

  const invokeWithTimeout = async () => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const callPromise = ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: TEACHER_RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error('TIMEOUT: AI request exceeded 35 seconds'));
        }, REQUEST_TIMEOUT_MS);
      });
      return await Promise.race([callPromise, timeoutPromise]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  };

  let rawResponseText = '';
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await invokeWithTimeout();
      rawResponseText = (response.text ?? '').trim();
      if (rawResponseText) break;
    } catch (err: unknown) {
      lastError = err;
      const mapped = mapProviderError(err);
      if (mapped.statusCode === 401 || mapped.statusCode === 429) {
        throw mapped;
      }
      if (attempt === 1) throw mapped;
    }
  }

  if (!rawResponseText) {
    if (lastError) throw mapProviderError(lastError);
    throw new AiProviderRequestError('Gemini returned an empty response. Please retry.', 502);
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawResponseText) as Record<string, unknown>;
  } catch {
    parsed = {
      answerMarkdown: rawResponseText,
      spokenSummary: rawResponseText.replace(/[#*_`]/g, ' ').trim(),
      sourceClassification:
        params.verifiedSourcesUsed.length > 0
          ? 'mixed_verified_and_general'
          : 'general_knowledge_out_of_syllabus',
      isOutOfSyllabus: false,
    };
  }

  const hasVerified = params.verifiedSourcesUsed.length > 0;
  const isOutOfSyllabus = Boolean(parsed.isOutOfSyllabus);
  const sourceClassification = normalizeSourceClassification(
    parsed.sourceClassification,
    hasVerified,
    isOutOfSyllabus
  );

  const practiceDifficulty: DifficultyLevel = params.difficulty ?? 'medium';
  const practiceQType: AiPracticeQuestionType = params.practiceType ?? 'mcq';
  const rawQuestions = Array.isArray(parsed.generatedQuestions) ? parsed.generatedQuestions : [];
  const generatedQuestions: AiGeneratedPracticeItem[] = rawQuestions
    .slice(0, 5)
    .map((q) => {
      const item = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
      return {
        id: createSafeId('aipq', 'q'),
        questionType: practiceQType,
        difficulty: practiceDifficulty,
        questionText: typeof item.questionText === 'string' ? item.questionText : '',
        options: Array.isArray(item.options)
          ? item.options.filter((o): o is string => typeof o === 'string')
          : [],
        correctAnswer: typeof item.correctAnswer === 'string' ? item.correctAnswer : '',
        explanation: typeof item.explanation === 'string' ? item.explanation : '',
        concept: typeof item.concept === 'string' ? item.concept : params.context.topicTitle || 'Core Concept',
        relatedChapterOrTopic:
          typeof item.relatedChapterOrTopic === 'string'
            ? item.relatedChapterOrTopic
            : params.context.chapterTitle || params.context.subjectName || 'Selected Syllabus',
        isSubjectiveModelFeedback: !['mcq', 'numerical'].includes(practiceQType),
        label: 'AI-Generated Practice Question (Not an Official PYQ)' as const,
      };
    })
    .filter((q) => q.questionText.trim().length > 0);

  const contentLabel =
    params.toolMode === 'notes_generator'
      ? 'AI Generated Notes (Unverified · Not Official Board Material)'
      : params.toolMode === 'practice_generator'
      ? 'AI-Generated Practice Questions (Not Official PYQs)'
      : hasVerified
      ? 'Grounded in Verified VidyaSetu Content + AI Teacher Explanation'
      : 'AI Teacher Explanation (General Educational Knowledge)';

  const answerMarkdown =
    typeof parsed.answerMarkdown === 'string' && parsed.answerMarkdown.trim()
      ? parsed.answerMarkdown.trim()
      : 'Unable to formulate an answer. Please rephrase your question.';

  const spokenSummary =
    typeof parsed.spokenSummary === 'string' && parsed.spokenSummary.trim()
      ? parsed.spokenSummary.trim()
      : answerMarkdown.replace(/[#*_`]/g, ' ').slice(0, 1200);

  const structuredRaw =
    parsed.structured && typeof parsed.structured === 'object'
      ? (parsed.structured as Record<string, unknown>)
      : undefined;

  return {
    requestId: createSafeId('aireq', params.toolMode.slice(0, 6)),
    toolMode: params.toolMode,
    language: params.context.language,
    explanationLevel: params.context.explanationLevel,
    answerMarkdown,
    spokenSummary,
    structured: structuredRaw
      ? {
          definition: typeof structuredRaw.definition === 'string' ? structuredRaw.definition : undefined,
          mainIdea: typeof structuredRaw.mainIdea === 'string' ? structuredRaw.mainIdea : undefined,
          stepByStepExplanation: Array.isArray(structuredRaw.stepByStepExplanation)
            ? structuredRaw.stepByStepExplanation.filter((s): s is string => typeof s === 'string')
            : undefined,
          examples: Array.isArray(structuredRaw.examples)
            ? structuredRaw.examples.filter((s): s is string => typeof s === 'string')
            : undefined,
          importantPoints: Array.isArray(structuredRaw.importantPoints)
            ? structuredRaw.importantPoints.filter((s): s is string => typeof s === 'string')
            : undefined,
          formulas: Array.isArray(structuredRaw.formulas)
            ? structuredRaw.formulas.filter((s): s is string => typeof s === 'string')
            : undefined,
          accessibleDiagramDescription:
            typeof structuredRaw.accessibleDiagramDescription === 'string'
              ? structuredRaw.accessibleDiagramDescription
              : undefined,
          shortSummary:
            typeof structuredRaw.shortSummary === 'string' ? structuredRaw.shortSummary : undefined,
          whyOtherOptionsIncorrect: Array.isArray(structuredRaw.whyOtherOptionsIncorrect)
            ? structuredRaw.whyOtherOptionsIncorrect.filter((s): s is string => typeof s === 'string')
            : undefined,
          studentMistakeAnalysis:
            typeof structuredRaw.studentMistakeAnalysis === 'string'
              ? structuredRaw.studentMistakeAnalysis
              : undefined,
        }
      : undefined,
    generatedQuestions: generatedQuestions.length > 0 ? generatedQuestions : undefined,
    sourceClassification,
    verifiedSourcesUsed: params.verifiedSourcesUsed,
    isOutOfSyllabus,
    syllabusNotice:
      typeof parsed.syllabusNotice === 'string' && parsed.syllabusNotice.trim()
        ? parsed.syllabusNotice.trim()
        : !hasVerified
        ? 'No published VidyaSetu material is stored for this chapter yet; this explanation uses general curriculum knowledge and should be cross-checked with your board textbook.'
        : undefined,
    imageReadable:
      params.imageAttachment
        ? typeof parsed.imageReadable === 'boolean'
          ? parsed.imageReadable
          : true
        : undefined,
    imageReadabilityNote:
      typeof parsed.imageReadabilityNote === 'string' ? parsed.imageReadabilityNote : undefined,
    reviewStatus: 'ai_generated',
    contentLabel,
    generatedAt: new Date().toISOString(),
  };
}
