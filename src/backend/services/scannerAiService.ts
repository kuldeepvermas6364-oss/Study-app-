/**
 * Server-Side Gemini Multilingual OCR, Diagram Accessibility & Visual Solver Service
 *
 * Uses @google/genai server-side exclusively with GEMINI_API_KEY from process.env.
 * Never returns simulated OCR or fake visual answers when configuration/API fails or image is unreadable.
 */

import { GoogleGenAI, ThinkingLevel, Type, type ContentListUnion, type Schema } from '@google/genai';
import { buildAccessibleScanSpeechScript } from '../../shared/domain/scanner.ts';
import type { AiLanguage } from '../../shared/types/ai.ts';
import type {
  ScanCaptureCategory,
  ScanContentKind,
  ScannedPageOcrResult,
  ScanVisualSolveResponse,
} from '../../shared/types/scanner.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  isGeminiConfigured,
} from './aiTeacherService.ts';

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const REQUEST_TIMEOUT_MS = 35000;

function getScannerGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiConfigurationMissingError(
      'Gemini AI OCR & visual solver require GEMINI_API_KEY configured on the server (Settings > Secrets).'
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

function mapProviderError(err: unknown): AiProviderRequestError {
  if (err instanceof AiConfigurationMissingError) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return new AiProviderRequestError(
      'Gemini API key is invalid or unauthorized. Please verify Settings > Secrets.',
      401,
      'AI_KEY_INVALID'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return new AiProviderRequestError(
      'Gemini rate limit or quota reached. Please wait briefly and retry.',
      429,
      'AI_RATE_LIMIT'
    );
  }
  if (msg.includes('TIMEOUT') || msg.includes('aborted')) {
    return new AiProviderRequestError(
      'Scanner OCR timed out after 35 seconds. Try cropping tighter or retrying this page.',
      504,
      'AI_TIMEOUT'
    );
  }
  return new AiProviderRequestError(`Scanner AI request failed: ${msg}`, 502, 'AI_UPSTREAM_ERROR');
}

const OCR_PAGE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    readable: {
      type: Type.BOOLEAN,
      description: 'True only if page text/diagram is genuinely legible. False if blurred, clipped, dark, or illegible.',
    },
    unreadableReason: {
      type: Type.STRING,
      description: 'If readable is false or partially unreadable, describe honestly why (blur, glare, cutoff, illegible handwriting).',
    },
    detectedLanguage: {
      type: Type.STRING,
      description: 'English, Hindi, or Bilingual.',
    },
    contentKind: {
      type: Type.STRING,
      description: 'One of: printed_text, handwritten_notes, mathematics, chemistry, diagram, question_paper, mixed.',
    },
    confidenceScore: {
      type: Type.NUMBER,
      description: 'Confidence from 0 to 100 reflecting true legibility.',
    },
    extractedText: {
      type: Type.STRING,
      description:
        'Accurate verbatim OCR preserving Hindi Devanagari, English, headings, numbered questions, lists, math operators, and chemistry formulas/arrows.',
    },
    accessibleImageDescription: {
      type: Type.STRING,
      description:
        'Blind-friendly full audio-ready description: content type, heading, visible content, labels, diagram structure, relationships, exam points.',
    },
    diagramComponents: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    diagramRelationships: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    formulasAndEquations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    stepByStepSolution: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    finalAnswer: {
      type: Type.STRING,
    },
    examImportantPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    limitationsNote: {
      type: Type.STRING,
      description: 'Honest note for any uncertain handwritten words, ambiguous symbols, or missing labels.',
    },
  },
  required: [
    'readable',
    'detectedLanguage',
    'contentKind',
    'confidenceScore',
    'extractedText',
    'accessibleImageDescription',
  ],
};

const VISUAL_SOLVE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    readable: { type: Type.BOOLEAN },
    unreadableReason: { type: Type.STRING },
    inferredSubject: { type: Type.STRING },
    inferredChapter: { type: Type.STRING },
    questionType: {
      type: Type.STRING,
      description: 'One of: mathematics, physics, chemistry, diagram, theory, other.',
    },
    observedFromImage: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Strictly what is visibly printed/written on the page.',
    },
    ambiguousSymbols: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Any cut-off exponents, illegible digits, missing reactants/conditions, or unclear symbols.',
    },
    stepByStepSolution: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    finalAnswer: { type: Type.STRING },
    diagramSpatialDescription: { type: Type.STRING },
    chemistryReactionBreakdown: { type: Type.STRING },
    accessibleSpokenSummary: {
      type: Type.STRING,
      description: 'Plain natural-speech explanation without Markdown symbols for blind/low-vision learners.',
    },
    answerMarkdown: { type: Type.STRING },
    limitations: { type: Type.STRING },
  },
  required: [
    'readable',
    'inferredSubject',
    'inferredChapter',
    'questionType',
    'observedFromImage',
    'stepByStepSolution',
    'finalAnswer',
    'accessibleSpokenSummary',
    'answerMarkdown',
  ],
};

async function callGeminiStructured(params: {
  systemInstruction: string;
  schema: Schema;
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
}): Promise<Record<string, unknown>> {
  const ai = getScannerGeminiClient();
  const contents: ContentListUnion = { parts: params.parts };

  const invokeOnce = async () => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const callPromise = ai.models.generateContent({
        model: DEFAULT_MODEL,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.schema,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error('TIMEOUT: Scanner request exceeded 35 seconds'));
        }, REQUEST_TIMEOUT_MS);
      });
      return await Promise.race([callPromise, timeoutPromise]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  };

  let rawText = '';
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await invokeOnce();
      rawText = (response.text ?? '').trim();
      if (rawText) break;
    } catch (err: unknown) {
      lastError = err;
      const mapped = mapProviderError(err);
      if (mapped.statusCode === 401 || mapped.statusCode === 429) {
        throw mapped;
      }
      if (attempt === 1) throw mapped;
    }
  }

  if (!rawText) {
    if (lastError) throw mapProviderError(lastError);
    throw new AiProviderRequestError('Gemini returned an empty OCR response.', 502);
  }

  try {
    return JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new AiProviderRequestError('Gemini OCR returned malformed JSON.', 502);
  }
}

function normalizeContentKind(raw: unknown): ScanContentKind {
  const allowed: ScanContentKind[] = [
    'printed_text',
    'handwritten_notes',
    'mathematics',
    'chemistry',
    'diagram',
    'question_paper',
    'mixed',
  ];
  return allowed.includes(raw as ScanContentKind) ? (raw as ScanContentKind) : 'mixed';
}

export async function extractAndDescribeScanPage(params: {
  base64Data: string;
  mimeType: string;
  pageNumber: number;
  category: ScanCaptureCategory;
  language: AiLanguage;
  boardName?: string;
  classLevel?: 10 | 12;
  subjectName?: string;
  chapterTitle?: string;
}): Promise<ScannedPageOcrResult> {
  if (!isGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'Live OCR requires GEMINI_API_KEY configured on the server (Settings > Secrets).'
    );
  }

  const targetLang = params.language === 'hi' ? 'Hindi (Devanagari)' : 'English';
  const systemInstruction = [
    'You are the VidyaSetu Multilingual OCR & Accessible Visual Education Reader for Indian Class 10 and Class 12 students.',
    'STRICT ACCURACY RULES:',
    '1. Extract text faithfully in Hindi Devanagari, English, or mixed Hindi+English. Preserve headings, paragraphs, numbered lists, question numbers, math powers/fractions/integrals/vectors/matrices, and chemistry formulas/arrows/charges.',
    '2. NEVER guess, hallucinate, or invent text that is blurred, cut off, dark, or illegible. If the page cannot be read reliably, set readable=false and give a clear unreadableReason.',
    '3. If most of the page is legible but some handwritten words or symbols are ambiguous, mark them clearly with [unclear: ...] in extractedText and explain them in limitationsNote.',
    '4. Always provide a rich blind-friendly accessibleImageDescription explaining layout, headings, diagram parts, spatial positions (top/bottom/left/right/connected arrows), labels, and key exam ideas.',
    `5. Write explanations and accessible descriptions primarily in ${targetLang} while preserving source text verbatim in extractedText.`,
  ].join('\n');

  const prompt = [
    `Page number: ${params.pageNumber}`,
    `Capture type selected by student: ${params.category.replace(/_/g, ' ')}`,
    params.boardName ? `Board: ${params.boardName}` : '',
    params.classLevel ? `Class: ${params.classLevel}` : '',
    params.subjectName ? `Subject: ${params.subjectName}` : '',
    params.chapterTitle ? `Chapter: ${params.chapterTitle}` : '',
    'Inspect this image carefully. Return structured OCR text, accessibility descriptions, diagram labels/relationships, formulas/equations, step-by-step explanation if a question or derivation is visible, and honest limitations.',
  ]
    .filter(Boolean)
    .join('\n');

  const parsed = await callGeminiStructured({
    systemInstruction,
    schema: OCR_PAGE_SCHEMA,
    parts: [
      {
        inlineData: {
          mimeType: params.mimeType,
          data: params.base64Data,
        },
      },
      { text: prompt },
    ],
  });

  const readable = typeof parsed.readable === 'boolean' ? parsed.readable : true;
  const extractedText = typeof parsed.extractedText === 'string' ? parsed.extractedText.trim() : '';
  const confidenceRaw = Number(parsed.confidenceScore ?? (readable ? 82 : 20));
  const confidenceScore = Number.isFinite(confidenceRaw)
    ? Math.max(0, Math.min(100, Math.round(confidenceRaw)))
    : readable
    ? 80
    : 20;

  const diagramComponents = Array.isArray(parsed.diagramComponents)
    ? parsed.diagramComponents.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const diagramRelationships = Array.isArray(parsed.diagramRelationships)
    ? parsed.diagramRelationships.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const formulasAndEquations = Array.isArray(parsed.formulasAndEquations)
    ? parsed.formulasAndEquations.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const stepByStepSolution = Array.isArray(parsed.stepByStepSolution)
    ? parsed.stepByStepSolution.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const examImportantPoints = Array.isArray(parsed.examImportantPoints)
    ? parsed.examImportantPoints.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];

  const limitationsNote =
    typeof parsed.limitationsNote === 'string' && parsed.limitationsNote.trim()
      ? parsed.limitationsNote.trim()
      : undefined;
  const unreadableReason =
    typeof parsed.unreadableReason === 'string' && parsed.unreadableReason.trim()
      ? parsed.unreadableReason.trim()
      : undefined;

  const status = !readable || extractedText.length === 0
    ? 'unreadable'
    : limitationsNote
    ? 'partial'
    : 'completed';

  const resultBase: ScannedPageOcrResult = {
    pageNumber: params.pageNumber,
    status,
    readable: readable && extractedText.length > 0,
    detectedLanguage:
      typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
        ? parsed.detectedLanguage.trim()
        : params.language === 'hi'
        ? 'Hindi'
        : 'English',
    contentKind: normalizeContentKind(parsed.contentKind),
    confidenceScore,
    originalExtractedText: extractedText,
    correctedText: extractedText,
    accessibleImageDescription:
      typeof parsed.accessibleImageDescription === 'string'
        ? parsed.accessibleImageDescription.trim()
        : '',
    diagramComponents,
    diagramRelationships,
    formulasAndEquations,
    stepByStepSolution,
    finalAnswer:
      typeof parsed.finalAnswer === 'string' && parsed.finalAnswer.trim()
        ? parsed.finalAnswer.trim()
        : undefined,
    examImportantPoints,
    limitationsNote,
    unreadableReason:
      unreadableReason || (!readable ? 'Image could not be read reliably. Please retake clearly.' : undefined),
    spokenScript: '',
  };

  resultBase.spokenScript = buildAccessibleScanSpeechScript(resultBase, params.language);
  return resultBase;
}

export async function solveScanQuestionWithGemini(params: {
  images: Array<{ base64Data: string; mimeType: string; pageNumber: number }>;
  correctedOcrText: string;
  studentQuestion?: string;
  language: AiLanguage;
  boardName?: string;
  classLevel: 10 | 12;
  subjectName?: string;
  chapterTitle?: string;
  groundingTextBlock?: string;
}): Promise<ScanVisualSolveResponse> {
  if (!isGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'AI Visual Solver requires GEMINI_API_KEY configured on the server (Settings > Secrets).'
    );
  }

  const targetLang = params.language === 'hi' ? 'Hindi (Devanagari)' : 'English';
  const systemInstruction = [
    'You are the VidyaSetu AI Visual Study Teacher for Class 10 & Class 12.',
    'STRICT SCIENTIFIC & EDUCATIONAL HONESTY:',
    '1. Clearly separate what is directly observed in the scanned image (`observedFromImage`) from your pedagogical explanation (`stepByStepSolution`).',
    '2. If math symbols, powers, fractions, handwritten digits, or chemistry reactants/reagents/conditions are missing, cut off, or ambiguous, list them explicitly in `ambiguousSymbols` and explain safely WITHOUT inventing missing reaction conditions or unprinted numbers.',
    '3. For diagrams, explain spatial layout, labeled parts, flow/arrows, and exam function clearly so a blind student gets the complete conceptual understanding.',
    '4. For calculations, show clear units, formulas, intermediate steps, and final verification.',
    `5. Respond in ${targetLang}. Keep accessibleSpokenSummary natural and free of Markdown formatting.`,
  ].join('\n');

  const textParts = [
    `Board: ${params.boardName || 'Selected Board'} | Class ${params.classLevel}`,
    params.subjectName ? `Selected Subject: ${params.subjectName}` : 'Subject: Infer from content',
    params.chapterTitle ? `Selected Chapter: ${params.chapterTitle}` : 'Chapter: Infer from content',
    params.groundingTextBlock ? `Verified VidyaSetu Grounding:\n${params.groundingTextBlock}` : '',
    params.correctedOcrText.trim()
      ? `OCR Extracted / Corrected Text:\n${params.correctedOcrText.trim()}`
      : '',
    params.studentQuestion?.trim()
      ? `Student Request:\n${params.studentQuestion.trim()}`
      : 'Explain and solve the scanned educational question, derivation, formula, or diagram step by step.',
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> =
    params.images.slice(0, 4).map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64Data,
      },
    }));
  parts.push({ text: textParts });

  const parsed = await callGeminiStructured({
    systemInstruction,
    schema: VISUAL_SOLVE_SCHEMA,
    parts,
  });

  const qTypeRaw = parsed.questionType;
  const questionType: ScanVisualSolveResponse['questionType'] =
    qTypeRaw === 'mathematics' ||
    qTypeRaw === 'physics' ||
    qTypeRaw === 'chemistry' ||
    qTypeRaw === 'diagram' ||
    qTypeRaw === 'theory'
      ? qTypeRaw
      : 'other';

  return {
    readable: typeof parsed.readable === 'boolean' ? parsed.readable : true,
    unreadableReason:
      typeof parsed.unreadableReason === 'string' && parsed.unreadableReason.trim()
        ? parsed.unreadableReason.trim()
        : undefined,
    inferredSubject:
      typeof parsed.inferredSubject === 'string' && parsed.inferredSubject.trim()
        ? parsed.inferredSubject.trim()
        : params.subjectName || 'General Academic',
    inferredChapter:
      typeof parsed.inferredChapter === 'string' && parsed.inferredChapter.trim()
        ? parsed.inferredChapter.trim()
        : params.chapterTitle || 'Scanned Topic',
    questionType,
    observedFromImage: Array.isArray(parsed.observedFromImage)
      ? parsed.observedFromImage.filter((s): s is string => typeof s === 'string')
      : [],
    ambiguousSymbols: Array.isArray(parsed.ambiguousSymbols)
      ? parsed.ambiguousSymbols.filter((s): s is string => typeof s === 'string')
      : [],
    stepByStepSolution: Array.isArray(parsed.stepByStepSolution)
      ? parsed.stepByStepSolution.filter((s): s is string => typeof s === 'string')
      : [],
    finalAnswer: typeof parsed.finalAnswer === 'string' ? parsed.finalAnswer.trim() : '',
    diagramSpatialDescription:
      typeof parsed.diagramSpatialDescription === 'string' && parsed.diagramSpatialDescription.trim()
        ? parsed.diagramSpatialDescription.trim()
        : undefined,
    chemistryReactionBreakdown:
      typeof parsed.chemistryReactionBreakdown === 'string' &&
      parsed.chemistryReactionBreakdown.trim()
        ? parsed.chemistryReactionBreakdown.trim()
        : undefined,
    accessibleSpokenSummary:
      typeof parsed.accessibleSpokenSummary === 'string'
        ? parsed.accessibleSpokenSummary.trim()
        : '',
    answerMarkdown:
      typeof parsed.answerMarkdown === 'string' ? parsed.answerMarkdown.trim() : '',
    limitations:
      typeof parsed.limitations === 'string' && parsed.limitations.trim()
        ? parsed.limitations.trim()
        : undefined,
    contentLabel: 'AI Visual Study Explanation (Cross-check with Verified Board Textbook)' as const,
    generatedAt: new Date().toISOString(),
  };
}
