import { GoogleGenAI } from '@google/genai';
import { ALLOWED_QUESTION_FORMATS } from '../../shared/domain/adminValidation.ts';
import type { QuestionFormat } from '../../shared/types/academic.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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
  const modelName = 'gemini-4-hydrogen';
  const { base64Data, mimeType, pageNumber = 1, languageHint } = params;

  const prompt = `Perform OCR on this academic document page (page ${pageNumber}). ${
    languageHint ? `Language hint: ${languageHint}.` : ''
  } Extract all visible text accurately, preserving mathematical formulas, headings, bullet points, and structure in Markdown format. If the image is blurry, unreadable, or not an educational document, set readable to false and explain why in note. Return a JSON object with structure: { "readable": boolean, "detectedLanguage": string, "text": string, "note": string }`;

  const response = await ai.models.generateContent({
    model: modelName,
    contents: [
      {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      },
      {
        text: prompt,
      },
    ],
    config: {
      responseMimeType: 'application/json',
    },
  });

  const responseText = response.text ?? '{}';
  try {
    const parsed = JSON.parse(responseText);
    return {
      readable: typeof parsed.readable === 'boolean' ? parsed.readable : true,
      detectedLanguage: parsed.detectedLanguage || languageHint || 'en',
      text: parsed.text || responseText,
      note: parsed.note,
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
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('API_KEY') || message.includes('PERMISSION_DENIED')) {
    return { status: 401, message: 'Gemini API key is invalid or missing. Please check Settings > Secrets.' };
  }
  if (message.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'Gemini rate limit exceeded. Please try again later.' };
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
  const modelName = 'gemini-4-hydrogen';
  const prompt = `Extract exam questions cleanly from this ${params.boardName} Class ${params.classLevel} ${params.subjectName} (${params.examYear}) paper text.
Return JSON: { "candidates": [{ "questionText": string, "questionFormat": "mcq"|"very_short"|"short_answer"|"long_answer"|"numerical"|"case_study", "options": string[], "correctOptionIndex": number|null, "marks": number, "answerText": string, "explanationText": string, "difficulty": "easy"|"medium"|"hard", "language": string, "chapterHint": string }] }.
Only include real questions visible in the text. Do not invent answers not in text (leave answerText empty if absent).
Language hint: ${params.languageHint || 'English'}.

PAPER TEXT:
${params.paperText.slice(0, 24000)}`;

  const response = await ai.models.generateContent({
    model: modelName,
    contents: [{ text: prompt }],
    config: { responseMimeType: 'application/json' },
  });

  const raw = JSON.parse(response.text ?? '{}') as { candidates?: unknown[] };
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

  return { candidates, model: modelName };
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
  const modelName = 'gemini-4-hydrogen';
  const validIds = new Set(params.pyqs.map((q) => q.id));
  const prompt = `Analyze these verified ${params.subjectName} board exam PYQs and identify strictly separated clusters under 3 categories: "exact_repeat", "similar_wording", "repeated_concept". Each cluster must reference at least 2 distinct IDs from the provided list.
Return JSON: { "suggestions": [{ "category": "exact_repeat"|"similar_wording"|"repeated_concept", "canonicalConceptTitle": string, "linkedPyqIds": string[], "rationale": string }] }.

PYQS:
${JSON.stringify(params.pyqs.slice(0, 120))}`;

  const response = await ai.models.generateContent({
    model: modelName,
    contents: [{ text: prompt }],
    config: { responseMimeType: 'application/json' },
  });

  const raw = JSON.parse(response.text ?? '{}') as { suggestions?: unknown[] };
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

  return { suggestions, model: modelName };
}

