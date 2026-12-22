/**
 * Speech Preparation & Multilingual (Hindi / Devanagari + English) TTS Formatting
 * Produces spoken representations WITHOUT altering original educational text.
 */

import type { OcrPageExtraction } from '../types/academic.ts';
import type { ReadingPreference } from '../types/accessibility.ts';

export type SpeechSegmentKind =
  | 'title'
  | 'chapter_heading'
  | 'section_heading'
  | 'paragraph'
  | 'list'
  | 'table'
  | 'math'
  | 'diagram'
  | 'unreadable_page';

export interface SpeechSegment {
  id: string;
  index: number;
  total: number;
  kind: SpeechSegmentKind;
  label: string;
  /** Original untouched educational text */
  displayText: string;
  /** Pronunciation-optimized text strictly for SpeechSynthesis */
  spokenText: string;
  languageHint: 'hi-IN' | 'en-IN';
  pageNumber?: number;
}

export interface VoiceResolutionResult {
  selectedVoiceName?: string;
  selectedLang: string;
  fallbackUsed: boolean;
  notice: string;
}

const DEVANAGARI_RE = /[\u0900-\u097F]/g;
const LATIN_RE = /[A-Za-z]/g;

/**
 * Detects whether a block of text is predominantly Hindi (Devanagari) or English,
 * preserving mixed technical English terms cleanly inside Hindi sentences.
 */
export function detectSpeechLanguage(
  text: string,
  fallback: 'en-IN' | 'hi-IN' = 'en-IN'
): 'hi-IN' | 'en-IN' {
  const nfc = text.normalize('NFC');
  const devMatches = nfc.match(DEVANAGARI_RE)?.length ?? 0;
  const latMatches = nfc.match(LATIN_RE)?.length ?? 0;

  if (devMatches === 0 && latMatches === 0) return fallback;
  // If significant Devanagari characters exist (e.g. Hindi with English technical nouns), prefer hi-IN.
  if (devMatches >= 4 && devMatches * 1.4 >= latMatches) {
    return 'hi-IN';
  }
  if (fallback === 'hi-IN' && devMatches > 0) {
    return 'hi-IN';
  }
  return 'en-IN';
}

const SUBSCRIPT_DIGITS: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
};

/**
 * Builds a clean spoken string from educational prose, math, chemical formulas,
 * Hindi Devanagari text, danda punctuation, and tables—while keeping original text untouched.
 */
export function buildSpokenRepresentation(
  originalText: string,
  languageHint?: 'hi-IN' | 'en-IN'
): string {
  const nfc = originalText.normalize('NFC').trim();
  if (!nfc) return '';

  const lang = languageHint ?? detectSpeechLanguage(nfc, 'en-IN');
  const isHindi = lang === 'hi-IN';

  let spoken = nfc
    // Strip visual Markdown symbols cleanly without changing underlying words
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    // Natural pause for Hindi Devanagari danda (।) and double danda (॥)
    .replace(/॥/g, '. ')
    .replace(/।/g, '. ');

  // Common chemical formulas (spoken naturally without corrupting element names)
  spoken = spoken
    .replace(/\bH[₂2]SO[₄4]\b/g, isHindi ? 'सल्फ्यूरिक अम्ल H 2 S O 4' : 'H 2 S O 4')
    .replace(/\bH[₂2]O\b/g, isHindi ? 'जल H 2 O' : 'H 2 O')
    .replace(/\bCO[₂2]\b/g, 'C O 2')
    .replace(/\bNH[₃3]\b/g, 'N H 3')
    .replace(/\bCH[₄4]\b/g, 'C H 4')
    .replace(/\bO[₂2]\b/g, 'O 2')
    .replace(/\bN[₂2]\b/g, 'N 2')
    .replace(/\bNaCl\b/g, 'Na Cl');

  // Subscript digits
  spoken = spoken.replace(/[₀-₉]/g, (ch) => ` ${SUBSCRIPT_DIGITS[ch] ?? ch}`);

  // Superscripts & math/scientific operators
  spoken = spoken
    .replace(/²/g, isHindi ? ' वर्ग ' : ' squared ')
    .replace(/³/g, isHindi ? ' घन ' : ' cubed ')
    .replace(/ϵ₀|ε₀/g, isHindi ? ' एप्सिलॉन शून्य ' : ' epsilon zero ')
    .replace(/π/g, isHindi ? ' पाई ' : ' pi ')
    .replace(/θ/g, isHindi ? ' थीटा ' : ' theta ')
    .replace(/α/g, isHindi ? ' अल्फा ' : ' alpha ')
    .replace(/β/g, isHindi ? ' बीटा ' : ' beta ')
    .replace(/γ/g, isHindi ? ' गामा ' : ' gamma ')
    .replace(/Δ/g, isHindi ? ' डेल्टा ' : ' delta ')
    .replace(/λ/g, isHindi ? ' लैम्ब्डा ' : ' lambda ')
    .replace(/μ/g, isHindi ? ' म्यू ' : ' mu ')
    .replace(/Ω/g, isHindi ? ' ओम ' : ' ohm ')
    .replace(/°C\b/g, isHindi ? ' डिग्री सेल्सियस ' : ' degrees Celsius ')
    .replace(/°F\b/g, isHindi ? ' डिग्री फ़ारेनहाइट ' : ' degrees Fahrenheit ')
    .replace(/°/g, isHindi ? ' डिग्री ' : ' degrees ')
    .replace(/×/g, isHindi ? ' गुणा ' : ' multiplied by ')
    .replace(/÷/g, isHindi ? ' भाग ' : ' divided by ')
    .replace(/±/g, isHindi ? ' धन या ऋण ' : ' plus or minus ')
    .replace(/≠/g, isHindi ? ' बराबर नहीं है ' : ' is not equal to ')
    .replace(/≈/g, isHindi ? ' लगभग बराबर ' : ' approximately equals ')
    .replace(/≤/g, isHindi ? ' से कम या बराबर ' : ' less than or equal to ')
    .replace(/≥/g, isHindi ? ' से अधिक या बराबर ' : ' greater than or equal to ')
    .replace(/→|⟶/g, isHindi ? ' से बनता है ' : ' yields ')
    .replace(/⇌/g, isHindi ? ' उत्क्रमणीय अभिक्रिया ' : ' reversible reaction ')
    .replace(/∞/g, isHindi ? ' अनंत ' : ' infinity ')
    .replace(/√/g, isHindi ? ' वर्गमूल ' : ' square root of ')
    .replace(/%/g, isHindi ? ' प्रतिशत ' : ' percent ');

  // Equation equals surrounded by spaces/expressions
  spoken = spoken.replace(/\s=\s/g, isHindi ? ' बराबर ' : ' equals ');

  // Normalize excess spacing while retaining punctuation pauses
  return spoken.replace(/\s+/g, ' ').replace(/\s+([.,;?!])/g, '$1').trim();
}

function classifyBlockKind(
  block: string,
  index: number
): { kind: SpeechSegmentKind; label: string } {
  const trimmed = block.trim();
  if (/^\[Unreadable or blank page/i.test(trimmed)) {
    return { kind: 'unreadable_page', label: 'Unreadable Page Notice' };
  }
  if (/^#{1}\s+/.test(trimmed) || (index === 0 && trimmed.length < 100 && !/[.।]$/.test(trimmed))) {
    return { kind: 'title', label: 'Document Title' };
  }
  if (/^##\s*Page\s+\d+/i.test(trimmed) || /^Chapter\s+\d+/i.test(trimmed)) {
    return { kind: 'chapter_heading', label: 'Chapter / Page Heading' };
  }
  if (/^#{2,6}\s+/.test(trimmed)) {
    return { kind: 'section_heading', label: 'Section Heading' };
  }
  if (/^\|.+\|/m.test(trimmed)) {
    return { kind: 'table', label: 'Table Data' };
  }
  if (/^(?:Diagram\s+description|Diagram|Figure)/i.test(trimmed)) {
    return { kind: 'diagram', label: 'Diagram Description' };
  }
  if (/^\s*(?:[-*•]|\d+[.)])\s+/m.test(trimmed)) {
    return { kind: 'list', label: 'List Items' };
  }
  if (/[=×÷√πθϵε₀²³→⇌]/.test(trimmed) && trimmed.length < 220) {
    return { kind: 'math', label: 'Formula / Expression' };
  }
  return { kind: 'paragraph', label: 'Paragraph' };
}

function formatTableForSpeech(tableBlock: string): string {
  const lines = tableBlock
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\|[\s:-]+\|$/.test(l.replace(/\|/g, '|')));

  const rows = lines
    .filter((l) => !/^\|(?:\s*:?-+:?\s*\|)+$/.test(l))
    .map((line) =>
      line
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(', ')
    )
    .filter(Boolean);

  return rows.length > 0 ? `Table: ${rows.join('. Row: ')}.` : tableBlock;
}

function splitIntoChunks(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];

  // Split at sentence endings (supports English .?! and Hindi ।॥)
  const sentences = text.split(/(?<=[.?!।॥])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    if (sentence.length > maxChars) {
      if (current.trim()) {
        chunks.push(current.trim());
        current = '';
      }
      // Break long sentence cleanly by comma or word boundary
      let rest = sentence.trim();
      while (rest.length > maxChars) {
        let cut = rest.lastIndexOf(',', maxChars);
        if (cut < Math.floor(maxChars * 0.45)) {
          cut = rest.lastIndexOf(' ', maxChars);
        }
        if (cut < Math.floor(maxChars * 0.4)) cut = maxChars;
        chunks.push(rest.slice(0, cut + (rest[cut] === ',' ? 1 : 0)).trim());
        rest = rest.slice(cut + (rest[cut] === ',' ? 1 : 0)).trim();
      }
      if (rest) current = rest;
      continue;
    }

    if ((current ? current.length + 1 : 0) + sentence.length > maxChars) {
      if (current.trim()) chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [text];
}

/**
 * Parses educational notes, markdown, or page text into logical, chunked SpeechSegments
 * so long documents play reliably paragraph-by-paragraph with structural clarity.
 */
export function prepareSpeechSegments(
  rawText: string,
  options?: {
    title?: string;
    preferredLang?: 'en-IN' | 'hi-IN';
    mode?: ReadingPreference;
    maxCharsPerSegment?: number;
    pageNumber?: number;
  }
): SpeechSegment[] {
  const maxChars = Math.max(120, Math.min(800, options?.maxCharsPerSegment ?? 240));
  const preferredLang = options?.preferredLang ?? 'en-IN';
  const mode = options?.mode ?? 'structured_sections';
  const normalized = rawText.normalize('NFC').replace(/\r\n/g, '\n').trim();

  const rawBlocks: string[] = [];
  if (options?.title?.trim()) {
    const titleTrim = options.title.trim();
    if (!normalized.toLowerCase().startsWith(titleTrim.toLowerCase())) {
      rawBlocks.push(`# ${titleTrim}`);
    }
  }

  if (normalized) {
    const splitBlocks = normalized
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
    rawBlocks.push(...splitBlocks);
  }

  const prelim: Array<Omit<SpeechSegment, 'index' | 'total'>> = [];
  let seq = 0;

  rawBlocks.forEach((block, blockIdx) => {
    const { kind, label } = classifyBlockKind(block, blockIdx);
    const displayClean = block.replace(/^#{1,6}\s+/, '').trim();
    const langHint = detectSpeechLanguage(displayClean, preferredLang);
    const preformattedForSpeech =
      kind === 'table' ? formatTableForSpeech(block) : block;

    const chunks = splitIntoChunks(displayClean, maxChars);
    const spokenChunks =
      kind === 'table'
        ? splitIntoChunks(preformattedForSpeech, maxChars)
        : chunks;

    const count = Math.max(chunks.length, spokenChunks.length);
    for (let i = 0; i < count; i += 1) {
      const disp = chunks[i] ?? chunks[chunks.length - 1] ?? displayClean;
      const rawSpoken = spokenChunks[i] ?? disp;
      const spokenBody = buildSpokenRepresentation(rawSpoken, langHint);
      const headingPrefix =
        mode === 'structured_sections' && i === 0 && (kind === 'section_heading' || kind === 'chapter_heading')
          ? `${langHint === 'hi-IN' ? 'अनुभाग: ' : ''}`
          : '';
      seq += 1;
      prelim.push({
        id: `seg-${options?.pageNumber ?? 0}-${seq}`,
        kind,
        label: count > 1 ? `${label} (${i + 1}/${count})` : label,
        displayText: disp,
        spokenText: `${headingPrefix}${spokenBody}`.trim(),
        languageHint: langHint,
        pageNumber: options?.pageNumber,
      });
    }
  });

  const total = prelim.length;
  return prelim.map((seg, idx) => ({
    ...seg,
    index: idx,
    total,
  }));
}

/**
 * Prepares ordered page-by-page SpeechSegments from OCR results without fabricating missing pages.
 */
export function prepareOcrPagesSpeechSegments(
  pages: OcrPageExtraction[] | undefined,
  fallbackExtractedText: string,
  options?: {
    title?: string;
    preferredLang?: 'en-IN' | 'hi-IN';
  }
): SpeechSegment[] {
  const preferredLang = options?.preferredLang ?? 'en-IN';
  if (Array.isArray(pages) && pages.length > 0) {
    const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
    const combined: Array<Omit<SpeechSegment, 'index' | 'total'>> = [];

    if (options?.title?.trim()) {
      const langHint = detectSpeechLanguage(options.title, preferredLang);
      combined.push({
        id: 'ocr-title',
        kind: 'title',
        label: 'Document Title',
        displayText: options.title.trim(),
        spokenText: buildSpokenRepresentation(options.title.trim(), langHint),
        languageHint: langHint,
      });
    }

    for (const page of sorted) {
      if (!page.readable || !page.text.trim()) {
        const msg =
          page.note?.trim() ||
          `Readable text is unavailable on page ${page.pageNumber}. Use the visual page view or request an administrator OCR review.`;
        combined.push({
          id: `ocr-page-${page.pageNumber}-unreadable`,
          kind: 'unreadable_page',
          label: `Page ${page.pageNumber} — Unreadable`,
          displayText: `Page ${page.pageNumber}: ${msg}`,
          spokenText: `Page ${page.pageNumber}. ${msg}`,
          languageHint: preferredLang,
          pageNumber: page.pageNumber,
        });
        continue;
      }

      const pageLang =
        page.language.toLowerCase().includes('hindi') || page.language.toLowerCase().startsWith('hi')
          ? 'hi-IN'
          : detectSpeechLanguage(page.text, preferredLang);

      const pageSegs = prepareSpeechSegments(`## Page ${page.pageNumber}\n\n${page.text}`, {
        preferredLang: pageLang,
        pageNumber: page.pageNumber,
      });
      pageSegs.forEach((s) => {
        combined.push({
          id: s.id,
          kind: s.kind,
          label: `Page ${page.pageNumber} · ${s.label}`,
          displayText: s.displayText,
          spokenText: s.spokenText,
          languageHint: s.languageHint,
          pageNumber: page.pageNumber,
        });
      });
    }

    const total = combined.length;
    return combined.map((item, idx) => ({ ...item, index: idx, total }));
  }

  if (fallbackExtractedText.trim()) {
    return prepareSpeechSegments(fallbackExtractedText, {
      title: options?.title,
      preferredLang,
    });
  }

  return [];
}

function detectVoiceGenderHint(nameLower: string): 'male' | 'female' | 'unknown' {
  if (
    nameLower.includes('swara') ||
    nameLower.includes('neerja') ||
    nameLower.includes('kavya') ||
    nameLower.includes('veena') ||
    nameLower.includes('lekha') ||
    nameLower.includes('heera') ||
    nameLower.includes('kalpana') ||
    nameLower.includes('priya') ||
    nameLower.includes('ananya') ||
    nameLower.includes('aditi') ||
    nameLower.includes('kajal') ||
    nameLower.includes('raveena') ||
    nameLower.includes('zira') ||
    nameLower.includes('aria') ||
    nameLower.includes('jenny') ||
    nameLower.includes('sonia') ||
    nameLower.includes('libby') ||
    nameLower.includes('samantha') ||
    nameLower.includes('victoria') ||
    nameLower.includes('karen') ||
    nameLower.includes('tessa') ||
    nameLower.includes('moira') ||
    nameLower.includes('uk english female') ||
    nameLower.includes('female')
  ) {
    return 'female';
  }
  if (
    nameLower.includes('madhur') ||
    nameLower.includes('prabhat') ||
    nameLower.includes('rishi') ||
    nameLower.includes('hemant') ||
    nameLower.includes('arjun') ||
    nameLower.includes('ravi') ||
    nameLower.includes('daniel') ||
    nameLower.includes('david') ||
    nameLower.includes('george') ||
    nameLower.includes('oliver') ||
    nameLower.includes('guy') ||
    nameLower.includes('ryan') ||
    nameLower.includes('uk english male') ||
    nameLower.includes('male')
  ) {
    return 'male';
  }
  return 'unknown';
}

function scoreVoiceQuality(
  voice: { name: string; lang: string },
  requestedLang: 'en-IN' | 'hi-IN',
  genderPreference?: 'male' | 'female' | 'auto'
): number {
  const nameLower = voice.name.toLowerCase();
  const langLower = voice.lang.toLowerCase();
  const reqLower = requestedLang.toLowerCase();
  const baseLang = reqLower.slice(0, 2);

  let score = 0;

  // Locale match
  if (langLower === reqLower) score += 100;
  else if (langLower.startsWith(baseLang)) score += 70;
  else if (langLower === 'en-in') score += 55;
  else if (langLower === 'hi-in') score += 50;
  else if (langLower === 'en-gb') score += 35;
  else if (langLower.startsWith('en')) score += 25;

  // Prefer Neural / Online / Natural / Google / Apple enhanced voices
  if (nameLower.includes('natural')) score += 45;
  if (nameLower.includes('neural')) score += 40;
  if (nameLower.includes('online')) score += 35;
  if (nameLower.includes('google')) score += 30;
  if (nameLower.includes('premium') || nameLower.includes('enhanced')) score += 28;
  if (
    nameLower.includes('swara') ||
    nameLower.includes('madhur') ||
    nameLower.includes('neerja') ||
    nameLower.includes('prabhat') ||
    nameLower.includes('kavya') ||
    nameLower.includes('rishi') ||
    nameLower.includes('veena') ||
    nameLower.includes('lekha') ||
    nameLower.includes('हिन्दी')
  ) {
    score += 32;
  }

  // Respect optional male/female preference strongly inside the matching locale
  if (genderPreference === 'male' || genderPreference === 'female') {
    const detected = detectVoiceGenderHint(nameLower);
    if (detected === genderPreference) score += 42;
    else if (detected !== 'unknown') score -= 36;
  }

  // Penalize robotic legacy synthesizers
  if (
    nameLower.includes('espeak') ||
    nameLower.includes('festival') ||
    nameLower.includes('mbrola') ||
    nameLower.includes('flite') ||
    nameLower.includes('compact')
  ) {
    score -= 60;
  }
  if (nameLower.includes('microsoft david') || nameLower.includes('microsoft zira') || nameLower.includes('microsoft ravi')) {
    score -= 18;
  }

  return score;
}

/**
 * Selects the best installed SpeechSynthesis voice with explicit graceful fallback
 * so missing Hindi/regional voices never crash or stay silent without explanation.
 * Prioritizes Natural/Neural/Online/Google Indian voices over robotic legacy voices.
 */
export function selectBestSpeechVoice(
  voices: Array<{ name: string; lang: string }>,
  requestedLang: 'en-IN' | 'hi-IN',
  preferredVoiceLabel?: string,
  options?: { genderPreference?: 'male' | 'female' | 'auto' }
): VoiceResolutionResult {
  const genderPref = options?.genderPreference;

  if (voices.length === 0) {
    return {
      selectedLang: requestedLang,
      fallbackUsed: true,
      notice: `No system speech voices were enumerated yet; using browser default speech synthesis for ${requestedLang}.`,
    };
  }

  if (
    preferredVoiceLabel &&
    preferredVoiceLabel !== 'System Default (Academic)'
  ) {
    const exactPref = voices.find((v) => v.name === preferredVoiceLabel);
    if (exactPref) {
      return {
        selectedVoiceName: exactPref.name,
        selectedLang: exactPref.lang,
        fallbackUsed: false,
        notice: `Using selected voice: ${exactPref.name} (${exactPref.lang}).`,
      };
    }
  }

  const reqLower = requestedLang.toLowerCase();
  const baseLang = reqLower.slice(0, 2);

  const exactLocales = voices
    .filter((v) => v.lang.toLowerCase() === reqLower)
    .sort((a, b) => scoreVoiceQuality(b, requestedLang, genderPref) - scoreVoiceQuality(a, requestedLang, genderPref));
  if (exactLocales.length > 0) {
    const best = exactLocales[0];
    return {
      selectedVoiceName: best.name,
      selectedLang: best.lang,
      fallbackUsed: false,
      notice: `Using device voice: ${best.name} (${best.lang}).`,
    };
  }

  const baseMatches = voices
    .filter((v) => v.lang.toLowerCase().startsWith(baseLang))
    .sort((a, b) => scoreVoiceQuality(b, requestedLang, genderPref) - scoreVoiceQuality(a, requestedLang, genderPref));
  if (baseMatches.length > 0) {
    const best = baseMatches[0];
    return {
      selectedVoiceName: best.name,
      selectedLang: best.lang,
      fallbackUsed: true,
      notice: `Exact ${requestedLang} voice unavailable; using closest ${best.lang} voice (${best.name}).`,
    };
  }

  const englishFallbacks = voices
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => scoreVoiceQuality(b, requestedLang, genderPref) - scoreVoiceQuality(a, requestedLang, genderPref));
  const chosen = englishFallbacks[0] ?? voices[0];
  return {
    selectedVoiceName: chosen.name,
    selectedLang: chosen.lang,
    fallbackUsed: true,
    notice:
      requestedLang === 'hi-IN'
        ? `No Hindi (hi-IN) TTS voice is installed on this device. Falling back to ${chosen.name} (${chosen.lang}).`
        : `Requested ${requestedLang} voice unavailable. Falling back to ${chosen.name} (${chosen.lang}).`,
  };
}
