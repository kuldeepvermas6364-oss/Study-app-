/**
 * Server-Side Multilingual OCR, Diagram Accessibility & Visual Solver Service
 *
 * Primary provider: Groq Vision (`qwen/qwen3.8-27b`) / Groq Text (`GROQ_MODEL`).
 * Falls back to Gemini only when GROQ_API_KEY is unset and GEMINI_API_KEY is explicitly configured.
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
  isAnyAiConfigured,
  isGeminiConfigured,
  isGroqConfigured,
} from './aiTeacherService.ts';
import {
  callGroqChatCompletion,
  extractJsonObjectFromText,
  type GroqMessageContentPart,
} from './groqAiService.ts';
import {
  generateScannerStructuredWithPersonalGemini,
  isMcqGeminiConfigured,
} from './personalMcqGeminiService.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const REQUEST_TIMEOUT_MS = 35_000;

function getScannerGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiConfigurationMissingError(
      'Scanner OCR & visual solver require GROQ_API_KEY configured on the server.'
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
      'AI API key is invalid or unauthorized. Please check server configuration.',
      401,
      'AI_KEY_INVALID'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return new AiProviderRequestError(
      'AI rate limit or quota reached. Please wait briefly and retry.',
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
    readable: { type: Type.BOOLEAN },
    unreadableReason: { type: Type.STRING },
    detectedLanguage: { type: Type.STRING },
    contentKind: { type: Type.STRING },
    confidenceScore: { type: Type.NUMBER },
    extractedText: { type: Type.STRING },
    accessibleImageDescription: { type: Type.STRING },
    diagramComponents: { type: Type.ARRAY, items: { type: Type.STRING } },
    diagramRelationships: { type: Type.ARRAY, items: { type: Type.STRING } },
    formulasAndEquations: { type: Type.ARRAY, items: { type: Type.STRING } },
    stepByStepSolution: { type: Type.ARRAY, items: { type: Type.STRING } },
    finalAnswer: { type: Type.STRING },
    examImportantPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    limitationsNote: { type: Type.STRING },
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
    questionType: { type: Type.STRING },
    observedFromImage: { type: Type.ARRAY, items: { type: Type.STRING } },
    ambiguousSymbols: { type: Type.ARRAY, items: { type: Type.STRING } },
    stepByStepSolution: { type: Type.ARRAY, items: { type: Type.STRING } },
    finalAnswer: { type: Type.STRING },
    diagramSpatialDescription: { type: Type.STRING },
    chemistryReactionBreakdown: { type: Type.STRING },
    accessibleSpokenSummary: { type: Type.STRING },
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

async function callScannerStructured(params: {
  systemInstruction: string;
  schema: Schema;
  jsonTemplateDescription: string;
  images: Array<{ base64Data: string; mimeType: string }>;
  promptText: string;
}): Promise<Record<string, unknown>> {
  if (isGroqConfigured()) {
    const hasImages = params.images.length > 0;
    const systemPrompt = `${params.systemInstruction}\n\nOUTPUT FORMAT (VALID JSON OBJECT ONLY):\n${params.jsonTemplateDescription}`;
    const userContent: string | GroqMessageContentPart[] = hasImages
      ? [
          ...params.images.map((img) => ({
            type: 'image_url' as const,
            image_url: { url: `data:${img.mimeType};base64,${img.base64Data}` },
          })),
          { type: 'text' as const, text: params.promptText },
        ]
      : params.promptText;

    try {
      const result = await callGroqChatCompletion({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        hasVisionAttachment: hasImages,
        expectJsonObject: !hasImages,
      });

      const parsed = extractJsonObjectFromText(result.rawText);
      if (parsed) return parsed;
      return {
        readable: true,
        extractedText: result.rawText,
        accessibleImageDescription: result.rawText,
        answerMarkdown: result.rawText,
        accessibleSpokenSummary: result.rawText.replace(/[#*_`]/g, ' '),
        observedFromImage: [],
        stepByStepSolution: [result.rawText],
        finalAnswer: '',
      };
    } catch (groqErr: unknown) {
      if (isMcqGeminiConfigured()) {
        const geminiRes = await generateScannerStructuredWithPersonalGemini({
          systemInstruction: params.systemInstruction,
          promptText: params.promptText,
          images: params.images,
          jsonTemplateDescription: params.jsonTemplateDescription,
        });
        const parsed = extractJsonObjectFromText(geminiRes.rawText);
        if (parsed) return parsed;
      }
      throw groqErr;
    }
  }

  if (isMcqGeminiConfigured()) {
    const geminiRes = await generateScannerStructuredWithPersonalGemini({
      systemInstruction: params.systemInstruction,
      promptText: params.promptText,
      images: params.images,
      jsonTemplateDescription: params.jsonTemplateDescription,
    });
    const parsed = extractJsonObjectFromText(geminiRes.rawText);
    if (parsed) return parsed;
  }

  if (!isGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'Live OCR & visual solver require GROQ_API_KEY configured on the server.'
    );
  }

  const ai = getScannerGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    ...params.images.map((img) => ({
      inlineData: { mimeType: img.mimeType, data: img.base64Data },
    })),
    { text: params.promptText },
  ];
  const contents: ContentListUnion = { parts };

  const invokeOnce = async () => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const callPromise = ai.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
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
      const mapped = mapGeminiError(err);
      if (mapped.statusCode === 401 || mapped.statusCode === 429) {
        throw mapped;
      }
      if (attempt === 1) throw mapped;
    }
  }

  if (!rawText) {
    if (lastError) throw mapGeminiError(lastError);
    throw new AiProviderRequestError('Scanner AI returned an empty response.', 502);
  }

  const parsed = extractJsonObjectFromText(rawText);
  if (!parsed) {
    throw new AiProviderRequestError('Scanner AI returned malformed JSON.', 502);
  }
  return parsed;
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
  if (!isAnyAiConfigured() && !isMcqGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'Live OCR requires MY_PERSONAL_AI or GROQ_API_KEY configured on the server.'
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

  const parsed = await callScannerStructured({
    systemInstruction,
    schema: OCR_PAGE_SCHEMA,
    jsonTemplateDescription:
      '{ "readable": boolean, "unreadableReason": string, "detectedLanguage": "English"|"Hindi"|"Bilingual", "contentKind": "printed_text"|"handwritten_notes"|"mathematics"|"chemistry"|"diagram"|"question_paper"|"mixed", "confidenceScore": number, "extractedText": string, "accessibleImageDescription": string, "diagramComponents": string[], "diagramRelationships": string[], "formulasAndEquations": string[], "stepByStepSolution": string[], "finalAnswer": string, "examImportantPoints": string[], "limitationsNote": string }',
    images: [{ base64Data: params.base64Data, mimeType: params.mimeType }],
    promptText: prompt,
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
  if (!isAnyAiConfigured() && !isMcqGeminiConfigured()) {
    throw new AiConfigurationMissingError(
      'AI Visual Solver requires MY_PERSONAL_AI or GROQ_API_KEY configured on the server.'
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

  const parsed = await callScannerStructured({
    systemInstruction,
    schema: VISUAL_SOLVE_SCHEMA,
    jsonTemplateDescription:
      '{ "readable": boolean, "unreadableReason": string, "inferredSubject": string, "inferredChapter": string, "questionType": "mathematics"|"physics"|"chemistry"|"diagram"|"theory"|"other", "observedFromImage": string[], "ambiguousSymbols": string[], "stepByStepSolution": string[], "finalAnswer": string, "diagramSpatialDescription": string, "chemistryReactionBreakdown": string, "accessibleSpokenSummary": string, "answerMarkdown": string, "limitations": string }',
    images: params.images.slice(0, 4).map((img) => ({
      base64Data: img.base64Data,
      mimeType: img.mimeType,
    })),
    promptText: textParts,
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
