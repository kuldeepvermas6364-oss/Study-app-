/**
 * Server-Side AI Study Assistant & Personalized AI Teacher Service
 *
 * Primary provider: Groq Free API (`GROQ_API_KEY` / `GROQ_MODEL`, default `llama-3.3-70b-versatile`,
 * vision `qwen/qwen3.8-27b`).
 * Falls back to Gemini only if `GROQ_API_KEY` is unset and `GEMINI_API_KEY` is explicitly present.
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
  AiWebSourceRef,
} from '../../shared/types/ai.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  callGroqChatCompletion,
  extractJsonObjectFromText,
  getActiveGroqModel,
  isGroqConfigured,
  type GroqChatMessage,
  type GroqTokenUsage,
} from './groqAiService.ts';
import {
  generateStudentMcqTeacherWithPersonalGemini,
  isDedicatedPersonalMcqKeyConfigured,
  isMcqGeminiConfigured,
  mapPersonalGeminiMcqError,
  shouldUsePersonalGeminiForTeacher,
} from './personalMcqGeminiService.ts';

export { AiConfigurationMissingError, AiProviderRequestError, isGroqConfigured };

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const REQUEST_TIMEOUT_MS = 35_000;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function isAnyAiConfigured(): boolean {
  return isGroqConfigured() || isGeminiConfigured();
}

export function getPrimaryAiProvider(): 'groq' | 'gemini' | 'unconfigured' {
  if (isGroqConfigured()) return 'groq';
  if (isGeminiConfigured()) return 'gemini';
  return 'unconfigured';
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiConfigurationMissingError(
      'AI Teacher requires GROQ_API_KEY configured on the server.'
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
  webSourcesUsed?: AiWebSourceRef[];
  notesFormat?: AiNotesFormat;
  practiceType?: AiPracticeQuestionType;
  difficulty?: DifficultyLevel;
  studentProgressSummary?: string;
  recentMessages?: AiChatMessage[];
  selectedModel?: string;
  studentUidForDedup?: string;
  hasMcqOptions?: boolean;
  sourceContext?: 'pdf_study_sheet' | 'study_assistant';
  imageAttachment?: {
    base64Data: string;
    mimeType: string;
  };
  imageAttachments?: Array<{
    base64Data: string;
    mimeType: string;
  }>;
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

function mapGeminiError(err: unknown): AiProviderRequestError {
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
      'AI API key is invalid or unauthorized. Please verify server environment secrets.',
      401,
      'AI_KEY_INVALID'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return new AiProviderRequestError(
      'AI rate limit or quota reached. Please wait a moment and try again.',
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

function normalizeTeacherPayload(params: {
  parsed: Record<string, unknown>;
  input: GenerateTeacherParams;
  providerUsed: 'groq' | 'gemini';
  modelUsed: string;
  tokenUsage?: GroqTokenUsage;
}): AiTeacherResponsePayload {
  const { parsed, input } = params;
  const hasVerified = input.verifiedSourcesUsed.length > 0;
  const isOutOfSyllabus = Boolean(parsed.isOutOfSyllabus);
  const sourceClassification = normalizeSourceClassification(
    parsed.sourceClassification,
    hasVerified,
    isOutOfSyllabus
  );

  const practiceDifficulty: DifficultyLevel = input.difficulty ?? 'medium';
  const practiceQType: AiPracticeQuestionType = input.practiceType ?? 'mcq';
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
        concept:
          typeof item.concept === 'string' ? item.concept : input.context.topicTitle || 'Core Concept',
        relatedChapterOrTopic:
          typeof item.relatedChapterOrTopic === 'string'
            ? item.relatedChapterOrTopic
            : input.context.chapterTitle || input.context.subjectName || 'Selected Syllabus',
        isSubjectiveModelFeedback: !['mcq', 'numerical'].includes(practiceQType),
        label: 'AI-Generated Practice Question (Not an Official PYQ)' as const,
      };
    })
    .filter((q) => q.questionText.trim().length > 0);

  const contentLabel =
    input.toolMode === 'notes_generator'
      ? 'AI Generated Notes (Unverified · Not Official Board Material)'
      : input.toolMode === 'practice_generator'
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
    requestId: createSafeId('aireq', input.toolMode.slice(0, 6)),
    toolMode: input.toolMode,
    language: input.context.language,
    explanationLevel: input.context.explanationLevel,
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
    verifiedSourcesUsed: input.verifiedSourcesUsed,
    webSearchUsed: Boolean(input.webSourcesUsed && input.webSourcesUsed.length > 0),
    webSourcesUsed: input.webSourcesUsed && input.webSourcesUsed.length > 0 ? input.webSourcesUsed : undefined,
    isOutOfSyllabus,
    syllabusNotice:
      typeof parsed.syllabusNotice === 'string' && parsed.syllabusNotice.trim()
        ? parsed.syllabusNotice.trim()
        : !hasVerified
        ? 'No published VidyaSetu material is stored for this chapter yet; this explanation uses general curriculum knowledge and should be cross-checked with your board textbook.'
        : undefined,
    imageReadable:
      input.imageAttachment || (input.imageAttachments && input.imageAttachments.length > 0)
        ? typeof parsed.imageReadable === 'boolean'
          ? parsed.imageReadable
          : true
        : undefined,
    imageReadabilityNote:
      typeof parsed.imageReadabilityNote === 'string' ? parsed.imageReadabilityNote : undefined,
    reviewStatus: 'ai_generated',
    contentLabel,
    providerUsed: params.providerUsed,
    modelUsed: params.modelUsed,
    tokenUsage: params.tokenUsage,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateAiTeacherResponse(
  params: GenerateTeacherParams
): Promise<AiTeacherResponsePayload> {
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

  const normalizedImages =
    params.imageAttachments && params.imageAttachments.length > 0
      ? params.imageAttachments.slice(0, 4)
      : params.imageAttachment
      ? [params.imageAttachment]
      : [];
  const hasImage = normalizedImages.length > 0;

  // Dedicated Free-Tier Gemini Route (`MY_PERSONAL_AI`) for MCQs, PDF Study Tools, and Image Doubts
  const preferPersonalGemini = shouldUsePersonalGeminiForTeacher({
    toolMode: params.toolMode,
    practiceType: params.practiceType,
    prompt: params.prompt,
    hasMcqOptions: params.hasMcqOptions,
    hasImage,
    sourceContext: params.sourceContext,
  });

  const invokePersonalGemini = async (): Promise<AiTeacherResponsePayload> => {
    const geminiResult = await generateStudentMcqTeacherWithPersonalGemini({
      systemInstruction,
      fullUserPrompt,
      images: hasImage ? normalizedImages : undefined,
    });
    const parsedJson = extractJsonObjectFromText(geminiResult.rawText);
    const parsed: Record<string, unknown> = parsedJson ?? {
      answerMarkdown: geminiResult.rawText,
      spokenSummary: geminiResult.rawText.replace(/[#*_`]/g, ' ').trim(),
      sourceClassification:
        params.verifiedSourcesUsed.length > 0
          ? 'mixed_verified_and_general'
          : 'general_knowledge_out_of_syllabus',
      isOutOfSyllabus: false,
    };
    return normalizeTeacherPayload({
      parsed,
      input: params,
      providerUsed: 'gemini',
      modelUsed: geminiResult.modelUsed,
    });
  };

  if (
    isMcqGeminiConfigured() &&
    ((isDedicatedPersonalMcqKeyConfigured() && preferPersonalGemini) || !isGroqConfigured())
  ) {
    try {
      return await invokePersonalGemini();
    } catch (err: unknown) {
      const mapped = mapPersonalGeminiMcqError(err);
      if (mapped.statusCode === 401 || !isGroqConfigured()) {
        throw mapped;
      }
      // Fall through cleanly to Groq if MY_PERSONAL_AI hits a temporary rate limit and Groq is configured
    }
  }

  // Primary Provider for non-MCQ text chats: Groq Free API (with automatic MY_PERSONAL_AI fallback on error)
  if (isGroqConfigured()) {
    const jsonInstruction = [
      systemInstruction,
      '',
      'OUTPUT FORMAT (STRICT JSON OBJECT ONLY):',
      'Return valid JSON matching this exact structure (no trailing commas or extra prose outside JSON):',
      '{',
      '  "answerMarkdown": "Well-structured response in requested language using Markdown headings (##, ###), bold key terms (**term**), bullet/numbered lists, GFM tables where comparing items, fenced code blocks with language tags for code, blockquotes (> **Important:** ...) for key takeaways, and LaTeX math ($...$ inline, $$...$$ block) for equations.",',
      '  "spokenSummary": "Plain natural-speech summary for screen readers & TTS without Markdown symbols",',
      '  "sourceClassification": "verified_vidyasetu" | "mixed_verified_and_general" | "general_knowledge_out_of_syllabus",',
      '  "isOutOfSyllabus": boolean,',
      '  "syllabusNotice": "Optional clarification string",',
      '  "imageReadable": boolean,',
      '  "imageReadabilityNote": "Optional note if an image is blurry",',
      '  "structured": { "definition": "...", "mainIdea": "...", "stepByStepExplanation": ["..."], "examples": ["..."], "importantPoints": ["..."], "formulas": ["..."], "accessibleDiagramDescription": "...", "shortSummary": "...", "whyOtherOptionsIncorrect": ["..."], "studentMistakeAnalysis": "..." },',
      '  "generatedQuestions": [{ "questionText": "...", "options": ["..."], "correctAnswer": "...", "explanation": "...", "concept": "...", "relatedChapterOrTopic": "..." }]',
      '}',
    ].join('\n');

    const userContent: GroqChatMessage['content'] = hasImage
      ? [
          ...normalizedImages.map((img) => ({
            type: 'image_url' as const,
            image_url: {
              url: `data:${img.mimeType};base64,${img.base64Data}`,
            },
          })),
          { type: 'text', text: fullUserPrompt },
        ]
      : fullUserPrompt;

    try {
      const result = await callGroqChatCompletion({
        messages: [
          { role: 'system', content: jsonInstruction },
          { role: 'user', content: userContent },
        ],
        model: getActiveGroqModel(params.selectedModel, hasImage),
        hasVisionAttachment: hasImage,
        expectJsonObject: !hasImage,
        dedupKeySeed: `${params.studentUidForDedup ?? 'anon'}:${params.toolMode}:${params.context.language}:${params.prompt.slice(0, 250)}:${hasImage ? `img${normalizedImages.length}` : 'txt'}`,
      });

      const parsedJson = extractJsonObjectFromText(result.rawText);
      const parsed: Record<string, unknown> = parsedJson ?? {
        answerMarkdown: result.rawText,
        spokenSummary: result.rawText.replace(/[#*_`]/g, ' ').trim(),
        sourceClassification:
          params.verifiedSourcesUsed.length > 0
            ? 'mixed_verified_and_general'
            : 'general_knowledge_out_of_syllabus',
        isOutOfSyllabus: false,
      };

      return normalizeTeacherPayload({
        parsed,
        input: params,
        providerUsed: 'groq',
        modelUsed: result.model,
        tokenUsage: result.tokenUsage,
      });
    } catch (groqErr: unknown) {
      if (isMcqGeminiConfigured()) {
        try {
          return await invokePersonalGemini();
        } catch (geminiErr: unknown) {
          throw mapPersonalGeminiMcqError(geminiErr);
        }
      }
      throw groqErr;
    }
  }

  // Optional Gemini fallback only when GROQ_API_KEY is absent & GEMINI_API_KEY is explicitly configured
  if (!isGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'Groq AI service is not configured on the server. Add GROQ_API_KEY in environment variables.'
    );
  }

  const ai = getGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    ...normalizedImages.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64Data,
      },
    })),
    { text: fullUserPrompt },
  ];
  const contents: ContentListUnion = { parts };

  const invokeWithTimeout = async () => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const callPromise = ai.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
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
      const mapped = mapGeminiError(err);
      if (mapped.statusCode === 401 || mapped.statusCode === 429) {
        throw mapped;
      }
      if (attempt === 1) throw mapped;
    }
  }

  if (!rawResponseText) {
    if (lastError) throw mapGeminiError(lastError);
    throw new AiProviderRequestError('AI provider returned an empty response. Please retry.', 502);
  }

  const parsed = extractJsonObjectFromText(rawResponseText) ?? {
    answerMarkdown: rawResponseText,
    spokenSummary: rawResponseText.replace(/[#*_`]/g, ' ').trim(),
    sourceClassification:
      params.verifiedSourcesUsed.length > 0
        ? 'mixed_verified_and_general'
        : 'general_knowledge_out_of_syllabus',
    isOutOfSyllabus: false,
  };

  return normalizeTeacherPayload({
    parsed,
    input: params,
    providerUsed: 'gemini',
    modelUsed: DEFAULT_GEMINI_MODEL,
  });
}
