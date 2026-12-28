import type {
  PdfDocument,
  PyqQuestion,
  QuestionPaper,
  StudyNote,
  Subject,
} from '../types/academic.ts';
import type { PublishedMediaAsset } from '../../services/apiClient.ts';

export const ALL_YEARS_KEY = 'All';
export const GENERAL_YEAR_KEY = 'All / General';
export const GENERAL_SUBJECT_ID = '__general__';

export type UnifiedPyqSourceType =
  | 'question'
  | 'paper'
  | 'pdf_document'
  | 'media_asset'
  | 'note';

export interface UnifiedPyqEntry {
  id: string;
  sourceType: UnifiedPyqSourceType;
  title: string;
  subtitle: string;
  yearKey: string;
  numericYear?: number;
  subjectId: string;
  chapterId?: string;
  marks?: number;
  difficulty?: string;
  language?: string;
  questionFormat?: string;
  pageCount?: number;
  pdfAssetId?: string;
  deliveryUrl?: string;
  mimeType?: string;
  searchHaystack: string;
  rawQuestion?: PyqQuestion;
  rawPaper?: QuestionPaper;
  rawPdfDoc?: PdfDocument;
  rawMediaAsset?: PublishedMediaAsset;
  rawNote?: StudyNote;
}

export interface SubjectPyqBucket {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  medium?: string;
  iconAssetId?: string;
  totalCount: number;
  questionCount: number;
  paperCount: number;
  pdfCount: number;
  fileCount: number;
  noteCount: number;
  availableYears: string[];
  itemsByYear: Map<string, UnifiedPyqEntry[]>;
  allItems: UnifiedPyqEntry[];
}

export interface PyqBankAggregate {
  subjects: SubjectPyqBucket[];
  totalPyqItems: number;
  allAvailableYears: string[];
  subjectLookup: Map<string, SubjectPyqBucket>;
}

const YEAR_REGEX = /\b(19\d{2}|20\d{2})\b/;
const PYQ_KEYWORDS = [
  'pyq',
  'previous year',
  'previous_papers',
  'previous paper',
  'old paper',
  'board exam',
  'board paper',
  'question paper',
  'sample paper',
  'model paper',
  'guess paper',
  'pre board',
  'pre-board',
  'half yearly',
  'annual exam',
  'final exam',
  'upmsp',
  'compartment',
  'solved paper',
  'unsolved paper',
  'paper',
  'प्रश्न पत्र',
  'पुराने प्रश्न',
  'पुराना पेपर',
  'मॉडल पेपर',
  'सैंपल पेपर',
  'प्री बोर्ड',
  'अर्धवार्षिक',
  'वार्षिक परीक्षा',
  'हल सहित',
  'पेपर',
];

const UP_BOARD_EXAM_NAME_RE =
  /\b(up[\s_-]*board|cbse|bihar[\s_-]*board|mp[\s_-]*board|class[\s_-]*(10|12)|10th|12th)\b/i;

const SUBJECT_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ['mathematics', 'maths', 'math', 'ganit', 'गणित'],
  ['hindi', 'hindee', 'हिंदी', 'हिन्दी', 'sahitya', 'साहित्य'],
  ['english', 'angreji', 'अंग्रेजी', 'अंग्रेज़ी'],
  ['physics', 'bhautik', 'bhautiki', 'भौतिक', 'भौतिकी'],
  ['chemistry', 'rasayan', 'रसायन'],
  ['biology', 'bio', 'jeev', 'जीव'],
  ['history', 'itihas', 'इतिहास'],
  ['geography', 'bhugol', 'भूगोल'],
  ['economics', 'arthshastra', 'अर्थशास्त्र'],
  ['sanskrit', 'संस्कृत'],
  ['civics', 'political science', 'political', 'nagrik', 'राजनीति'],
  ['accountancy', 'accounts', 'accounting', 'लेखाशास्त्र'],
  ['business studies', 'business', 'व्यवसाय'],
  ['computer science', 'computer', 'कंप्यूटर'],
  ['sociology', 'samajshastra', 'समाजशास्त्र'],
  ['home science', 'गृह विज्ञान'],
  ['drawing', 'fine art', 'कला'],
];

function matchesKeyword(haystack: string, keyword: string): boolean {
  const kw = keyword.toLowerCase().trim();
  if (!kw) return false;
  // Use word boundaries for ASCII terms (hyphens/underscores count as non-word in JS regex)
  if (/^[a-z0-9\s]+$/.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_-]+');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
  }
  return haystack.includes(kw);
}

/**
 * Attempts to infer the best matching published Subject ID from a title or filename.
 * Returns null if no unambiguous match is found among the provided subjects.
 */
export function inferSubjectIdFromText(
  text: string | null | undefined,
  subjects: Subject[]
): string | null {
  if (!text || subjects.length === 0) return null;
  const normalized = text.toLowerCase();
  const matchedIds = new Set<string>();

  for (const subject of subjects) {
    const name = (subject.name || '').toLowerCase().trim();
    const code = (subject.code || '').toLowerCase().trim();

    if (name && name.length >= 3 && matchesKeyword(normalized, name)) {
      matchedIds.add(subject.id);
      continue;
    }

    const codeBase = code.replace(/\s*\d+$/g, '').trim();
    if (codeBase && codeBase.length >= 3 && matchesKeyword(normalized, codeBase)) {
      matchedIds.add(subject.id);
      continue;
    }

    for (const group of SUBJECT_ALIAS_GROUPS) {
      const subjectInGroup = group.some(
        (alias) => matchesKeyword(name, alias) || (codeBase ? matchesKeyword(codeBase, alias) : false)
      );
      if (!subjectInGroup) continue;
      if (group.some((alias) => matchesKeyword(normalized, alias))) {
        matchedIds.add(subject.id);
        break;
      }
    }
  }

  if (matchedIds.size === 1) {
    return Array.from(matchedIds)[0]!;
  }
  return null;
}

/**
 * Extracts a valid 4-digit exam year (1990-2035) from text strings.
 */
export function extractYearFromText(text?: string | null): number | null {
  if (!text) return null;
  const match = text.match(YEAR_REGEX);
  if (!match) return null;
  const yr = Number(match[1]);
  if (yr >= 1990 && yr <= 2035) {
    return yr;
  }
  return null;
}

/**
 * Formats a numeric or detected year into a standardized Year Key string.
 */
export function resolveYearKey(explicitYear?: number | null, textCandidate?: string | null): {
  yearKey: string;
  numericYear?: number;
} {
  if (typeof explicitYear === 'number' && explicitYear >= 1990 && explicitYear <= 2035) {
    return { yearKey: String(explicitYear), numericYear: explicitYear };
  }
  const detected = extractYearFromText(textCandidate);
  if (detected) {
    return { yearKey: String(detected), numericYear: detected };
  }
  return { yearKey: GENERAL_YEAR_KEY };
}

/**
 * Checks if a note, document, or uploaded asset represents a Previous Year Question or Paper.
 */
export function isPyqTaggedEntity(params: {
  studyCategory?: string | null;
  title?: string | null;
  fileName?: string | null;
  description?: string | null;
}): boolean {
  const cat = (params.studyCategory || '').toLowerCase();
  if (
    cat === 'pyq' ||
    cat === 'previous_papers' ||
    cat === 'sample_paper' ||
    cat === 'model_paper'
  ) {
    return true;
  }
  const combined = `${params.title || ''} ${params.fileName || ''} ${params.description || ''}`.toLowerCase();
  if (PYQ_KEYWORDS.some((kw) => combined.includes(kw))) {
    return true;
  }
  // Also recognize board/class + 4-digit exam year titles like "UP Board Class 12 Hindi 2025 301 HA"
  if (YEAR_REGEX.test(combined) && UP_BOARD_EXAM_NAME_RE.test(combined)) {
    return true;
  }
  return false;
}

/**
 * Sorts Year Keys: Descending numeric years first (e.g. 2025, 2024, 2023), followed by 'All / General'.
 */
export function sortYearKeys(years: string[]): string[] {
  const numeric = years
    .filter((y) => y !== GENERAL_YEAR_KEY && y !== ALL_YEARS_KEY)
    .map(Number)
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => b - a)
    .map(String);

  const hasGeneral = years.includes(GENERAL_YEAR_KEY);
  return hasGeneral ? [...numeric, GENERAL_YEAR_KEY] : numeric;
}

/**
 * Aggregates all PYQ sources across curriculum & verified archives into a structured Subject -> Year hierarchy.
 */
export function aggregatePyqBank(params: {
  subjects: Subject[];
  questions?: PyqQuestion[];
  papers?: QuestionPaper[];
  pdfDocuments?: PdfDocument[];
  mediaAssets?: PublishedMediaAsset[];
  notes?: StudyNote[];
}): PyqBankAggregate {
  const {
    subjects,
    questions = [],
    papers = [],
    pdfDocuments = [],
    mediaAssets = [],
    notes = [],
  } = params;

  // Initialize subject buckets for all published subjects
  const subjectMap = new Map<string, SubjectPyqBucket>();
  for (const s of subjects) {
    subjectMap.set(s.id, {
      subjectId: s.id,
      subjectCode: s.code,
      subjectName: s.name,
      medium: s.medium,
      iconAssetId: s.iconAssetId,
      totalCount: 0,
      questionCount: 0,
      paperCount: 0,
      pdfCount: 0,
      fileCount: 0,
      noteCount: 0,
      availableYears: [],
      itemsByYear: new Map(),
      allItems: [],
    });
  }

  // Resolve best subject bucket: prefer explicit matching subjectId unless missing/unmapped
  // or text unambiguously names a different published subject.
  const getOrCreateBucket = (
    subjId?: string | null,
    textCandidate?: string | null
  ): SubjectPyqBucket => {
    const inferredId = inferSubjectIdFromText(textCandidate, subjects);
    if (subjId && subjectMap.has(subjId)) {
      if (inferredId && inferredId !== subjId) {
        const explicitSubject = subjects.find((s) => s.id === subjId);
        const explicitMatched = explicitSubject
          ? inferSubjectIdFromText(textCandidate, [explicitSubject]) !== null
          : false;
        if (!explicitMatched && subjectMap.has(inferredId)) {
          return subjectMap.get(inferredId)!;
        }
      }
      return subjectMap.get(subjId)!;
    }
    if (inferredId && subjectMap.has(inferredId)) {
      return subjectMap.get(inferredId)!;
    }
    if (!subjectMap.has(GENERAL_SUBJECT_ID)) {
      subjectMap.set(GENERAL_SUBJECT_ID, {
        subjectId: GENERAL_SUBJECT_ID,
        subjectCode: 'GEN',
        subjectName: 'General / Cross-Subject Papers',
        totalCount: 0,
        questionCount: 0,
        paperCount: 0,
        pdfCount: 0,
        fileCount: 0,
        noteCount: 0,
        availableYears: [],
        itemsByYear: new Map(),
        allItems: [],
      });
    }
    return subjectMap.get(GENERAL_SUBJECT_ID)!;
  };

  const addEntryToBucket = (bucket: SubjectPyqBucket, entry: UnifiedPyqEntry) => {
    bucket.allItems.push(entry);
    bucket.totalCount += 1;
    const yearList = bucket.itemsByYear.get(entry.yearKey) ?? [];
    yearList.push(entry);
    bucket.itemsByYear.set(entry.yearKey, yearList);
  };

  // 1. Process Verified Questions
  for (const q of questions) {
    const bucket = getOrCreateBucket(q.subjectId);
    bucket.questionCount += 1;
    const { yearKey, numericYear } = resolveYearKey(q.examYear, q.examName);
    addEntryToBucket(bucket, {
      id: `pyq-q-${q.id}`,
      sourceType: 'question',
      title: q.questionText.slice(0, 110) + (q.questionText.length > 110 ? '...' : ''),
      subtitle: `${q.marks} Marks · ${q.difficulty} · ${q.questionFormat.replace(/_/g, ' ')}`,
      yearKey,
      numericYear,
      subjectId: q.subjectId,
      chapterId: q.chapterId,
      marks: q.marks,
      difficulty: q.difficulty,
      language: q.language,
      questionFormat: q.questionFormat,
      searchHaystack: `${q.questionText} ${q.answerText || ''} ${q.explanationText || ''} ${q.examName || ''} ${yearKey}`.toLowerCase(),
      rawQuestion: q,
    });
  }

  // 2. Process Verified Question Papers
  for (const p of papers) {
    const bucket = getOrCreateBucket(p.subjectId, `${p.title} ${p.fileName || ''} ${p.examName || ''}`);
    bucket.paperCount += 1;
    const { yearKey, numericYear } = resolveYearKey(p.examYear, `${p.title} ${p.examName || ''}`);
    addEntryToBucket(bucket, {
      id: `pyq-p-${p.id}`,
      sourceType: 'paper',
      title: p.title,
      subtitle: `Board Question Paper · ${p.language || 'English'} · ${p.totalMarks ? `${p.totalMarks} Marks` : 'Full Exam'}`,
      yearKey,
      numericYear,
      subjectId: p.subjectId,
      pdfAssetId: p.pdfAssetId,
      language: p.language,
      marks: p.totalMarks,
      searchHaystack: `${p.title} ${p.examName || ''} ${yearKey}`.toLowerCase(),
      rawPaper: p,
    });
  }

  // 3. Process Study PDFs tagged as PYQ or containing PYQ keywords
  for (const pdf of pdfDocuments) {
    if (!isPyqTaggedEntity({ title: pdf.title, fileName: pdf.fileName })) {
      continue;
    }
    const bucket = getOrCreateBucket(pdf.subjectId, `${pdf.title} ${pdf.fileName}`);
    bucket.pdfCount += 1;
    const { yearKey, numericYear } = resolveYearKey(null, `${pdf.title} ${pdf.fileName}`);
    addEntryToBucket(bucket, {
      id: `pyq-pdf-${pdf.id}`,
      sourceType: 'pdf_document',
      title: pdf.title,
      subtitle: `Study PDF Paper (${pdf.pageCount} pages) · ${pdf.language || 'All Languages'}`,
      yearKey,
      numericYear,
      subjectId: pdf.subjectId,
      chapterId: pdf.chapterId ?? undefined,
      pdfAssetId: pdf.pdfAssetId,
      pageCount: pdf.pageCount,
      language: pdf.language,
      searchHaystack: `${pdf.title} ${pdf.fileName} ${pdf.extractedText || ''} ${yearKey}`.toLowerCase(),
      rawPdfDoc: pdf,
    });
  }

  // 4. Process Media Assets with PYQ category or PYQ title/file
  const seenPdfAssetIds = new Set([
    ...papers.map((p) => p.pdfAssetId),
    ...pdfDocuments.map((d) => d.pdfAssetId),
  ]);

  for (const asset of mediaAssets) {
    if (seenPdfAssetIds.has(asset.id)) continue;
    if (
      !isPyqTaggedEntity({
        studyCategory: asset.studyCategory,
        title: asset.title,
        fileName: asset.fileName,
      })
    ) {
      continue;
    }
    const bucket = getOrCreateBucket(asset.subjectId, `${asset.title || ''} ${asset.fileName}`);
    bucket.fileCount += 1;
    const { yearKey, numericYear } = resolveYearKey(null, `${asset.title} ${asset.fileName}`);
    addEntryToBucket(bucket, {
      id: `pyq-asset-${asset.id}`,
      sourceType: 'media_asset',
      title: asset.title || asset.fileName,
      subtitle: `${asset.kind.toUpperCase()} Exam File · ${Math.max(1, Math.round(asset.byteSize / 1024))} KB`,
      yearKey,
      numericYear,
      subjectId: asset.subjectId || GENERAL_SUBJECT_ID,
      chapterId: asset.chapterId,
      pdfAssetId: asset.kind === 'pdf' ? asset.id : undefined,
      deliveryUrl: asset.deliveryUrl,
      mimeType: asset.mimeType,
      searchHaystack: `${asset.title || ''} ${asset.fileName} ${yearKey}`.toLowerCase(),
      rawMediaAsset: asset,
    });
  }

  // 5. Process Study Notes with PYQ category or title
  for (const note of notes) {
    if (!isPyqTaggedEntity({ title: note.title })) {
      continue;
    }
    const bucket = getOrCreateBucket(note.subjectId, note.title);
    bucket.noteCount += 1;
    const { yearKey, numericYear } = resolveYearKey(null, note.title);
    addEntryToBucket(bucket, {
      id: `pyq-note-${note.id}`,
      sourceType: 'note',
      title: note.title,
      subtitle: 'PYQ Exam Revision Notes',
      yearKey,
      numericYear,
      subjectId: note.subjectId,
      chapterId: note.chapterId,
      pdfAssetId: note.documentAssetId,
      searchHaystack: `${note.title} ${note.contentMarkdown || ''} ${yearKey}`.toLowerCase(),
      rawNote: note,
    });
  }

  // Finalize sorted available years for each bucket
  const globalYearSet = new Set<string>();
  let totalPyqItems = 0;

  for (const bucket of subjectMap.values()) {
    const rawYears = Array.from(bucket.itemsByYear.keys());
    bucket.availableYears = sortYearKeys(rawYears);
    rawYears.forEach((y) => globalYearSet.add(y));
    totalPyqItems += bucket.totalCount;

    // Sort items within each year descending by numeric year or title
    bucket.allItems.sort((a, b) => {
      if (a.numericYear && b.numericYear && a.numericYear !== b.numericYear) {
        return b.numericYear - a.numericYear;
      }
      return a.title.localeCompare(b.title);
    });
  }

  // Filter out empty general fallback if it has 0 items
  const finalSubjectList: SubjectPyqBucket[] = [];
  for (const s of subjects) {
    const b = subjectMap.get(s.id);
    if (b) finalSubjectList.push(b);
  }
  const generalBucket = subjectMap.get(GENERAL_SUBJECT_ID);
  if (generalBucket && generalBucket.totalCount > 0) {
    finalSubjectList.push(generalBucket);
  }

  return {
    subjects: finalSubjectList,
    totalPyqItems,
    allAvailableYears: sortYearKeys(Array.from(globalYearSet)),
    subjectLookup: subjectMap,
  };
}
