import { GoogleGenAI } from '@google/genai';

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
