import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPlanToStudentQuestions,
  buildAttemptQuestionPlan,
  checkTestAvailability,
  computeRemainingSeconds,
  computeStudentPerformanceAnalytics,
  encodeExplanationWithAnswerKey,
  encodeQuestionTextWithPublicMeta,
  encodeTestDescriptionWithMeta,
  gradeFullTestAttempt,
  parseBulkTestQuestionsText,
  parseExplanationAndAnswerKey,
  parseQuestionTextAndPublicMeta,
  parseTestDescriptionAndMeta,
  sanitizeQuestionForStudent,
} from './testSystem.ts';
import type { Chapter, PracticeTest, Subject, TestAttempt, TestQuestion } from '../types/academic.ts';

test('encodes and parses test configuration metadata within 1000 chars', () => {
  const encoded = encodeTestDescriptionWithMeta('Read each question carefully.', {
    testType: 'mock_exam',
    difficulty: 'hard',
    negativeMarkingEnabled: true,
    negativeMarksPerWrong: 0.25,
    randomizeQuestions: true,
    randomizeOptions: true,
    availableLanguages: ['English', 'Hindi'],
    passingPercentage: 40,
  });

  assert.ok(encoded.length <= 1000);
  const parsed = parseTestDescriptionAndMeta(encoded);
  assert.equal(parsed.instructionsText, 'Read each question carefully.');
  assert.equal(parsed.testMeta.testType, 'mock_exam');
  assert.equal(parsed.testMeta.difficulty, 'hard');
  assert.equal(parsed.testMeta.negativeMarkingEnabled, true);
  assert.equal(parsed.testMeta.negativeMarksPerWrong, 0.25);
  assert.equal(parsed.testMeta.randomizeQuestions, true);
  assert.equal(parsed.testMeta.randomizeOptions, true);
  assert.deepEqual(parsed.testMeta.availableLanguages, ['English', 'Hindi']);
});

test('sanitizes questions for students by stripping answer keys and explanation', () => {
  const rawQuestion: TestQuestion = {
    id: 'tq_1',
    testId: 'tst_1',
    orderIndex: 1,
    questionText: encodeQuestionTextWithPublicMeta('Calculate the acceleration due to gravity.', {
      questionType: 'numerical',
      topicName: 'Gravitation',
      difficulty: 'medium',
    }),
    options: ['Written / Numerical Response', 'Submitted for Review'],
    correctOptionIndex: 0,
    explanation: encodeExplanationWithAnswerKey('Standard value g = 9.8 m/s^2', {
      expectedNumerical: 9.8,
      numericalTolerance: 0.05,
    }),
    marks: 3,
    status: 'published',
  };

  const sanitized = sanitizeQuestionForStudent(rawQuestion);
  assert.equal(sanitized.questionText, 'Calculate the acceleration due to gravity.');
  assert.equal(sanitized.publicMeta?.questionType, 'numerical');
  assert.equal(sanitized.publicMeta?.topicName, 'Gravitation');
  assert.equal(sanitized.correctOptionIndex, undefined);
  assert.equal(sanitized.explanation, '');
  assert.equal(sanitized.answerKey, undefined);
});

test('randomizes questions and MCQ options without duplicates and maps back to canonical keys on grading', () => {
  const q1: TestQuestion = {
    id: 'q1',
    testId: 't1',
    orderIndex: 1,
    questionText: encodeQuestionTextWithPublicMeta('Unit of force?', {
      questionType: 'mcq',
      topicName: 'Laws of Motion',
    }),
    options: ['Joule', 'Newton', 'Watt', 'Pascal'],
    correctOptionIndex: 1, // Newton
    explanation: 'SI unit of force is Newton.',
    marks: 4,
    status: 'published',
  };
  const q2: TestQuestion = {
    id: 'q2',
    testId: 't1',
    orderIndex: 2,
    questionText: encodeQuestionTextWithPublicMeta('Select all scalar quantities.', {
      questionType: 'multiple_select',
      topicName: 'Vectors',
    }),
    options: ['Mass', 'Velocity', 'Speed', 'Displacement'],
    correctOptionIndex: 0,
    explanation: encodeExplanationWithAnswerKey('Mass and Speed are scalars.', {
      correctOptionIndices: [0, 2],
    }),
    marks: 4,
    status: 'published',
  };

  const plan = buildAttemptQuestionPlan(
    [q1, q2],
    {
      testType: 'mock_exam',
      difficulty: 'medium',
      randomizeQuestions: true,
      randomizeOptions: true,
      negativeMarkingEnabled: true,
      negativeMarksPerWrong: 1,
    },
    'student-123-session-abc'
  );

  assert.equal(new Set(plan.questionIdsOrder).size, 2);
  const studentQuestions = applyPlanToStudentQuestions([q1, q2], plan);

  // Student finds 'Newton' in shuffled q1 and selects its shuffled UI index
  const sq1 = studentQuestions.find((q) => q.id === 'q1')!;
  const newtonUiIdx = sq1.options.indexOf('Newton');
  assert.ok(newtonUiIdx >= 0);

  // Student picks only wrong index for q2 (Velocity) to trigger negative marking
  const sq2 = studentQuestions.find((q) => q.id === 'q2')!;
  const velocityUiIdx = sq2.options.indexOf('Velocity');

  const graded = gradeFullTestAttempt({
    rawQuestions: [q1, q2],
    testMeta: {
      testType: 'mock_exam',
      difficulty: 'medium',
      negativeMarkingEnabled: true,
      negativeMarksPerWrong: 1,
    },
    responses: [
      { questionId: 'q1', selectedOptionIndex: newtonUiIdx },
      { questionId: 'q2', selectedOptionIndices: [velocityUiIdx] },
    ],
    optionOrdersByQuestionId: plan.optionOrdersByQuestionId,
  });

  // q1 (+4), q2 (-1) => 3 / 8 => 38%
  assert.equal(graded.obtainedMarksExact, 3);
  assert.equal(graded.totalMarks, 8);
  assert.equal(graded.correctCount, 1);
  assert.equal(graded.incorrectCount, 1);
  assert.equal(graded.negativeMarksDeducted, 1);
  assert.equal(graded.evaluationStatus, 'auto_graded');
});

test('marks descriptive written answers as pending_evaluation instead of fake auto-grading', () => {
  const descriptiveQ: TestQuestion = {
    id: 'q_desc',
    testId: 't_desc',
    orderIndex: 1,
    questionText: encodeQuestionTextWithPublicMeta('State and derive Gauss Law.', {
      questionType: 'long',
      topicName: 'Electrostatics',
    }),
    options: ['Written / Numerical Response', 'Submitted for Review'],
    correctOptionIndex: 0,
    explanation: encodeExplanationWithAnswerKey('Include Gaussian surface diagram.', {
      modelAnswer: 'Total electric flux equals Q_enclosed / epsilon_0.',
    }),
    marks: 5,
    status: 'published',
  };

  const graded = gradeFullTestAttempt({
    rawQuestions: [descriptiveQ],
    testMeta: { testType: 'subject', difficulty: 'medium' },
    responses: [{ questionId: 'q_desc', textAnswer: 'Flux through closed surface is q/e0.' }],
  });

  assert.equal(graded.evaluationStatus, 'pending_evaluation');
  assert.equal(graded.pendingEvaluationCount, 1);
  assert.equal(graded.obtainedMarksExact, 0);
  assert.equal(graded.results[0].requiresManualReview, true);
  assert.equal(graded.results[0].status, 'pending_evaluation');
});

test('recalculates remaining time accurately across refresh and detects expiry', () => {
  const start = '2026-01-01T10:00:00.000Z';
  const mid = Date.parse('2026-01-01T10:08:30.000Z');
  const end = Date.parse('2026-01-01T10:21:00.000Z');

  const activeTimer = computeRemainingSeconds(start, 20, mid);
  assert.equal(activeTimer.elapsedSeconds, 510);
  assert.equal(activeTimer.remainingSeconds, 690);
  assert.equal(activeTimer.isExpired, false);

  const expiredTimer = computeRemainingSeconds(start, 20, end);
  assert.equal(expiredTimer.remainingSeconds, 0);
  assert.equal(expiredTimer.isExpired, true);
});

test('enforces availability window and published status', () => {
  const now = Date.parse('2026-06-10T12:00:00.000Z');
  assert.equal(
    checkTestAvailability(
      { status: 'draft' },
      { testType: 'mock_exam', difficulty: 'medium' },
      now
    ).available,
    false
  );
  assert.equal(
    checkTestAvailability(
      { status: 'published' },
      {
        testType: 'mock_exam',
        difficulty: 'medium',
        availableFrom: '2026-06-11T00:00:00.000Z',
      },
      now
    ).available,
    false
  );
  assert.equal(
    checkTestAvailability(
      { status: 'published' },
      {
        testType: 'mock_exam',
        difficulty: 'medium',
        availableFrom: '2026-06-09T00:00:00.000Z',
        availableUntil: '2026-06-15T00:00:00.000Z',
      },
      now
    ).available,
    true
  );
});

test('parses bulk JSON and pipe-delimited question imports cleanly', () => {
  const pipeText = `What is 2+2? | 3 | 4 | 5 | 6 | 1 | 2 | Basic arithmetic
Water boils at? | 50C | 80C | 100C | 120C | 2 | 1 | Standard pressure`;

  const parsed = parseBulkTestQuestionsText(pipeText);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctOptionIndex, 1);
  assert.equal(parsed.questions[1].correctOptionIndex, 2);
  assert.equal(parsed.questions[0].marks, 2);
});

test('computes honest empty and populated student performance analytics', () => {
  const empty = computeStudentPerformanceAnalytics({
    attempts: [],
    tests: [],
    subjects: [],
    chapters: [],
  });
  assert.equal(empty.totalAttempts, 0);
  assert.equal(empty.averagePercentage, 0);
  assert.equal(empty.revisionSuggestions.length, 0);

  const subjects: Subject[] = [
    {
      id: 'sub_phy',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'sci',
      code: 'PHY',
      name: 'Physics',
      medium: 'English',
      status: 'published',
      chapterCount: 1,
    },
  ];
  const chapters: Chapter[] = [
    {
      id: 'ch_1',
      subjectId: 'sub_phy',
      chapterNumber: 1,
      title: 'Optics',
      summary: '',
      status: 'published',
    },
  ];
  const tests: PracticeTest[] = [
    {
      id: 'tst_1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'sci',
      subjectId: 'sub_phy',
      chapterId: 'ch_1',
      title: 'Optics Test',
      description: '',
      durationMinutes: 20,
      totalMarks: 10,
      status: 'published',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const attempts: TestAttempt[] = [
    {
      id: 'att_1',
      testId: 'tst_1',
      testTitle: 'Optics Test',
      studentId: 'stu_1',
      score: 4,
      totalMarks: 10,
      percentage: 40,
      answers: [0, 1],
      modeUsed: 'normal',
      submittedAt: '2026-06-01T10:00:00.000Z',
      richAttempt: {
        attemptId: 'att_1',
        testId: 'tst_1',
        testTitle: 'Optics Test',
        studentId: 'stu_1',
        subjectId: 'sub_phy',
        chapterId: 'ch_1',
        modeUsed: 'normal',
        submittedAt: '2026-06-01T10:00:00.000Z',
        timeTakenSeconds: 120,
        score: 4,
        obtainedMarksExact: 4,
        totalMarks: 10,
        percentage: 40,
        accuracyPercentage: 50,
        correctCount: 1,
        incorrectCount: 1,
        unansweredCount: 0,
        pendingEvaluationCount: 0,
        negativeMarksDeducted: 0,
        evaluationStatus: 'auto_graded',
        responses: [],
        results: [
          {
            questionId: 'q1',
            orderIndex: 1,
            questionText: 'Q1',
            questionType: 'mcq',
            topicName: 'Ray Optics',
            maxMarks: 4,
            marksAwarded: 4,
            negativeDeducted: 0,
            status: 'correct',
            isCorrect: true,
            requiresManualReview: false,
          },
          {
            questionId: 'q2',
            orderIndex: 2,
            questionText: 'Q2',
            questionType: 'mcq',
            topicName: 'Wave Optics',
            maxMarks: 6,
            marksAwarded: 0,
            negativeDeducted: 0,
            status: 'incorrect',
            isCorrect: false,
            requiresManualReview: false,
          },
        ],
      },
    },
  ];

  const analytics = computeStudentPerformanceAnalytics({ attempts, tests, subjects, chapters });
  assert.equal(analytics.totalAttempts, 1);
  assert.equal(analytics.averagePercentage, 40);
  assert.equal(analytics.strongTopics[0].topicLabel, 'Ray Optics');
  assert.equal(analytics.weakTopics[0].topicLabel, 'Wave Optics');
  assert.ok(analytics.revisionSuggestions.some((s) => s.includes('Wave Optics')));

  // Verify round-trip parse helpers referenced
  const parsedQ = parseQuestionTextAndPublicMeta('Plain question');
  assert.equal(parsedQ.publicMeta.questionType, 'mcq');
  const parsedExp = parseExplanationAndAnswerKey('Plain explanation');
  assert.equal(parsedExp.displayExplanation, 'Plain explanation');
});
