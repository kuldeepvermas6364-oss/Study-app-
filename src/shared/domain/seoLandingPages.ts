/**
 * Multi-Board SEO Landing Pages Registry & Dynamic Resolver
 * Targets #1 rankings for UP Board, CBSE, BSEB, MPBSE Class 10 & 12 PYQs,
 * Model Papers, and Chapter-Wise Notes without requiring brand search queries.
 */

import {
  DEFAULT_OG_IMAGE_ALT,
  DEFAULT_OG_IMAGE_URL,
  getRouteSeoMeta,
  getStaticPageSeoByPath,
  SITE_NAME,
  SITE_ORIGIN,
} from './seo.ts';

export interface SeoLandingFaq {
  question: string;
  answer: string;
}

export interface SeoLandingPageSpec {
  path: string;
  navLabel: string;
  shortTag: string;
  /** Keyword-first title (<= 68 chars) — target query comes FIRST, brand at end */
  title: string;
  /** Concise compelling description (115–165 chars) */
  description: string;
  h1: string;
  hindiSubtitle: string;
  introParagraph: string;
  keywords: string[];
  boardName?: string;
  classLevel?: 10 | 12;
  subject?: string;
  year?: number;
  category?: string;
  language?: string;
  paperSetsLabel?: string;
  examPatternOverview?: string;
  preparationTips?: string[];
  searchQuery: string;
  priority: '0.95' | '0.9' | '0.85';
  changefreq: 'daily' | 'weekly';
  faqs: SeoLandingFaq[];
  relatedPaths: string[];
}

function buildDefaultExamPattern(spec: SeoLandingPageSpec): string {
  const board = spec.boardName || 'UP Board (UPMSP)';
  const cls = spec.classLevel ? `Class ${spec.classLevel}` : 'Class 10 & Class 12';
  const sub = spec.subject || 'Core Board Subjects';
  if (board.includes('CBSE')) {
    return `${board} ${cls} ${sub} board papers follow a structured competency-based assessment format featuring Section A (MCQs & Assertion-Reasoning), Section B (Very Short Answers), Section C (Short Answers), Section D (Long Answers), and Section E (Case-Study / Source-Based questions) under a 3-hour exam window with 15 minutes reading time.`;
  }
  if (spec.classLevel === 10) {
    return `${board} Class 10 ${sub} question papers carry a 70-mark written theory exam plus 30-mark internal/practical assessment (100 marks total). Part A consists of 20 OMR objective multiple-choice questions (1 mark each), while Part B tests descriptive short-answer, numerical/grammar, and long-answer questions across a 3 hour 15 minute schedule.`;
  }
  return `${board} ${cls} ${sub} board exams typically evaluate students out of 100 marks (100 marks theory for Hindi, Maths & Humanities; 70 marks written theory + 30 marks practical for Physics, Chemistry & Biology) over 3 hours 15 minutes, combining objective MCQs, very-short/short answers, and high-weightage long questions.`;
}

function buildDefaultPrepTips(spec: SeoLandingPageSpec): string[] {
  const cls = spec.classLevel ? `Class ${spec.classLevel}` : 'Class 10 & 12';
  const sub = spec.subject || 'each subject';
  const board = spec.boardName || 'UP Board';
  return [
    `Solve at least 3–5 sets of ${board} ${cls} ${sub} previous year papers in a timed 3-hour session to build speed and handwriting clarity.`,
    `Complete the 20-mark objective / OMR section within the first 25 minutes by verifying NCERT definitions, formulas, and grammar rules carefully.`,
    `Highlight recurring high-weightage chapters, derivations, diagrams, or essay topics that appear consistently across 2023–2026 sets.`,
    `Write clean step-by-step answers with underlined headings, SI units, and labeled diagrams to maximize step-marking credit.`,
  ];
}

function buildContextualFaqs(spec: SeoLandingPageSpec): SeoLandingFaq[] {
  const board = spec.boardName || 'UP Board';
  const cls = spec.classLevel ? `Class ${spec.classLevel}` : 'Class 10 and Class 12';
  const sub = spec.subject ? `${spec.subject} ` : '';
  const yr = spec.year ? `${spec.year} ` : '';
  const lang = spec.language || 'Hindi & English Medium';
  const baseFaqs: SeoLandingFaq[] = [...spec.faqs];

  const fallbackPool: SeoLandingFaq[] = [
    {
      question: `How can I read or download ${board} ${cls} ${sub}${yr}question papers PDF on mobile?`,
      answer: `Click "Open PDF" beside any published ${board} ${cls} ${sub}paper above to view it immediately in our fast mobile reader with pinch-zoom, page swipe, and dark mode. To download PDF files for offline revision, sign in with a free student account.`,
    },
    {
      question: `Are ${board} ${cls} ${sub}previous year papers free for ${lang} students?`,
      answer: `Yes. Reading notes, previous year papers, and model papers online on VidyaSetu is completely free for ${lang} students with zero paid subscriptions.`,
    },
    {
      question: `What is the exam duration and marking scheme for ${board} ${cls} ${sub}papers?`,
      answer: buildDefaultExamPattern(spec),
    },
    {
      question: `Do questions repeat from ${board} past 5-year papers and model papers?`,
      answer: `Yes. Analysing ${board} ${cls} ${sub}papers from the last 5 years shows strong repetition of core NCERT concepts, numerical templates, essays, and diagram-based long questions.`,
    },
    {
      question: `What if a specific ${board} ${yr}paper set is not listed yet?`,
      answer: `Only genuine verified PDFs uploaded to our library are displayed here—never broken links or dummy files. Try broadening your search in Smart Search or check back shortly as new set codes are published.`,
    },
  ];

  for (const candidate of fallbackPool) {
    if (baseFaqs.length >= 5) break;
    const dup = baseFaqs.some(
      (f) => f.question.toLowerCase().slice(0, 28) === candidate.question.toLowerCase().slice(0, 28)
    );
    if (!dup) {
      baseFaqs.push(candidate);
    }
  }
  return baseFaqs.slice(0, 5);
}

function enrichSpec(spec: SeoLandingPageSpec): SeoLandingPageSpec {
  const boardName =
    spec.boardName ??
    (spec.path.includes('cbse')
      ? 'CBSE'
      : spec.path.includes('bseb')
      ? 'Bihar Board (BSEB)'
      : spec.path.includes('mpbse')
      ? 'MP Board (MPBSE)'
      : 'UP Board (UPMSP)');
  const paperSetsLabel =
    spec.paperSetsLabel ??
    (spec.subject === 'Hindi'
      ? 'All Sets (301 / 801 Series)'
      : spec.category === 'Model Paper'
      ? 'Official Pattern & Practice Sets'
      : 'Multiple Set Codes (All Regions)');

  const withDefaults: SeoLandingPageSpec = {
    ...spec,
    boardName,
    paperSetsLabel,
  };
  return {
    ...withDefaults,
    examPatternOverview: spec.examPatternOverview ?? buildDefaultExamPattern(withDefaults),
    preparationTips: spec.preparationTips ?? buildDefaultPrepTips(withDefaults),
    faqs: buildContextualFaqs(withDefaults),
  };
}

const RAW_SEO_LANDING_PAGES: SeoLandingPageSpec[] = [
  // === MASTER UPMSP HUB PAGE (High-Intent All-Sets PYQ Archive) ===
  {
    path: '/pyq/school/upmsp',
    navLabel: 'UPMSP PYQ Archive',
    shortTag: 'UPMSP · All Sets',
    title: 'UPMSP UP Board PYQ Class 10 & 12 All Sets PDF | VidyaSetu',
    description:
      'Download free UPMSP UP Board Class 10 & 12 previous year question papers (PYQ) 2019–2026 PDF, all regional sets, Hindi & English Medium.',
    h1: 'UPMSP UP Board Previous Year Question Papers (PYQ) Class 10 & 12 PDF',
    hindiSubtitle: 'यूपी बोर्ड (UPMSP) कक्षा 10 एवं 12 पुराने प्रश्न पत्र सभी सेट पीडीएफ (हिंदी व अंग्रेजी माध्यम)',
    introParagraph:
      'Browse authentic UP Board (UPMSP) High School Class 10 and Intermediate Class 12 previous year question papers across all regional paper sets, subjects, and years (2019–2026). Read papers free online in our fast mobile PDF reader with no mandatory subscription, complete with exam pattern breakdowns and model paper practice.',
    keywords: [
      'UPMSP previous year question paper',
      'UP Board PYQ Class 10 12 PDF',
      'UPMSP PYQ all sets Hindi English medium',
      'UP Board old question paper PDF download',
      'UP Board High School Intermediate PYQ',
      'यूपी बोर्ड पुराने प्रश्न पत्र कक्षा 10 12 पीडीएफ',
    ],
    boardName: 'UP Board (UPMSP)',
    category: 'PYQ Archive',
    language: 'Hindi & English Medium',
    paperSetsLabel: 'All Regional Sets (301 / 801 / 824 Series)',
    examPatternOverview:
      'UPMSP Class 10 (High School) written theory carries 70 marks (including 20 OMR objective MCQs + 50 descriptive marks) plus 30 marks internal assessment over 3 hours 15 minutes. UPMSP Class 12 (Intermediate) evaluates students out of 100 marks (100 marks theory for Hindi, Maths & Humanities; 70 theory + 30 practical for Physics, Chemistry & Biology) with multiple regional set codes across Uttar Pradesh.',
    preparationTips: [
      'Start with the latest 2025–2026 UPMSP paper sets for each subject to match the current blueprint and OMR pattern.',
      'Compare multiple regional set codes (e.g., 301 series Hindi, 824 series Science) to spot high-frequency repeated questions.',
      'Practice every paper inside a strict 3 hour 15 minute timer so your speed stays comfortable in the final board exam.',
      'Pair previous year question papers with UPMSP Model Paper 2026 sets to test newly updated competency-based questions.',
    ],
    searchQuery: 'UP Board PYQ',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Where can I find UPMSP UP Board Class 10 & 12 PYQ PDFs for all regional sets?',
        answer:
          'You can browse published UPMSP Class 10 and Class 12 previous year question papers organized by year, subject, and set code right here on VidyaSetu, or filter instantly by subject code in Smart Search.',
      },
      {
        question: 'Are UP Board previous year question papers available in both Hindi and English Medium?',
        answer:
          'Yes. VidyaSetu indexes both Hindi Medium and English Medium UPMSP papers, including dual-language printed board sets where questions appear side by side.',
      },
      {
        question: 'Can I read UPMSP question papers online free without paying any fee?',
        answer:
          'Yes. Online viewing of published notes, UPMSP model papers, and Class 10 & 12 previous year question papers on VidyaSetu is completely free in our mobile-friendly PDF reader.',
      },
      {
        question: 'Which subjects are covered under the UP Board Class 10 and 12 PYQ bank?',
        answer:
          'Core subjects covered include Class 10 Science, Mathematics, Hindi, Social Science, and English, plus Class 12 Samanya/Sahityik Hindi, Physics, Chemistry, Mathematics, Biology, and stream subjects as verified PDFs are published.',
      },
      {
        question: 'How many years of UPMSP papers should a student solve before board exams?',
        answer:
          'Solving at least the last 5 years of UPMSP question papers along with official pattern model papers gives strong coverage of repeated long questions, numericals, essays, and OMR MCQs.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/up-board-class-10-science-2026',
      '/model-paper/up-board-2026',
      '/up-board-pyq-2026-hindi-medium',
      '/pyq-2025-up-board-hindi-medium',
      '/up-board-last-5-years-question-paper-pdf',
      '/upmsp-model-paper-class-10-12',
      '/up-board-vvi-important-questions-2026',
    ],
  },
  // === EXPLICITLY REQUESTED NESTED CANONICAL ROUTES ===
  {
    path: '/pyq/up-board-class-12-hindi-2026',
    navLabel: 'UP Class 12 Hindi PYQ 2026',
    shortTag: 'Class 12 · 2026',
    title: 'UP Board Class 12 Hindi PYQ 2026 Question Paper PDF | VidyaSetu',
    description:
      'Download UP Board Class 12 Hindi Previous Year Question Paper 2026 PDF sets (Samanya & Sahityik Hindi, 301 series) with exam pattern & tips.',
    h1: 'UP Board Class 12 Hindi Previous Year Question Paper 2026 PDF Download',
    hindiSubtitle: 'यूपी बोर्ड कक्षा 12 सामान्य एवं साहित्यिक हिंदी प्रश्न पत्र 2026 पीडीएफ',
    introParagraph:
      'Access authentic UP Board Class 12 Samanya Hindi and Sahityik Hindi 2026 question papers (301 series sets). Review gadya-padya vyakhya, jivan parichay, nibandh, Sanskrit section, and grammar questions in our fast mobile PDF reader.',
    keywords: [
      'UP Board Class 12 Hindi Previous Year Question Paper 2026 PDF Download',
      'UP Board Class 12 Hindi Paper 2026',
      'Class 12 Samanya Hindi 301 series 2026',
      'कक्षा 12 हिंदी प्रश्न पत्र 2026 पीडीएफ',
    ],
    boardName: 'UP Board (UPMSP)',
    classLevel: 12,
    subject: 'Hindi',
    year: 2026,
    category: 'PYQ',
    language: 'Hindi',
    paperSetsLabel: '301 Series (All Sets)',
    searchQuery: 'Class 12 Hindi 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Which UP Board Class 12 Hindi 2026 paper codes are covered here?',
        answer:
          'All published 301-series Samanya Hindi and Sahityik Hindi 2026 sets (including 301 BF, 301 BC, 301 HA, and more as verified PDFs go live) are listed below.',
      },
      {
        question: 'Does the 2026 Class 12 Hindi paper include both Samanya and Sahityik Hindi?',
        answer:
          'Yes. Science and Commerce students typically appear for Samanya Hindi (100 marks) while Humanities students appear for Sahityik Hindi; filter via Smart Search for your exact code.',
      },
    ],
    relatedPaths: [
      '/up-board-class-12-hindi-pyq-2025',
      '/pyq/up-board-class-10-science-2026',
      '/model-paper/up-board-2026',
      '/up-board-pyq-2026-hindi-medium',
    ],
  },
  {
    path: '/pyq/up-board-class-10-science-2026',
    navLabel: 'UP Class 10 Science PYQ 2026',
    shortTag: 'Class 10 · 2026',
    title: 'UP Board Class 10 Science PYQ 2026 Question Paper PDF | VidyaSetu',
    description:
      'Download UP Board Class 10 Science (विज्ञान) 2026 previous year question paper PDF with OMR 20 MCQs, numericals, diagrams & study notes.',
    h1: 'UP Board Class 10 Science Previous Year Question Paper 2026 PDF Download',
    hindiSubtitle: 'यूपी बोर्ड कक्षा 10 विज्ञान प्रश्न पत्र 2026 पीडीएफ डाउनलोड (हिंदी माध्यम)',
    introParagraph:
      'Prepare UP Board High School Class 10 Science (Physics, Chemistry & Biology) using real 2026 previous year question papers, 20-mark OMR objective practice, ray diagrams, and balanced chemical reaction questions.',
    keywords: [
      'UP Board Class 10 Science Previous Year Question Paper 2026 PDF Download',
      'UP Board Class 10 Vigyan Paper 2026',
      'Class 10 Science 824 series UPMSP',
      'कक्षा 10 विज्ञान प्रश्न पत्र 2026 पीडीएफ',
    ],
    boardName: 'UP Board (UPMSP)',
    classLevel: 10,
    subject: 'Science',
    year: 2026,
    category: 'PYQ',
    language: 'Hindi',
    paperSetsLabel: '824 Series (All Sets)',
    searchQuery: 'Class 10 Science 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'How many OMR objective questions come in UP Board Class 10 Science 2026?',
        answer:
          'Part A features 20 objective multiple-choice questions worth 1 mark each (7 Physics, 6 Chemistry, 7 Biology) answered on the OMR sheet, while Part B carries 50 descriptive marks.',
      },
      {
        question: 'Which Class 10 Science chapters have highest weightage in UP Board?',
        answer:
          'Light Reflection & Refraction, Electricity, Chemical Reactions, Metals & Non-Metals, Carbon Compounds, Life Processes, and Heredity regularly carry major board weightage.',
      },
    ],
    relatedPaths: [
      '/up-board-class-10-science-pyq-hindi-medium',
      '/pyq/up-board-class-12-hindi-2026',
      '/model-paper/up-board-2026',
      '/up-board-class-10-math-pyq-hindi-medium',
    ],
  },
  {
    path: '/model-paper/up-board-2026',
    navLabel: 'UP Board Model Paper 2026',
    shortTag: 'Model Paper 2026',
    title: 'UP Board Model Paper 2026 Class 10 & 12 PDF Download | VidyaSetu',
    description:
      'Practice latest UP Board Model Paper 2026 Class 10 & 12 PDF in Hindi & English Medium based on UPMSP blueprint, sample questions & tips.',
    h1: 'UP Board Model Paper 2026 Class 10 & 12 PDF Download (Latest Pattern)',
    hindiSubtitle: 'यूपी बोर्ड मॉडल पेपर 2026 कक्षा 10 एवं 12 पीडीएफ डाउनलोड (यूपीएमएसपी पैटर्न)',
    introParagraph:
      'Download and read UP Board 2026 Model Papers for High School (Class 10) and Intermediate (Class 12) designed around the latest UPMSP blueprint, chapter-wise weightage, OMR MCQs, and solved descriptive patterns.',
    keywords: [
      'UP Board Model Paper 2026 PDF Download',
      'UPMSP Model Paper 2026 Class 10 12',
      'UP Board Sample Paper 2026 Hindi Medium',
      'यूपी बोर्ड मॉडल पेपर 2026 पीडीएफ डाउनलोड',
    ],
    boardName: 'UP Board (UPMSP)',
    year: 2026,
    category: 'Model Paper',
    language: 'Hindi & English',
    paperSetsLabel: 'Class 10 & 12 Subject Sets',
    searchQuery: 'Model Paper 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Are UP Board 2026 Model Papers helpful for final board preparation?',
        answer:
          'Yes. Model papers follow the exact section layout, word-limit rules, and mark split used in UPMSP board examinations so students practice real exam pacing.',
      },
    ],
    relatedPaths: [
      '/up-board-model-paper-2026-pdf',
      '/up-board-model-paper-2027',
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/up-board-class-10-science-2026',
    ],
  },
  // === MULTI-BOARD (CBSE, BSEB, MPBSE) HIGH-INTENT PAGES ===
  {
    path: '/pyq/cbse-class-12-physics-2026',
    navLabel: 'CBSE 12th Physics PYQ 2026',
    shortTag: 'CBSE Class 12',
    title: 'CBSE Class 12 Physics PYQ 2026 Question Paper PDF | VidyaSetu',
    description:
      'Download CBSE Class 12 Physics 2026 previous year question paper PDF with competency questions, case studies, derivations & NCERT revision.',
    h1: 'CBSE Class 12 Physics Previous Year Question Paper 2026 PDF Download',
    hindiSubtitle: 'सीबीएसई कक्षा 12 भौतिक विज्ञान प्रश्न पत्र 2026 पीडीएफ',
    introParagraph:
      'Practice CBSE Class 12 Physics 2026 board papers featuring assertion-reasoning MCQs, numericals from Electrostatics, Magnetism & Optics, semiconductor circuits, and case-study questions.',
    keywords: [
      'CBSE Class 12 Physics Question Paper 2026 PDF',
      'CBSE Class 12 Physics PYQ solved',
      'CBSE Physics sample paper 2026',
    ],
    boardName: 'CBSE',
    classLevel: 12,
    subject: 'Physics',
    year: 2026,
    category: 'PYQ',
    language: 'English & Hindi',
    paperSetsLabel: 'Sets 1, 2 & 3 (55 Series)',
    searchQuery: 'CBSE Class 12 Physics',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/cbse-class-10-science-2026',
      '/model-paper/cbse-2026',
      '/up-board-class-12-physics-pyq-hindi-medium',
      '/pyq/up-board-class-12-hindi-2026',
    ],
  },
  {
    path: '/pyq/cbse-class-10-science-2026',
    navLabel: 'CBSE 10th Science PYQ 2026',
    shortTag: 'CBSE Class 10',
    title: 'CBSE Class 10 Science PYQ 2026 Question Paper PDF | VidyaSetu',
    description:
      'Access CBSE Class 10 Science 2026 previous year question paper PDF with competency MCQs, case-based sections & NCERT solutions free.',
    h1: 'CBSE Class 10 Science Previous Year Question Paper 2026 PDF Download',
    hindiSubtitle: 'सीबीएसई कक्षा 10 विज्ञान प्रश्न पत्र 2026 पीडीएफ',
    introParagraph:
      'Prepare CBSE Class 10 Science with past board question papers covering chemical equations, acids & bases, optics numericals, magnetic field diagrams, and NCERT exemplar concepts.',
    keywords: [
      'CBSE Class 10 Science Question Paper 2026 PDF',
      'CBSE Class 10 Science PYQ',
      'NCERT Class 10 Science board paper',
    ],
    boardName: 'CBSE',
    classLevel: 10,
    subject: 'Science',
    year: 2026,
    category: 'PYQ',
    language: 'English & Hindi',
    paperSetsLabel: 'Sets 1, 2 & 3 (31 Series)',
    searchQuery: 'CBSE Class 10 Science',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/cbse-class-12-physics-2026',
      '/model-paper/cbse-2026',
      '/pyq/up-board-class-10-science-2026',
      '/pyq/mpbse-class-10-science-2026',
    ],
  },
  {
    path: '/model-paper/cbse-2026',
    navLabel: 'CBSE Sample Paper 2026',
    shortTag: 'CBSE 2026',
    title: 'CBSE Sample & Model Paper 2026 Class 10 & 12 PDF | VidyaSetu',
    description:
      'Practice CBSE Class 10 & 12 Sample Question Paper 2026 PDFs, marking scheme blueprints, case studies, and NCERT revision notes free.',
    h1: 'CBSE Sample & Model Paper 2026 Class 10 & 12 PDF Download',
    hindiSubtitle: 'सीबीएसई सैंपल व मॉडल पेपर 2026 कक्षा 10 एवं 12 पीडीएफ',
    introParagraph:
      'Review CBSE Class 10 and Class 12 sample papers structured around 50% competency-based questions, assertion-reasoning MCQs, and structured NCERT numericals.',
    keywords: [
      'CBSE Sample Paper 2026 PDF Class 10 12',
      'CBSE Model Paper 2026',
      'CBSE board pattern practice paper',
    ],
    boardName: 'CBSE',
    year: 2026,
    category: 'Model Paper',
    language: 'English & Hindi',
    paperSetsLabel: 'Class 10 & 12 Sample Sets',
    searchQuery: 'CBSE Model Paper 2026',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/cbse-class-12-physics-2026',
      '/pyq/cbse-class-10-science-2026',
      '/model-paper/up-board-2026',
      '/pyq/bseb-class-12-hindi-2026',
    ],
  },
  {
    path: '/pyq/bseb-class-12-hindi-2026',
    navLabel: 'BSEB 12th Hindi PYQ 2026',
    shortTag: 'Bihar Board',
    title: 'Bihar Board Class 12 Hindi PYQ 2026 Paper PDF | VidyaSetu',
    description:
      'Read Bihar Board (BSEB) Class 12 Hindi 2026 previous year question paper PDF with objective OMR practice, essays & grammar notes.',
    h1: 'BSEB Bihar Board Class 12 Hindi Previous Year Paper 2026 PDF Download',
    hindiSubtitle: 'बिहार बोर्ड कक्षा 12 हिंदी प्रश्न पत्र 2026 पीडीएफ',
    introParagraph:
      'Browse Bihar School Examination Board (BSEB) Inter Class 12 Hindi question papers featuring 100 objective MCQs (attempt 50) plus subjective essays, letters, and textbook explanations.',
    keywords: [
      'Bihar Board Class 12 Hindi Question Paper 2026',
      'BSEB 12th Hindi PYQ PDF',
      'बिहार बोर्ड कक्षा 12 हिंदी पेपर',
    ],
    boardName: 'Bihar Board (BSEB)',
    classLevel: 12,
    subject: 'Hindi',
    year: 2026,
    category: 'PYQ',
    language: 'Hindi',
    paperSetsLabel: 'Set A–J Objective + Subjective',
    searchQuery: 'Bihar Board Class 12 Hindi',
    priority: '0.85',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/mpbse-class-10-science-2026',
      '/model-paper/up-board-2026',
      '/up-board-question-bank-hindi-medium',
    ],
  },
  {
    path: '/pyq/mpbse-class-10-science-2026',
    navLabel: 'MPBSE 10th Science PYQ 2026',
    shortTag: 'MP Board',
    title: 'MP Board Class 10 Science PYQ 2026 Paper PDF | VidyaSetu',
    description:
      'Download MP Board (MPBSE) Class 10 Science 2026 previous year question paper PDF, objective fill-in-the-blanks & NCERT solutions free.',
    h1: 'MPBSE MP Board Class 10 Science Previous Year Question Paper 2026 PDF',
    hindiSubtitle: 'एमपी बोर्ड कक्षा 10 विज्ञान प्रश्न पत्र 2026 पीडीएफ',
    introParagraph:
      'Study Madhya Pradesh Board (MPBSE) Class 10 Science previous year papers including objective match-the-following/true-false questions and Hindi/English medium NCERT answers.',
    keywords: [
      'MP Board Class 10 Science Question Paper 2026',
      'MPBSE 10th Science PYQ PDF',
      'एमपी बोर्ड कक्षा 10 विज्ञान पेपर',
    ],
    boardName: 'MP Board (MPBSE)',
    classLevel: 10,
    subject: 'Science',
    year: 2026,
    category: 'PYQ',
    language: 'Hindi & English',
    paperSetsLabel: 'Sets A, B, C & D',
    searchQuery: 'MP Board Class 10 Science',
    priority: '0.85',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/up-board-class-10-science-2026',
      '/pyq/cbse-class-10-science-2026',
      '/pyq/bseb-class-12-hindi-2026',
      '/model-paper/up-board-2026',
    ],
  },

  // === EXISTING UP BOARD TRENDING SLUGS (PRESERVED FOR FULL BACKWARD COMPATIBILITY) ===
  {
    path: '/pyq-2025-up-board-hindi-medium',
    navLabel: 'PYQ 2025 Hindi Medium',
    shortTag: 'Trending 2025',
    title: 'UP Board PYQ 2025 Hindi Medium PDF Class 10 & 12 | VidyaSetu',
    description:
      'Download UP Board PYQ 2025 Hindi Medium question papers, solved PDFs, and repeated questions for Class 10 & Class 12. Fast online viewer & free notes.',
    h1: 'UP Board PYQ 2025 Hindi Medium — Solved Question Papers PDF',
    hindiSubtitle: 'यूपी बोर्ड पिछले वर्ष के प्रश्न पत्र 2025 हिंदी माध्यम (कक्षा 10 व 12)',
    introParagraph:
      'Access authentic UP Board 2025 previous year question papers (PYQ) in Hindi Medium for Class 10 and Class 12 across all published sets. Read online instantly with pinch-zoom and annotations or sign in free to download PDF copies for offline board exam revision.',
    keywords: [
      'PYQ 2025 UP Board Hindi Medium',
      'UP Board previous year paper 2025 PDF',
      'Class 12 UP Board PYQ 2025 Hindi Medium',
      'Class 10 UP Board PYQ 2025 Hindi Medium',
      'यूपी बोर्ड प्रश्न पत्र 2025 हिंदी माध्यम',
      'पिछले वर्ष के पेपर 2025 पीडीएफ',
      'UPMSP old paper 2025',
    ],
    year: 2025,
    language: 'Hindi',
    searchQuery: 'UP Board 2025 Hindi',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Where can I read UP Board PYQ 2025 Hindi Medium papers online?',
        answer:
          'All published Class 10 and Class 12 UP Board 2025 Hindi Medium papers on this page open directly inside the fast mobile PDF reader with zoom, rotation, night mode, and page swipe.',
      },
      {
        question: 'Are UP Board 2025 previous year papers free to access?',
        answer:
          'Yes. Reading online is completely free without sign-in. To download a PYQ PDF to your device, create a free student account in one tap.',
      },
      {
        question: 'Which subjects are covered under UP Board 2025 Hindi Medium?',
        answer:
          'We continuously publish Hindi, Samanya Hindi, Physics, Chemistry, Mathematics, Biology, English, Science, and Social Science papers set-wise as verified PDFs are uploaded.',
      },
    ],
    relatedPaths: [
      '/up-board-pyq-2026-hindi-medium',
      '/up-board-class-12-hindi-pyq-2025',
      '/up-board-last-5-years-question-paper-pdf',
      '/model-paper/up-board-2026',
    ],
  },
  {
    path: '/up-board-pyq-2026-hindi-medium',
    navLabel: 'PYQ 2026 Hindi Medium',
    shortTag: 'Latest 2026',
    title: 'UP Board PYQ 2026 Hindi Medium Question Papers PDF | VidyaSetu',
    description:
      'Explore UP Board 2026 Hindi Medium previous year papers, set-wise question paper PDFs, and solved notes for Class 10 and Class 12 board exam prep.',
    h1: 'UP Board PYQ 2026 Hindi Medium — Question Papers PDF',
    hindiSubtitle: 'यूपी बोर्ड प्रश्न पत्र 2026 हिंदी माध्यम सभी सेट (कक्षा 10 व 12)',
    introParagraph:
      'Browse the latest UP Board 2026 question papers in Hindi Medium by paper code and subject. Practice real exam-format papers, check repeated questions, and revise chapter-wise concepts to score higher in board examinations.',
    keywords: [
      'UP Board PYQ 2026 Hindi Medium',
      'UP Board Question Paper 2026 PDF',
      'Class 12 question paper 2026 UP Board',
      'Class 10 question paper 2026 UP Board',
      'यूपी बोर्ड पेपर 2026 पीडीएफ डाउनलोड',
      'UPMSP 2026 original paper',
    ],
    year: 2026,
    language: 'Hindi',
    searchQuery: 'UP Board 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'How do I find a specific UP Board 2026 paper code like 301 BF or 301 BC?',
        answer:
          'Use the search box at the top of this page and type the paper code (for example 301 BF or 301 BC) along with the subject name to locate the exact published PDF.',
      },
      {
        question: 'Are Class 12 Hindi 2026 question papers available in Hindi Medium?',
        answer:
          'Yes. Published Class 12 Hindi 2026 papers appear immediately below whenever marked live, and can be read smoothly on mobile.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/up-board-class-10-science-2026',
      '/pyq-2025-up-board-hindi-medium',
      '/model-paper/up-board-2026',
    ],
  },
  {
    path: '/up-board-model-paper-2026-pdf',
    navLabel: 'Model Paper 2026 PDF',
    shortTag: 'Model Paper',
    title: 'UP Board Model Paper 2026 PDF Download Hindi Medium | VidyaSetu',
    description:
      'Practice UP Board Class 10 & 12 Model Paper 2026 PDF in Hindi Medium based on the latest UPMSP board pattern, sample questions & solved solutions.',
    h1: 'UP Board Model Paper 2026 PDF — Class 10 & 12 Hindi Medium',
    hindiSubtitle: 'यूपी बोर्ड मॉडल पेपर 2026 पीडीएफ डाउनलोड (नया परीक्षा पैटर्न)',
    introParagraph:
      'Prepare with UP Board 2026 model papers, sample papers, and guess papers structured around the latest UPMSP exam pattern. Compare mark distribution, short vs. long answer weightage, and objective MCQs before exam day.',
    keywords: [
      'UP Board Model Paper 2026 PDF',
      'UPMSP Model Paper 2026 Hindi Medium',
      'UP Board Sample Paper 2026 Class 10 12',
      'यूपी बोर्ड मॉडल पेपर 2026 हिंदी माध्यम',
      'कक्षा 10 12 मॉडल पेपर पीडीएफ',
      'UP Board guess paper 2026',
    ],
    year: 2026,
    category: 'Model Paper',
    language: 'Hindi',
    searchQuery: 'Model Paper 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Are these model papers aligned with the new UPMSP board exam pattern?',
        answer:
          'Yes. Search results surface model papers and sample papers tagged for the UP Board 2026 curriculum, including OMR/MCQ objective patterns where applicable.',
      },
      {
        question: 'Can I filter model papers by Class 10 or Class 12?',
        answer:
          'Use the quick links below or type Class 10 / Class 12 plus your subject in the search bar to filter matching model papers instantly.',
      },
    ],
    relatedPaths: [
      '/model-paper/up-board-2026',
      '/up-board-model-paper-2027',
      '/upmsp-model-paper-class-10-12',
      '/up-board-vvi-important-questions-2026',
    ],
  },
  {
    path: '/up-board-model-paper-2027',
    navLabel: 'Model Paper 2027',
    shortTag: 'New 2027',
    title: 'UP Board Model Paper 2027 Class 10 & 12 PDF Notes | VidyaSetu',
    description:
      'Prepare early for UP Board 2027 exams with updated sample papers, expected VVI questions, previous year papers, and chapter-wise Hindi Medium notes.',
    h1: 'UP Board Model Paper 2027 — Expected Papers & VVI Prep',
    hindiSubtitle: 'यूपी बोर्ड मॉडल पेपर 2027 व अनुमानित प्रश्न पत्र (कक्षा 10 व 12)',
    introParagraph:
      'Start UP Board 2027 board exam preparation early with expected model papers, high-weightage chapter-wise notes, and previous year question trends from 2024–2026.',
    keywords: [
      'UP Board Model Paper 2027',
      'UP Board 2027 expected questions',
      'UP Board Class 12 preparation 2027',
      'UP Board Class 10 model paper 2027',
      'यूपी बोर्ड मॉडल पेपर 2027',
      'UP Board VVI 2027',
    ],
    year: 2027,
    category: 'Model Paper',
    searchQuery: 'UP Board 2027',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'How should students prepare for UP Board 2027 right now?',
        answer:
          'Combine NCERT chapter-wise notes with the last 5 years of UP Board PYQs (2022–2026). Most board exam questions repeat core concepts and numerical patterns.',
      },
    ],
    relatedPaths: [
      '/model-paper/up-board-2026',
      '/up-board-last-5-years-question-paper-pdf',
      '/up-board-pyq-2026-hindi-medium',
      '/up-board-question-bank-hindi-medium',
    ],
  },
  {
    path: '/up-board-class-12-hindi-pyq-2026',
    navLabel: '12th Hindi Paper 2026',
    shortTag: 'Class 12',
    title: 'UP Board Class 12 Hindi Question Paper 2026 PDF | VidyaSetu',
    description:
      'Read UP Board Class 12 Samanya Hindi & Sahityik Hindi Question Paper 2026 PDF sets (301 series) with fast mobile viewer and free revision notes.',
    h1: 'UP Board Class 12 Hindi Question Paper 2026 PDF (All Sets)',
    hindiSubtitle: 'कक्षा 12 सामान्य हिंदी / साहित्यिक हिंदी प्रश्न पत्र 2026',
    introParagraph:
      'Review published UP Board Class 12 Hindi 2026 question papers including 301-series paper codes. Practice gadya-padya vyakhya, jivan parichay, nibandh, and grammar sections from real board sets.',
    keywords: [
      'UP Board Class 12 Hindi Question Paper 2026',
      'Class 12 Samanya Hindi paper 2026 PDF',
      '301 BF Hindi paper 2026',
      'कक्षा 12 हिंदी पेपर 2026 पीडीएफ',
      'UPMSP Class 12 Hindi PYQ 2026',
    ],
    classLevel: 12,
    subject: 'Hindi',
    year: 2026,
    language: 'Hindi',
    searchQuery: 'Class 12 Hindi 2026',
    priority: '0.95',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Which Class 12 Hindi 2026 paper codes can I search here?',
        answer:
          'All published 301-series Hindi question papers (like 301 BC, 301 BF, and more as added) appear directly in the live results list below.',
      },
      {
        question: 'Is this useful for both Samanya Hindi and Sahityik Hindi students?',
        answer:
          'Yes. Search specifically for "Samanya Hindi" or "Sahityik Hindi" to narrow papers matching your exact UP Board stream.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/up-board-class-12-hindi-pyq-2025',
      '/up-board-class-12-physics-pyq-hindi-medium',
      '/up-board-class-12-chemistry-pyq-hindi-medium',
    ],
  },
  {
    path: '/up-board-class-12-hindi-pyq-2025',
    navLabel: '12th Hindi Paper 2025',
    shortTag: 'Class 12',
    title: 'UP Board Class 12 Hindi Question Paper 2025 PDF | VidyaSetu',
    description:
      'Download UP Board Class 12 Hindi 2025 previous year question paper PDFs in Hindi Medium. Study real board questions, vyakhya, and essay topics.',
    h1: 'UP Board Class 12 Hindi Question Paper 2025 PDF',
    hindiSubtitle: 'यूपी बोर्ड कक्षा 12 हिंदी पिछले साल का पेपर 2025 पीडीएफ',
    introParagraph:
      'Study UP Board Class 12 Hindi 2025 previous year question papers to identify repeated authors, literary questions, Sanskrit gadya-padya translations, and high-scoring essay topics.',
    keywords: [
      'UP Board Class 12 Hindi Question Paper 2025',
      'Class 12 Hindi PYQ 2025 PDF UP Board',
      'कक्षा 12 हिंदी 2025 पेपर पीडीएफ',
      'UP Board 12th Hindi old paper 2025',
    ],
    classLevel: 12,
    subject: 'Hindi',
    year: 2025,
    language: 'Hindi',
    searchQuery: 'Class 12 Hindi 2025',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Why solve the Class 12 Hindi 2025 paper before 2026/2027 exams?',
        answer:
          'UP Board frequently repeats key authors, jivan parichay formats, and sandhi/alankar grammar rules across consecutive exam years.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq-2025-up-board-hindi-medium',
      '/up-board-last-5-years-question-paper-pdf',
      '/up-board-class-10-hindi-model-paper',
    ],
  },
  {
    path: '/up-board-class-12-physics-pyq-hindi-medium',
    navLabel: '12th Physics PYQ',
    shortTag: 'Class 12 Science',
    title: 'UP Board Class 12 Physics PYQ Hindi Medium PDF | VidyaSetu',
    description:
      'Find UP Board Class 12 Physics (भौतिक विज्ञान) previous year papers, derivations, numericals, VVI questions & chapter-wise notes PDF in Hindi.',
    h1: 'UP Board Class 12 Physics PYQ & Important Questions (Hindi Medium)',
    hindiSubtitle: 'कक्षा 12 भौतिक विज्ञान पुराने प्रश्न पत्र व महत्वपूर्ण प्रश्न',
    introParagraph:
      'Master UP Board Class 12 Physics with real previous year question papers, chapter-wise derivations, Gauss Law & Optics numericals, and VVI board exam questions tailored for Hindi Medium students.',
    keywords: [
      'UP Board Class 12 Physics PYQ Hindi Medium',
      'Class 12 Physics previous year paper UP Board PDF',
      'भौतिक विज्ञान कक्षा 12 पुराने प्रश्न पत्र',
      'UPMSP Class 12 Physics model paper',
      'Physics VVI questions class 12 UP Board',
    ],
    classLevel: 12,
    subject: 'Physics',
    language: 'Hindi',
    searchQuery: 'Class 12 Physics PYQ',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Which Class 12 Physics chapters carry the highest UP Board weightage?',
        answer:
          'Electrostatics, Current Electricity, Magnetic Effects, Optics (Ray & Wave), and Semiconductor Electronics consistently carry major marks across UP Board sets.',
      },
    ],
    relatedPaths: [
      '/up-board-class-12-chemistry-pyq-hindi-medium',
      '/up-board-class-12-math-pyq-hindi-medium',
      '/up-board-class-12-biology-pyq-hindi-medium',
      '/pyq/cbse-class-12-physics-2026',
    ],
  },
  {
    path: '/up-board-class-12-chemistry-pyq-hindi-medium',
    navLabel: '12th Chemistry PYQ',
    shortTag: 'Class 12 Science',
    title: 'UP Board Class 12 Chemistry PYQ Hindi Medium PDF | VidyaSetu',
    description:
      'Study UP Board Class 12 Chemistry (रसायन विज्ञान) previous year papers, named organic reactions, numericals, and solved notes PDF in Hindi Medium.',
    h1: 'UP Board Class 12 Chemistry PYQ & Notes (Hindi Medium)',
    hindiSubtitle: 'कक्षा 12 रसायन विज्ञान पुराने प्रश्न पत्र व महत्वपूर्ण अभिक्रियाएँ',
    introParagraph:
      'Revise UP Board Class 12 Chemistry efficiently using real past question papers, Electrochemistry & Solutions numericals, and repeated organic named reactions in clear Hindi Medium.',
    keywords: [
      'UP Board Class 12 Chemistry PYQ Hindi Medium',
      'Class 12 Chemistry question paper PDF UP Board',
      'रसायन विज्ञान कक्षा 12 पुराने प्रश्न पत्र',
      'UP Board 12th Chemistry VVI questions',
    ],
    classLevel: 12,
    subject: 'Chemistry',
    language: 'Hindi',
    searchQuery: 'Class 12 Chemistry PYQ',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Are Organic Chemistry named reactions frequently repeated in UP Board?',
        answer:
          'Yes. Reactions such as Aldol Condensation, Cannizzaro, Wurtz, Kolbe, and Reimer-Tiemann appear regularly in Class 12 board papers.',
      },
    ],
    relatedPaths: [
      '/up-board-class-12-physics-pyq-hindi-medium',
      '/up-board-class-12-math-pyq-hindi-medium',
      '/up-board-class-12-biology-pyq-hindi-medium',
      '/up-board-question-bank-hindi-medium',
    ],
  },
  {
    path: '/up-board-class-12-math-pyq-hindi-medium',
    navLabel: '12th Maths PYQ',
    shortTag: 'Class 12 Science',
    title: 'UP Board Class 12 Maths PYQ Solved Paper PDF | VidyaSetu',
    description:
      'Practice UP Board Class 12 Mathematics (गणित) previous year papers, calculus, matrices, probability & solved question bank PDF in Hindi Medium.',
    h1: 'UP Board Class 12 Maths PYQ & Model Papers (Hindi Medium)',
    hindiSubtitle: 'कक्षा 12 गणित पिछले वर्षों के हल प्रश्न पत्र व मॉडल पेपर',
    introParagraph:
      'Build speed and accuracy in UP Board Class 12 Mathematics with real previous year question papers covering Differentiation, Integration, Differential Equations, Vectors, 3D Geometry, and Linear Programming.',
    keywords: [
      'UP Board Class 12 Maths PYQ PDF',
      'Class 12 Mathematics solved paper UP Board',
      'कक्षा 12 गणित पुराने प्रश्न पत्र यूपी बोर्ड',
      'UP Board 12th math model paper Hindi medium',
    ],
    classLevel: 12,
    subject: 'Mathematics',
    language: 'Hindi',
    searchQuery: 'Class 12 Maths PYQ',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Which units score the most marks in UP Board Class 12 Maths?',
        answer:
          'Calculus (Differentiation, Integration, Differential Equations) alone carries roughly 40%+ of total marks, followed by Vectors & 3D Geometry and Matrices/Determinants.',
      },
    ],
    relatedPaths: [
      '/up-board-class-12-physics-pyq-hindi-medium',
      '/up-board-class-12-chemistry-pyq-hindi-medium',
      '/up-board-class-10-math-pyq-hindi-medium',
      '/up-board-last-5-years-question-paper-pdf',
    ],
  },
  {
    path: '/up-board-class-12-biology-pyq-hindi-medium',
    navLabel: '12th Biology PYQ',
    shortTag: 'Class 12 Bio',
    title: 'UP Board Class 12 Biology PYQ Hindi Medium PDF | VidyaSetu',
    description:
      'Access UP Board Class 12 Biology (जीव विज्ञान) previous year papers, labeled diagrams, genetics questions & model paper PDF in Hindi Medium.',
    h1: 'UP Board Class 12 Biology PYQ & Important Questions (Hindi Medium)',
    hindiSubtitle: 'कक्षा 12 जीव विज्ञान पुराने प्रश्न पत्र व महत्वपूर्ण चित्र',
    introParagraph:
      'Prepare UP Board Class 12 Biology with previous year papers, reproduction & genetics notes, biotechnology long answers, and repeatedly asked diagram-based board questions.',
    keywords: [
      'UP Board Class 12 Biology PYQ Hindi Medium',
      'Class 12 Biology previous year paper UP Board',
      'जीव विज्ञान कक्षा 12 पुराने प्रश्न पत्र',
      'UP Board 12th Biology VVI questions',
    ],
    classLevel: 12,
    subject: 'Biology',
    language: 'Hindi',
    searchQuery: 'Class 12 Biology PYQ',
    priority: '0.85',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Do diagrams carry extra marks in UP Board Class 12 Biology?',
        answer:
          'Yes. Clean, well-labeled diagrams for gametogenesis, DNA replication, antibody structure, and sewage treatment plants significantly improve answer presentation and marks.',
      },
    ],
    relatedPaths: [
      '/up-board-class-12-chemistry-pyq-hindi-medium',
      '/up-board-class-12-physics-pyq-hindi-medium',
      '/pyq/up-board-class-12-hindi-2026',
      '/up-board-vvi-important-questions-2026',
    ],
  },
  {
    path: '/up-board-class-10-science-pyq-hindi-medium',
    navLabel: '10th Science PYQ',
    shortTag: 'Class 10',
    title: 'UP Board Class 10 Science PYQ Hindi Medium PDF | VidyaSetu',
    description:
      'Browse UP Board High School Class 10 Science (विज्ञान) previous year papers, OMR MCQs, physics numericals & model paper PDF in Hindi Medium.',
    h1: 'UP Board Class 10 Science PYQ & Model Papers (Hindi Medium)',
    hindiSubtitle: 'कक्षा 10 विज्ञान पुराने प्रश्न पत्र व बहुविकल्पीय प्रश्न (OMR)',
    introParagraph:
      'Study UP Board Class 10 Science (Physics, Chemistry & Biology) with previous year question papers, chemical equations, mirror/lens numericals, and 20-mark OMR MCQ practice.',
    keywords: [
      'UP Board Class 10 Science PYQ Hindi Medium',
      'Class 10 Vigyan previous year paper PDF',
      'कक्षा 10 विज्ञान पुराने प्रश्न पत्र यूपी बोर्ड',
      'UPMSP Class 10 Science model paper',
    ],
    classLevel: 10,
    subject: 'Science',
    language: 'Hindi',
    searchQuery: 'Class 10 Science PYQ',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Does Class 10 UP Board Science include 20 OMR MCQ questions?',
        answer:
          'Yes. The High School Science pattern includes 20 objective multiple-choice questions on an OMR sheet followed by descriptive Physics, Chemistry, and Biology sections.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-10-science-2026',
      '/up-board-class-10-math-pyq-hindi-medium',
      '/up-board-class-10-hindi-model-paper',
      '/up-board-class-10-social-science-pyq',
    ],
  },
  {
    path: '/up-board-class-10-math-pyq-hindi-medium',
    navLabel: '10th Maths PYQ',
    shortTag: 'Class 10',
    title: 'UP Board Class 10 Maths PYQ Hindi Medium PDF | VidyaSetu',
    description:
      'Download UP Board Class 10 Mathematics (गणित) previous year papers, trigonometry, algebra & geometry solved PDF notes in Hindi Medium.',
    h1: 'UP Board Class 10 Maths PYQ & Important Questions (Hindi Medium)',
    hindiSubtitle: 'कक्षा 10 गणित पुराने प्रश्न पत्र व हल सहित मॉडल पेपर',
    introParagraph:
      'Practice real UP Board Class 10 Mathematics question papers covering Real Numbers, Quadratic Equations, Trigonometry, Coordinate Geometry, Surface Areas, and Statistics.',
    keywords: [
      'UP Board Class 10 Maths PYQ Hindi Medium',
      'Class 10 Ganit question paper PDF UP Board',
      'कक्षा 10 गणित पुराने प्रश्न पत्र',
      'UP Board High School math model paper',
    ],
    classLevel: 10,
    subject: 'Mathematics',
    language: 'Hindi',
    searchQuery: 'Class 10 Maths PYQ',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'How to score 90+ in UP Board Class 10 Maths?',
        answer:
          'Practice NCERT examples, Trigonometry identities, and the last 5 years of UP Board papers under timed exam conditions to avoid calculation mistakes.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-10-science-2026',
      '/up-board-class-10-hindi-model-paper',
      '/up-board-class-10-social-science-pyq',
      '/up-board-last-5-years-question-paper-pdf',
    ],
  },
  {
    path: '/up-board-class-10-hindi-model-paper',
    navLabel: '10th Hindi Paper',
    shortTag: 'Class 10',
    title: 'UP Board Class 10 Hindi Model Paper & PYQ PDF | VidyaSetu',
    description:
      'Read UP Board Class 10 High School Hindi model paper, previous year question paper PDF, jivan parichay & OMR grammar questions in Hindi.',
    h1: 'UP Board Class 10 Hindi Model Paper & Previous Year Papers',
    hindiSubtitle: 'कक्षा 10 हिंदी मॉडल पेपर व पुराने प्रश्न पत्र पीडीएफ',
    introParagraph:
      'Prepare High School Hindi with UP Board model papers, previous year papers, repeated jivan parichay (Acharya Ramchandra Shukla, Surdas, Tulsidas), Sanskrit translations, and OMR grammar MCQs.',
    keywords: [
      'UP Board Class 10 Hindi model paper PDF',
      'Class 10 Hindi previous year paper UP Board',
      'कक्षा 10 हिंदी मॉडल पेपर यूपी बोर्ड',
      'UP Board 10th Hindi important questions',
    ],
    classLevel: 10,
    subject: 'Hindi',
    language: 'Hindi',
    searchQuery: 'Class 10 Hindi',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'What are the most important topics in UP Board Class 10 Hindi?',
        answer:
          'Focus on gadya/padya vikas ke prashna (OMR), ras-chhand-alankar, author/poet jivan parichay, Sanskrit khand shloka/translation, and nibandh writing.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-10-science-2026',
      '/up-board-class-10-math-pyq-hindi-medium',
      '/pyq/up-board-class-12-hindi-2026',
      '/upmsp-model-paper-class-10-12',
    ],
  },
  {
    path: '/up-board-class-10-social-science-pyq',
    navLabel: '10th Social Science',
    shortTag: 'Class 10',
    title: 'UP Board Class 10 Social Science PYQ Hindi PDF | VidyaSetu',
    description:
      'Explore UP Board Class 10 Social Science (सामाजिक विज्ञान) previous year papers, map work, history, civics & geography notes PDF in Hindi.',
    h1: 'UP Board Class 10 Social Science PYQ & Map Work (Hindi Medium)',
    hindiSubtitle: 'कक्षा 10 सामाजिक विज्ञान पुराने प्रश्न पत्र व मानचित्र कार्य',
    introParagraph:
      'Prepare History, Geography, Civics, and Economics for UP Board High School using previous year question papers, repeated short/long answers, and high-scoring India map questions.',
    keywords: [
      'UP Board Class 10 Social Science PYQ',
      'सामाजिक विज्ञान कक्षा 10 पुराने प्रश्न पत्र',
      'Class 10 SST model paper UP Board PDF',
      'UP Board Class 10 map work questions',
    ],
    classLevel: 10,
    subject: 'Social Science',
    language: 'Hindi',
    searchQuery: 'Class 10 Social Science',
    priority: '0.85',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'How many marks is map work in UP Board Class 10 Social Science?',
        answer:
          'Map work carries 10 marks (5 marks History + 5 marks Geography), making it one of the easiest scoring sections when practiced from past papers.',
      },
    ],
    relatedPaths: [
      '/pyq/up-board-class-10-science-2026',
      '/up-board-class-10-hindi-model-paper',
      '/up-board-class-10-math-pyq-hindi-medium',
      '/up-board-question-bank-hindi-medium',
    ],
  },
  {
    path: '/up-board-last-5-years-question-paper-pdf',
    navLabel: 'Last 5 Years PYQ',
    shortTag: '5-Year Pack',
    title: 'UP Board Last 5 Years Question Paper PDF Class 10 & 12 | VidyaSetu',
    description:
      'Practice UP Board last 5 years previous year question papers (2022–2026) PDF in Hindi & English for Class 10 and Class 12 board exam revision.',
    h1: 'UP Board Last 5 Years Question Papers PDF (Class 10 & 12)',
    hindiSubtitle: 'यूपी बोर्ड पिछले 5 वर्षों के हल प्रश्न पत्र (2022 से 2026)',
    introParagraph:
      'Solving the last 5 years of UP Board papers is the single fastest way to understand repeated board questions, mark weightage, and real exam timing across Class 10 and Class 12 subjects.',
    keywords: [
      'UP Board last 5 years question paper PDF',
      'UP Board last 10 year paper Hindi medium',
      'यूपी बोर्ड पिछले 5 साल के पेपर पीडीएफ',
      'most repeated PYQ UP Board',
    ],
    category: 'PYQ',
    searchQuery: 'UP Board PYQ',
    priority: '0.9',
    changefreq: 'daily',
    faqs: [
      {
        question: 'Are questions really repeated from the last 5 years of UP Board exams?',
        answer:
          'Yes. Across Physics, Chemistry, Hindi, Maths, and Science, a large share of long-answer and short-answer concepts repeat from previous 3–5 year sets.',
      },
    ],
    relatedPaths: [
      '/pyq-2025-up-board-hindi-medium',
      '/up-board-pyq-2026-hindi-medium',
      '/up-board-vvi-important-questions-2026',
      '/up-board-question-bank-hindi-medium',
    ],
  },
  {
    path: '/up-board-vvi-important-questions-2026',
    navLabel: 'VVI Questions 2026',
    shortTag: 'VVI / Top 100',
    title: 'UP Board VVI Important Questions 2026 Class 10 & 12 | VidyaSetu',
    description:
      'Get UP Board Class 10 & 12 VVI most important questions, repeated board questions, top 100 expected questions & revision notes in Hindi Medium.',
    h1: 'UP Board VVI & Most Important Questions 2026 (Class 10 & 12)',
    hindiSubtitle: 'यूपी बोर्ड अति महत्वपूर्ण प्रश्न एवं बार-बार पूछे जाने वाले प्रश्न',
    introParagraph:
      'Focus your final revision on high-probability VVI (Very Very Important) questions, repeated PYQ concepts, and chapter-wise short and long answer checklists for UP Board Class 10 and Class 12.',
    keywords: [
      'UP Board VVI questions 2026',
      'UP Board most important questions class 12',
      'कक्षा 10 12 अति महत्वपूर्ण प्रश्न',
      'बार-बार पूछे जाने वाले प्रश्न यूपी बोर्ड',
      'Top 100 questions UP Board',
    ],
    category: 'Important Questions',
    language: 'Hindi',
    searchQuery: 'VVI Important Questions',
    priority: '0.9',
    changefreq: 'daily',
    faqs: [
      {
        question: 'How are VVI questions different from normal notes?',
        answer:
          'VVI sets highlight the specific definitions, derivations, reactions, and essays that appear most frequently across UP Board previous year question papers.',
      },
    ],
    relatedPaths: [
      '/up-board-pyq-2026-hindi-medium',
      '/model-paper/up-board-2026',
      '/up-board-question-bank-hindi-medium',
      '/up-board-last-5-years-question-paper-pdf',
    ],
  },
  {
    path: '/up-board-question-bank-hindi-medium',
    navLabel: 'Question Bank Hindi',
    shortTag: 'Question Bank',
    title: 'UP Board Question Bank Hindi Medium Class 10 & 12 PDF | VidyaSetu',
    description:
      'Study UP Board chapter-wise Question Bank PDF in Hindi Medium with MCQs, short answers, long questions, solved PYQs, and quick revision notes.',
    h1: 'UP Board Chapter-Wise Question Bank (Hindi Medium)',
    hindiSubtitle: 'यूपी बोर्ड अध्यायवार प्रश्न बैंक व हल सहित नोट्स पीडीएफ',
    introParagraph:
      'Search chapter-wise UP Board question banks, objective MCQ collections, handwritten revision notes, and solved paper compilations in Hindi Medium for fast board preparation.',
    keywords: [
      'UP Board Question Bank Hindi Medium PDF',
      'Chapter wise question bank UP Board',
      'यूपी बोर्ड प्रश्न बैंक पीडीएफ डाउनलोड',
      'Class 12 question bank Hindi medium',
      'Class 10 question bank Hindi medium',
    ],
    category: 'Question Bank',
    language: 'Hindi',
    searchQuery: 'Question Bank Hindi',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Can I search question banks chapter-by-chapter?',
        answer:
          'Yes. Type your subject name plus the chapter number or chapter title in the search bar to locate matching chapter-wise PDFs and notes.',
      },
    ],
    relatedPaths: [
      '/up-board-vvi-important-questions-2026',
      '/up-board-last-5-years-question-paper-pdf',
      '/pyq-2025-up-board-hindi-medium',
      '/upmsp-model-paper-class-10-12',
    ],
  },
  {
    path: '/upmsp-model-paper-class-10-12',
    navLabel: 'UPMSP Model Papers',
    shortTag: 'UPMSP Pattern',
    title: 'UPMSP Model Paper Class 10 & 12 Hindi English PDF | VidyaSetu',
    description:
      'Explore UPMSP High School & Intermediate model papers, board pattern sample papers, previous year PDFs, and solved study material free online.',
    h1: 'UPMSP Model Paper Class 10 & 12 — Latest Board Pattern',
    hindiSubtitle: 'यूपीएमएसपी हाई स्कूल एवं इंटरमीडिएट मॉडल पेपर पीडीएफ',
    introParagraph:
      'Check UPMSP High School (Class 10) and Intermediate (Class 12) exam pattern resources including model papers, previous year board papers, and Hindi/English medium study material.',
    keywords: [
      'UPMSP model paper class 10 12 PDF',
      'upmsp edu in model paper',
      'UPMSP High School Intermediate sample paper',
      'यूपीएमएसपी मॉडल पेपर कक्षा 10 12',
    ],
    category: 'Model Paper',
    searchQuery: 'UPMSP Model Paper',
    priority: '0.9',
    changefreq: 'weekly',
    faqs: [
      {
        question: 'Is VidyaSetu affiliated with official UPMSP?',
        answer:
          'No. VidyaSetu is an independent educational study platform that organizes published study notes, practice tests, and previous year question papers for students.',
      },
    ],
    relatedPaths: [
      '/model-paper/up-board-2026',
      '/up-board-model-paper-2027',
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/up-board-class-10-science-2026',
    ],
  },
];

export const SEO_LANDING_PAGES: SeoLandingPageSpec[] = RAW_SEO_LANDING_PAGES.map(enrichSpec);

const LANDING_PAGE_BY_PATH = new Map<string, SeoLandingPageSpec>(
  SEO_LANDING_PAGES.map((p) => [p.path.toLowerCase(), p])
);

const BOARD_SLUG_MAP: Record<string, { code: string; full: string }> = {
  'up-board': { code: 'UP Board', full: 'UP Board (UPMSP)' },
  upmsp: { code: 'UP Board', full: 'UP Board (UPMSP)' },
  cbse: { code: 'CBSE', full: 'CBSE' },
  bseb: { code: 'Bihar Board', full: 'Bihar Board (BSEB)' },
  'bihar-board': { code: 'Bihar Board', full: 'Bihar Board (BSEB)' },
  mpbse: { code: 'MP Board', full: 'MP Board (MPBSE)' },
  'mp-board': { code: 'MP Board', full: 'MP Board (MPBSE)' },
};

function titleCaseSlugPart(raw: string): string {
  return raw
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Dynamically resolves any valid crawlable route like:
 * - /pyq/up-board-class-12-physics-2025
 * - /model-paper/cbse-class-10-maths-2026
 * - /notes/bseb-class-12-chemistry
 */
export function resolveDynamicSeoLandingPage(normalizedPath: string): SeoLandingPageSpec | null {
  const match = normalizedPath.match(/^\/(pyq|model-paper|notes)\/([a-z0-9-]+)$/);
  if (!match) return null;

  const routeKind = match[1];
  const slug = match[2];

  let boardSlug = 'up-board';
  let remainder = slug;
  for (const key of Object.keys(BOARD_SLUG_MAP)) {
    if (slug === key || slug.startsWith(`${key}-`)) {
      boardSlug = key;
      remainder = slug.slice(key.length).replace(/^-/, '');
      break;
    }
  }
  const boardInfo = BOARD_SLUG_MAP[boardSlug] ?? BOARD_SLUG_MAP['up-board'];

  const yearMatch = remainder.match(/(?:^|-)(202\d)$/);
  const year = yearMatch ? Number(yearMatch[1]) : undefined;
  if (yearMatch) {
    remainder = remainder.replace(/(?:^|-)202\d$/, '').replace(/^-/, '');
  }

  const classMatch = remainder.match(/^class-(10|12)(?:-(.+))?$/);
  const classLevel: 10 | 12 | undefined = classMatch
    ? (Number(classMatch[1]) as 10 | 12)
    : undefined;
  const rawSubject = classMatch ? (classMatch[2] || '') : remainder;
  const subject = rawSubject && rawSubject !== 'all' ? titleCaseSlugPart(rawSubject) : undefined;

  if (!classLevel && !subject && !year) {
    return null;
  }

  const typeLabel =
    routeKind === 'model-paper'
      ? 'Model Paper'
      : routeKind === 'notes'
      ? 'Notes & Study Material'
      : 'Previous Year Question Paper';
  const shortTypeLabel =
    routeKind === 'model-paper' ? 'Model Paper' : routeKind === 'notes' ? 'Notes' : 'PYQ';

  const clsPart = classLevel ? `Class ${classLevel} ` : 'Class 10 & 12 ';
  const subPart = subject ? `${subject} ` : '';
  const yrPart = year ? `${year} ` : '';

  const rawTitle = `${boardInfo.code} ${clsPart}${subPart}${shortTypeLabel} ${yrPart}PDF | VidyaSetu`;
  const title = rawTitle.length <= 68 ? rawTitle : `${boardInfo.code} ${clsPart}${subPart}${shortTypeLabel} ${yrPart}| VidyaSetu`.slice(0, 68);
  const h1 = `${boardInfo.code} ${clsPart}${subPart}${typeLabel} ${yrPart}PDF Download`.replace(/\s+/g, ' ').trim();
  const description = `Download ${boardInfo.code} ${clsPart}${subPart}${typeLabel} ${yrPart}PDF free. Read online with fast mobile viewer, exam pattern & 5 FAQs on VidyaSetu.`
    .replace(/\s+/g, ' ')
    .trim();

  return enrichSpec({
    path: normalizedPath,
    navLabel: `${boardInfo.code} ${classLevel ? `${classLevel}th ` : ''}${subject || shortTypeLabel}${year ? ` ${year}` : ''}`.trim(),
    shortTag: `${boardInfo.code}${year ? ` · ${year}` : ''}`,
    title,
    description,
    h1,
    hindiSubtitle: `${boardInfo.code} ${classLevel ? `कक्षा ${classLevel}` : 'कक्षा 10 व 12'} ${subject ?? ''} ${shortTypeLabel} ${yrPart}पीडीएफ डाउनलोड`.replace(/\s+/g, ' ').trim(),
    introParagraph: `Read and practice ${boardInfo.full} ${clsPart}${subPart}${typeLabel.toLowerCase()} ${yrPart}resources online with our fast mobile PDF reader, marking breakdown, and preparation strategy.`,
    keywords: [
      `${boardInfo.code} ${clsPart}${subPart}${typeLabel} ${yrPart}PDF`.trim(),
      `${boardInfo.code} ${clsPart}${subPart}question paper`.trim(),
      'NCERT study material',
    ],
    boardName: boardInfo.full,
    classLevel,
    subject,
    year,
    category: routeKind === 'model-paper' ? 'Model Paper' : routeKind === 'notes' ? 'Notes' : 'PYQ',
    language: boardSlug.startsWith('up') || boardSlug.startsWith('bseb') ? 'Hindi & English' : 'English & Hindi',
    searchQuery: `${boardInfo.code} ${classLevel ? `Class ${classLevel} ` : ''}${subject ?? ''} ${year ?? ''}`.trim(),
    priority: '0.85',
    changefreq: 'weekly',
    faqs: [],
    relatedPaths: [
      '/pyq/up-board-class-12-hindi-2026',
      '/pyq/up-board-class-10-science-2026',
      '/model-paper/up-board-2026',
      '/pyq/cbse-class-12-physics-2026',
    ],
  });
}

export function normalizeLandingPath(pathname: string): string {
  const clean = pathname.split('?')[0].split('#')[0].trim().toLowerCase();
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

export function findSeoLandingPageByPath(pathname: string): SeoLandingPageSpec | null {
  const normalized = normalizeLandingPath(pathname);
  return LANDING_PAGE_BY_PATH.get(normalized) ?? resolveDynamicSeoLandingPage(normalized);
}

export function buildLandingPageJsonLd(page: SeoLandingPageSpec): Record<string, unknown> {
  const url = `${SITE_ORIGIN}${page.path}`;
  const boardOrgName = page.boardName || 'UP Board (UPMSP)';
  const eduLevel = page.classLevel === 10 ? 'Class 10 (High School)' : page.classLevel === 12 ? 'Class 12 (Intermediate)' : 'Class 10 & Class 12';
  const sectionLabel = page.path.startsWith('/model-paper/') ? 'Model Paper' : page.path.startsWith('/notes/') ? 'Study Notes' : 'Previous Year Question Paper';

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: page.title,
        description: page.description,
        url,
        inLanguage: ['hi-IN', 'en-IN'],
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: SITE_ORIGIN,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${SITE_ORIGIN}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      },
      {
        '@type': 'Article',
        headline: page.h1,
        description: page.description,
        mainEntityOfPage: url,
        articleSection: `${boardOrgName} ${eduLevel} ${sectionLabel}`,
        inLanguage: ['hi-IN', 'en-IN'],
        author: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: SITE_ORIGIN,
        },
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: SITE_ORIGIN,
          logo: {
            '@type': 'ImageObject',
            url: DEFAULT_OG_IMAGE_URL,
          },
        },
        about: {
          '@type': 'EducationalOccupationalCredential',
          name: `${boardOrgName} ${eduLevel} Board Examination`,
          credentialCategory: page.classLevel === 10 ? 'Secondary School Certificate' : 'Higher Secondary Certificate',
          educationalLevel: eduLevel,
          recognizedBy: {
            '@type': 'Organization',
            name: boardOrgName,
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'VidyaSetu Study Hub', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: page.navLabel, item: url },
        ],
      },
      ...(page.faqs.length > 0
        ? [
            {
              '@type': 'FAQPage',
              mainEntity: page.faqs.map((faq) => ({
                '@type': 'Question',
                name: faq.question,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: faq.answer,
                },
              })),
            },
          ]
        : []),
    ],
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface HubRouteSeoMeta {
  path: string;
  title: string;
  description: string;
  keywords: string;
  h1: string;
  hindiSubtitle: string;
  introParagraph: string;
  robots: 'index, follow' | 'noindex, nofollow';
  breadcrumbLabel: string;
  relatedLinks: Array<{ href: string; label: string }>;
}

const DEFAULT_HUB_RELATED_LINKS: Array<{ href: string; label: string }> = [
  { href: '/pyq/school/upmsp', label: 'UPMSP UP Board Class 10 & 12 PYQ Archive (All Sets)' },
  { href: '/pyq/up-board-class-12-hindi-2026', label: 'UP Board Class 12 Hindi 2026 Question Paper PDF' },
  { href: '/pyq/up-board-class-10-science-2026', label: 'UP Board Class 10 Science 2026 Question Paper PDF' },
  { href: '/model-paper/up-board-2026', label: 'UP Board Model Paper 2026 Class 10 & 12 PDF' },
  { href: '/up-board-pyq-2026-hindi-medium', label: 'UP Board PYQ 2026 Hindi Medium Papers' },
  { href: '/up-board-last-5-years-question-paper-pdf', label: 'UP Board Last 5 Years Papers PDF' },
];

function getHubRouteSeoMeta(pathname: string): HubRouteSeoMeta | null {
  const clean = normalizeLandingPath(pathname);

  const hubMap: Record<string, HubRouteSeoMeta> = {
    '/pyq': {
      path: '/pyq',
      title: getRouteSeoMeta('pyq').title,
      description: getRouteSeoMeta('pyq').description,
      keywords: getRouteSeoMeta('pyq').keywords,
      h1: 'UP Board, CBSE, BSEB & MPBSE Class 10 & 12 PYQ Bank',
      hindiSubtitle: 'कक्षा 10 एवं 12 पिछले वर्षों के प्रश्न पत्र (हल सहित पीडीएफ)',
      introParagraph:
        'Explore verified previous year question papers across UP Board (UPMSP), CBSE, Bihar Board, and MP Board for Class 10 and Class 12 in Hindi and English Medium.',
      robots: 'index, follow',
      breadcrumbLabel: 'PYQ Bank',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/normal': {
      path: '/normal',
      title: getRouteSeoMeta('normal').title,
      description: getRouteSeoMeta('normal').description,
      keywords: getRouteSeoMeta('normal').keywords,
      h1: 'Class 10 & 12 Study Hub — NCERT Notes, PDFs & Mock Tests',
      hindiSubtitle: 'कक्षा 10 व 12 स्टडी हब, अध्यायवार नोट्स एवं मॉक टेस्ट',
      introParagraph:
        'Structured NCERT chapter notes, previous year papers, practice tests, and fast mobile PDF reading tailored for Class 10 and Class 12 board exam preparation.',
      robots: 'index, follow',
      breadcrumbLabel: 'Study Hub',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/explore': {
      path: '/explore',
      title: 'Explore Class 10 & 12 Notes, PYQ & Model Papers | VidyaSetu',
      description:
        'Explore Class 10 and Class 12 NCERT chapter notes, UPMSP & CBSE previous year question papers, model papers, and VVI questions in one place.',
      keywords: getRouteSeoMeta('normal').keywords,
      h1: 'Explore Class 10 & 12 Board Exam Resources',
      hindiSubtitle: 'सभी विषय के नोट्स, मॉडल पेपर एवं पुराने प्रश्न पत्र खोजें',
      introParagraph:
        'Browse all published Class 10 and Class 12 subjects, board exam archives, solved model papers, and chapter-wise study PDFs organized by board and stream.',
      robots: 'index, follow',
      breadcrumbLabel: 'Explore',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/study': {
      path: '/study',
      title: 'Class 10 & 12 Online Study Portal & Notes PDF | VidyaSetu',
      description:
        'Free online study portal for UP Board & CBSE Class 10 & 12 students with NCERT notes, PYQ papers, model papers, and Hindi/English PDF viewer.',
      keywords: getRouteSeoMeta('normal').keywords,
      h1: 'Online Study Portal for Class 10 & 12 Board Exams',
      hindiSubtitle: 'यूपी बोर्ड व सीबीएसई ऑनलाइन अध्ययन पोर्टल (हिंदी व अंग्रेजी)',
      introParagraph:
        'Study online with distraction-free reading, bilingual notes, previous year papers, and chapter-level revision resources for Class 10 and Class 12.',
      robots: 'index, follow',
      breadcrumbLabel: 'Study Portal',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/search': {
      path: '/search',
      title: getRouteSeoMeta('search').title,
      description: getRouteSeoMeta('search').description,
      keywords: getRouteSeoMeta('search').keywords,
      h1: 'Smart Search — UP Board, CBSE, BSEB & MPBSE Papers & Notes',
      hindiSubtitle: 'हिंदी, अंग्रेजी और हिंग्लिश में पीवाईक्यू व नोट्स तुरंत खोजें',
      introParagraph:
        'Search any Class 10 or Class 12 subject, year, paper set code, chapter note, or model paper instantly across Hindi, English, and Hinglish queries.',
      robots: 'index, follow',
      breadcrumbLabel: 'Smart Search',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/up-board/class-10': {
      path: '/up-board/class-10',
      title: 'UP Board Class 10 PYQ, Model Papers & Notes PDF | VidyaSetu',
      description:
        'Free UP Board High School Class 10 previous year question papers, UPMSP model papers, OMR MCQs, and NCERT Science, Math & Hindi notes PDF.',
      keywords:
        'UP Board Class 10 PYQ, UPMSP Class 10 Model Paper PDF, Class 10 Science Hindi Math paper, कक्षा 10 यूपी बोर्ड मॉडल पेपर, VidyaSetu',
      h1: 'UP Board Class 10 (High School) PYQ, Model Papers & Notes PDF',
      hindiSubtitle: 'यूपी बोर्ड कक्षा 10 (हाईस्कूल) सभी विषय प्रश्न पत्र, मॉडल पेपर एवं नोट्स',
      introParagraph:
        'Access Class 10 UP Board (UPMSP) Science, Mathematics, Hindi, Social Science, and English previous year papers with 20-mark OMR objective pattern practice and notes.',
      robots: 'index, follow',
      breadcrumbLabel: 'UP Board Class 10',
      relatedLinks: [
        { href: '/pyq/school/upmsp', label: 'UPMSP All Sets PYQ Archive' },
        { href: '/pyq/up-board-class-10-science-2026', label: 'Class 10 Science 2026 PYQ PDF' },
        { href: '/up-board-class-10-math-pyq-hindi-medium', label: 'Class 10 Math PYQ Hindi Medium' },
        { href: '/up-board-class-10-hindi-model-paper', label: 'Class 10 Hindi Model Paper' },
        { href: '/up-board-class-10-social-science-pyq', label: 'Class 10 Social Science PYQ' },
        { href: '/model-paper/up-board-2026', label: 'UP Board Model Paper 2026' },
      ],
    },
    '/up-board/class-12': {
      path: '/up-board/class-12',
      title: 'UP Board Class 12 PYQ, Model Papers & Notes PDF | VidyaSetu',
      description:
        'Free UP Board Intermediate Class 12 previous year papers (PYQ), UPMSP model papers, Hindi, Physics, Chemistry, Math & Biology PDFs.',
      keywords:
        'UP Board Class 12 PYQ, UPMSP Class 12 Model Paper PDF, Class 12 Hindi Physics Chemistry Math paper, कक्षा 12 यूपी बोर्ड प्रश्न पत्र, VidyaSetu',
      h1: 'UP Board Class 12 (Intermediate) PYQ, Model Papers & Notes PDF',
      hindiSubtitle: 'यूपी बोर्ड कक्षा 12 (इंटरमीडिएट) सभी विषय प्रश्न पत्र, मॉडल पेपर एवं नोट्स',
      introParagraph:
        'Prepare for UP Board Class 12 Intermediate examinations with published Science, Commerce, and Arts previous year papers, 301-series Hindi papers, and model papers.',
      robots: 'index, follow',
      breadcrumbLabel: 'UP Board Class 12',
      relatedLinks: [
        { href: '/pyq/school/upmsp', label: 'UPMSP All Sets PYQ Archive' },
        { href: '/pyq/up-board-class-12-hindi-2026', label: 'Class 12 Hindi 2026 PYQ PDF' },
        { href: '/up-board-class-12-physics-pyq-hindi-medium', label: 'Class 12 Physics PYQ Hindi Medium' },
        { href: '/up-board-class-12-chemistry-pyq-hindi-medium', label: 'Class 12 Chemistry PYQ Hindi Medium' },
        { href: '/up-board-class-12-math-pyq-hindi-medium', label: 'Class 12 Math PYQ Hindi Medium' },
        { href: '/up-board-class-12-biology-pyq-hindi-medium', label: 'Class 12 Biology PYQ Hindi Medium' },
      ],
    },
    '/up-board/class-12/science': {
      path: '/up-board/class-12/science',
      title: 'UP Board Class 12 Science PYQ & Notes PDF | VidyaSetu',
      description:
        'UP Board Class 12 Science stream Physics, Chemistry, Mathematics, Biology & Samanya Hindi previous year papers and model papers PDF free.',
      keywords:
        'UP Board Class 12 Science PYQ, Physics Chemistry Math Biology PDF, कक्षा 12 विज्ञान वर्ग प्रश्न पत्र, VidyaSetu',
      h1: 'UP Board Class 12 Science Stream PYQ, Model Papers & Notes',
      hindiSubtitle: 'यूपी बोर्ड कक्षा 12 विज्ञान वर्ग (भौतिक, रसायन, गणित, जीव विज्ञान)',
      introParagraph:
        'Dedicated Class 12 Science stream hub for UP Board (UPMSP) Physics, Chemistry, Mathematics, Biology, English, and Samanya Hindi papers and NCERT notes.',
      robots: 'index, follow',
      breadcrumbLabel: 'Class 12 Science',
      relatedLinks: [
        { href: '/up-board-class-12-physics-pyq-hindi-medium', label: 'Physics PYQ Hindi Medium' },
        { href: '/up-board-class-12-chemistry-pyq-hindi-medium', label: 'Chemistry PYQ Hindi Medium' },
        { href: '/up-board-class-12-math-pyq-hindi-medium', label: 'Math PYQ Hindi Medium' },
        { href: '/up-board-class-12-biology-pyq-hindi-medium', label: 'Biology PYQ Hindi Medium' },
        { href: '/pyq/school/upmsp', label: 'UPMSP All Sets PYQ Archive' },
      ],
    },
    '/up-board/class-12/commerce': {
      path: '/up-board/class-12/commerce',
      title: 'UP Board Class 12 Commerce PYQ & Notes PDF | VidyaSetu',
      description:
        'Free UP Board Class 12 Commerce previous year question papers, model papers, Accountancy, Business Studies, Economics & Hindi PDFs.',
      keywords:
        'UP Board Class 12 Commerce PYQ, Accountancy Economics Business Studies PDF, कक्षा 12 वाणिज्य वर्ग प्रश्न पत्र, VidyaSetu',
      h1: 'UP Board Class 12 Commerce Stream PYQ & Model Papers',
      hindiSubtitle: 'यूपी बोर्ड कक्षा 12 वाणिज्य वर्ग प्रश्न पत्र एवं मॉडल पेपर',
      introParagraph:
        'Browse UP Board Class 12 Commerce stream resources including Samanya Hindi, Accountancy, Business Studies, and Economics exam papers and revision notes.',
      robots: 'index, follow',
      breadcrumbLabel: 'Class 12 Commerce',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
    '/up-board/class-12/arts': {
      path: '/up-board/class-12/arts',
      title: 'UP Board Class 12 Arts PYQ & Model Papers PDF | VidyaSetu',
      description:
        'Free UP Board Class 12 Arts / Humanities previous year papers, model papers, Sahityik Hindi, History, Geography & Political Science PDFs.',
      keywords:
        'UP Board Class 12 Arts PYQ, Humanities Sahityik Hindi History Geography PDF, कक्षा 12 कला वर्ग प्रश्न पत्र, VidyaSetu',
      h1: 'UP Board Class 12 Arts & Humanities PYQ & Model Papers',
      hindiSubtitle: 'यूपी बोर्ड कक्षा 12 कला वर्ग प्रश्न पत्र एवं अध्ययन सामग्री',
      introParagraph:
        'Study UP Board Class 12 Humanities & Arts subjects including Sahityik Hindi, History, Geography, Civics, Sociology, and Economics with model papers and PYQs.',
      robots: 'index, follow',
      breadcrumbLabel: 'Class 12 Arts',
      relatedLinks: DEFAULT_HUB_RELATED_LINKS,
    },
  };

  return hubMap[clean] ?? null;
}

function buildHubJsonLd(hub: HubRouteSeoMeta): Record<string, unknown> {
  const url = `${SITE_ORIGIN}${hub.path}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: hub.title,
        description: hub.description,
        url,
        inLanguage: ['hi-IN', 'en-IN'],
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: SITE_ORIGIN,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${SITE_ORIGIN}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'VidyaSetu Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: hub.breadcrumbLabel, item: url },
        ],
      },
    ],
  };
}

/**
 * Injects route-specific <title>, <meta>, robots, canonical URL, OpenGraph, Twitter Card,
 * JSON-LD structured data, semantic #root fallback HTML (replaced cleanly by createRoot on load),
 * and crawlable <noscript> HTML into the SPA index.html for SEO landing pages, hub routes,
 * dynamic study pages, and static trust pages.
 */
export function injectSeoIntoHtml(baseHtml: string, pathname: string): string {
  const staticMeta = getStaticPageSeoByPath(pathname);
  const page = findSeoLandingPageByPath(pathname);
  const hubMeta = !page && !staticMeta ? getHubRouteSeoMeta(pathname) : null;

  if (!page && !staticMeta && !hubMeta) return baseHtml;

  const title = page ? page.title : staticMeta ? staticMeta.title : hubMeta!.title;
  const description = page
    ? page.description
    : staticMeta
    ? staticMeta.description
    : hubMeta!.description;
  const keywordsStr = page
    ? page.keywords.join(', ')
    : staticMeta
    ? staticMeta.keywords
    : hubMeta!.keywords;
  const robots = page ? 'index, follow' : staticMeta ? staticMeta.robots : hubMeta!.robots;
  const url = page
    ? `${SITE_ORIGIN}${page.path}`
    : staticMeta
    ? staticMeta.canonicalUrl
    : `${SITE_ORIGIN}${hubMeta!.path}`;
  const jsonLdObj = page
    ? buildLandingPageJsonLd(page)
    : hubMeta
    ? buildHubJsonLd(hubMeta)
    : {
        '@context': 'https://schema.org',
        '@type':
          staticMeta!.route === 'about'
            ? 'AboutPage'
            : staticMeta!.route === 'contact'
            ? 'ContactPage'
            : 'WebPage',
        name: staticMeta!.title,
        description: staticMeta!.description,
        url: staticMeta!.canonicalUrl,
      };
  const jsonLd = JSON.stringify(jsonLdObj).replace(/</g, '\\u003c');

  let out = baseHtml;

  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="keywords" content="${escapeHtmlAttr(keywordsStr)}" />`
  );
  out = out.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(url)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(url)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(DEFAULT_OG_IMAGE_URL)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(DEFAULT_OG_IMAGE_ALT)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">${jsonLd}</script>`
  );

  let semanticMainHtml = '';

  if (page) {
    const relatedLinksHtml = page.relatedPaths
      .map((p) => {
        const target = findSeoLandingPageByPath(p);
        if (!target) return '';
        return `<li><a href="${escapeHtmlAttr(target.path)}">${escapeHtmlText(target.h1)}</a></li>`;
      })
      .filter(Boolean)
      .join('\n          ');

    const tipsHtml = (page.preparationTips ?? [])
      .map((tip) => `<li>${escapeHtmlText(tip)}</li>`)
      .join('\n          ');

    const faqsHtml = page.faqs
      .map(
        (faq) =>
          `<h3>${escapeHtmlText(faq.question)}</h3><p>${escapeHtmlText(faq.answer)}</p>`
      )
      .join('\n        ');

    semanticMainHtml = `<main style="max-width:780px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;">
        <h1>${escapeHtmlText(page.h1)}</h1>
        <p>${escapeHtmlText(page.hindiSubtitle)}</p>
        <p>${escapeHtmlText(page.introParagraph)}</p>
        ${page.examPatternOverview ? `<section><h2>Exam Pattern Overview</h2><p>${escapeHtmlText(page.examPatternOverview)}</p></section>` : ''}
        ${tipsHtml ? `<section><h2>Board Exam Preparation Tips</h2><ul>\n          ${tipsHtml}\n        </ul></section>` : ''}
        ${faqsHtml ? `<section><h2>Frequently Asked Questions</h2>\n        ${faqsHtml}</section>` : ''}
        <nav aria-label="Related Study Pages">
          <h2>Related Question Papers &amp; Model Papers</h2>
          <ul>
          ${relatedLinksHtml}
          <li><a href="/pyq/school/upmsp">UPMSP UP Board Class 10 &amp; 12 PYQ Archive (All Sets)</a></li>
          <li><a href="/search">Search All Board Papers &amp; Notes</a></li>
          <li><a href="/pyq">PYQ Bank</a></li>
          <li><a href="/about">About VidyaSetu</a></li>
          <li><a href="/privacy-policy">Privacy Policy</a></li>
          <li><a href="/disclaimer">Disclaimer</a></li>
          </ul>
        </nav>
      </main>`;
  } else if (hubMeta) {
    const linksHtml = hubMeta.relatedLinks
      .map((link) => `<li><a href="${escapeHtmlAttr(link.href)}">${escapeHtmlText(link.label)}</a></li>`)
      .join('\n          ');
    semanticMainHtml = `<main style="max-width:780px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;">
        <h1>${escapeHtmlText(hubMeta.h1)}</h1>
        <p>${escapeHtmlText(hubMeta.hindiSubtitle)}</p>
        <p>${escapeHtmlText(hubMeta.introParagraph)}</p>
        <nav aria-label="Popular Board Exam Pages">
          <h2>Popular UP Board &amp; CBSE Question Papers</h2>
          <ul>
          ${linksHtml}
          <li><a href="/about">About VidyaSetu</a></li>
          <li><a href="/contact">Contact Us</a></li>
          <li><a href="/privacy-policy">Privacy Policy</a></li>
          <li><a href="/disclaimer">Disclaimer</a></li>
          </ul>
        </nav>
      </main>`;
  } else if (staticMeta) {
    semanticMainHtml = `<main style="max-width:780px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;">
        <h1>${escapeHtmlText(staticMeta.title)}</h1>
        <p>${escapeHtmlText(staticMeta.description)}</p>
        <nav aria-label="VidyaSetu Pages">
          <ul>
            <li><a href="/">Home</a></li>
            <li><a href="/pyq/school/upmsp">UPMSP UP Board Class 10 &amp; 12 PYQ Archive</a></li>
            <li><a href="/pyq/up-board-class-12-hindi-2026">UP Board Class 12 Hindi 2026</a></li>
            <li><a href="/pyq/up-board-class-10-science-2026">UP Board Class 10 Science 2026</a></li>
            <li><a href="/about">About</a></li>
            <li><a href="/contact">Contact</a></li>
            <li><a href="/privacy-policy">Privacy Policy</a></li>
            <li><a href="/disclaimer">Disclaimer</a></li>
          </ul>
        </nav>
      </main>`;
  }

  // Populate initial #root HTML so Googlebot sees full heading/content before JS executes;
  // React createRoot().render() cleanly replaces these children on client mount.
  out = out.replace(/<div id="root"><\/div>/i, `<div id="root">${semanticMainHtml}</div>`);
  out = out.replace(/<noscript>[\s\S]*?<\/noscript>/i, `<noscript>\n      ${semanticMainHtml}\n    </noscript>`);

  return out;
}
