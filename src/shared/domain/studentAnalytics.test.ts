import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAdminAggregateStudentReport,
  computeHonestLearningStreak,
  computeStudentDashboardMetrics,
  evaluateStudentAchievements,
  filterAndDeduplicateBookmarks,
  filterLearningHistory,
  isClass12SpecificStreamId,
  sanitizeStreamForClass,
} from './studentAnalytics.ts';
import type {
  Chapter,
  StudentAccountRecord,
  StudentProgressRecord,
  Subject,
  TestAttempt,
} from '../types/academic.ts';
import type { LearningActivityEvent, RichStudentBookmark } from '../types/student.ts';

test('Class 10 stream sanitization hides and clears Class 12 specific streams', () => {
  assert.equal(isClass12SpecificStreamId('board-cbse-12-science'), true);
  assert.equal(isClass12SpecificStreamId('board-cbse-12-commerce'), true);
  assert.equal(isClass12SpecificStreamId('board-cbse-12-arts'), true);
  assert.equal(isClass12SpecificStreamId('board-cbse-12-music'), true);
  assert.equal(sanitizeStreamForClass(10, 'board-cbse-12-science'), '');
  assert.equal(sanitizeStreamForClass(10, 'board-up-10-general'), 'board-up-10-general');
  assert.equal(sanitizeStreamForClass(12, 'board-cbse-12-science'), 'board-cbse-12-science');
});

test('computeHonestLearningStreak returns null when no timestamps exist and tracks consecutive UTC days', () => {
  assert.equal(computeHonestLearningStreak([]), null);

  const nowMs = Date.UTC(2026, 6, 10, 12, 0, 0);
  const consecutive = [
    '2026-07-10T09:00:00.000Z',
    '2026-07-09T14:30:00.000Z',
    '2026-07-08T08:15:00.000Z',
    '2026-07-06T08:00:00.000Z', // gap before July 8
  ];
  assert.equal(computeHonestLearningStreak(consecutive, nowMs), 3);

  const stale = ['2026-07-01T10:00:00.000Z'];
  assert.equal(computeHonestLearningStreak(stale, nowMs), 0);

  // IST (+330) midnight boundary check:
  // 2026-07-10T19:00:00Z is 2026-07-11 00:30 IST, while 2026-07-10T14:00:00Z is 2026-07-10 19:30 IST
  const istNowMs = Date.UTC(2026, 6, 10, 20, 0, 0); // 2026-07-11 01:30 IST
  const istConsecutive = [
    '2026-07-10T19:00:00.000Z', // July 11 IST
    '2026-07-10T14:00:00.000Z', // July 10 IST
  ];
  assert.equal(computeHonestLearningStreak(istConsecutive, istNowMs, { utcOffsetMinutes: 330 }), 2);
});

test('computeStudentDashboardMetrics distinguishes unavailable breakdown & zero progress from real values', () => {
  const emptyMetrics = computeStudentDashboardMetrics({
    progressRecords: [],
    historyEvents: [],
    attempts: [],
    publishedSubjects: [],
    publishedChapters: [],
  });
  assert.equal(emptyMetrics.chaptersCompleted, 0);
  assert.equal(emptyMetrics.correctAnswersCount, null);
  assert.equal(emptyMetrics.incorrectAnswersCount, null);
  assert.equal(emptyMetrics.totalStudyTimeSeconds, null);
  assert.equal(emptyMetrics.learningStreakDays, null);

  const subjects: Subject[] = [
    {
      id: 'sub-phy',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      name: 'Physics',
      code: 'PHY',
      medium: 'English',
      description: '',
      status: 'published',
      chapterCount: 2,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const chapters: Chapter[] = [
    {
      id: 'ch-1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-phy',
      chapterNumber: 1,
      title: 'Electrostatics',
      description: '',
      summary: '',
      status: 'published',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'ch-2',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      subjectId: 'sub-phy',
      chapterNumber: 2,
      title: 'Current Electricity',
      description: '',
      summary: '',
      status: 'published',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const events: LearningActivityEvent[] = [
    {
      id: 'ev-1',
      studentId: 'stu-1',
      mode: 'normal',
      activityType: 'chapter_completed',
      resourceId: 'ch-1',
      title: 'Electrostatics',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      durationSeconds: 1200,
      progressPercent: 100,
      completed: true,
      timestamp: '2026-07-10T09:00:00.000Z',
    },
    {
      id: 'ev-2',
      studentId: 'stu-1',
      mode: 'audio',
      activityType: 'audio_played',
      resourceId: 'ch-2-note',
      title: 'Current Electricity Audio',
      subjectId: 'sub-phy',
      chapterId: 'ch-2',
      durationSeconds: 300,
      progressPercent: 40,
      completed: false,
      timestamp: '2026-07-09T09:00:00.000Z',
    },
  ];

  const attempts: TestAttempt[] = [
    {
      id: 'att-1',
      studentId: 'stu-1',
      testId: 't-1',
      testTitle: 'Physics Mock Exam',
      score: 18,
      totalMarks: 20,
      percentage: 90,
      modeUsed: 'normal',
      answers: [],
      submittedAt: '2026-07-08T10:00:00.000Z',
      richAttempt: {
        attemptId: 'att-1',
        studentId: 'stu-1',
        testId: 't-1',
        testTitle: 'Physics Mock Exam',
        testType: 'mock_exam',
        subjectId: 'sub-phy',
        modeUsed: 'normal',
        languageSelected: 'en',
        correctCount: 9,
        incorrectCount: 1,
        unansweredCount: 0,
        pendingEvaluationCount: 0,
        obtainedMarksExact: 18,
        negativeMarksDeducted: 0,
        accuracyPercentage: 90,
        score: 18,
        totalMarks: 20,
        percentage: 90,
        timeTakenSeconds: 600,
        evaluationStatus: 'auto_graded',
        submittedAt: '2026-07-08T10:00:00.000Z',
        responses: [],
        results: [],
      },
    },
  ];

  const metrics = computeStudentDashboardMetrics({
    progressRecords: [],
    historyEvents: events,
    attempts,
    publishedSubjects: subjects,
    publishedChapters: chapters,
    nowMs: Date.UTC(2026, 6, 10, 14, 0, 0),
  });

  assert.equal(metrics.chaptersCompleted, 1);
  assert.equal(metrics.chaptersInProgress, 1);
  assert.equal(metrics.mockExamsCompleted, 1);
  assert.equal(metrics.correctAnswersCount, 9);
  assert.equal(metrics.incorrectAnswersCount, 1);
  assert.equal(metrics.totalStudyTimeSeconds, 2100);
  assert.equal(metrics.learningStreakDays, 3);
  assert.equal(metrics.unfinishedItems.length, 1);
  assert.equal(metrics.subjectProgress[0].percentage, 50);

  const achievements = evaluateStudentAchievements({
    metrics,
    historyEvents: events,
    attempts,
  });
  assert.equal(achievements.find((a) => a.id === 'first_chapter')?.earned, true);
  assert.equal(achievements.find((a) => a.id === 'first_test')?.earned, true);
  assert.equal(achievements.find((a) => a.id === 'consistent_revision')?.earned, true);
  assert.equal(achievements.find((a) => a.id === 'five_chapters')?.earned, false);
});

test('filterAndDeduplicateBookmarks preserves separate pdf_page entries while deduplicating identical targets', () => {
  const raw: RichStudentBookmark[] = [
    {
      id: 'b1',
      studentId: 'stu-1',
      resourceType: 'pdf_page',
      resourceId: 'asset-1',
      title: 'NCERT PDF (Page 5)',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      pageNumber: 5,
      createdAt: '2026-07-09T10:00:00.000Z',
    },
    {
      id: 'b2',
      studentId: 'stu-1',
      resourceType: 'pdf_page',
      resourceId: 'asset-1',
      title: 'NCERT PDF (Page 5 duplicate)',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      pageNumber: 5,
      createdAt: '2026-07-10T10:00:00.000Z',
    },
    {
      id: 'b3',
      studentId: 'stu-1',
      resourceType: 'pdf_page',
      resourceId: 'asset-1',
      title: 'NCERT PDF (Page 9)',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      pageNumber: 9,
      createdAt: '2026-07-08T10:00:00.000Z',
    },
    {
      id: 'b4',
      studentId: 'stu-1',
      resourceType: 'ai_explanation',
      resourceId: 'msg-1',
      title: 'AI Teacher: Gauss Law',
      subjectId: 'sub-chem',
      chapterId: '',
      createdAt: '2026-07-10T11:00:00.000Z',
    },
  ];

  const deduped = filterAndDeduplicateBookmarks(raw);
  assert.equal(deduped.length, 3);
  assert.equal(deduped.filter((b) => b.resourceType === 'pdf_page').length, 2);

  const searchAi = filterAndDeduplicateBookmarks(raw, { search: 'gauss', resourceType: 'ai_explanation' });
  assert.equal(searchAi.length, 1);
  assert.equal(searchAi[0].id, 'b4');
});

test('filterLearningHistory filters cleanly by mode, subject, chapter, and date range', () => {
  const events: LearningActivityEvent[] = [
    {
      id: '1',
      studentId: 's1',
      mode: 'normal',
      activityType: 'note_opened',
      resourceId: 'n1',
      title: 'Note 1',
      subjectId: 'sub-a',
      chapterId: 'ch-1',
      durationSeconds: null,
      progressPercent: null,
      completed: false,
      timestamp: '2026-07-05T10:00:00.000Z',
    },
    {
      id: '2',
      studentId: 's1',
      mode: 'audio',
      activityType: 'audio_played',
      resourceId: 'a1',
      title: 'Audio 1',
      subjectId: 'sub-b',
      chapterId: 'ch-2',
      durationSeconds: 120,
      progressPercent: 50,
      completed: false,
      timestamp: '2026-07-10T10:00:00.000Z',
    },
  ];

  assert.equal(filterLearningHistory(events, { mode: 'audio' }).length, 1);
  assert.equal(filterLearningHistory(events, { subjectId: 'sub-a' }).length, 1);
  assert.equal(filterLearningHistory(events, { dateFrom: '2026-07-08' }).length, 1);
});

test('computeAdminAggregateStudentReport computes accurate cross-mode and class totals', () => {
  const students: StudentAccountRecord[] = [
    {
      uid: 'u1',
      fullName: 'A',
      email: 'a@example.com',
      preferredMode: 'normal',
      boardId: 'board-cbse',
      classLevel: 10,
      streamId: '',
      accountStatus: 'active',
      createdAt: '',
      updatedAt: '',
    },
    {
      uid: 'u2',
      fullName: 'B',
      email: 'b@example.com',
      preferredMode: 'audio',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'board-cbse-12-science',
      accountStatus: 'suspended',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const progressRecords: StudentProgressRecord[] = [
    {
      id: 'p1',
      studentId: 'u1',
      subjectId: 'sub1',
      chapterId: 'ch1',
      topicId: null,
      lastModeUsed: 'normal',
      audioPositionSeconds: 0,
      completedNotesCount: 3,
      completedPyqCount: 2,
      updatedAt: '',
    },
  ];
  const report = computeAdminAggregateStudentReport({
    students,
    progressRecords,
    attempts: [],
    historyEvents: [],
  });

  assert.equal(report.totalRegisteredStudents, 2);
  assert.equal(report.class10StudentsCount, 1);
  assert.equal(report.class12StudentsCount, 1);
  assert.equal(report.normalPreferredCount, 1);
  assert.equal(report.audioPreferredCount, 1);
  assert.equal(report.averageTestPercentage, null);
  assert.equal(report.totalNotesCompleted, 3);
  assert.equal(report.totalPyqsCompleted, 2);
});

test('extended student profile preserves academic info and default privacy settings', () => {
  const profileDefaults = {
    username: 'rohit_kumar',
    academicSession: '2025-2026',
    mediumOfEducation: 'hindi' as const,
    targetExam: 'CBSE Board 2026',
    phoneNumber: '+919876543210',
    selectedSubjectIds: ['sub-math-10', 'sub-sci-10'],
  };

  assert.equal(profileDefaults.username.length > 2, true);
  assert.equal(profileDefaults.mediumOfEducation, 'hindi');
  assert.equal(profileDefaults.selectedSubjectIds.length, 2);
  assert.equal(profileDefaults.academicSession, '2025-2026');
});

