/**
 * Trending Non-Brand UP Board SEO Landing Pages Registry
 *
 * Single source of truth shared by:
 * - Client router & dedicated SeoLandingPage component
 * - Server HTML meta/JSON-LD injector (dev & prod Express + Vite build prerender)
 * - Dynamic XML sitemap (/sitemap.xml) & internal link directory
 *
 * Every page targets real high-volume Hindi / English / Hinglish UP Board search
 * queries so students find the site on Google WITHOUT typing the brand name.
 */

import { DEFAULT_OG_IMAGE_ALT, DEFAULT_OG_IMAGE_URL, SITE_NAME, SITE_ORIGIN } from './seo.ts';

export interface SeoLandingFaq {
  question: string;
  answer: string;
}

export interface SeoLandingPageSpec {
  path: string;
  navLabel: string;
  shortTag: string;
  /** Keyword-first title (<= 65 chars) — target query comes FIRST, brand optional at end */
  title: string;
  /** Concise compelling description (120–160 chars) */
  description: string;
  h1: string;
  hindiSubtitle: string;
  introParagraph: string;
  keywords: string[];
  classLevel?: 10 | 12;
  subject?: string;
  year?: number;
  category?: string;
  language?: string;
  searchQuery: string;
  priority: '0.95' | '0.9' | '0.85';
  changefreq: 'daily' | 'weekly';
  faqs: SeoLandingFaq[];
  relatedPaths: string[];
}

export const SEO_LANDING_PAGES: SeoLandingPageSpec[] = [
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
      '/up-board-model-paper-2026-pdf',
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
      '/up-board-class-12-hindi-pyq-2026',
      '/pyq-2025-up-board-hindi-medium',
      '/up-board-model-paper-2026-pdf',
      '/up-board-vvi-important-questions-2026',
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
      '/up-board-model-paper-2027',
      '/upmsp-model-paper-class-10-12',
      '/up-board-class-10-hindi-model-paper',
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
      '/up-board-model-paper-2026-pdf',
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
      '/up-board-class-12-hindi-pyq-2025',
      '/up-board-pyq-2026-hindi-medium',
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
      '/up-board-class-12-hindi-pyq-2026',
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
      '/up-board-vvi-important-questions-2026',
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
      '/up-board-class-12-hindi-pyq-2026',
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
      '/up-board-class-10-math-pyq-hindi-medium',
      '/up-board-class-10-hindi-model-paper',
      '/up-board-class-10-social-science-pyq',
      '/upmsp-model-paper-class-10-12',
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
          'Practice NCERT examples, Trigonometry identities, and the last 5 years of UP Board papers under timed exam conditions to avoid silly calculation mistakes.',
      },
    ],
    relatedPaths: [
      '/up-board-class-10-science-pyq-hindi-medium',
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
      '/up-board-class-10-science-pyq-hindi-medium',
      '/up-board-class-10-math-pyq-hindi-medium',
      '/up-board-class-12-hindi-pyq-2026',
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
      '/up-board-class-10-science-pyq-hindi-medium',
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
      '/up-board-model-paper-2026-pdf',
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
      '/up-board-model-paper-2026-pdf',
      '/up-board-model-paper-2027',
      '/up-board-pyq-2026-hindi-medium',
      '/pyq-2025-up-board-hindi-medium',
    ],
  },
];

const LANDING_PAGE_BY_PATH = new Map<string, SeoLandingPageSpec>(
  SEO_LANDING_PAGES.map((p) => [p.path.toLowerCase(), p])
);

export function normalizeLandingPath(pathname: string): string {
  const clean = pathname.split('?')[0].split('#')[0].trim().toLowerCase();
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

export function findSeoLandingPageByPath(pathname: string): SeoLandingPageSpec | null {
  return LANDING_PAGE_BY_PATH.get(normalizeLandingPath(pathname)) ?? null;
}

export function buildLandingPageJsonLd(page: SeoLandingPageSpec): Record<string, unknown> {
  const url = `${SITE_ORIGIN}${page.path}`;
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
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'UP Board Study Hub', item: `${SITE_ORIGIN}/` },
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

/**
 * Injects route-specific <title>, <meta>, canonical URL, OpenGraph, Twitter Card,
 * JSON-LD structured data, and crawlable <noscript> HTML into the SPA index.html.
 */
export function injectSeoIntoHtml(baseHtml: string, pathname: string): string {
  const page = findSeoLandingPageByPath(pathname);
  if (!page) return baseHtml;

  const url = `${SITE_ORIGIN}${page.path}`;
  const jsonLd = JSON.stringify(buildLandingPageJsonLd(page)).replace(/</g, '\\u003c');
  const keywordsStr = page.keywords.join(', ');

  let out = baseHtml;

  // Title
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(page.title)}</title>`);

  // Replace common head tags cleanly
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(page.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="keywords" content="${escapeHtmlAttr(keywordsStr)}" />`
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
    `<meta property="og:title" content="${escapeHtmlAttr(page.title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(page.description)}" />`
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
    `<meta name="twitter:title" content="${escapeHtmlAttr(page.title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(page.description)}" />`
  );

  // Replace JSON-LD block
  out = out.replace(
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">${jsonLd}</script>`
  );

  // Build crawlable <noscript> HTML with real H1, intro, FAQs, and internal links
  const relatedLinksHtml = page.relatedPaths
    .map((p) => {
      const target = findSeoLandingPageByPath(p);
      if (!target) return '';
      return `<li><a href="${escapeHtmlAttr(target.path)}">${escapeHtmlText(target.h1)}</a></li>`;
    })
    .filter(Boolean)
    .join('\n          ');

  const faqsHtml = page.faqs
    .map(
      (faq) =>
        `<h3>${escapeHtmlText(faq.question)}</h3><p>${escapeHtmlText(faq.answer)}</p>`
    )
    .join('\n        ');

  const noscriptBlock = `<noscript>
      <main style="max-width:780px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;">
        <h1>${escapeHtmlText(page.h1)}</h1>
        <p>${escapeHtmlText(page.hindiSubtitle)}</p>
        <p>${escapeHtmlText(page.introParagraph)}</p>
        ${faqsHtml ? `<section><h2>Frequently Asked Questions</h2>\n        ${faqsHtml}</section>` : ''}
        <nav aria-label="Related UP Board pages">
          <h2>Related UP Board Papers &amp; Notes</h2>
          <ul>
          ${relatedLinksHtml}
          <li><a href="/search">Search All UP Board Papers &amp; Notes</a></li>
          <li><a href="/pyq">UP Board PYQ Bank</a></li>
          </ul>
        </nav>
      </main>
    </noscript>`;

  out = out.replace(/<noscript>[\s\S]*?<\/noscript>/i, noscriptBlock);

  return out;
}
