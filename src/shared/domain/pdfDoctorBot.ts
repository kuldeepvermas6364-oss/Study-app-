/**
 * Pure domain logic for VidyaSetu PDF Auto-Doctor & Model Paper / PYQ Classifier Bot.
 * - Classifies PDF errors into auto_fix vs auto_delete vs manual_protected.
 * - Detects Board, Class (10/12), Exam Year (English & Devanagari digits),
 *   Paper Category (Model Paper vs PYQ vs Study PDF), Language, and Subject
 *   scoped accurately by board & class level.
 */

import type { AcademicStream, EducationBoard, Subject } from '../types/academic.ts';
import type { PdfErrorCode, PdfErrorDisposition } from '../types/pdfErrors.ts';

export type DetectedPaperCategory = 'model_paper' | 'pyq' | 'study_pdf';

export interface PdfClassificationResult {
  boardId: string | null;
  classLevel: 10 | 12 | null;
  streamId: string | null;
  subjectId: string | null;
  subjectName: string | null;
  examYear: number | null;
  category: DetectedPaperCategory;
  examName: string;
  language: 'Hindi' | 'English' | 'Bilingual';
  confidence: 'high' | 'medium' | 'low';
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

export function normalizeDigits(input: string): string {
  return input.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

/**
 * Strips medium / language phrases so "Hindi Medium" in "Physics Model Paper Hindi Medium"
 * doesn't falsely match Hindi as the subject.
 */
function stripMediumPhrases(text: string): string {
  return text
    .replace(/\b(hindi|english|bilingual)\s*[-_/]?\s*medium\b/gi, ' ')
    .replace(/\bmedium\s*[-_:]?\s*(hindi|english)\b/gi, ' ')
    .replace(/\bin\s+(hindi|english)\b/gi, ' ')
    .replace(/(हिंदी|हिन्दी|अंग्रेजी|अंग्रेज़ी)\s*माध्यम/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SUBJECT_ALIASES: ReadonlyArray<readonly string[]> = [
  ['mathematics', 'maths', 'math', 'ganit', 'गणित'],
  ['science', 'vigyan', 'विज्ञान'],
  ['social science', 'social studies', 'sst', 'samajik vigyan', 'सामाजिक विज्ञान', 'सामाजिक अध्ययन'],
  ['physics', 'bhautik vigyan', 'bhautik', 'bhautiki', 'भौतिक विज्ञान', 'भौतिकी', 'भौतिक'],
  ['chemistry', 'rasayan vigyan', 'rasayan', 'रसायन विज्ञान', 'रसायन'],
  ['biology', 'bio', 'jeev vigyan', 'jeev', 'जीव विज्ञान'],
  ['hindi', 'hindee', 'samanya hindi', 'sahityik hindi', 'सामान्य हिंदी', 'साहित्यिक हिंदी', 'हिंदी', 'हिन्दी'],
  ['english', 'angreji', 'अंग्रेजी', 'अंग्रेज़ी'],
  ['history', 'itihas', 'इतिहास'],
  ['geography', 'bhugol', 'भूगोल'],
  ['economics', 'arthshastra', 'अर्थशास्त्र'],
  ['sanskrit', 'संस्कृत'],
  ['civics', 'political science', 'nagrik shastra', 'rajniti vigyan', 'नागरिक शास्त्र', 'राजनीति विज्ञान'],
  ['accountancy', 'accounts', 'accounting', 'lekhashastra', 'लेखाशास्त्र'],
  ['business studies', 'vyavsay adhyayan', 'व्यवसाय अध्ययन'],
  ['computer science', 'computer', 'कंप्यूटर'],
  ['sociology', 'samajshastra', 'समाजशास्त्र'],
  ['home science', 'grih vigyan', 'गृह विज्ञान'],
  ['drawing', 'fine art', 'kala', 'चित्रकला', 'कला'],
  ['agriculture', 'krishi', 'कृषि'],
];

function matchesTerm(haystack: string, term: string): boolean {
  const kw = term.toLowerCase().trim();
  if (!kw) return false;
  if (/^[a-z0-9\s]+$/.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_-]+');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
  }
  return haystack.includes(kw);
}

export function detectPdfYear(text?: string | null): number | null {
  if (!text) return null;
  const normalized = normalizeDigits(text);
  const matches = normalized.match(/\b(199\d|20[0-3]\d)\b/g);
  if (!matches || matches.length === 0) return null;
  const validYears = matches
    .map(Number)
    .filter((yr) => yr >= 1995 && yr <= 2035);
  if (validYears.length === 0) return null;
  // Prefer the latest realistic exam year in range (e.g., "2024-2025" -> 2025)
  return Math.max(...validYears);
}

export function detectClassLevel(text?: string | null): 10 | 12 | null {
  if (!text) return null;
  const normalized = normalizeDigits(text).toLowerCase();
  const has12 =
    /\b(class[\s_-]*12|12th|xii|inter(?:mediate)?)\b/i.test(normalized) ||
    /(कक्षा[\s_-]*12|बारहवीं|इंटरमीडिएट)/.test(normalized);
  const has10 =
    /\b(class[\s_-]*10|10th|high[\s_-]*school|matric)\b/i.test(normalized) ||
    /(कक्षा[\s_-]*10|दसवीं|हाईस्कूल)/.test(normalized);
  if (has12 && !has10) return 12;
  if (has10 && !has12) return 10;
  return null;
}

export function detectBoardId(
  text: string | null | undefined,
  boards: EducationBoard[],
  fallbackBoardId?: string | null
): string | null {
  if (boards.length === 0) return fallbackBoardId ?? null;
  const normalized = normalizeDigits(text || '').toLowerCase();

  const boardMatchers: Array<{ test: RegExp; codes: string[] }> = [
    {
      test: /(up[\s_-]*board|upmsp|uttar[\s_-]*pradesh|यूपी[\s_-]*बोर्ड|उत्तर[\s_-]*प्रदेश)/i,
      codes: ['up', 'upmsp', 'up_board'],
    },
    {
      test: /(cbse|central[\s_-]*board|सीबीएसई)/i,
      codes: ['cbse'],
    },
    {
      test: /(bihar[\s_-]*board|bseb|बिहार[\s_-]*बोर्ड)/i,
      codes: ['bseb', 'bihar'],
    },
    {
      test: /(mp[\s_-]*board|mpbse|एमपी[\s_-]*बोर्ड)/i,
      codes: ['mp', 'mpbse'],
    },
  ];

  for (const matcher of boardMatchers) {
    if (matcher.test.test(normalized)) {
      const hit = boards.find((b) => {
        const hay = `${b.id} ${b.code} ${b.name}`.toLowerCase();
        return matcher.codes.some((c) => matchesTerm(hay, c));
      });
      if (hit) return hit.id;
    }
  }

  for (const board of boards) {
    if (
      (board.code && matchesTerm(normalized, board.code)) ||
      (board.name && matchesTerm(normalized, board.name))
    ) {
      return board.id;
    }
  }

  if (fallbackBoardId && boards.some((b) => b.id === fallbackBoardId)) {
    return fallbackBoardId;
  }

  const upBoard = boards.find((b) => /up|upmsp/i.test(`${b.id} ${b.code} ${b.name}`));
  return upBoard?.id ?? boards[0]?.id ?? null;
}

export function detectPaperCategory(
  text?: string | null,
  studyCategory?: string | null
): DetectedPaperCategory {
  const cat = (studyCategory || '').toLowerCase().trim();
  const normalized = normalizeDigits(text || '').toLowerCase();

  if (
    cat === 'model_paper' ||
    cat === 'sample_paper' ||
    /(model[\s_-]*paper|sample[\s_-]*paper|guess[\s_-]*paper|practice[\s_-]*paper|expected[\s_-]*paper|pre[\s_-]*board|half[\s_-]*yearly|mock[\s_-]*test|मॉडल[\s_-]*पेपर|सैंपल[\s_-]*पेपर|अनुमानित|प्री[\s_-]*बोर्ड|अर्धवार्षिक)/i.test(
      normalized
    )
  ) {
    return 'model_paper';
  }

  if (
    cat === 'pyq' ||
    cat === 'previous_papers' ||
    /(pyq|previous[\s_-]*year|old[\s_-]*paper|question[\s_-]*paper|board[\s_-]*paper|board[\s_-]*exam|solved[\s_-]*paper|unsolved[\s_-]*paper|annual[\s_-]*exam|compartment|प्रश्न[\s_-]*पत्र|पुराने[\s_-]*प्रश्न|पुराना[\s_-]*पेपर|पिछले[\s_-]*वर्ष|हल[\s_-]*सहित)/i.test(
      normalized
    ) ||
    (detectPdfYear(normalized) !== null &&
      /(up[\s_-]*board|upmsp|cbse|bihar|class[\s_-]*(10|12)|10th|12th|\b\d{3}\s*[a-z]{2}\b)/i.test(
        normalized
      ))
  ) {
    return 'pyq';
  }

  return 'study_pdf';
}

export function detectPdfLanguage(
  text?: string | null,
  matchedSubject?: Subject | null
): 'Hindi' | 'English' | 'Bilingual' {
  const raw = (text || '').toLowerCase();
  if (/(bilingual|both[\s_-]*medium|hindi\s*&\s*english|द्विभाषी)/i.test(raw)) {
    return 'Bilingual';
  }
  if (/(hindi[\s_-]*medium|in[\s_-]*hindi|हिंदी[\s_-]*माध्यम|हिन्दी[\s_-]*माध्यम)/i.test(raw)) {
    return 'Hindi';
  }
  if (/(english[\s_-]*medium|in[\s_-]*english)/i.test(raw)) {
    return 'English';
  }
  if (/[\u0900-\u097F]/.test(raw)) {
    return 'Hindi';
  }
  if (matchedSubject?.medium) {
    const m = matchedSubject.medium.toLowerCase();
    if (m.includes('hindi')) return 'Hindi';
    if (m.includes('bilingual')) return 'Bilingual';
  }
  return 'English';
}

function scoreSubjectMatch(cleanedText: string, subject: Subject): number {
  const name = (subject.name || '').toLowerCase().trim();
  const code = (subject.code || '').toLowerCase().replace(/\s*\d+$/g, '').trim();

  // Longer / more specific subject names get higher score so "Social Science" beats "Science"
  if (name && name.length >= 3 && matchesTerm(cleanedText, name)) {
    return 100 + name.length;
  }
  if (code && code.length >= 3 && matchesTerm(cleanedText, code)) {
    return 80 + code.length;
  }

  let bestAliasScore = 0;
  for (const group of SUBJECT_ALIASES) {
    const subjectInGroup = group.some(
      (alias) =>
        (name && matchesTerm(name, alias)) || (code ? matchesTerm(code, alias) : false)
    );
    if (!subjectInGroup) continue;

    for (const alias of group) {
      if (matchesTerm(cleanedText, alias)) {
        // Multi-word aliases (e.g. "social science", "home science") outrank single-word ("science")
        const specificity = 40 + alias.length;
        if (specificity > bestAliasScore) {
          bestAliasScore = specificity;
        }
      }
    }
  }
  return bestAliasScore;
}

export function detectScopedSubject(params: {
  text: string | null | undefined;
  subjects: Subject[];
  boardId?: string | null;
  classLevel?: 10 | 12 | null;
  streamId?: string | null;
}): Subject | null {
  const { text, subjects, boardId, classLevel, streamId } = params;
  if (!text || subjects.length === 0) return null;

  const cleaned = stripMediumPhrases(normalizeDigits(text)).toLowerCase();
  if (!cleaned) return null;

  const candidatePools: Subject[][] = [];
  if (boardId && classLevel && streamId) {
    candidatePools.push(
      subjects.filter(
        (s) => s.boardId === boardId && s.classLevel === classLevel && s.streamId === streamId
      )
    );
  }
  if (boardId && classLevel) {
    candidatePools.push(
      subjects.filter((s) => s.boardId === boardId && s.classLevel === classLevel)
    );
  }
  if (classLevel) {
    candidatePools.push(subjects.filter((s) => s.classLevel === classLevel));
  }
  if (boardId) {
    candidatePools.push(subjects.filter((s) => s.boardId === boardId));
  }
  candidatePools.push(subjects);

  for (const pool of candidatePools) {
    if (pool.length === 0) continue;
    let bestSubject: Subject | null = null;
    let bestScore = 0;
    let tie = false;

    for (const subject of pool) {
      const score = scoreSubjectMatch(cleaned, subject);
      if (score > bestScore) {
        bestScore = score;
        bestSubject = subject;
        tie = false;
      } else if (score > 0 && score === bestScore && bestSubject && bestSubject.id !== subject.id) {
        // Check if both are genuinely distinct subjects with same exact score
        if (bestSubject.name.toLowerCase() !== subject.name.toLowerCase()) {
          tie = true;
        }
      }
    }

    if (bestSubject && bestScore > 0 && !tie) {
      return bestSubject;
    }
  }

  return null;
}

export function resolveStreamIdForSubject(params: {
  subject: Subject | null;
  streams: AcademicStream[];
  boardId: string | null;
  classLevel: 10 | 12 | null;
  fallbackStreamId?: string | null;
}): string | null {
  const { subject, streams, boardId, classLevel, fallbackStreamId } = params;
  if (subject?.streamId) return subject.streamId;
  if (fallbackStreamId && streams.some((s) => s.id === fallbackStreamId)) {
    return fallbackStreamId;
  }
  const matching = streams.find(
    (s) =>
      (!boardId || s.boardId === boardId) &&
      (!classLevel || s.classLevel === classLevel)
  );
  return matching?.id ?? streams[0]?.id ?? null;
}

export function classifyPdfMetadata(params: {
  title?: string | null;
  fileName?: string | null;
  studyCategory?: string | null;
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  existingBoardId?: string | null;
  existingClassLevel?: number | null;
  existingStreamId?: string | null;
}): PdfClassificationResult {
  const combined = `${params.title || ''} ${params.fileName || ''}`.trim();
  const detectedClass =
    detectClassLevel(combined) ??
    (params.existingClassLevel === 10 || params.existingClassLevel === 12
      ? params.existingClassLevel
      : null);
  const detectedBoard = detectBoardId(combined, params.boards, params.existingBoardId);
  const examYear = detectPdfYear(combined);
  const category = detectPaperCategory(combined, params.studyCategory);

  const matchedSubject = detectScopedSubject({
    text: combined,
    subjects: params.subjects,
    boardId: detectedBoard,
    classLevel: detectedClass,
    streamId: params.existingStreamId,
  });

  const finalClassLevel =
    detectedClass ??
    (matchedSubject?.classLevel === 10 || matchedSubject?.classLevel === 12
      ? matchedSubject.classLevel
      : null);
  const finalBoardId = matchedSubject?.boardId ?? detectedBoard;
  const finalStreamId = resolveStreamIdForSubject({
    subject: matchedSubject,
    streams: params.streams,
    boardId: finalBoardId,
    classLevel: finalClassLevel,
    fallbackStreamId: params.existingStreamId,
  });

  const language = detectPdfLanguage(combined, matchedSubject);
  const examName =
    category === 'model_paper'
      ? 'Model Paper'
      : category === 'pyq'
      ? 'Board Question Paper'
      : 'Study PDF';

  let confidence: 'high' | 'medium' | 'low' = 'low';
  if (matchedSubject && examYear && finalClassLevel) {
    confidence = 'high';
  } else if (matchedSubject || (examYear && category !== 'study_pdf')) {
    confidence = 'medium';
  }

  return {
    boardId: finalBoardId,
    classLevel: finalClassLevel,
    streamId: finalStreamId,
    subjectId: matchedSubject?.id ?? null,
    subjectName: matchedSubject?.name ?? null,
    examYear,
    category,
    examName,
    language,
    confidence,
  };
}

export function classifyPdfErrorDisposition(
  code: PdfErrorCode,
  httpStatus?: number
): PdfErrorDisposition {
  switch (code) {
    case 'DRAFT_OR_RESTRICTED':
      return 'auto_fix';
    case 'ASSET_NOT_FOUND':
    case 'CHUNKS_MISSING':
    case 'RENDER_OR_CORRUPT_ERROR':
      return 'auto_delete';
    case 'UPSTREAM_STORAGE_ERROR':
      return httpStatus === 404 || httpStatus === 410 ? 'auto_delete' : 'manual_protected';
    case 'CLOUDINARY_PDF_BLOCKED':
    case 'NETWORK_ERROR':
    case 'UNKNOWN_ERROR':
    default:
      return 'manual_protected';
  }
}

export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  // %PDF-
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}
