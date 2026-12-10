/**
 * Complete Online Test, Mock Exam, Evaluation & Performance Analytics Domain Logic
 * Shared cleanly across Backend API Routes, Frontend UI, and Unit Tests.
 * Uses compact marker encoding inside existing Firestore fields so firestore.rules
 * remains 100% unmodified while supporting rich configuration, question types, and keys.
 */

import type {
  Chapter,
  DifficultyLevel,
  ExtendedQuestionType,
  GradedRichQuestionResult,
  PracticeTest,
  RichTestAttemptRecord,
  StudentPerformanceAnalytics,
  StudentQuestionResponse,
  Subject,
  TestAttempt,
  TestConfigMeta,
  TestEvaluationStatus,
  TestQuestion,
  TestQuestionAnswerKey,
  TestQuestionPublicMeta,
  TestType,
} from '../types/academic.ts';

export const TEST_CFG_MARKER = '\n[VS_TEST_CFG]';
export const QUESTION_META_MARKER = '\n[VS_QTYPE]';
export const QUESTION_KEY_MARKER = '\n[VS_QKEY]';

export const DEFAULT_TEST_CONFIG_META: TestConfigMeta = {
  testType: 'practice',
  difficulty: 'medium',
  negativeMarkingEnabled: false,
  negativeMarksPerWrong: 0,
  randomizeQuestions: false,
  randomizeOptions: false,
  allowMultipleAttempts: true,
  availableLanguages: ['English'],
};

const VALID_TEST_TYPES = new Set<TestType>([
  'chapter',
  'subject',
  'practice',
  'pyq_test',
  'mock_exam',
]);

const VALID_QUESTION_TYPES = new Set<ExtendedQuestionType>([
  'mcq',
  'multiple_select',
  'true_false',
  'very_short',
  'short',
  'long',
  'numerical',
  'diagram',
]);

const VALID_DIFFICULTIES = new Set<DifficultyLevel>(['easy', 'medium', 'hard']);

export function isObjectiveQuestionType(type: ExtendedQuestionType): boolean {
  return (
    type === 'mcq' ||
    type === 'multiple_select' ||
    type === 'true_false' ||
    type === 'numerical'
  );
}

export function isDescriptiveQuestionType(type: ExtendedQuestionType): boolean {
  return !isObjectiveQuestionType(type);
}

export function normalizeTestType(val: unknown): TestType {
  return typeof val === 'string' && VALID_TEST_TYPES.has(val as TestType)
    ? (val as TestType)
    : 'practice';
}

export function normalizeQuestionType(val: unknown): ExtendedQuestionType {
  return typeof val === 'string' && VALID_QUESTION_TYPES.has(val as ExtendedQuestionType)
    ? (val as ExtendedQuestionType)
    : 'mcq';
}

export function normalizeDifficulty(val: unknown): DifficultyLevel {
  return typeof val === 'string' && VALID_DIFFICULTIES.has(val as DifficultyLevel)
    ? (val as DifficultyLevel)
    : 'medium';
}

// ---------------------------------------------------------------------------
// 1. Metadata Encoding / Parsing (Strictly Fits Existing Firestore Field Limits)
// ---------------------------------------------------------------------------

export function parseTestDescriptionAndMeta(
  rawDescription: string | undefined | null,
  chapterId?: string
): { instructionsText: string; testMeta: TestConfigMeta } {
  const raw = (rawDescription ?? '').trim();
  const fallbackType: TestType = chapterId ? 'chapter' : 'practice';
  const markerIdx = raw.indexOf(TEST_CFG_MARKER);

  if (markerIdx === -1) {
    return {
      instructionsText: raw,
      testMeta: { ...DEFAULT_TEST_CONFIG_META, testType: fallbackType },
    };
  }

  const instructionsText = raw.slice(0, markerIdx).trim();
  const jsonText = raw.slice(markerIdx + TEST_CFG_MARKER.length).trim();

  try {
    const parsed = JSON.parse(jsonText) as Partial<TestConfigMeta>;
    return {
      instructionsText,
      testMeta: {
        ...DEFAULT_TEST_CONFIG_META,
        ...parsed,
        testType: normalizeTestType(parsed.testType ?? fallbackType),
        difficulty: normalizeDifficulty(parsed.difficulty),
        negativeMarkingEnabled: Boolean(parsed.negativeMarkingEnabled),
        negativeMarksPerWrong: Math.max(0, Math.min(20, Number(parsed.negativeMarksPerWrong) || 0)),
        randomizeQuestions: Boolean(parsed.randomizeQuestions),
        randomizeOptions: Boolean(parsed.randomizeOptions),
        allowMultipleAttempts: parsed.allowMultipleAttempts !== false,
        availableLanguages:
          Array.isArray(parsed.availableLanguages) && parsed.availableLanguages.length > 0
            ? parsed.availableLanguages.map((l) => String(l).trim()).filter(Boolean).slice(0, 4)
            : ['English'],
      },
    };
  } catch {
    return {
      instructionsText: raw,
      testMeta: { ...DEFAULT_TEST_CONFIG_META, testType: fallbackType },
    };
  }
}

export function encodeTestDescriptionWithMeta(
  instructionsText: string,
  meta?: Partial<TestConfigMeta>
): string {
  const cleanInstructions = instructionsText.split(TEST_CFG_MARKER)[0].trim();
  if (!meta) {
    return cleanInstructions.slice(0, 1000);
  }

  const compact: Record<string, unknown> = {
    testType: normalizeTestType(meta.testType),
    difficulty: normalizeDifficulty(meta.difficulty),
  };
  if (meta.topicId) compact.topicId = meta.topicId.slice(0, 80);
  if (meta.topicName) compact.topicName = meta.topicName.slice(0, 80);
  if (meta.negativeMarkingEnabled) {
    compact.negativeMarkingEnabled = true;
    compact.negativeMarksPerWrong = Math.max(
      0,
      Math.min(20, Number(meta.negativeMarksPerWrong) || 0.25)
    );
  }
  if (meta.randomizeQuestions) compact.randomizeQuestions = true;
  if (meta.randomizeOptions) compact.randomizeOptions = true;
  if (meta.questionPoolSize && meta.questionPoolSize > 0) {
    compact.questionPoolSize = Math.min(200, Math.round(meta.questionPoolSize));
  }
  if (meta.allowMultipleAttempts === false) compact.allowMultipleAttempts = false;
  if (meta.availableLanguages && meta.availableLanguages.length > 0) {
    compact.availableLanguages = meta.availableLanguages.slice(0, 4);
  }
  if (meta.availableFrom) compact.availableFrom = meta.availableFrom.slice(0, 32);
  if (meta.availableUntil) compact.availableUntil = meta.availableUntil.slice(0, 32);
  if (typeof meta.passingPercentage === 'number' && meta.passingPercentage > 0) {
    compact.passingPercentage = Math.min(100, Math.round(meta.passingPercentage));
  }
  if (Array.isArray(meta.sections) && meta.sections.length > 0) {
    compact.sections = meta.sections.slice(0, 6).map((s) => ({
      name: String(s.name).slice(0, 40),
      ...(s.questionCount ? { questionCount: Number(s.questionCount) } : {}),
    }));
  }
  if (meta.attemptRules) {
    compact.attemptRules = meta.attemptRules.slice(0, 140);
  }

  const suffix = `${TEST_CFG_MARKER}${JSON.stringify(compact)}`;
  const maxInstLen = Math.max(0, 1000 - suffix.length);
  return `${cleanInstructions.slice(0, maxInstLen)}${suffix}`.slice(0, 1000);
}

export function parseQuestionTextAndPublicMeta(rawQuestionText: string | undefined | null): {
  displayQuestionText: string;
  publicMeta: TestQuestionPublicMeta;
} {
  const raw = (rawQuestionText ?? '').trim();
  const idx = raw.indexOf(QUESTION_META_MARKER);
  if (idx === -1) {
    return {
      displayQuestionText: raw,
      publicMeta: { questionType: 'mcq' },
    };
  }
  const displayQuestionText = raw.slice(0, idx).trim();
  const jsonText = raw.slice(idx + QUESTION_META_MARKER.length).trim();
  try {
    const parsed = JSON.parse(jsonText) as Partial<TestQuestionPublicMeta>;
    return {
      displayQuestionText,
      publicMeta: {
        questionType: normalizeQuestionType(parsed.questionType),
        difficulty: parsed.difficulty ? normalizeDifficulty(parsed.difficulty) : undefined,
        topicId: typeof parsed.topicId === 'string' ? parsed.topicId : undefined,
        topicName: typeof parsed.topicName === 'string' ? parsed.topicName : undefined,
        sectionName: typeof parsed.sectionName === 'string' ? parsed.sectionName : undefined,
        diagramAssetId:
          typeof parsed.diagramAssetId === 'string' ? parsed.diagramAssetId : undefined,
        diagramCaption:
          typeof parsed.diagramCaption === 'string' ? parsed.diagramCaption : undefined,
      },
    };
  } catch {
    return {
      displayQuestionText: raw,
      publicMeta: { questionType: 'mcq' },
    };
  }
}

export function encodeQuestionTextWithPublicMeta(
  questionText: string,
  meta?: Partial<TestQuestionPublicMeta>
): string {
  const clean = questionText.split(QUESTION_META_MARKER)[0].trim();
  if (!meta) return clean.slice(0, 4000);

  const compact: Record<string, unknown> = {
    questionType: normalizeQuestionType(meta.questionType),
  };
  if (meta.difficulty) compact.difficulty = normalizeDifficulty(meta.difficulty);
  if (meta.topicId) compact.topicId = meta.topicId.slice(0, 80);
  if (meta.topicName) compact.topicName = meta.topicName.slice(0, 120);
  if (meta.sectionName) compact.sectionName = meta.sectionName.slice(0, 80);
  if (meta.diagramAssetId) compact.diagramAssetId = meta.diagramAssetId.slice(0, 128);
  if (meta.diagramCaption) compact.diagramCaption = meta.diagramCaption.slice(0, 200);

  const suffix = `${QUESTION_META_MARKER}${JSON.stringify(compact)}`;
  const maxTextLen = Math.max(3, 4000 - suffix.length);
  return `${clean.slice(0, maxTextLen)}${suffix}`.slice(0, 4000);
}

export function parseExplanationAndAnswerKey(rawExplanation: string | undefined | null): {
  displayExplanation: string;
  answerKey: TestQuestionAnswerKey;
} {
  const raw = (rawExplanation ?? '').trim();
  const idx = raw.indexOf(QUESTION_KEY_MARKER);
  if (idx === -1) {
    return { displayExplanation: raw, answerKey: {} };
  }
  const displayExplanation = raw.slice(0, idx).trim();
  const jsonText = raw.slice(idx + QUESTION_KEY_MARKER.length).trim();
  try {
    const parsed = JSON.parse(jsonText) as Partial<TestQuestionAnswerKey>;
    return {
      displayExplanation,
      answerKey: {
        correctOptionIndices: Array.isArray(parsed.correctOptionIndices)
          ? parsed.correctOptionIndices
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 0)
          : undefined,
        expectedNumerical:
          typeof parsed.expectedNumerical === 'number' && Number.isFinite(parsed.expectedNumerical)
            ? parsed.expectedNumerical
            : undefined,
        numericalTolerance:
          typeof parsed.numericalTolerance === 'number' && Number.isFinite(parsed.numericalTolerance)
            ? Math.max(0, parsed.numericalTolerance)
            : undefined,
        modelAnswer: typeof parsed.modelAnswer === 'string' ? parsed.modelAnswer : undefined,
        negativeMarksOverride:
          typeof parsed.negativeMarksOverride === 'number' && parsed.negativeMarksOverride >= 0
            ? parsed.negativeMarksOverride
            : undefined,
      },
    };
  } catch {
    return { displayExplanation: raw, answerKey: {} };
  }
}

export function encodeExplanationWithAnswerKey(
  explanation: string,
  answerKey?: TestQuestionAnswerKey
): string {
  const clean = explanation.split(QUESTION_KEY_MARKER)[0].trim();
  if (!answerKey) return clean.slice(0, 4000);

  const compact: Record<string, unknown> = {};
  if (Array.isArray(answerKey.correctOptionIndices) && answerKey.correctOptionIndices.length > 0) {
    compact.correctOptionIndices = answerKey.correctOptionIndices;
  }
  if (
    typeof answerKey.expectedNumerical === 'number' &&
    Number.isFinite(answerKey.expectedNumerical)
  ) {
    compact.expectedNumerical = answerKey.expectedNumerical;
    compact.numericalTolerance =
      typeof answerKey.numericalTolerance === 'number' && answerKey.numericalTolerance >= 0
        ? answerKey.numericalTolerance
        : 0.01;
  }
  if (answerKey.modelAnswer?.trim()) {
    compact.modelAnswer = answerKey.modelAnswer.trim().slice(0, 1200);
  }
  if (typeof answerKey.negativeMarksOverride === 'number' && answerKey.negativeMarksOverride >= 0) {
    compact.negativeMarksOverride = answerKey.negativeMarksOverride;
  }

  if (Object.keys(compact).length === 0) return clean.slice(0, 4000);
  const suffix = `${QUESTION_KEY_MARKER}${JSON.stringify(compact)}`;
  const maxLen = Math.max(0, 4000 - suffix.length);
  return `${clean.slice(0, maxLen)}${suffix}`.slice(0, 4000);
}

export function sanitizeQuestionForStudent(q: TestQuestion): TestQuestion {
  const { displayQuestionText, publicMeta } = parseQuestionTextAndPublicMeta(q.questionText);
  return {
    id: q.id,
    testId: q.testId,
    orderIndex: q.orderIndex,
    questionText: displayQuestionText,
    displayQuestionText,
    options: Array.isArray(q.options) ? q.options : [],
    explanation: '',
    marks: Math.max(1, Number(q.marks) || 1),
    status: q.status,
    publicMeta,
  };
}

export function enrichTestRecord(
  test: PracticeTest,
  questionCount?: number,
  nowMs = Date.now()
): PracticeTest {
  const { instructionsText, testMeta } = parseTestDescriptionAndMeta(
    test.description,
    test.chapterId
  );
  const avail = checkTestAvailability(test, testMeta, nowMs);
  return {
    ...test,
    instructionsText,
    testMeta,
    ...(typeof questionCount === 'number' ? { questionCount } : {}),
    isCurrentlyAvailable: avail.available,
    availabilityMessage: avail.reason,
  };
}

// ---------------------------------------------------------------------------
// 2. Availability Window & Randomization Engine
// ---------------------------------------------------------------------------

export function checkTestAvailability(
  test: Pick<PracticeTest, 'status'>,
  meta: TestConfigMeta,
  nowMs = Date.now()
): { available: boolean; reason?: string } {
  if (test.status !== 'published') {
    return { available: false, reason: 'Test is not published.' };
  }
  if (meta.availableFrom) {
    const startMs = Date.parse(meta.availableFrom);
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return {
        available: false,
        reason: `Available starting ${new Date(startMs).toLocaleString()}.`,
      };
    }
  }
  if (meta.availableUntil) {
    const endMs = Date.parse(meta.availableUntil);
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return {
        available: false,
        reason: `Availability window closed on ${new Date(endMs).toLocaleString()}.`,
      };
    }
  }
  return { available: true };
}

/** Deterministic PRNG for reproducible test shuffling when seeded */
function createSeededRng(seedStr: string): () => number {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0 || 1;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffleWithRng<T>(items: T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface AttemptQuestionPlan {
  questionIdsOrder: string[];
  optionOrdersByQuestionId: Record<string, number[]>;
}

export function buildAttemptQuestionPlan(
  rawQuestions: TestQuestion[],
  meta: TestConfigMeta,
  seed: string
): AttemptQuestionPlan {
  const sorted = [...rawQuestions].sort((a, b) => a.orderIndex - b.orderIndex);
  // Deduplicate by question ID safely
  const uniqueMap = new Map<string, TestQuestion>();
  for (const q of sorted) {
    if (!uniqueMap.has(q.id)) uniqueMap.set(q.id, q);
  }
  const uniqueQuestions = Array.from(uniqueMap.values());
  const rand = createSeededRng(seed);

  let ordered = uniqueQuestions;
  if (meta.randomizeQuestions) {
    ordered = shuffleWithRng(uniqueQuestions, rand);
  }
  if (meta.questionPoolSize && meta.questionPoolSize > 0 && meta.questionPoolSize < ordered.length) {
    ordered = ordered.slice(0, meta.questionPoolSize);
  }

  const optionOrdersByQuestionId: Record<string, number[]> = {};
  for (const q of ordered) {
    const { publicMeta } = parseQuestionTextAndPublicMeta(q.questionText);
    const baseIndices = (q.options ?? []).map((_, idx) => idx);
    if (
      meta.randomizeOptions &&
      (publicMeta.questionType === 'mcq' || publicMeta.questionType === 'multiple_select') &&
      baseIndices.length >= 2
    ) {
      optionOrdersByQuestionId[q.id] = shuffleWithRng(baseIndices, rand);
    } else {
      optionOrdersByQuestionId[q.id] = baseIndices;
    }
  }

  return {
    questionIdsOrder: ordered.map((q) => q.id),
    optionOrdersByQuestionId,
  };
}

export function applyPlanToStudentQuestions(
  questions: TestQuestion[],
  plan: AttemptQuestionPlan
): TestQuestion[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const ordered: TestQuestion[] = [];
  for (const qId of plan.questionIdsOrder) {
    const raw = byId.get(qId);
    if (!raw) continue;
    const sanitized = sanitizeQuestionForStudent(raw);
    const perm = plan.optionOrdersByQuestionId[qId];
    if (perm && perm.length === sanitized.options.length) {
      sanitized.options = perm.map((origIdx) => sanitized.options[origIdx] ?? '');
      sanitized.optionOrderMap = perm;
    } else {
      sanitized.optionOrderMap = sanitized.options.map((_, i) => i);
    }
    ordered.push(sanitized);
  }
  return ordered;
}

// ---------------------------------------------------------------------------
// 3. Refresh-Safe Timer Calculations
// ---------------------------------------------------------------------------

export function computeRemainingSeconds(
  startedAtIso: string,
  durationMinutes: number,
  nowMs = Date.now()
): { remainingSeconds: number; elapsedSeconds: number; isExpired: boolean } {
  const startMs = Date.parse(startedAtIso);
  const totalSeconds = Math.max(60, Math.round((Number(durationMinutes) || 20) * 60));
  if (Number.isNaN(startMs)) {
    return { remainingSeconds: totalSeconds, elapsedSeconds: 0, isExpired: false };
  }
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);
  return {
    remainingSeconds,
    elapsedSeconds,
    isExpired: remainingSeconds <= 0,
  };
}

// ---------------------------------------------------------------------------
// 4. Authoritative Server-Side Grading Engine (All 8 Question Types + Negative Marking)
// ---------------------------------------------------------------------------

export interface FullGradingOutput {
  scoreIntForFirestore: number;
  obtainedMarksExact: number;
  totalMarks: number;
  percentage: number;
  accuracyPercentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  pendingEvaluationCount: number;
  negativeMarksDeducted: number;
  evaluationStatus: TestEvaluationStatus;
  canonicalIntegerAnswers: number[];
  results: GradedRichQuestionResult[];
}

export function gradeFullTestAttempt(params: {
  rawQuestions: TestQuestion[];
  testMeta: TestConfigMeta;
  responses: StudentQuestionResponse[];
  optionOrdersByQuestionId?: Record<string, number[]>;
}): FullGradingOutput {
  const responseMap = new Map(params.responses.map((r) => [r.questionId, r]));

  let rawScore = 0;
  let totalMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let pendingEvaluationCount = 0;
  let negativeMarksDeducted = 0;
  const canonicalIntegerAnswers: number[] = [];

  const results: GradedRichQuestionResult[] = params.rawQuestions.map((q) => {
    const { displayQuestionText, publicMeta } = parseQuestionTextAndPublicMeta(q.questionText);
    const { displayExplanation, answerKey } = parseExplanationAndAnswerKey(q.explanation);
    const maxMarks = Math.max(1, Number(q.marks) || 1);
    totalMarks += maxMarks;

    const qType = publicMeta.questionType;
    const resp = responseMap.get(q.id);
    const perm = params.optionOrdersByQuestionId?.[q.id];

    const negPenalty = params.testMeta.negativeMarkingEnabled
      ? Math.max(
          0,
          answerKey.negativeMarksOverride ?? params.testMeta.negativeMarksPerWrong ?? 0
        )
      : 0;

    if (qType === 'mcq' || qType === 'true_false') {
      const uiSelected =
        typeof resp?.selectedOptionIndex === 'number' && Number.isInteger(resp.selectedOptionIndex)
          ? resp.selectedOptionIndex
          : -1;
      // Map shuffled UI option index back to canonical option index
      const canonicalSelected =
        uiSelected >= 0 && perm && perm[uiSelected] !== undefined ? perm[uiSelected] : uiSelected;
      canonicalIntegerAnswers.push(canonicalSelected);

      const correctIdx = typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0;

      if (canonicalSelected < 0) {
        unansweredCount += 1;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: 0,
          negativeDeducted: 0,
          status: 'unanswered',
          isCorrect: false,
          requiresManualReview: false,
          selectedOptionIndex: -1,
          correctOptionIndex: correctIdx,
          explanation: displayExplanation,
        };
      }

      if (canonicalSelected === correctIdx) {
        correctCount += 1;
        rawScore += maxMarks;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: maxMarks,
          negativeDeducted: 0,
          status: 'correct',
          isCorrect: true,
          requiresManualReview: false,
          selectedOptionIndex: canonicalSelected,
          correctOptionIndex: correctIdx,
          explanation: displayExplanation,
        };
      }

      incorrectCount += 1;
      rawScore -= negPenalty;
      negativeMarksDeducted += negPenalty;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        questionText: displayQuestionText,
        questionType: qType,
        topicName: publicMeta.topicName,
        sectionName: publicMeta.sectionName,
        maxMarks,
        marksAwarded: -negPenalty,
        negativeDeducted: negPenalty,
        status: 'incorrect',
        isCorrect: false,
        requiresManualReview: false,
        selectedOptionIndex: canonicalSelected,
        correctOptionIndex: correctIdx,
        explanation: displayExplanation,
      };
    }

    if (qType === 'multiple_select') {
      const rawSelectedList = Array.isArray(resp?.selectedOptionIndices)
        ? resp.selectedOptionIndices.filter((n) => Number.isInteger(n) && n >= 0)
        : typeof resp?.selectedOptionIndex === 'number' && resp.selectedOptionIndex >= 0
        ? [resp.selectedOptionIndex]
        : [];
      const canonicalSelectedSet = Array.from(
        new Set(
          rawSelectedList.map((uiIdx) =>
            perm && perm[uiIdx] !== undefined ? perm[uiIdx] : uiIdx
          )
        )
      ).sort((a, b) => a - b);

      canonicalIntegerAnswers.push(canonicalSelectedSet[0] ?? -1);

      const expectedSet = Array.from(
        new Set(
          answerKey.correctOptionIndices && answerKey.correctOptionIndices.length > 0
            ? answerKey.correctOptionIndices
            : [typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0]
        )
      ).sort((a, b) => a - b);

      if (canonicalSelectedSet.length === 0) {
        unansweredCount += 1;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: 0,
          negativeDeducted: 0,
          status: 'unanswered',
          isCorrect: false,
          requiresManualReview: false,
          selectedOptionIndices: [],
          correctOptionIndices: expectedSet,
          explanation: displayExplanation,
        };
      }

      const exactMatch =
        canonicalSelectedSet.length === expectedSet.length &&
        canonicalSelectedSet.every((v, idx) => v === expectedSet[idx]);

      if (exactMatch) {
        correctCount += 1;
        rawScore += maxMarks;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: maxMarks,
          negativeDeducted: 0,
          status: 'correct',
          isCorrect: true,
          requiresManualReview: false,
          selectedOptionIndices: canonicalSelectedSet,
          correctOptionIndices: expectedSet,
          explanation: displayExplanation,
        };
      }

      incorrectCount += 1;
      rawScore -= negPenalty;
      negativeMarksDeducted += negPenalty;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        questionText: displayQuestionText,
        questionType: qType,
        topicName: publicMeta.topicName,
        sectionName: publicMeta.sectionName,
        maxMarks,
        marksAwarded: -negPenalty,
        negativeDeducted: negPenalty,
        status: 'incorrect',
        isCorrect: false,
        requiresManualReview: false,
        selectedOptionIndices: canonicalSelectedSet,
        correctOptionIndices: expectedSet,
        explanation: displayExplanation,
      };
    }

    if (qType === 'numerical') {
      canonicalIntegerAnswers.push(-1);
      const rawAns = (resp?.numericalAnswer ?? resp?.textAnswer ?? '').trim();
      if (!rawAns) {
        unansweredCount += 1;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: 0,
          negativeDeducted: 0,
          status: 'unanswered',
          isCorrect: false,
          requiresManualReview: false,
          numericalAnswer: '',
          expectedNumerical: answerKey.expectedNumerical,
          explanation: displayExplanation,
        };
      }

      const parsedVal = Number(rawAns);
      const expected = answerKey.expectedNumerical;
      const tolerance = answerKey.numericalTolerance ?? 0.01;
      if (typeof expected === 'number' && Number.isFinite(parsedVal)) {
        const isMatch = Math.abs(parsedVal - expected) <= tolerance;
        if (isMatch) {
          correctCount += 1;
          rawScore += maxMarks;
          return {
            questionId: q.id,
            orderIndex: q.orderIndex,
            questionText: displayQuestionText,
            questionType: qType,
            topicName: publicMeta.topicName,
            sectionName: publicMeta.sectionName,
            maxMarks,
            marksAwarded: maxMarks,
            negativeDeducted: 0,
            status: 'correct',
            isCorrect: true,
            requiresManualReview: false,
            numericalAnswer: rawAns,
            expectedNumerical: expected,
            explanation: displayExplanation,
          };
        }
        incorrectCount += 1;
        rawScore -= negPenalty;
        negativeMarksDeducted += negPenalty;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionText: displayQuestionText,
          questionType: qType,
          topicName: publicMeta.topicName,
          sectionName: publicMeta.sectionName,
          maxMarks,
          marksAwarded: -negPenalty,
          negativeDeducted: negPenalty,
          status: 'incorrect',
          isCorrect: false,
          requiresManualReview: false,
          numericalAnswer: rawAns,
          expectedNumerical: expected,
          explanation: displayExplanation,
        };
      }

      // No expected numerical configured -> mark pending evaluation
      pendingEvaluationCount += 1;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        questionText: displayQuestionText,
        questionType: qType,
        topicName: publicMeta.topicName,
        sectionName: publicMeta.sectionName,
        maxMarks,
        marksAwarded: 0,
        negativeDeducted: 0,
        status: 'pending_evaluation',
        isCorrect: false,
        requiresManualReview: true,
        numericalAnswer: rawAns,
        explanation: displayExplanation,
      };
    }

    // Descriptive / Written / Diagram question types -> never fake auto-grade!
    canonicalIntegerAnswers.push(-1);
    const writtenText = (resp?.textAnswer ?? resp?.numericalAnswer ?? '').trim();
    if (!writtenText) {
      unansweredCount += 1;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        questionText: displayQuestionText,
        questionType: qType,
        topicName: publicMeta.topicName,
        sectionName: publicMeta.sectionName,
        maxMarks,
        marksAwarded: 0,
        negativeDeducted: 0,
        status: 'unanswered',
        isCorrect: false,
        requiresManualReview: false,
        textAnswer: '',
        modelAnswer: answerKey.modelAnswer,
        explanation: displayExplanation,
      };
    }

    pendingEvaluationCount += 1;
    return {
      questionId: q.id,
      orderIndex: q.orderIndex,
      questionText: displayQuestionText,
      questionType: qType,
      topicName: publicMeta.topicName,
      sectionName: publicMeta.sectionName,
      maxMarks,
      marksAwarded: 0,
      negativeDeducted: 0,
      status: 'pending_evaluation',
      isCorrect: false,
      requiresManualReview: true,
      textAnswer: writtenText.slice(0, 4000),
      modelAnswer: answerKey.modelAnswer,
      explanation: displayExplanation,
    };
  });

  const clampedExact = Math.max(0, Math.round(rawScore * 100) / 100);
  const scoreIntForFirestore = Math.max(0, Math.min(500, Math.round(clampedExact)));
  const safeTotalMarks = Math.max(0, Math.min(500, Math.round(totalMarks)));
  const percentage =
    safeTotalMarks > 0
      ? Math.max(0, Math.min(100, Math.round((clampedExact / safeTotalMarks) * 100)))
      : 0;
  const objectiveAttempted = correctCount + incorrectCount;
  const accuracyPercentage =
    objectiveAttempted > 0 ? Math.round((correctCount / objectiveAttempted) * 100) : 0;

  const evaluationStatus: TestEvaluationStatus =
    pendingEvaluationCount > 0 ? 'pending_evaluation' : 'auto_graded';

  return {
    scoreIntForFirestore,
    obtainedMarksExact: clampedExact,
    totalMarks: safeTotalMarks,
    percentage,
    accuracyPercentage,
    correctCount,
    incorrectCount,
    unansweredCount,
    pendingEvaluationCount,
    negativeMarksDeducted: Math.round(negativeMarksDeducted * 100) / 100,
    evaluationStatus,
    canonicalIntegerAnswers: canonicalIntegerAnswers.slice(0, 200),
    results,
  };
}

// ---------------------------------------------------------------------------
// 5. Bulk Question File/Text Importer (JSON or Pipe/Block Text)
// ---------------------------------------------------------------------------

export interface ImportedQuestionDraft {
  questionText: string;
  questionType: ExtendedQuestionType;
  options: string[];
  correctOptionIndex: number;
  correctOptionIndices?: number[];
  expectedNumerical?: number;
  numericalTolerance?: number;
  modelAnswer?: string;
  explanation: string;
  marks: number;
  topicName?: string;
  sectionName?: string;
  difficulty?: DifficultyLevel;
}

export function parseBulkTestQuestionsText(rawInput: string): {
  questions: ImportedQuestionDraft[];
  errors: string[];
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { questions: [], errors: ['Input is empty. Paste JSON array or pipe-separated lines.'] };
  }

  const drafts: ImportedQuestionDraft[] = [];
  const errors: string[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      arr.forEach((item: Record<string, unknown>, idx) => {
        const qText = typeof item.questionText === 'string' ? item.questionText.trim() : '';
        if (qText.length < 3) {
          errors.push(`Item #${idx + 1}: missing valid questionText.`);
          return;
        }
        const qType = normalizeQuestionType(item.questionType);
        let options = Array.isArray(item.options)
          ? item.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 6)
          : [];
        if (qType === 'true_false') {
          options = ['True', 'False'];
        } else if (!isObjectiveQuestionType(qType) || qType === 'numerical') {
          if (options.length < 2) {
            options = ['Written / Numerical Response', 'Submitted for Review'];
          }
        }
        if (options.length < 2) {
          errors.push(`Item #${idx + 1}: MCQ/Multiple-Select requires at least 2 options.`);
          return;
        }
        const correctIdx = Math.max(
          0,
          Math.min(options.length - 1, Math.round(Number(item.correctOptionIndex) || 0))
        );
        drafts.push({
          questionText: qText,
          questionType: qType,
          options,
          correctOptionIndex: correctIdx,
          correctOptionIndices: Array.isArray(item.correctOptionIndices)
            ? item.correctOptionIndices.map((n) => Number(n)).filter((n) => Number.isInteger(n))
            : undefined,
          expectedNumerical:
            typeof item.expectedNumerical === 'number' ? item.expectedNumerical : undefined,
          numericalTolerance:
            typeof item.numericalTolerance === 'number' ? item.numericalTolerance : undefined,
          modelAnswer: typeof item.modelAnswer === 'string' ? item.modelAnswer : undefined,
          explanation: typeof item.explanation === 'string' ? item.explanation : '',
          marks: Math.max(1, Math.min(100, Math.round(Number(item.marks) || 1))),
          topicName: typeof item.topicName === 'string' ? item.topicName : undefined,
          sectionName: typeof item.sectionName === 'string' ? item.sectionName : undefined,
          difficulty: item.difficulty ? normalizeDifficulty(item.difficulty) : undefined,
        });
      });
      return { questions: drafts, errors };
    } catch (err) {
      return {
        questions: [],
        errors: [`Invalid JSON format: ${err instanceof Error ? err.message : 'parse error'}`],
      };
    }
  }

  // Pipe-delimited format:
  // Question Text | Opt A | Opt B | Opt C | Opt D | CorrectIndex(0-3) | Marks | Explanation
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, idx) => {
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 4) {
      errors.push(
        `Line ${idx + 1}: expected "Question | OptA | OptB | OptC | OptD | CorrectIndex | Marks | Explanation".`
      );
      return;
    }
    const qText = parts[0];
    const optA = parts[1] ?? '';
    const optB = parts[2] ?? '';
    const optC = parts[3] && !/^\d+$/.test(parts[3]) ? parts[3] : '';
    const optD = parts[4] && !/^\d+$/.test(parts[4]) ? parts[4] : '';
    const options = [optA, optB, optC, optD].filter(Boolean);
    if (qText.length < 3 || options.length < 2) {
      errors.push(`Line ${idx + 1}: valid question and at least 2 options required.`);
      return;
    }
    const rawIdx = parts.length >= 6 ? Number(parts[5]) : 0;
    const correctOptionIndex =
      Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
    const marks = parts.length >= 7 ? Math.max(1, Math.min(100, Number(parts[6]) || 1)) : 1;
    const explanation = parts.length >= 8 ? parts[7] : '';

    drafts.push({
      questionText: qText,
      questionType: 'mcq',
      options,
      correctOptionIndex,
      explanation,
      marks,
    });
  });

  return { questions: drafts, errors };
}

// ---------------------------------------------------------------------------
// 6. Evidence-Based Student Performance Analytics (Zero Fabricated Metrics)
// ---------------------------------------------------------------------------

export function computeStudentPerformanceAnalytics(params: {
  attempts: TestAttempt[];
  tests: PracticeTest[];
  subjects: Subject[];
  chapters: Chapter[];
}): StudentPerformanceAnalytics {
  const testMap = new Map(params.tests.map((t) => [t.id, t]));
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));
  const chapterMap = new Map(params.chapters.map((c) => [c.id, c]));

  const sortedAttempts = [...params.attempts].sort((a, b) =>
    (b.submittedAt || '').localeCompare(a.submittedAt || '')
  );

  if (sortedAttempts.length === 0) {
    return {
      totalAttempts: 0,
      completedTestsCount: 0,
      pendingEvaluationCount: 0,
      averageMarksObtained: 0,
      averageTotalMarks: 0,
      averagePercentage: 0,
      overallAccuracyPercentage: 0,
      subjectPerformance: [],
      chapterPerformance: [],
      topicPerformance: [],
      strongTopics: [],
      weakTopics: [],
      recentAttempts: [],
      revisionSuggestions: [],
    };
  }

  let sumScore = 0;
  let sumTotal = 0;
  let sumPct = 0;
  let totalCorrectObj = 0;
  let totalAttemptedObj = 0;
  let pendingEval = 0;
  const uniqueTestIds = new Set<string>();

  const subjectBuckets = new Map<
    string,
    {
      subjectName: string;
      attemptsCount: number;
      sumPct: number;
      bestPct: number;
      latestPct: number;
      correctObj: number;
      attemptedObj: number;
    }
  >();

  const chapterBuckets = new Map<
    string,
    {
      chapterTitle: string;
      subjectId: string;
      subjectName: string;
      attemptsCount: number;
      sumPct: number;
      correctObj: number;
      attemptedObj: number;
    }
  >();

  const topicBuckets = new Map<
    string,
    {
      topicLabel: string;
      subjectName: string;
      totalQuestions: number;
      correctQuestions: number;
    }
  >();

  const recentAttempts: StudentPerformanceAnalytics['recentAttempts'] = [];

  for (const att of sortedAttempts) {
    uniqueTestIds.add(att.testId);
    const rich: RichTestAttemptRecord | undefined = att.richAttempt;
    const test = testMap.get(att.testId);
    const subjectId = rich?.subjectId ?? test?.subjectId ?? '';
    const chapterId = rich?.chapterId ?? test?.chapterId ?? '';
    const subjectName = subjectMap.get(subjectId)?.name ?? 'General Subject';
    const chapterObj = chapterId ? chapterMap.get(chapterId) : undefined;
    const chapterTitle = chapterObj
      ? `Ch ${chapterObj.chapterNumber}: ${chapterObj.title}`
      : '';

    const exactScore = rich?.obtainedMarksExact ?? att.score;
    const totalMarks = att.totalMarks;
    const pct = att.percentage;

    sumScore += exactScore;
    sumTotal += totalMarks;
    sumPct += pct;

    let attCorrect = 0;
    let attIncorrect = 0;
    if (rich) {
      attCorrect = rich.correctCount;
      attIncorrect = rich.incorrectCount;
      if (rich.evaluationStatus === 'pending_evaluation') {
        pendingEval += 1;
      }
    } else {
      // Fallback estimate for legacy attempts without rich metadata: use non-unanswered answers count if available
      const answeredCount = (att.answers ?? []).filter((a) => a >= 0).length;
      attCorrect = answeredCount > 0 ? Math.round((pct / 100) * answeredCount) : 0;
      attIncorrect = Math.max(0, answeredCount - attCorrect);
    }

    const attAttempted = attCorrect + attIncorrect;
    totalCorrectObj += attCorrect;
    totalAttemptedObj += attAttempted;
    const attAcc =
      rich?.accuracyPercentage ??
      (attAttempted > 0 ? Math.round((attCorrect / attAttempted) * 100) : pct);

    if (subjectId) {
      const sb = subjectBuckets.get(subjectId) ?? {
        subjectName,
        attemptsCount: 0,
        sumPct: 0,
        bestPct: 0,
        latestPct: pct,
        correctObj: 0,
        attemptedObj: 0,
      };
      sb.attemptsCount += 1;
      sb.sumPct += pct;
      sb.bestPct = Math.max(sb.bestPct, pct);
      sb.correctObj += attCorrect;
      sb.attemptedObj += attAttempted;
      subjectBuckets.set(subjectId, sb);
    }

    if (chapterId && chapterTitle) {
      const cb = chapterBuckets.get(chapterId) ?? {
        chapterTitle,
        subjectId,
        subjectName,
        attemptsCount: 0,
        sumPct: 0,
        correctObj: 0,
        attemptedObj: 0,
      };
      cb.attemptsCount += 1;
      cb.sumPct += pct;
      cb.correctObj += attCorrect;
      cb.attemptedObj += attAttempted;
      chapterBuckets.set(chapterId, cb);
    }

    if (rich?.results) {
      for (const r of rich.results) {
        if (r.requiresManualReview && r.status === 'pending_evaluation') continue;
        const topicLabel =
          r.topicName?.trim() ||
          r.sectionName?.trim() ||
          chapterTitle ||
          subjectName;
        const key = `${subjectName}::${topicLabel}`;
        const tb = topicBuckets.get(key) ?? {
          topicLabel,
          subjectName,
          totalQuestions: 0,
          correctQuestions: 0,
        };
        tb.totalQuestions += 1;
        if (r.isCorrect) tb.correctQuestions += 1;
        topicBuckets.set(key, tb);
      }
    }

    recentAttempts.push({
      attemptId: att.id,
      testId: att.testId,
      testTitle: att.testTitle,
      subjectName,
      submittedAt: att.submittedAt,
      score: att.score,
      obtainedMarksExact: exactScore,
      totalMarks,
      percentage: pct,
      accuracyPercentage: attAcc,
      evaluationStatus: rich?.evaluationStatus ?? 'auto_graded',
    });
  }

  const subjectPerformance = Array.from(subjectBuckets.entries()).map(([subjectId, sb]) => ({
    subjectId,
    subjectName: sb.subjectName,
    attemptsCount: sb.attemptsCount,
    averagePercentage: Math.round(sb.sumPct / sb.attemptsCount),
    averageAccuracy:
      sb.attemptedObj > 0
        ? Math.round((sb.correctObj / sb.attemptedObj) * 100)
        : Math.round(sb.sumPct / sb.attemptsCount),
    bestPercentage: sb.bestPct,
    latestPercentage: sb.latestPct,
  }));

  const chapterPerformance = Array.from(chapterBuckets.entries()).map(([chapterId, cb]) => ({
    chapterId,
    chapterTitle: cb.chapterTitle,
    subjectId: cb.subjectId,
    subjectName: cb.subjectName,
    attemptsCount: cb.attemptsCount,
    averagePercentage: Math.round(cb.sumPct / cb.attemptsCount),
    accuracyPercentage:
      cb.attemptedObj > 0
        ? Math.round((cb.correctObj / cb.attemptedObj) * 100)
        : Math.round(cb.sumPct / cb.attemptsCount),
  }));

  const topicPerformance = Array.from(topicBuckets.entries()).map(([topicKey, tb]) => {
    const acc = Math.round((tb.correctQuestions / tb.totalQuestions) * 100);
    const status: 'strong' | 'moderate' | 'needs_revision' =
      acc >= 75 ? 'strong' : acc >= 50 ? 'moderate' : 'needs_revision';
    return {
      topicKey,
      topicLabel: tb.topicLabel,
      subjectName: tb.subjectName,
      totalQuestions: tb.totalQuestions,
      correctQuestions: tb.correctQuestions,
      accuracyPercentage: acc,
      status,
    };
  });

  const strongTopics = topicPerformance
    .filter((t) => t.status === 'strong')
    .sort((a, b) => b.accuracyPercentage - a.accuracyPercentage);

  const weakTopics = topicPerformance
    .filter((t) => t.status === 'needs_revision')
    .sort((a, b) => a.accuracyPercentage - b.accuracyPercentage);

  const revisionSuggestions: string[] = [];
  for (const wt of weakTopics.slice(0, 3)) {
    revisionSuggestions.push(
      `Revise ${wt.topicLabel} (${wt.subjectName}) — current objective accuracy is ${wt.accuracyPercentage}% across ${wt.totalQuestions} question(s).`
    );
  }
  const weakSubject = [...subjectPerformance].sort(
    (a, b) => a.averagePercentage - b.averagePercentage
  )[0];
  if (weakSubject && weakSubject.averagePercentage < 65) {
    revisionSuggestions.push(
      `Focus extra practice on ${weakSubject.subjectName}, where your average score is ${weakSubject.averagePercentage}%.`
    );
  }
  if (pendingEval > 0) {
    revisionSuggestions.push(
      `${pendingEval} submitted test attempt(s) include written/descriptive responses awaiting manual evaluation by a reviewer or instructor.`
    );
  }
  if (revisionSuggestions.length === 0 && sortedAttempts.length > 0) {
    revisionSuggestions.push(
      'Strong consistency across your attempted tests. Challenge yourself with full-length Mock Examinations or 5-Year PYQ Tests.'
    );
  }

  return {
    totalAttempts: sortedAttempts.length,
    completedTestsCount: uniqueTestIds.size,
    pendingEvaluationCount: pendingEval,
    averageMarksObtained: Math.round((sumScore / sortedAttempts.length) * 10) / 10,
    averageTotalMarks: Math.round((sumTotal / sortedAttempts.length) * 10) / 10,
    averagePercentage: Math.round(sumPct / sortedAttempts.length),
    overallAccuracyPercentage:
      totalAttemptedObj > 0
        ? Math.round((totalCorrectObj / totalAttemptedObj) * 100)
        : Math.round(sumPct / sortedAttempts.length),
    subjectPerformance,
    chapterPerformance,
    topicPerformance,
    strongTopics,
    weakTopics,
    recentAttempts: recentAttempts.slice(0, 15),
    revisionSuggestions,
  };
}
