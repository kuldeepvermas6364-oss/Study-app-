import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeHomeProgressSummary,
  extractStudentFirstName,
  formatStudyTimeCompact,
  formatUpcomingStudyPlanDate,
  selectNextUpcomingStudyPlan,
} from './homeDashboard.ts';
import type { StudyPlanItem } from '../types/academic.ts';
import type { StudentDashboardMetrics } from '../types/student.ts';

test('extractStudentFirstName returns trimmed first name or Hindi fallback', () => {
  assert.equal(extractStudentFirstName('Kuldeep Sharma'), 'Kuldeep');
  assert.equal(extractStudentFirstName('  Aarav  '), 'Aarav');
  assert.equal(extractStudentFirstName(''), 'विद्यार्थी');
  assert.equal(extractStudentFirstName(null), 'विद्यार्थी');
});

test('formatStudyTimeCompact formats null/0, minutes, and hours cleanly', () => {
  assert.equal(formatStudyTimeCompact(null), '0m');
  assert.equal(formatStudyTimeCompact(0), '0m');
  assert.equal(formatStudyTimeCompact(45), '45s');
  assert.equal(formatStudyTimeCompact(720), '12m');
  assert.equal(formatStudyTimeCompact(3600 * 25), '25h');
  assert.equal(formatStudyTimeCompact(3600 * 2 + 15 * 60), '2h 15m');
});

test('computeHomeProgressSummary computes honest zero values for unauthenticated users', () => {
  const summary = computeHomeProgressSummary({
    metrics: null,
    totalPublishedChapters: 16,
  });
  assert.deepEqual(summary, {
    overallPercent: 0,
    chaptersCompleted: 0,
    totalChapters: 16,
    testsCompleted: 0,
    studyTimeLabel: '0m',
    hasRecordedActivity: false,
  });
});

test('computeHomeProgressSummary computes accurate clamped completion percentage from real metrics', () => {
  const metrics: StudentDashboardMetrics = {
    chaptersCompleted: 12,
    chaptersInProgress: 2,
    notesAndPdfsViewed: 6,
    pyqsAttempted: 14,
    testsCompleted: 8,
    mockExamsCompleted: 2,
    correctAnswersCount: 30,
    incorrectAnswersCount: 5,
    answersUnavailableCount: 0,
    totalStudyTimeSeconds: 25 * 3600,
    learningStreakDays: 4,
    recentActivity: [],
    unfinishedItems: [],
    subjectProgress: [],
  };

  const summary = computeHomeProgressSummary({
    metrics,
    totalPublishedChapters: 16,
  });

  assert.equal(summary.overallPercent, 75);
  assert.equal(summary.chaptersCompleted, 12);
  assert.equal(summary.totalChapters, 16);
  assert.equal(summary.testsCompleted, 8);
  assert.equal(summary.studyTimeLabel, '25h');
  assert.equal(summary.hasRecordedActivity, true);
});

test('formatUpcomingStudyPlanDate parses ISO dates into Hindi day and month badge', () => {
  assert.deepEqual(formatUpcomingStudyPlanDate('2026-12-15'), {
    day: '15',
    monthHi: 'दिसंबर',
    dateLabel: '15 दिसंबर 2026',
  });
  assert.deepEqual(formatUpcomingStudyPlanDate(''), {
    day: '—',
    monthHi: 'तारीख',
    dateLabel: 'लचीला समय',
  });
});

test('selectNextUpcomingStudyPlan picks earliest incomplete study plan item', () => {
  const plans: StudyPlanItem[] = [
    {
      id: 'p1',
      studentId: 's1',
      title: 'Already finished revision',
      subjectId: 'sub1',
      targetDate: '2026-12-10',
      completed: true,
      preferredMode: 'normal',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'p2',
      studentId: 's1',
      title: 'भौतिक विज्ञान मॉडल पेपर',
      subjectId: 'sub2',
      targetDate: '2026-12-20',
      completed: false,
      preferredMode: 'normal',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'p3',
      studentId: 's1',
      title: 'गणित - अध्याय 7 की पुनरावृत्ति',
      subjectId: 'sub1',
      targetDate: '2026-12-15',
      completed: false,
      preferredMode: 'normal',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const result = selectNextUpcomingStudyPlan(plans);
  assert.equal(result.pendingCount, 2);
  assert.equal(result.nextPlan?.id, 'p3');
});
