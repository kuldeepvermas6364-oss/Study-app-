/**
 * Admin MCQ Generator powered by DuckDuckGo Web Search + Groq Free AI (or Gemini fallback)
 *
 * Generates structured, editable MCQ drafts for the Admin Practice Tests Question Builder
 * grounded in live DuckDuckGo web search snippets when enabled.
 */

import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import type { DifficultyLevel } from '../../shared/types/academic.ts';
import {
  isAnyAiConfigured,
  isGeminiConfigured,
  isGroqConfigured,
} from './aiTeacherService.ts';
import {
  formatDuckDuckGoGroundingBlock,
  searchDuckDuckGo,
  type DuckDuckGoEngine,
  type DuckDuckGoSearchResult,
} from './duckduckgoService.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  callGroqChatCompletion,
  extractJsonObjectFromText,
  getActiveGroqModel,
  type GroqTokenUsage,
} from './groqAiService.ts';

export interface GeneratedAdminMcqDraft {
  questionText: string;
  options: [string, string, string, string] | string[];
  correctOptionIndex: number;
  explanation: string;
  topicName: string;
  difficulty: DifficultyLevel;
  marks: number;
}

export interface GenerateAdminMcqsParams {
  topic: string;
  boardName?: string;
  classLevel?: number;
  subjectName?: string;
  chapterTitle?: string;
  count?: number;
  difficulty?: DifficultyLevel;
  language?: 'en' | 'hi';
  useWebSearch?: boolean;
  selectedModel?: string;
  fetchImpl?: typeof fetch;
}

export interface GenerateAdminMcqsResult {
  mcqs: GeneratedAdminMcqDraft[];
  webSearchUsed: boolean;
  searchQuery: string;
  searchEngine: DuckDuckGoEngine;
  sources: DuckDuckGoSearchResult[];
  providerUsed: 'groq' | 'gemini';
  modelUsed: string;
  tokenUsage?: GroqTokenUsage;
}

const ADMIN_MCQ_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    mcqs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctOptionIndex: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
          topicName: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          marks: { type: Type.INTEGER },
        },
        required: ['questionText', 'options', 'correctOptionIndex', 'explanation'],
      },
    },
  },
  required: ['mcqs'],
};

export function buildAdminMcqSearchQuery(params: {
  topic: string;
  boardName?: string;
  classLevel?: number;
  subjectName?: string;
  chapterTitle?: string;
}): string {
  return [
    params.topic.trim(),
    params.subjectName?.trim(),
    params.chapterTitle?.trim(),
    params.classLevel ? `Class ${params.classLevel}` : '',
    params.boardName?.trim(),
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function resolveCorrectOptionIndex(
  rawItem: Record<string, unknown>,
  options: string[]
): number {
  const numIdx = Number(rawItem.correctOptionIndex);
  if (Number.isInteger(numIdx) && numIdx >= 0 && numIdx < options.length) {
    return numIdx;
  }

  const rawAnswer =
    typeof rawItem.correctAnswer === 'string'
      ? rawItem.correctAnswer.trim()
      : typeof rawItem.answer === 'string'
      ? rawItem.answer.trim()
      : '';

  if (rawAnswer) {
    const letterMatch = rawAnswer.match(/^([A-D])(?:[).:\s]|$)/i);
    if (letterMatch) {
      const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < options.length) return idx;
    }
    const lowerAnswer = rawAnswer.toLowerCase();
    const exactIdx = options.findIndex((o) => o.toLowerCase() === lowerAnswer);
    if (exactIdx >= 0) return exactIdx;
    const partialIdx = options.findIndex(
      (o) => o.toLowerCase().includes(lowerAnswer) || lowerAnswer.includes(o.toLowerCase())
    );
    if (partialIdx >= 0) return partialIdx;
  }

  return 0;
}

export function normalizeGeneratedMcqItems(
  rawPayload: unknown,
  defaults: {
    fallbackTopic?: string;
    fallbackDifficulty?: DifficultyLevel;
    defaultMarks?: number;
    maxItems?: number;
  } = {}
): GeneratedAdminMcqDraft[] {
  const obj =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
      ? (rawPayload as Record<string, unknown>)
      : null;

  const list = Array.isArray(rawPayload)
    ? rawPayload
    : Array.isArray(obj?.mcqs)
    ? obj.mcqs
    : Array.isArray(obj?.questions)
    ? obj.questions
    : [];

  const maxItems = Math.max(1, Math.min(10, defaults.maxItems ?? 10));
  const fallbackDiff: DifficultyLevel =
    defaults.fallbackDifficulty === 'easy' || defaults.fallbackDifficulty === 'hard'
      ? defaults.fallbackDifficulty
      : 'medium';

  const normalized: GeneratedAdminMcqDraft[] = [];

  for (const entry of list) {
    if (normalized.length >= maxItems) break;
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;

    const questionText =
      typeof item.questionText === 'string'
        ? item.questionText.trim()
        : typeof item.question === 'string'
        ? item.question.trim()
        : '';
    if (questionText.length < 5) continue;

    const rawOptions = Array.isArray(item.options)
      ? item.options
          .filter((o): o is string => typeof o === 'string')
          .map((o) => o.replace(/^[A-D][).:\-]\s+/i, '').trim())
          .filter(Boolean)
      : [];

    // Deduplicate options while preserving order
    const uniqueOptions: string[] = [];
    const seen = new Set<string>();
    for (const opt of rawOptions) {
      const key = opt.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueOptions.push(opt);
      }
      if (uniqueOptions.length >= 4) break;
    }

    if (uniqueOptions.length < 2) continue;

    const correctOptionIndex = resolveCorrectOptionIndex(item, uniqueOptions);
    const explanation =
      typeof item.explanation === 'string' && item.explanation.trim()
        ? item.explanation.trim()
        : `Correct option is ${String.fromCharCode(65 + correctOptionIndex)}: ${uniqueOptions[correctOptionIndex]}.`;

    const rawDiff = typeof item.difficulty === 'string' ? item.difficulty.toLowerCase().trim() : '';
    const difficulty: DifficultyLevel =
      rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard'
        ? (rawDiff as DifficultyLevel)
        : fallbackDiff;

    const rawMarks = Number(item.marks ?? defaults.defaultMarks ?? 1);
    const marks = Number.isFinite(rawMarks) ? Math.max(1, Math.min(10, Math.round(rawMarks))) : 1;

    const topicName =
      typeof item.topicName === 'string' && item.topicName.trim()
        ? item.topicName.trim().slice(0, 120)
        : (defaults.fallbackTopic ?? 'General Topic').slice(0, 120);

    normalized.push({
      questionText,
      options: uniqueOptions,
      correctOptionIndex,
      explanation,
      topicName,
      difficulty,
      marks,
    });
  }

  return normalized;
}

export async function generateAdminMcqsWithSearch(
  params: GenerateAdminMcqsParams
): Promise<GenerateAdminMcqsResult> {
  if (!isAnyAiConfigured()) {
    throw new AiConfigurationMissingError(
      'AI MCQ generation requires GROQ_API_KEY (or GEMINI_API_KEY) configured on the server.'
    );
  }

  const cleanTopic = params.topic.trim().slice(0, 260);
  if (cleanTopic.length < 3) {
    throw new AiProviderRequestError('Please enter a topic or search query (min 3 characters).', 400);
  }

  const count = Math.max(1, Math.min(10, Math.round(params.count ?? 5)));
  const difficulty: DifficultyLevel =
    params.difficulty === 'easy' || params.difficulty === 'hard' ? params.difficulty : 'medium';
  const language: 'en' | 'hi' = params.language === 'hi' ? 'hi' : 'en';
  const useWebSearch = params.useWebSearch !== false;

  const searchQuery = buildAdminMcqSearchQuery({
    topic: cleanTopic,
    boardName: params.boardName,
    classLevel: params.classLevel,
    subjectName: params.subjectName,
    chapterTitle: params.chapterTitle,
  });

  let sources: DuckDuckGoSearchResult[] = [];
  let searchEngine: DuckDuckGoEngine = 'none';
  let webSearchUsed = false;

  if (useWebSearch) {
    const searchRes = await searchDuckDuckGo({
      query: searchQuery,
      maxResults: 6,
      fetchImpl: params.fetchImpl,
    });
    sources = searchRes.results;
    searchEngine = searchRes.sourceEngine;
    webSearchUsed = searchRes.ok && sources.length > 0;
  }

  const webContextBlock = webSearchUsed
    ? formatDuckDuckGoGroundingBlock(searchQuery, sources)
    : 'No live web search snippets were attached; rely carefully on accurate NCERT / board textbook principles.';

  const langRule =
    language === 'hi'
      ? 'Write all questions, 4 options, and explanations in clear Hindi (Devanagari script), keeping standard scientific/mathematical symbols accurate.'
      : 'Write all questions, 4 options, and explanations in clear Indian board-exam English.';

  const systemPrompt = [
    'You are an expert Indian Board Exam & Competitive Test Paper Author.',
    `Generate exactly ${count} high-quality single-choice MCQs for ${params.boardName || 'CBSE'} Class ${params.classLevel || 12}${params.subjectName ? ` (${params.subjectName})` : ''}${params.chapterTitle ? ` · ${params.chapterTitle}` : ''}.`,
    `Target Topic / Query: "${cleanTopic}"`,
    `Difficulty Level: ${difficulty}`,
    langRule,
    'STRICT QUALITY RULES:',
    '1. Every MCQ must have exactly 4 plausible, distinct options without "A) / B)" prefixes inside the strings.',
    '2. Only ONE option must be unambiguously correct; verify formulas, units, dates, and laws against the DuckDuckGo web context when provided.',
    '3. Provide a crisp 1-3 sentence explanation explaining WHY the correct option works.',
    '4. Return STRICT JSON ONLY matching this exact schema:',
    '{"mcqs":[{"questionText":"...","options":["Option 1","Option 2","Option 3","Option 4"],"correctOptionIndex":0,"explanation":"...","topicName":"...","difficulty":"medium","marks":1}]}',
  ].join('\n');

  const userPrompt = `${webContextBlock}\n\nGenerate ${count} "${difficulty}" difficulty MCQs on "${cleanTopic}".`;

  if (isGroqConfigured()) {
    const result = await callGroqChatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      model: getActiveGroqModel(params.selectedModel, false),
      expectJsonObject: true,
      temperature: 0.35,
      maxTokens: 2800,
    });

    const parsed = extractJsonObjectFromText(result.rawText);
    const mcqs = normalizeGeneratedMcqItems(parsed, {
      fallbackTopic: cleanTopic,
      fallbackDifficulty: difficulty,
      defaultMarks: 1,
      maxItems: count,
    });

    if (mcqs.length === 0) {
      throw new AiProviderRequestError(
        'AI could not produce valid structured MCQs for this topic. Try refining the topic prompt.',
        502,
        'AI_PARSE_ERROR'
      );
    }

    return {
      mcqs,
      webSearchUsed,
      searchQuery,
      searchEngine,
      sources,
      providerUsed: 'groq',
      modelUsed: result.model,
      tokenUsage: result.tokenUsage,
    };
  }

  if (!isGeminiConfigured()) {
    throw new AiConfigurationMissingError('No AI provider key configured on server.');
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      responseSchema: ADMIN_MCQ_SCHEMA,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const rawText = (response.text ?? '').trim();
  const parsed = extractJsonObjectFromText(rawText);
  const mcqs = normalizeGeneratedMcqItems(parsed, {
    fallbackTopic: cleanTopic,
    fallbackDifficulty: difficulty,
    defaultMarks: 1,
    maxItems: count,
  });

  if (mcqs.length === 0) {
    throw new AiProviderRequestError('Gemini returned no valid structured MCQs. Please retry.', 502);
  }

  return {
    mcqs,
    webSearchUsed,
    searchQuery,
    searchEngine,
    sources,
    providerUsed: 'gemini',
    modelUsed: 'gemini-4-hydrogen',
  };
}
