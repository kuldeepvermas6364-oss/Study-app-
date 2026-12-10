/**
 * Server-Side Admin Document OCR, PYQ Extraction & Repeated Question Clustering Service
 *
 * Uses Groq Free API (`GROQ_API_KEY`) primarily, with optional lazy Gemini fallback
 * only when `GROQ_API_KEY` is unset and `GEMINI_API_KEY` is explicitly present.
 */

import { GoogleGenAI } from '@google/genai';
import { ALLOWED_QUESTION_FORMATS } from '../../shared/domain/adminValidation.ts';
import type { QuestionFormat } from '../../shared/types/academic.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  callGroqChatCompletion,
  extractJsonObjectFromText,
  getActiveGroqModel,
  isGroqConfigured,
} from './groqAiService.ts';

function getLazyGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface OcrRequestParams {
  base64Data: string;
  mimeType: string;
  pageNumber?: number;
  languageHint?: string;
}

export interface OcrResult {
  readable: boolean;
  detectedLanguage?: string;
  text: string;
  note?: string;
  model?: string;
}

export async function extractTextWithGeminiOcr(params: OcrRequestParams): Promise<OcrResult> {
  const { base64Data, mimeType, pageNumber = 1, languageHint } = params;
  const prompt = `Perform OCR on this academic document page (page ${pageNumber}). ${
    languageHint ? `Language hint: ${languageHint}.` : ''
  } Extract all visible text accurately, preserving mathematical formulas, headings, bullet points, and structure in Markdown format. If the image is blurry, unreadable, or not an educational document, set readable to false and explain why in note. Return ONLY a JSON object with structure: { "readable": boolean, "detectedLanguage": string, "text": string, "note": string }`;

  if (isGroqConfigured()) {
    const res = await callGroqChatCompletion({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
            { type: 'text', text: prompt },
          ],
        },
      ],
      hasVisionAttachment: true,
      expectJsonObject: false,
    });
    const parsed = extractJsonObjectFromText(res.rawText);
    if (parsed) {
      return {
        readable: typeof parsed.readable === 'boolean' ? parsed.readable : true,
        detectedLanguage:
          typeof parsed.detectedLanguage === 'string'
            ? parsed.detectedLanguage
            : languageHint || 'en',
        text: typeof parsed.text === 'string' ? parsed.text : res.rawText,
        note: typeof parsed.note === 'string' ? parsed.note : undefined,
        model: res.model,
      };
    }
    return {
      readable: true,
      detectedLanguage: languageHint || 'en',
      text: res.rawText,
      model: res.model,
    };
  }

  const ai = getLazyGeminiClient();
  if (!ai) {
    throw new AiConfigurationMissingError('OCR requires GROQ_API_KEY configured on the server.');
  }

  const modelName = 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model: modelName,
    contents: [
      { inlineData: { mimeType, data: base64Data } },
      { text: prompt },
    ],
    config: { responseMimeType: 'application/json' },
  });

  const responseText = response.text ?? '{}';
  try {
    const parsed = JSON.parse(responseText) as Record<string, unknown>;
    return {
      readable: typeof parsed.readable === 'boolean' ? parsed.readable : true,
      detectedLanguage:
        typeof parsed.detectedLanguage === 'string'
          ? parsed.detectedLanguage
          : languageHint || 'en',
      text: typeof parsed.text === 'string' ? parsed.text : responseText,
      note: typeof parsed.note === 'string' ? parsed.note : undefined,
      model: modelName,
    };
  } catch {
    return {
      readable: true,
      detectedLanguage: languageHint || 'en',
      text: responseText,
      model: modelName,
    };
  }
}

export function formatOcrError(err: unknown): { status: number; message: string } {
  if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
    return { status: err.statusCode, message: err.message };
  }
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
    return {
      status: 401,
      message: 'AI API key is invalid or missing. Please verify GROQ_API_KEY in server settings.',
    };
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return { status: 429, message: 'AI rate limit exceeded. Please try again shortly.' };
  }
  return { status: 500, message: `OCR extraction failed: ${message}` };
}

export interface ExtractedPyqCandidate {
  questionText: string;
  questionFormat: QuestionFormat;
  options: string[];
  correctOptionIndex: number | null;
  marks: number;
  answerText: string;
  explanationText: string;
  difficulty: 'easy' | 'medium' | 'hard';
  language: string;
  chapterHint: string;
}

export async function extractPyqsFromPaperTextWithGemini(params: {
  paperText: string;
  boardName: string;
  classLevel: 10 | 12;
  subjectName: string;
  examYear: number;
  languageHint?: string;
}): Promise<{ candidates: ExtractedPyqCandidate[]; model: string }> {
  const prompt = `Extract exam questions cleanly from this ${params.boardName} Class ${params.classLevel} ${params.subjectName} (${params.examYear}) paper text.
Return ONLY JSON: { "candidates": [{ "questionText": string, "questionFormat": "mcq"|"very_short"|"short_answer"|"long_answer"|"numerical"|"case_study", "options": string[], "correctOptionIndex": number|null, "marks": number, "answerText": string, "explanationText": string, "difficulty": "easy"|"medium"|"hard", "language": string, "chapterHint": string }] }.
Only include real questions visible in the text. Do not invent answers not in text (leave answerText empty if absent).
Language hint: ${params.languageHint || 'English'}.

PAPER TEXT:
${params.paperText.slice(0, 24000)}`;

  let raw: { candidates?: unknown[] } = {};
  let usedModel = getActiveGroqModel();

  if (isGroqConfigured()) {
    const res = await callGroqChatCompletion({
      messages: [
        { role: 'system', content: 'You extract structured exam questions into strict JSON objects only.' },
        { role: 'user', content: prompt },
      ],
      expectJsonObject: true,
    });
    usedModel = res.model;
    raw = (extractJsonObjectFromText(res.rawText) ?? {}) as { candidates?: unknown[] };
  } else {
    const ai = getLazyGeminiClient();
    if (!ai) {
      throw new AiConfigurationMissingError('PYQ extraction requires GROQ_API_KEY configured on the server.');
    }
    usedModel = 'gemini-4-hydrogen';
    const response = await ai.models.generateContent({
      model: usedModel,
      contents: [{ text: prompt }],
      config: { responseMimeType: 'application/json' },
    });
    raw = JSON.parse(response.text ?? '{}') as { candidates?: unknown[] };
  }

  const list = Array.isArray(raw.candidates) ? raw.candidates : [];
  const validFormats = new Set<string>(ALLOWED_QUESTION_FORMATS);
  const candidates: ExtractedPyqCandidate[] = list
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      const qText = typeof r.questionText === 'string' ? r.questionText.trim() : '';
      if (qText.length < 5) return null;
      const fmtRaw = typeof r.questionFormat === 'string' ? r.questionFormat : 'short_answer';
      const questionFormat: QuestionFormat = validFormats.has(fmtRaw)
        ? (fmtRaw as QuestionFormat)
        : 'short_answer';
      const options = Array.isArray(r.options) ? r.options.map(String).filter(Boolean).slice(0, 6) : [];
      const diffRaw = typeof r.difficulty === 'string' ? r.difficulty : 'medium';
      const difficulty: 'easy' | 'medium' | 'hard' =
        diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';
      return {
        questionText: qText.slice(0, 3900),
        questionFormat,
        options,
        correctOptionIndex:
          typeof r.correctOptionIndex === 'number' && Number.isInteger(r.correctOptionIndex)
            ? r.correctOptionIndex
            : null,
        marks: Math.max(1, Math.min(20, Math.round(Number(r.marks) || 2))),
        answerText: typeof r.answerText === 'string' ? r.answerText.trim().slice(0, 3900) : '',
        explanationText: typeof r.explanationText === 'string' ? r.explanationText.trim().slice(0, 3900) : '',
        difficulty,
        language: typeof r.language === 'string' ? r.language : params.languageHint || 'English',
        chapterHint: typeof r.chapterHint === 'string' ? r.chapterHint.trim().slice(0, 120) : '',
      };
    })
    .filter((x): x is ExtractedPyqCandidate => x !== null);

  return { candidates, model: usedModel };
}

export async function suggestRepeatedQuestionGroupsWithGemini(params: {
  subjectName: string;
  pyqs: Array<{
    id: string;
    examYear: number;
    marks: number;
    chapterId: string;
    questionText: string;
  }>;
}): Promise<{
  suggestions: Array<{
    category: 'exact_repeat' | 'similar_wording' | 'repeated_concept';
    canonicalConceptTitle: string;
    linkedPyqIds: string[];
    rationale: string;
  }>;
  model: string;
}> {
  const validIds = new Set(params.pyqs.map((q) => q.id));
  const prompt = `Analyze these verified ${params.subjectName} board exam PYQs and identify strictly separated clusters under 3 categories: "exact_repeat", "similar_wording", "repeated_concept". Each cluster must reference at least 2 distinct IDs from the provided list.
Return ONLY JSON: { "suggestions": [{ "category": "exact_repeat"|"similar_wording"|"repeated_concept", "canonicalConceptTitle": string, "linkedPyqIds": string[], "rationale": string }] }.

PYQS:
${JSON.stringify(params.pyqs.slice(0, 120))}`;

  let raw: { suggestions?: unknown[] } = {};
  let usedModel = getActiveGroqModel();

  if (isGroqConfigured()) {
    const res = await callGroqChatCompletion({
      messages: [
        { role: 'system', content: 'You group repeated exam questions into strict JSON clusters only.' },
        { role: 'user', content: prompt },
      ],
      expectJsonObject: true,
    });
    usedModel = res.model;
    raw = (extractJsonObjectFromText(res.rawText) ?? {}) as { suggestions?: unknown[] };
  } else {
    const ai = getLazyGeminiClient();
    if (!ai) {
      throw new AiConfigurationMissingError(
        'Repeated question clustering requires GROQ_API_KEY configured on the server.'
      );
    }
    usedModel = 'gemini-4-hydrogen';
    const response = await ai.models.generateContent({
      model: usedModel,
      contents: [{ text: prompt }],
      config: { responseMimeType: 'application/json' },
    });
    raw = JSON.parse(response.text ?? '{}') as { suggestions?: unknown[] };
  }

  const list = Array.isArray(raw.suggestions) ? raw.suggestions : [];
  const suggestions = list
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      const catRaw = r.category;
      const category: 'exact_repeat' | 'similar_wording' | 'repeated_concept' =
        catRaw === 'exact_repeat' || catRaw === 'similar_wording' ? catRaw : 'repeated_concept';
      const linkedPyqIds = Array.isArray(r.linkedPyqIds)
        ? Array.from(new Set(r.linkedPyqIds.map(String).filter((id) => validIds.has(id))))
        : [];
      const canonicalConceptTitle =
        typeof r.canonicalConceptTitle === 'string' ? r.canonicalConceptTitle.trim() : '';
      if (!canonicalConceptTitle || linkedPyqIds.length < 2) return null;
      return {
        category,
        canonicalConceptTitle: canonicalConceptTitle.slice(0, 200),
        linkedPyqIds,
        rationale: typeof r.rationale === 'string' ? r.rationale.trim().slice(0, 500) : '',
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return { suggestions, model: usedModel };
}
