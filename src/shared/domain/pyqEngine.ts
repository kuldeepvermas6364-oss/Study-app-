/**
 * Pure 5-Year PYQ System, Repetition Analysis, Duplicate Detection & Analytics Engine
 * Shared cleanly across Backend API, Admin Tools, Student Modes, and Unit Tests.
 */

import type {
  Chapter,
  DifficultyLevel,
  LearningMode,
  PyqAttemptRecord,
  PyqQuestion,
  PyqRepetitionCategory,
  QuestionPaper,
  RepeatedQuestionCluster,
  StudentBookmark,
  Subject,
} from '../types/academic.ts';

export interface BoardFiveYearWindow {
  boardId: string;
  lookbackYears: number;
  latestExamYear: number | null;
  windowYears: number[];
  availableYears: number[];
  missingYears: number[];
  olderArchiveYears: number[];
  papersByYear: Record<number, number>;
  questionsByYear: Record<number, number>;
}

/**
 * Computes the latest N completed exam years dynamically per board strictly from
 * verified question papers and verified PYQs. Never fabricates missing years.
 */
export function computeBoardLatestFiveYears(params: {
  boardId: string;
  papers: QuestionPaper[];
  pyqs: PyqQuestion[];
  lookbackYears?: number;
}): BoardFiveYearWindow {
  const lookback = Math.max(1, Math.min(10, Math.round(params.lookbackYears ?? 5)));
  const papersByYear: Record<number, number> = {};
  const questionsByYear: Record<number, number> = {};

  for (const p of params.papers) {
    if (p.boardId === params.boardId && Number.isInteger(p.examYear)) {
      papersByYear[p.examYear] = (papersByYear[p.examYear] ?? 0) + 1;
    }
  }
  for (const q of params.pyqs) {
    if (q.boardId === params.boardId && Number.isInteger(q.examYear)) {
      questionsByYear[q.examYear] = (questionsByYear[q.examYear] ?? 0) + 1;
    }
  }

  const allYears = Array.from(
    new Set([...Object.keys(papersByYear).map(Number), ...Object.keys(questionsByYear).map(Number)])
  )
    .filter((y) => Number.isInteger(y) && y >= 1990 && y <= 2100)
    .sort((a, b) => b - a);

  if (allYears.length === 0) {
    return {
      boardId: params.boardId,
      lookbackYears: lookback,
      latestExamYear: null,
      windowYears: [],
      availableYears: [],
      missingYears: [],
      olderArchiveYears: [],
      papersByYear,
      questionsByYear,
    };
  }

  const latestExamYear = allYears[0];
  const windowYears: number[] = [];
  for (let i = 0; i < lookback; i += 1) {
    windowYears.push(latestExamYear - i);
  }

  const availableSet = new Set(allYears);
  const availableYears = windowYears.filter((y) => availableSet.has(y));
  const missingYears = windowYears.filter((y) => !availableSet.has(y));
  const windowSet = new Set(windowYears);
  const olderArchiveYears = allYears.filter((y) => !windowSet.has(y));

  return {
    boardId: params.boardId,
    lookbackYears: lookback,
    latestExamYear,
    windowYears,
    availableYears,
    missingYears,
    olderArchiveYears,
    papersByYear,
    questionsByYear,
  };
}

export function normalizeQuestionForDuplicateCheck(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter((w) => w.length >= 2));
}

export interface DuplicatePyqCandidateMatch {
  existingPyqId: string;
  examYear: number;
  similarityScore: number;
  matchType: 'exact_duplicate' | 'near_duplicate';
  questionPreview: string;
}

/**
 * Detects duplicate or near-duplicate PYQs before importing/saving so existing records
 * are never silently overwritten.
 */
export function findDuplicatePyqMatches(params: {
  candidateText: string;
  boardId: string;
  classLevel: number;
  subjectId: string;
  examYear?: number;
  existingPyqs: PyqQuestion[];
  excludeId?: string;
}): DuplicatePyqCandidateMatch[] {
  const normCandidate = normalizeQuestionForDuplicateCheck(params.candidateText);
  if (normCandidate.length < 5) return [];
  const candidateTokens = tokenizeWords(normCandidate);
  const matches: DuplicatePyqCandidateMatch[] = [];

  for (const existing of params.existingPyqs) {
    if (params.excludeId && existing.id === params.excludeId) continue;
    if (
      existing.boardId !== params.boardId ||
      Number(existing.classLevel) !== Number(params.classLevel) ||
      existing.subjectId !== params.subjectId
    ) {
      continue;
    }

    const normExisting = normalizeQuestionForDuplicateCheck(existing.questionText);
    if (!normExisting) continue;

    if (normCandidate === normExisting) {
      matches.push({
        existingPyqId: existing.id,
        examYear: existing.examYear,
        similarityScore: 1,
        matchType: 'exact_duplicate',
        questionPreview: existing.questionText.slice(0, 140),
      });
      continue;
    }

    if (params.examYear && existing.examYear !== params.examYear) {
      // Cross-year matches belong to Repetition Analysis, not same-paper duplicate overwrite.
      continue;
    }

    const existingTokens = tokenizeWords(normExisting);
    if (candidateTokens.size === 0 || existingTokens.size === 0) continue;

    let intersection = 0;
    for (const tok of candidateTokens) {
      if (existingTokens.has(tok)) intersection += 1;
    }
    const union = candidateTokens.size + existingTokens.size - intersection;
    const score = union > 0 ? intersection / union : 0;

    if (score >= 0.8) {
      matches.push({
        existingPyqId: existing.id,
        examYear: existing.examYear,
        similarityScore: Number(score.toFixed(2)),
        matchType: 'near_duplicate',
        questionPreview: existing.questionText.slice(0, 140),
      });
    }
  }

  return matches.sort((a, b) => b.similarityScore - a.similarityScore);
}

export interface EnrichedRepeatedCluster extends RepeatedQuestionCluster {
  marksByYear: Array<{
    year: number;
    marks: number;
    pyqId: string;
    paperSetCode: string;
    paperTitle?: string;
    sourcePaperId?: string;
  }>;
}

/**
 * Derives exact appearance counts, per-year marks, and official paper references strictly
 * from verified linked PYQs while keeping exact_repeat, similar_wording, and repeated_concept
 * completely separated.
 */
export function enrichRepeatedClusters(params: {
  clusters: RepeatedQuestionCluster[];
  pyqs: PyqQuestion[];
  papers: QuestionPaper[];
}): {
  exactRepeat: EnrichedRepeatedCluster[];
  similarWording: EnrichedRepeatedCluster[];
  repeatedConcept: EnrichedRepeatedCluster[];
} {
  const pyqMap = new Map(params.pyqs.map((q) => [q.id, q]));
  const paperMap = new Map(params.papers.map((p) => [p.id, p]));

  const enrich = (cluster: RepeatedQuestionCluster): EnrichedRepeatedCluster | null => {
    const linked = cluster.linkedPyqIds
      .map((id) => pyqMap.get(id))
      .filter((q): q is PyqQuestion => Boolean(q && q.verificationStatus === 'verified'));

    const marksByYear = linked
      .map((q) => {
        const paper = q.sourcePaperId ? paperMap.get(q.sourcePaperId) : undefined;
        return {
          year: q.examYear,
          marks: q.marks,
          pyqId: q.id,
          paperSetCode: q.paperSetCode || 'Official Paper',
          paperTitle: paper?.title,
          sourcePaperId: q.sourcePaperId || undefined,
        };
      })
      .sort((a, b) => b.year - a.year);

    const verifiedYears = Array.from(new Set(linked.map((q) => q.examYear))).sort((a, b) => a - b);

    return {
      ...cluster,
      appearanceCount: linked.length > 0 ? linked.length : cluster.appearanceCount,
      examYears: verifiedYears.length > 0 ? verifiedYears : cluster.examYears,
      marksByYear,
    };
  };

  const mapByCategory = (cat: PyqRepetitionCategory) =>
    params.clusters
      .filter((c) => c.category === cat)
      .map(enrich)
      .filter((c): c is EnrichedRepeatedCluster => c !== null)
      .sort((a, b) => b.appearanceCount - a.appearanceCount);

  return {
    exactRepeat: mapByCategory('exact_repeat'),
    similarWording: mapByCategory('similar_wording'),
    repeatedConcept: mapByCategory('repeated_concept'),
  };
}

export interface PyqPracticeEvaluation {
  pyqId: string;
  isMcqAutoChecked: boolean;
  isCorrect: boolean | null;
  correctOptionIndex: number | null;
  officialAnswerText: string;
  officialExplanationText: string;
  marks: number;
  guidanceNote: string;
}

/**
 * Checks MCQ answers deterministically when an answer key exists.
 * For descriptive/subjective answers, preserves student response and displays official
 * answer/marking guidance without claiming AI auto-grading.
 */
export function evaluatePyqPracticeSubmission(params: {
  question: PyqQuestion;
  selectedOptionIndex?: number;
  descriptiveResponse?: string;
}): PyqPracticeEvaluation {
  const q = params.question;
  const hasMcqKey =
    q.questionFormat === 'mcq' &&
    Array.isArray(q.options) &&
    q.options.length >= 2 &&
    typeof q.correctOptionIndex === 'number' &&
    q.correctOptionIndex >= 0 &&
    q.correctOptionIndex < q.options.length;

  if (hasMcqKey) {
    const selected = Number.isInteger(params.selectedOptionIndex)
      ? Number(params.selectedOptionIndex)
      : -1;
    const isCorrect = selected === q.correctOptionIndex;
    return {
      pyqId: q.id,
      isMcqAutoChecked: true,
      isCorrect,
      correctOptionIndex: q.correctOptionIndex!,
      officialAnswerText: q.answerText || q.options![q.correctOptionIndex!] || '',
      officialExplanationText: q.explanationText || '',
      marks: q.marks,
      guidanceNote: isCorrect
        ? 'Correct option selected against the verified answer key.'
        : 'Compare your choice with the verified answer and explanation below.',
    };
  }

  return {
    pyqId: q.id,
    isMcqAutoChecked: false,
    isCorrect: null,
    correctOptionIndex: null,
    officialAnswerText: q.answerText || '',
    officialExplanationText: q.explanationText || '',
    marks: q.marks,
    guidanceNote:
      'Subjective/descriptive responses are saved for self-review against the verified marking scheme (never auto-graded inaccurately).',
  };
}

export interface PyqFilterCriteria {
  subjectId?: string;
  year?: number | null;
  chapterId?: string;
  topicId?: string;
  questionFormat?: string;
  marks?: number | null;
  difficulty?: DifficultyLevel | '';
  language?: string;
  searchText?: string;
}

export function filterPyqQuestions(
  questions: PyqQuestion[],
  criteria: PyqFilterCriteria
): PyqQuestion[] {
  const qNorm = (criteria.searchText ?? '').trim().normalize('NFC').toLowerCase();
  return questions.filter((item) => {
    if (criteria.subjectId && item.subjectId !== criteria.subjectId) return false;
    if (criteria.year && item.examYear !== criteria.year) return false;
    if (criteria.chapterId && item.chapterId !== criteria.chapterId) return false;
    if (criteria.topicId && item.topicId !== criteria.topicId) return false;
    if (criteria.questionFormat && item.questionFormat !== criteria.questionFormat) return false;
    if (criteria.marks && item.marks !== criteria.marks) return false;
    if (criteria.difficulty && item.difficulty !== criteria.difficulty) return false;
    if (
      criteria.language &&
      (item.language || 'English').toLowerCase() !== criteria.language.toLowerCase()
    ) {
      return false;
    }
    if (qNorm) {
      const hay = `${item.questionText} ${item.answerText} ${item.paperSetCode}`.normalize('NFC').toLowerCase();
      if (!hay.includes(qNorm)) return false;
    }
    return true;
  });
}

export interface BoardPyqAnalyticsSummary {
  totalPyqs: number;
  verifiedPublishedPyqs: number;
  pendingReviewPyqs: number;
  rejectedPyqs: number;
  verifiedPapers: number;
  pendingReviewPapers: number;
  verifiedRepeatedClusters: {
    exactRepeat: number;
    similarWording: number;
    repeatedConcept: number;
  };
  yearBreakdown: Array<{ year: number; pyqCount: number; paperCount: number }>;
  formatBreakdown: Array<{ format: string; count: number }>;
  topRepeatedChapters: Array<{
    chapterId: string;
    chapterLabel: string;
    pyqCount: number;
    totalMarks: number;
  }>;
}

export function computeBoardPyqAnalytics(params: {
  pyqs: PyqQuestion[];
  papers: QuestionPaper[];
  clusters: RepeatedQuestionCluster[];
  chapters: Chapter[];
  subjects: Subject[];
}): BoardPyqAnalyticsSummary {
  const verifiedPublishedPyqs = params.pyqs.filter(
    (q) => q.verificationStatus === 'verified' && q.status === 'published'
  ).length;
  const pendingReviewPyqs = params.pyqs.filter((q) => q.verificationStatus === 'pending_review').length;
  const rejectedPyqs = params.pyqs.filter((q) => q.verificationStatus === 'rejected').length;

  const verifiedPapers = params.papers.filter(
    (p) => p.verificationStatus === 'verified' && p.status === 'published'
  ).length;
  const pendingReviewPapers = params.papers.filter(
    (p) => p.verificationStatus === 'pending_review'
  ).length;

  const yearMap = new Map<number, { pyqCount: number; paperCount: number }>();
  for (const q of params.pyqs) {
    const cur = yearMap.get(q.examYear) ?? { pyqCount: 0, paperCount: 0 };
    cur.pyqCount += 1;
    yearMap.set(q.examYear, cur);
  }
  for (const p of params.papers) {
    const cur = yearMap.get(p.examYear) ?? { pyqCount: 0, paperCount: 0 };
    cur.paperCount += 1;
    yearMap.set(p.examYear, cur);
  }

  const yearBreakdown = Array.from(yearMap.entries())
    .map(([year, counts]) => ({ year, ...counts }))
    .sort((a, b) => b.year - a.year);

  const fmtMap = new Map<string, number>();
  for (const q of params.pyqs) {
    fmtMap.set(q.questionFormat, (fmtMap.get(q.questionFormat) ?? 0) + 1);
  }
  const formatBreakdown = Array.from(fmtMap.entries())
    .map(([format, count]) => ({ format, count }))
    .sort((a, b) => b.count - a.count);

  const chMap = new Map(params.chapters.map((c) => [c.id, c]));
  const subMap = new Map(params.subjects.map((s) => [s.id, s]));
  const chapterStats = new Map<string, { pyqCount: number; totalMarks: number }>();
  for (const q of params.pyqs) {
    if (!q.chapterId) continue;
    const cur = chapterStats.get(q.chapterId) ?? { pyqCount: 0, totalMarks: 0 };
    cur.pyqCount += 1;
    cur.totalMarks += Number(q.marks) || 0;
    chapterStats.set(q.chapterId, cur);
  }
  const topRepeatedChapters = Array.from(chapterStats.entries())
    .map(([chapterId, st]) => {
      const ch = chMap.get(chapterId);
      const sub = ch ? subMap.get(ch.subjectId) : undefined;
      return {
        chapterId,
        chapterLabel: ch
          ? `${sub ? `${sub.code} · ` : ''}Ch ${ch.chapterNumber}: ${ch.title}`
          : chapterId,
        pyqCount: st.pyqCount,
        totalMarks: st.totalMarks,
      };
    })
    .sort((a, b) => b.pyqCount - a.pyqCount)
    .slice(0, 8);

  const verifiedClusters = params.clusters.filter((c) => c.verificationStatus === 'verified');
  return {
    totalPyqs: params.pyqs.length,
    verifiedPublishedPyqs,
    pendingReviewPyqs,
    rejectedPyqs,
    verifiedPapers,
    pendingReviewPapers,
    verifiedRepeatedClusters: {
      exactRepeat: verifiedClusters.filter((c) => c.category === 'exact_repeat').length,
      similarWording: verifiedClusters.filter((c) => c.category === 'similar_wording').length,
      repeatedConcept: verifiedClusters.filter((c) => c.category === 'repeated_concept').length,
    },
    yearBreakdown,
    formatBreakdown,
    topRepeatedChapters,
  };
}

export interface StudentPyqAnalyticsSummary {
  totalAvailablePyqs: number;
  attemptedPyqsCount: number;
  completedPyqsCount: number;
  revisionMarkedCount: number;
  bookmarkedPyqsCount: number;
  mcqCheckedCount: number;
  mcqCorrectCount: number;
  mcqAccuracyPercent: number | null;
  completedChaptersCount: number;
  modeBreakdown: Record<LearningMode, number>;
}

export function computeStudentPyqAnalytics(params: {
  availablePyqs: PyqQuestion[];
  attempts: PyqAttemptRecord[];
  bookmarks: StudentBookmark[];
}): StudentPyqAnalyticsSummary {
  const availableIds = new Set(params.availablePyqs.map((q) => q.id));
  const relevantAttempts = params.attempts.filter((a) => availableIds.has(a.pyqId));

  const latestByPyq = new Map<string, PyqAttemptRecord>();
  for (const att of relevantAttempts) {
    const prev = latestByPyq.get(att.pyqId);
    if (!prev || (att.submittedAt || '') >= (prev.submittedAt || '')) {
      latestByPyq.set(att.pyqId, att);
    }
  }

  const uniqueAttempts = Array.from(latestByPyq.values());
  const completedAttempts = uniqueAttempts.filter((a) => a.completed);
  const revisionMarked = uniqueAttempts.filter((a) => a.markedForRevision);
  const mcqChecked = uniqueAttempts.filter((a) => a.isCorrect !== null);
  const mcqCorrect = mcqChecked.filter((a) => a.isCorrect === true);

  const chapterTotalMap = new Map<string, number>();
  const chapterCompletedMap = new Map<string, number>();
  for (const q of params.availablePyqs) {
    chapterTotalMap.set(q.chapterId, (chapterTotalMap.get(q.chapterId) ?? 0) + 1);
  }
  for (const a of completedAttempts) {
    chapterCompletedMap.set(a.chapterId, (chapterCompletedMap.get(a.chapterId) ?? 0) + 1);
  }

  let completedChaptersCount = 0;
  for (const [chId, total] of chapterTotalMap.entries()) {
    if (total > 0 && (chapterCompletedMap.get(chId) ?? 0) >= total) {
      completedChaptersCount += 1;
    }
  }

  return {
    totalAvailablePyqs: params.availablePyqs.length,
    attemptedPyqsCount: uniqueAttempts.length,
    completedPyqsCount: completedAttempts.length,
    revisionMarkedCount: revisionMarked.length,
    bookmarkedPyqsCount: params.bookmarks.filter(
      (b) => b.resourceType === 'pyq' || b.resourceType === 'paper'
    ).length,
    mcqCheckedCount: mcqChecked.length,
    mcqCorrectCount: mcqCorrect.length,
    mcqAccuracyPercent:
      mcqChecked.length > 0 ? Math.round((mcqCorrect.length / mcqChecked.length) * 100) : null,
    completedChaptersCount,
    modeBreakdown: {
      normal: uniqueAttempts.filter((a) => a.modeUsed === 'normal').length,
      audio: uniqueAttempts.filter((a) => a.modeUsed === 'audio').length,
    },
  };
}
