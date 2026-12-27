/**
 * VidyaSetu — Complete UP Board (UPMSP) SEO Keywords, Modifiers, Auto-Tagging
 * & Intelligent Hindi / English / Hinglish Search Engine.
 *
 * Pure TypeScript module (zero browser/Node-only APIs) shared between client, server, and tests.
 */

export type KeywordCategoryKey =
  | 'pyq'
  | 'model_papers'
  | 'important_questions'
  | 'chapter_wise'
  | 'study_material'
  | 'hindi_keywords';

export interface SeoKeywordEntry {
  id: string;
  keyword: string;
  category: KeywordCategoryKey;
  englishVariation?: string;
  hindiVariation?: string;
  hinglishVariation?: string;
  isDefault?: boolean;
}

export interface SeoTagEntry {
  id: string;
  name: string;
  normalized: string;
  category: 'board' | 'class' | 'stream' | 'subject' | 'chapter' | 'year' | 'content_type' | 'language' | 'exam' | 'priority' | 'custom';
  usageCount?: number;
}

export interface ContentSeoMetaRecord {
  contentId: string;
  contentType: string;
  title: string;
  slug: string;
  seoTitle: string;
  metaDescription: string;
  keywords: string[];
  tags: string[];
  boardName?: string;
  classLevel?: 10 | 12;
  subjectName?: string;
  chapterName?: string;
  year?: number;
  isPublic: boolean;
  updatedAt?: string;
}

export interface SearchAnalyticsSummary {
  totalCompletedSearches: number;
  keywords: Record<string, number>;
  subjects: Record<string, number>;
  chapters: Record<string, number>;
  zeroResultQueries: Record<string, number>;
  pyqSearches: Record<string, number>;
  modelPaperSearches: Record<string, number>;
  dailyTrends: Record<string, number>;
  updatedAt: string;
}

export const KEYWORD_CATEGORY_LABELS: Record<KeywordCategoryKey, string> = {
  pyq: 'PYQ & Previous Year Papers',
  model_papers: 'Model Papers',
  important_questions: 'Important Questions',
  chapter_wise: 'Chapter-wise Search',
  study_material: 'Study Material',
  hindi_keywords: 'Hindi Search Keywords',
};

export const SEARCH_MODIFIERS = {
  years: [2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020] as const,
  download: [
    'PDF',
    'Free PDF',
    'Download',
    'With Answer',
    'Solved',
    'Hindi Medium',
    'English Medium',
  ] as const,
  exam: [
    'Board Exam',
    'Annual Exam',
    'Pre Board',
    'Half Yearly',
    'Final Exam',
    'Board Pattern',
    'New Pattern',
  ] as const,
  priority: [
    'VVI',
    'Most Important',
    'Repeated',
    'Expected',
    'Top 100',
    'Top 500',
    'Frequently Asked',
  ] as const,
} as const;

export const STUDY_CONTENT_CATEGORIES = [
  'PYQ',
  'Previous Year Papers',
  'Model Papers',
  'Sample Papers',
  'Important Questions',
  'VVI Questions',
  'Repeated Questions',
  'Question Bank',
  'MCQ',
  'Objective Questions',
  'Subjective Questions',
  'Chapter-wise Notes',
  'Practice Sets',
  'Mock Tests',
  'Solved Papers',
  'Answer Keys',
  'Revision Notes',
  'Handwritten Notes',
] as const;

export type StudyContentCategory = (typeof STUDY_CONTENT_CATEGORIES)[number];

export interface BoardSyllabusProfile {
  boardId: string;
  boardCode: string;
  boardName: string;
  classes: {
    10: { subjects: string[] };
    12: {
      streams: {
        Science: string[];
        Commerce: string[];
        Arts: string[];
      };
    };
  };
}

export const DEFAULT_UP_BOARD_SYLLABUS: BoardSyllabusProfile = {
  boardId: 'up-board',
  boardCode: 'UPMSP',
  boardName: 'UP Board',
  classes: {
    10: {
      subjects: [
        'Hindi',
        'English',
        'Mathematics',
        'Science',
        'Social Science',
        'Drawing',
        'Sanskrit',
        'Computer',
      ],
    },
    12: {
      streams: {
        Science: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Hindi', 'English', 'Computer'],
        Commerce: ['Accountancy', 'Business Studies', 'Economics', 'Hindi', 'English', 'Mathematics'],
        Arts: ['History', 'Geography', 'Political Science', 'Sociology', 'Economics', 'Hindi', 'English', 'Education', 'Sanskrit'],
      },
    },
  },
};

function makeKeywordList(
  category: KeywordCategoryKey,
  items: Array<{ kw: string; en?: string; hi?: string; hiEn?: string }>
): SeoKeywordEntry[] {
  return items.map((item, idx) => ({
    id: `kw-${category}-${idx + 1}`,
    keyword: item.kw,
    category,
    englishVariation: item.en,
    hindiVariation: item.hi,
    hinglishVariation: item.hiEn,
    isDefault: true,
  }));
}

export const DEFAULT_SEO_KEYWORDS: SeoKeywordEntry[] = [
  ...makeKeywordList('pyq', [
    { kw: 'UP Board PYQ', hi: 'यूपी बोर्ड पिछले वर्षों के प्रश्न', hiEn: 'up board purane prashn' },
    { kw: 'Previous Year Paper', hi: 'पिछले साल का पेपर', hiEn: 'pichle saal ka paper' },
    { kw: 'Old Paper', hi: 'पुराना पेपर', hiEn: 'purana paper' },
    { kw: 'Last 5 Year Paper', hi: 'पांच साल के पेपर', hiEn: 'pichle 5 saal ke paper' },
    { kw: 'Last 10 Year Paper', hi: 'दस साल के पेपर', hiEn: 'pichle 10 saal ke paper' },
    { kw: 'Original Paper', hi: 'असली बोर्ड पेपर', hiEn: 'asli paper' },
    { kw: 'Board Question Paper', hi: 'बोर्ड प्रश्न पत्र', hiEn: 'board prashn patra' },
    { kw: 'Solved Paper', hi: 'हल सहित प्रश्न पत्र', hiEn: 'hal sahit paper' },
    { kw: 'Unsolved Paper', hi: 'अनसॉल्व्ड पेपर', hiEn: 'unsolved paper' },
    { kw: 'Question Paper PDF', hi: 'प्रश्न पत्र पीडीएफ', hiEn: 'question paper pdf' },
    { kw: 'Question Paper with Solution', hi: 'हल सहित पेपर पीडीएफ', hiEn: 'paper with solution' },
    { kw: 'Repeated Questions', hi: 'बार-बार पूछे जाने वाले प्रश्न', hiEn: 'baar baar puche jane wale prashn' },
    { kw: 'Most Repeated PYQ', hi: 'सर्वाधिक दोहराए गए प्रश्न', hiEn: 'most repeated pyq' },
  ]),
  ...makeKeywordList('model_papers', [
    { kw: 'UP Board Model Paper', hi: 'यूपी बोर्ड मॉडल पेपर', hiEn: 'up board model paper' },
    { kw: 'UPMSP Model Paper', hi: 'यूपीएमएसपी मॉडल पेपर', hiEn: 'upmsp model paper' },
    { kw: 'Sample Paper', hi: 'सैंपल पेपर', hiEn: 'sample paper' },
    { kw: 'Practice Paper', hi: 'अभ्यास पेपर', hiEn: 'practice paper' },
    { kw: 'Guess Paper', hi: 'गेस पेपर', hiEn: 'guess paper' },
    { kw: 'Expected Paper', hi: 'अनुमानित प्रश्न पत्र', hiEn: 'anumanit paper' },
    { kw: 'Pre Board Paper', hi: 'प्री बोर्ड पेपर', hiEn: 'pre board paper' },
    { kw: 'Half Yearly Paper', hi: 'अर्धवार्षिक पेपर', hiEn: 'ardhvarshik paper' },
    { kw: 'Annual Exam Paper', hi: 'वार्षिक परीक्षा पेपर', hiEn: 'varshik pariksha paper' },
    { kw: 'Mock Test', hi: 'मॉक टेस्ट', hiEn: 'mock test' },
    { kw: 'Test Paper', hi: 'टेस्ट पेपर', hiEn: 'test paper' },
    { kw: 'Board Pattern Paper', hi: 'बोर्ड पैटर्न पेपर', hiEn: 'board pattern paper' },
    { kw: 'New Pattern Paper', hi: 'नया पैटर्न पेपर', hiEn: 'naya pattern paper' },
  ]),
  ...makeKeywordList('important_questions', [
    { kw: 'Important Questions', hi: 'महत्वपूर्ण प्रश्न', hiEn: 'important prashn' },
    { kw: 'Most Important Questions', hi: 'सबसे महत्वपूर्ण प्रश्न', hiEn: 'sabse important question' },
    { kw: 'VVI Questions', hi: 'अति महत्वपूर्ण प्रश्न', hiEn: 'vvi prashn' },
    { kw: 'Very Important Questions', hi: 'अति महत्वपूर्ण प्रश्न', hiEn: 'very important question' },
    { kw: 'Top 100 Questions', hi: 'टॉप 100 प्रश्न', hiEn: 'top 100 question' },
    { kw: 'Top 500 Questions', hi: 'टॉप 500 प्रश्न', hiEn: 'top 500 question' },
    { kw: 'Expected Questions', hi: 'अनुमानित प्रश्न', hiEn: 'expected question' },
    { kw: 'Guess Questions', hi: 'गेस प्रश्न', hiEn: 'guess question' },
    { kw: 'Repeated Questions', hi: 'दोहराए गए प्रश्न', hiEn: 'repeated prashn' },
    { kw: 'Frequently Asked Questions', hi: 'बार-बार पूछे जाने वाले प्रश्न', hiEn: 'faq board exam' },
    { kw: 'Board Exam Special Questions', hi: 'बोर्ड परीक्षा स्पेशल प्रश्न', hiEn: 'board special question' },
    { kw: 'Sure Shot Questions', hi: 'पक्के आने वाले प्रश्न', hiEn: 'sure shot question' },
    { kw: 'Exam Oriented Questions', hi: 'परीक्षा उपयोगी प्रश्न', hiEn: 'exam oriented question' },
    { kw: 'Important Questions with Answers', hi: 'उत्तर सहित महत्वपूर्ण प्रश्न', hiEn: 'important question answer' },
  ]),
  ...makeKeywordList('chapter_wise', [
    { kw: 'Chapter Wise PYQ', hi: 'अध्यायवार पुराने प्रश्न', hiEn: 'chapter wise pyq' },
    { kw: 'Chapter Wise Important Questions', hi: 'अध्यायवार महत्वपूर्ण प्रश्न', hiEn: 'chapter wise important' },
    { kw: 'Chapter Wise Notes', hi: 'अध्यायवार नोट्स', hiEn: 'chapter wise notes' },
    { kw: 'Chapter Wise Question Bank', hi: 'अध्यायवार प्रश्न बैंक', hiEn: 'chapter wise question bank' },
    { kw: 'Chapter Wise MCQ', hi: 'अध्यायवार बहुविकल्पीय प्रश्न', hiEn: 'chapter wise mcq' },
    { kw: 'Chapter Wise Objective Questions', hi: 'अध्यायवार वस्तुनिष्ठ प्रश्न', hiEn: 'chapter wise objective' },
    { kw: 'Chapter Wise Short Questions', hi: 'अध्यायवार लघु उत्तरीय प्रश्न', hiEn: 'chapter wise short question' },
    { kw: 'Chapter Wise Long Questions', hi: 'अध्यायवार दीर्घ उत्तरीय प्रश्न', hiEn: 'chapter wise long question' },
    { kw: 'Chapter Wise Practice Set', hi: 'अध्यायवार प्रैक्टिस सेट', hiEn: 'chapter wise practice set' },
    { kw: 'Chapter Wise Solved Questions', hi: 'अध्यायवार हल प्रश्न', hiEn: 'chapter wise solved' },
    { kw: 'Chapter Wise Revision', hi: 'अध्यायवार रिवीजन', hiEn: 'chapter wise revision' },
    { kw: 'Chapter Wise Test', hi: 'अध्यायवार टेस्ट', hiEn: 'chapter wise test' },
    { kw: 'Topic Wise Questions', hi: 'टॉपिक वाइज प्रश्न', hiEn: 'topic wise question' },
  ]),
  ...makeKeywordList('study_material', [
    { kw: 'UP Board Study Material', hi: 'यूपी बोर्ड स्टडी मटेरियल', hiEn: 'up board study material' },
    { kw: 'Question Bank', hi: 'प्रश्न बैंक', hiEn: 'prashn bank' },
    { kw: 'Notes PDF', hi: 'नोट्स पीडीएफ', hiEn: 'notes pdf' },
    { kw: 'Handwritten Notes', hi: 'हस्तलिखित नोट्स', hiEn: 'hastalikhit notes' },
    { kw: 'NCERT Solutions', hi: 'एनसीईआरटी समाधान', hiEn: 'ncert solution' },
    { kw: 'Revision Notes', hi: 'रिवीजन नोट्स', hiEn: 'revision notes' },
    { kw: 'Objective Question Bank', hi: 'वस्तुनिष्ठ प्रश्न बैंक', hiEn: 'objective question bank' },
    { kw: 'MCQ Question Bank', hi: 'बहुविकल्पीय प्रश्न बैंक', hiEn: 'mcq question bank' },
    { kw: 'Exam Preparation', hi: 'परीक्षा तैयारी', hiEn: 'pariksha taiyari' },
    { kw: 'Complete Study Material', hi: 'सम्पूर्ण अध्ययन सामग्री', hiEn: 'complete study material' },
    { kw: 'Answer Key', hi: 'उत्तर कुंजी', hiEn: 'answer key' },
    { kw: 'Paper Solution', hi: 'पेपर हल', hiEn: 'paper solution' },
  ]),
  ...makeKeywordList('hindi_keywords', [
    { kw: 'यूपी बोर्ड मॉडल पेपर', en: 'UP Board Model Paper', hiEn: 'up board model paper' },
    { kw: 'यूपी बोर्ड प्रश्न पत्र', en: 'UP Board Question Paper', hiEn: 'up board prashn patra' },
    { kw: 'पुराने प्रश्न पत्र', en: 'Previous Year Papers', hiEn: 'purane prashn patra' },
    { kw: 'पिछले वर्षों के प्रश्न', en: 'Previous Year Questions', hiEn: 'pichle varsho ke prashn' },
    { kw: 'कक्षा 10 महत्वपूर्ण प्रश्न', en: 'Class 10 Important Questions', hiEn: 'kaksha 10 mahatvapurn prashn' },
    { kw: 'कक्षा 12 महत्वपूर्ण प्रश्न', en: 'Class 12 Important Questions', hiEn: 'kaksha 12 mahatvapurn prashn' },
    { kw: 'अति महत्वपूर्ण प्रश्न', en: 'VVI Questions', hiEn: 'ati mahatvapurn prashn' },
    { kw: 'बार-बार पूछे जाने वाले प्रश्न', en: 'Repeated Questions', hiEn: 'baar baar puche jane wale prashn' },
    { kw: 'हल सहित प्रश्न पत्र', en: 'Solved Question Paper', hiEn: 'hal sahit prashn patra' },
    { kw: 'प्रश्न बैंक', en: 'Question Bank', hiEn: 'prashn bank' },
    { kw: 'अनुमानित प्रश्न पत्र', en: 'Expected Question Paper', hiEn: 'anumanit prashn patra' },
    { kw: 'अध्यायवार प्रश्न', en: 'Chapter Wise Questions', hiEn: 'adhyaywar prashn' },
    { kw: 'वस्तुनिष्ठ प्रश्न', en: 'Objective Questions', hiEn: 'vastunishth prashn' },
    { kw: 'बहुविकल्पीय प्रश्न', en: 'MCQ Questions', hiEn: 'bahuvikalpiya prashn' },
    { kw: 'परीक्षा तैयारी', en: 'Exam Preparation', hiEn: 'pariksha taiyari' },
    { kw: 'पांच साल के पेपर', en: 'Last 5 Year Paper', hiEn: 'paanch saal ke paper' },
    { kw: 'दस साल के पेपर', en: 'Last 10 Year Paper', hiEn: 'das saal ke paper' },
  ]),
];

/**
 * Synonym & multilingual expansion groups (English <-> Hindi Devanagari <-> Hinglish).
 */
export const MULTILINGUAL_SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['up board', 'upmsp', 'uttar pradesh', 'यूपी बोर्ड', 'यूपीएमएसपी', 'upboard', 'madhyamik'],
  ['class 12', '12th', 'xii', 'inter', 'intermediate', 'कक्षा 12', 'kaksha 12', 'barahvi', '12'],
  ['class 10', '10th', 'x', 'high school', 'highschool', 'कक्षा 10', 'kaksha 10', 'dasvi', '10'],
  ['physics', 'phy', 'bhautik', 'bhautiki', 'भौतिक विज्ञान', 'भौतिकी', 'bhautik vigyan'],
  ['chemistry', 'chem', 'rasayan', 'रसायन विज्ञान', 'रसायन', 'rasayan vigyan'],
  ['mathematics', 'maths', 'math', 'ganit', 'गणित'],
  ['biology', 'bio', 'jeev', 'jiv', 'जीव विज्ञान', 'जीवविज्ञान', 'jeev vigyan'],
  ['hindi', 'hindee', 'sahitya', 'हिंदी', 'हिन्दी', 'साहित्य', 'samanya hindi'],
  ['english', 'eng', 'angrezi', 'अंग्रेजी', 'अंग्रेज़ी'],
  ['social science', 'sst', 'samajik vigyan', 'सामाजिक विज्ञान'],
  ['science', 'vigyan', 'विज्ञान'],
  ['history', 'itihas', 'इतिहास'],
  ['geography', 'bhugol', 'भूगोल'],
  ['economics', 'arthshastra', 'अर्थशास्त्र'],
  ['accountancy', 'accounts', 'lekhankan', 'लेखांकन'],
  ['business studies', 'bst', 'vyavsay', 'व्यवसाय अध्ययन'],
  ['political science', 'civics', 'rajniti', 'राजनीति विज्ञान'],
  ['pyq', 'previous year', 'previous paper', 'old paper', 'purane prashn', 'purana paper', 'pichle saal', 'पुराने प्रश्न पत्र', 'पिछले वर्षों के प्रश्न', 'question paper', 'prashn patra', 'प्रश्न पत्र'],
  ['model paper', 'sample paper', 'guess paper', 'expected paper', 'मॉडल पेपर', 'सैंपल पेपर', 'अनुमानित प्रश्न पत्र', 'upmsp model'],
  ['important', 'vvi', 'most important', 'very important', 'sure shot', 'mahatvapurn', 'महत्वपूर्ण', 'अति महत्वपूर्ण', 'imp'],
  ['repeated', 'frequently asked', 'baar baar', 'बार-बार', 'दोहराए गए'],
  ['solved', 'solution', 'with answer', 'answer key', 'hal', 'hal sahit', 'हल सहित', 'उत्तर'],
  ['chapter', 'ch', 'adhyay', 'adhyaya', 'अध्याय', 'पाठ', 'unit'],
  ['notes', 'note', 'handwritten', 'writebyhand', 'revision notes', 'नोट्स', 'हस्तलिखित'],
  ['mcq', 'objective', 'bahuvikalpiya', 'vastunishth', 'बहुविकल्पीय', 'वस्तुनिष्ठ'],
  ['question bank', 'prashn bank', 'प्रश्न बैंक'],
  ['pdf', 'download', 'free pdf', 'पीडीएफ'],
];

export function normalizeSeoText(value: string): string {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifySeoSegment(value: string): string {
  const cleaned = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 72);
  return cleaned || 'study-material';
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 3;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export interface ParsedSmartQuery {
  raw: string;
  normalized: string;
  tokens: string[];
  expandedTerms: string[];
  detectedClass: 10 | 12 | null;
  detectedYear: number | null;
  detectedChapterNumber: number | null;
  detectedSubjects: string[];
  detectedContentTypes: string[];
  isPyqQuery: boolean;
  isModelPaperQuery: boolean;
}

const KNOWN_SUBJECTS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'Physics', aliases: ['physics', 'phy', 'bhautik', 'भौतिक'] },
  { canonical: 'Chemistry', aliases: ['chemistry', 'chem', 'rasayan', 'रसायन'] },
  { canonical: 'Mathematics', aliases: ['mathematics', 'maths', 'math', 'ganit', 'गणित'] },
  { canonical: 'Biology', aliases: ['biology', 'bio', 'jeev', 'jiv', 'जीव विज्ञान', 'जीव'] },
  { canonical: 'Hindi', aliases: ['hindi', 'hindee', 'हिंदी', 'हिन्दी'] },
  { canonical: 'English', aliases: ['english', 'eng', 'angrezi', 'अंग्रेजी', 'अंग्रेज़ी'] },
  { canonical: 'Social Science', aliases: ['social science', 'sst', 'samajik', 'सामाजिक'] },
  { canonical: 'Science', aliases: ['science', 'vigyan', 'विज्ञान'] },
  { canonical: 'History', aliases: ['history', 'itihas', 'इतिहास'] },
  { canonical: 'Geography', aliases: ['geography', 'bhugol', 'भूगोल'] },
  { canonical: 'Economics', aliases: ['economics', 'arthshastra', 'अर्थशास्त्र'] },
  { canonical: 'Accountancy', aliases: ['accountancy', 'accounts', 'lekhankan', 'लेखांकन'] },
  { canonical: 'Business Studies', aliases: ['business studies', 'bst', 'vyavsay', 'व्यवसाय'] },
  { canonical: 'Political Science', aliases: ['political science', 'civics', 'rajniti', 'राजनीति'] },
];

export function parseSmartSearchQuery(rawQuery: string): ParsedSmartQuery {
  const normalized = normalizeSeoText(rawQuery);
  const tokens = normalized.split(' ').filter(Boolean);

  // Detect year (2020–2027)
  const yearMatch = normalized.match(/\b(202[0-7])\b/);
  const detectedYear = yearMatch ? Number(yearMatch[1]) : null;

  // Detect class (10 or 12)
  let detectedClass: 10 | 12 | null = null;
  if (/\b(12|12th|xii|inter|intermediate|barahvi)\b/.test(normalized) || normalized.includes('कक्षा 12')) {
    detectedClass = 12;
  } else if (/\b(10|10th|x|high school|highschool|dasvi)\b/.test(normalized) || normalized.includes('कक्षा 10')) {
    detectedClass = 10;
  }

  // Detect chapter number ("chapter 1", "ch 2", "अध्याय 3")
  const chapterMatch = normalized.match(/(?:chapter|ch|adhyay|adhyaya|अध्याय|पाठ)\s*(\d{1,2})\b/u);
  const detectedChapterNumber = chapterMatch ? Number(chapterMatch[1]) : null;

  // Detect subjects (with typo tolerance for words >= 4 chars)
  const detectedSubjects: string[] = [];
  for (const subj of KNOWN_SUBJECTS) {
    const matched = subj.aliases.some((alias) => {
      if (normalized.includes(alias)) return true;
      if (alias.length >= 5) {
        return tokens.some((tok) => tok.length >= 4 && levenshteinDistance(tok, alias) <= 1);
      }
      return false;
    });
    if (matched) detectedSubjects.push(subj.canonical);
  }
  // Avoid matching generic "Science" if "Social Science" already matched
  const finalSubjects =
    detectedSubjects.includes('Social Science')
      ? detectedSubjects.filter((s) => s !== 'Science')
      : detectedSubjects;

  // Detect content types
  const detectedContentTypes: string[] = [];
  const isPyqQuery =
    /\b(pyq|previous year|previous paper|old paper|question paper|purane|purana|pichle)\b/.test(normalized) ||
    normalized.includes('पुराने प्रश्न') ||
    normalized.includes('पिछले वर्षों') ||
    normalized.includes('प्रश्न पत्र');
  const isModelPaperQuery =
    /\b(model paper|sample paper|guess paper|expected paper)\b/.test(normalized) ||
    normalized.includes('मॉडल पेपर') ||
    normalized.includes('सैंपल पेपर') ||
    normalized.includes('अनुमानित प्रश्न');
  if (isPyqQuery) {
    detectedContentTypes.push('PYQ', 'Previous Year Papers');
  }
  if (isModelPaperQuery) {
    detectedContentTypes.push('Model Papers', 'Sample Papers');
  }
  if (/\b(vvi|important|imp|sure shot|mahatvapurn)\b/.test(normalized) || normalized.includes('महत्वपूर्ण')) {
    detectedContentTypes.push('Important Questions', 'VVI Questions');
  }
  if (/\b(repeated|frequently)\b/.test(normalized) || normalized.includes('बार बार') || normalized.includes('दोहराए')) {
    detectedContentTypes.push('Repeated Questions');
  }
  if (/\b(mcq|objective|bahuvikalpiya|vastunishth)\b/.test(normalized) || normalized.includes('बहुविकल्पीय') || normalized.includes('वस्तुनिष्ठ')) {
    detectedContentTypes.push('MCQ', 'Objective Questions');
  }
  if (/\b(note|notes|handwritten|writebyhand)\b/.test(normalized) || normalized.includes('नोट्स')) {
    detectedContentTypes.push('Chapter-wise Notes', 'Handwritten Notes');
  }
  if (/\b(solved|solution|answer key|hal)\b/.test(normalized) || normalized.includes('हल सहित')) {
    detectedContentTypes.push('Solved Papers', 'Answer Keys');
  }

  // Expand multilingual synonyms
  const expanded = new Set<string>(tokens);
  for (const group of MULTILINGUAL_SYNONYM_GROUPS) {
    const groupHit = group.some((phrase) => {
      if (normalized.includes(phrase)) return true;
      if (phrase.length >= 5 && !phrase.includes(' ')) {
        return tokens.some((tok) => tok.length >= 4 && levenshteinDistance(tok, phrase) <= 1);
      }
      return false;
    });
    if (groupHit) {
      for (const term of group) {
        for (const piece of normalizeSeoText(term).split(' ')) {
          if (piece) expanded.add(piece);
        }
      }
    }
  }

  return {
    raw: rawQuery,
    normalized,
    tokens,
    expandedTerms: Array.from(expanded),
    detectedClass,
    detectedYear,
    detectedChapterNumber,
    detectedSubjects: finalSubjects,
    detectedContentTypes: Array.from(new Set(detectedContentTypes)),
    isPyqQuery,
    isModelPaperQuery,
  };
}

/**
 * Rule-based Auto-Tagging System.
 * Strictly derives relevant tags from the item's actual title, board, class, subject, chapter, year, and type.
 * Never invents unrelated tags.
 */
export function suggestTagsForContent(params: {
  title: string;
  boardName?: string;
  classLevel?: 10 | 12 | number;
  streamName?: string;
  subjectName?: string;
  chapterTitle?: string;
  topicTitle?: string;
  contentType?: string;
  language?: string;
  examType?: string;
  year?: number | null;
}): string[] {
  const tags = new Set<string>();
  const combined = normalizeSeoText(
    [
      params.title,
      params.boardName,
      params.subjectName,
      params.chapterTitle,
      params.topicTitle,
      params.contentType,
      params.examType,
    ]
      .filter(Boolean)
      .join(' ')
  );

  // Board
  if (
    combined.includes('up board') ||
    combined.includes('upmsp') ||
    combined.includes('uttar pradesh') ||
    combined.includes('यूपी बोर्ड')
  ) {
    tags.add('UP Board');
  } else if (params.boardName?.trim()) {
    tags.add(params.boardName.trim());
  }

  // Class
  const classVal =
    params.classLevel === 10 || params.classLevel === 12
      ? params.classLevel
      : /\b12\b|\b12th\b/.test(combined)
      ? 12
      : /\b10\b|\b10th\b/.test(combined)
      ? 10
      : null;
  if (classVal) tags.add(`Class ${classVal}`);

  // Stream
  if (params.streamName?.trim()) {
    tags.add(params.streamName.trim());
  }

  // Subject
  if (params.subjectName?.trim()) {
    tags.add(params.subjectName.trim());
  } else {
    for (const subj of KNOWN_SUBJECTS) {
      if (subj.aliases.some((alias) => combined.includes(alias))) {
        tags.add(subj.canonical);
        break;
      }
    }
  }

  // Chapter
  if (params.chapterTitle?.trim()) {
    tags.add(params.chapterTitle.trim());
  }

  // Academic Year
  const yearMatch = params.year && params.year >= 2020 && params.year <= 2027
    ? String(params.year)
    : combined.match(/\b(202[0-7])\b/)?.[1];
  if (yearMatch) tags.add(yearMatch);

  // Content Type (strictly matched)
  const isPyq =
    combined.includes('pyq') ||
    combined.includes('question paper') ||
    combined.includes('previous year') ||
    combined.includes('old paper') ||
    combined.includes('प्रश्न पत्र');
  if (isPyq) {
    tags.add('PYQ');
    tags.add('Previous Year Questions');
    if (params.chapterTitle?.trim()) tags.add('Chapter Wise PYQ');
  }
  if (combined.includes('model paper') || combined.includes('sample paper') || combined.includes('मॉडल पेपर')) {
    tags.add('Model Paper');
  }
  if (combined.includes('important') || combined.includes('vvi') || combined.includes('महत्वपूर्ण')) {
    tags.add('Important Questions');
  }
  if (combined.includes('repeated') || combined.includes('दोहराए')) {
    tags.add('Repeated Questions');
  }
  if (combined.includes('solved') || combined.includes('solution') || combined.includes('हल')) {
    tags.add('Solved Questions');
  }
  if (combined.includes('mcq') || combined.includes('objective') || combined.includes('बहुविकल्पीय')) {
    tags.add('MCQ');
  }
  if (combined.includes('writebyhand') || combined.includes('handwritten') || combined.includes('हस्तलिखित')) {
    tags.add('Handwritten Notes');
  }
  if (combined.includes('pdf') || params.contentType === 'pdf_note' || params.contentType === 'pdf') {
    tags.add('PDF');
  }

  // Language / Medium
  if (params.language?.toLowerCase().includes('hindi') || combined.includes('hindi medium')) {
    tags.add('Hindi Medium');
  } else if (params.language?.toLowerCase().includes('english') && combined.includes('english medium')) {
    tags.add('English Medium');
  } else if (params.language?.trim()) {
    tags.add(params.language.trim());
  }

  // Exam Type
  if (params.examType?.trim()) {
    tags.add(params.examType.trim());
  }

  return Array.from(tags).slice(0, 14);
}

export interface SearchableStudyItem {
  id: string;
  sourceType: 'note' | 'pdf' | 'pyq' | 'paper' | 'test' | 'subject' | 'chapter';
  title: string;
  subtitle?: string;
  boardId?: string;
  boardName?: string;
  classLevel?: 10 | 12;
  streamId?: string;
  streamName?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterNumber?: number;
  chapterTitle?: string;
  year?: number | null;
  contentCategory?: string;
  language?: string;
  tags: string[];
  keywords?: string[];
  deliveryUrl?: string;
  documentAssetId?: string;
  slug?: string;
  seoTitle?: string;
  metaDescription?: string;
  isPublic?: boolean;
}

export interface SmartSearchFilters {
  classLevel?: 10 | 12 | null;
  subjectName?: string;
  chapterNumber?: number | null;
  year?: number | null;
  contentCategory?: string;
  language?: string;
}

export interface SmartSearchResultItem {
  item: SearchableStudyItem;
  score: number;
  matchType: 'exact' | 'relevant';
  matchedReasons: string[];
}

export function runSmartSearch(
  items: SearchableStudyItem[],
  rawQuery: string,
  filters: SmartSearchFilters = {}
): {
  parsed: ParsedSmartQuery;
  results: SmartSearchResultItem[];
  suggestions: string[];
} {
  const parsed = parseSmartSearchQuery(rawQuery);
  const scored: SmartSearchResultItem[] = [];

  for (const item of items) {
    // Hard explicit filter checks
    if (filters.classLevel && item.classLevel && item.classLevel !== filters.classLevel) {
      continue;
    }
    if (
      filters.subjectName &&
      !(item.subjectName || '').toLowerCase().includes(filters.subjectName.toLowerCase()) &&
      !item.title.toLowerCase().includes(filters.subjectName.toLowerCase())
    ) {
      continue;
    }
    if (
      filters.chapterNumber &&
      item.chapterNumber !== filters.chapterNumber &&
      !normalizeSeoText(item.chapterTitle || item.title).includes(`ch ${filters.chapterNumber}`) &&
      !normalizeSeoText(item.chapterTitle || item.title).includes(`chapter ${filters.chapterNumber}`)
    ) {
      continue;
    }
    if (filters.year) {
      const itemYear =
        item.year ?? Number(item.title.match(/\b(202[0-7])\b/)?.[1] ?? 0);
      if (itemYear !== filters.year) continue;
    }
    if (filters.contentCategory) {
      const catNorm = normalizeSeoText(filters.contentCategory);
      const haystackCat = normalizeSeoText(
        [item.contentCategory, item.title, item.sourceType, ...item.tags].filter(Boolean).join(' ')
      );
      const catAliases = catNorm.split(' ').filter((w) => w.length >= 2);
      if (!haystackCat.includes(catNorm) && !catAliases.every((w) => haystackCat.includes(w))) {
        continue;
      }
    }
    if (
      filters.language &&
      !(item.language || '').toLowerCase().includes(filters.language.toLowerCase()) &&
      !item.tags.some((t) => t.toLowerCase().includes(filters.language!.toLowerCase()))
    ) {
      continue;
    }

    if (!parsed.normalized) {
      scored.push({ item, score: 1, matchType: 'relevant', matchedReasons: [] });
      continue;
    }

    const titleNorm = normalizeSeoText(item.title);
    const haystack = normalizeSeoText(
      [
        item.title,
        item.subtitle,
        item.boardName,
        item.classLevel ? `class ${item.classLevel}` : '',
        item.streamName,
        item.subjectName,
        item.chapterNumber ? `chapter ${item.chapterNumber} ch ${item.chapterNumber} अध्याय ${item.chapterNumber}` : '',
        item.chapterTitle,
        item.year ? String(item.year) : '',
        item.contentCategory,
        item.language,
        ...item.tags,
        ...(item.keywords ?? []),
      ]
        .filter(Boolean)
        .join(' ')
    );
    const haystackTokens = haystack.split(' ').filter(Boolean);

    let score = 0;
    const matchedReasons: string[] = [];
    let isExact = false;

    // 1. Exact full phrase match in title (highest priority)
    if (titleNorm.includes(parsed.normalized)) {
      score += 120;
      isExact = true;
      matchedReasons.push('Exact title match');
    } else if (haystack.includes(parsed.normalized)) {
      score += 75;
      isExact = true;
      matchedReasons.push('Exact keyword match');
    }

    // 2. Detected structured intents (class, year, subject, chapter, content type)
    if (parsed.detectedClass && item.classLevel === parsed.detectedClass) {
      score += 20;
      matchedReasons.push(`Class ${parsed.detectedClass}`);
    }
    const itemYear = item.year ?? Number(item.title.match(/\b(202[0-7])\b/)?.[1] ?? 0);
    if (parsed.detectedYear && itemYear === parsed.detectedYear) {
      score += 28;
      matchedReasons.push(`Year ${parsed.detectedYear}`);
    }
    if (
      parsed.detectedChapterNumber &&
      (item.chapterNumber === parsed.detectedChapterNumber ||
        haystack.includes(`chapter ${parsed.detectedChapterNumber}`) ||
        haystack.includes(`ch ${parsed.detectedChapterNumber}`))
    ) {
      score += 30;
      matchedReasons.push(`Chapter ${parsed.detectedChapterNumber}`);
    }
    if (parsed.detectedSubjects.length > 0) {
      const subjHit = parsed.detectedSubjects.some(
        (s) =>
          (item.subjectName || '').toLowerCase().includes(s.toLowerCase()) ||
          haystack.includes(s.toLowerCase())
      );
      if (subjHit) {
        score += 25;
        matchedReasons.push('Subject match');
      }
    }
    const isModelPaperItem =
      haystack.includes('model paper') ||
      haystack.includes('sample paper') ||
      item.contentCategory === 'Model Papers';
    const isTruePyqItem =
      !isModelPaperItem &&
      (haystack.includes('pyq') ||
        haystack.includes('previous year') ||
        haystack.includes('question paper') ||
        item.sourceType === 'pyq' ||
        item.sourceType === 'paper');
    if (parsed.isPyqQuery && isTruePyqItem) {
      score += 24;
      matchedReasons.push('PYQ / Paper');
    }
    if (parsed.isModelPaperQuery && isModelPaperItem) {
      score += 24;
      matchedReasons.push('Model Paper');
    }

    // 3. Direct token & fuzzy typo-tolerant matching
    for (const tok of parsed.tokens) {
      if (tok.length < 2) continue;
      if (haystack.includes(tok)) {
        score += titleNorm.includes(tok) ? 14 : 8;
      } else if (tok.length >= 5) {
        const fuzzy = haystackTokens.some(
          (ht) => ht.length >= 4 && levenshteinDistance(tok, ht) <= 1
        );
        if (fuzzy) {
          score += 6;
          matchedReasons.push('Close spelling match');
        }
      }
    }

    // 4. Multilingual synonym expansion match (Hindi / Hinglish / English)
    for (const exp of parsed.expandedTerms) {
      if (exp.length >= 3 && haystack.includes(exp) && !parsed.tokens.includes(exp)) {
        score += 5;
      }
    }

    if (score > 0) {
      scored.push({
        item,
        score,
        matchType: isExact || score >= 65 ? 'exact' : 'relevant',
        matchedReasons: Array.from(new Set(matchedReasons)).slice(0, 3),
      });
    }
  }

  scored.sort((a, b) => {
    if (a.matchType !== b.matchType) return a.matchType === 'exact' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.year ?? 0) - (a.item.year ?? 0);
  });

  // Generate helpful suggestions from keywords / available items
  const suggestions =
    scored.length === 0
      ? [
          'UP Board Class 12 Hindi Question Paper 2026',
          'UP Board Class 12 Hindi Question Paper 2025',
          'UP Board Class 12 Physics PYQ',
          'Class 10 Model Paper PDF',
        ]
      : DEFAULT_SEO_KEYWORDS.filter((k) =>
          parsed.normalized ? normalizeSeoText(k.keyword).includes(parsed.normalized) : true
        )
          .slice(0, 6)
          .map((k) => k.keyword);

  return { parsed, results: scored, suggestions };
}

/**
 * Generates clean, unique SEO metadata for a public content item.
 */
export function buildContentSeoMeta(params: {
  id: string;
  title: string;
  boardName?: string;
  classLevel?: 10 | 12;
  subjectName?: string;
  chapterName?: string;
  year?: number | null;
  contentType?: string;
  siteOrigin: string;
}): ContentSeoMetaRecord {
  const board = params.boardName?.trim() || 'UP Board';
  const cls = params.classLevel ? `Class ${params.classLevel}` : '';
  const subj = params.subjectName?.trim() || '';
  const year = params.year ? String(params.year) : '';
  const slug = slugifySeoSegment([board, cls, subj, params.title].filter(Boolean).join(' '));
  const rawTitle = `${[board, cls, subj, year].filter(Boolean).join(' ')} — ${params.title}`;
  const seoTitle = `${rawTitle.slice(0, 56)} | VidyaSetu`;
  const metaDescription = `Download and study ${board} ${cls} ${subj} ${params.title} — free previous year questions, chapter-wise PYQs, solved papers, and notes in Hindi & English on VidyaSetu.`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 158);
  const tags = suggestTagsForContent({
    title: params.title,
    boardName: board,
    classLevel: params.classLevel,
    subjectName: subj,
    chapterTitle: params.chapterName,
    contentType: params.contentType,
    year: params.year,
  });

  return {
    contentId: params.id,
    contentType: params.contentType || 'note',
    title: params.title,
    slug: `/up-board/${params.classLevel ? `class-${params.classLevel}/` : ''}${slug}`,
    seoTitle,
    metaDescription,
    keywords: tags,
    tags,
    boardName: board,
    classLevel: params.classLevel,
    subjectName: subj || undefined,
    chapterName: params.chapterName || undefined,
    year: params.year ?? undefined,
    isPublic: true,
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptySearchAnalytics(): SearchAnalyticsSummary {
  return {
    totalCompletedSearches: 0,
    keywords: {},
    subjects: {},
    chapters: {},
    zeroResultQueries: {},
    pyqSearches: {},
    modelPaperSearches: {},
    dailyTrends: {},
    updatedAt: new Date().toISOString(),
  };
}
