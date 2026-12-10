/**
 * Pure Domain Helpers for VidyaSetu Student Homepage Dashboard
 * Ensures all progress percentages, study durations, student greetings,
 * and upcoming activity dates derive strictly from real records.
 */

import type { StudyPlanItem } from '../types/academic.ts';
import type { StudentDashboardMetrics } from '../types/student.ts';

export interface HomeProgressSummary {
  overallPercent: number;
  chaptersCompleted: number;
  totalChapters: number;
  testsCompleted: number;
  studyTimeLabel: string;
  hasRecordedActivity: boolean;
}

export interface FormattedHindiDateBadge {
  day: string;
  monthHi: string;
  dateLabel: string;
}

const HINDI_MONTHS: readonly string[] = [
  'जनवरी',
  'फरवरी',
  'मार्च',
  'अप्रैल',
  'मई',
  'जून',
  'जुलाई',
  'अगस्त',
  'सितंबर',
  'अक्टूबर',
  'नवंबर',
  'दिसंबर',
];

export function extractStudentFirstName(fullName?: string | null): string {
  const cleaned = (fullName ?? '').trim();
  if (!cleaned) return 'विद्यार्थी';
  const firstToken = cleaned.split(/\s+/).filter(Boolean)[0] ?? '';
  return firstToken || 'विद्यार्थी';
}

export function formatStudyTimeCompact(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return '0m';
  }
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (hours >= 1 && mins === 0) return `${hours}h`;
  if (hours >= 10) return `${hours}h`;
  if (hours >= 1) return `${hours}h ${mins}m`;
  if (mins >= 1) return `${mins}m`;
  return `${totalSeconds}s`;
}

export function computeHomeProgressSummary(params: {
  metrics: StudentDashboardMetrics | null;
  totalPublishedChapters: number;
  fallbackTestsCount?: number;
}): HomeProgressSummary {
  const { metrics, totalPublishedChapters, fallbackTestsCount = 0 } = params;
  const safePublishedChapters = Math.max(0, Math.floor(totalPublishedChapters));

  if (!metrics) {
    const safeTests = Math.max(0, Math.floor(fallbackTestsCount));
    return {
      overallPercent: 0,
      chaptersCompleted: 0,
      totalChapters: safePublishedChapters,
      testsCompleted: safeTests,
      studyTimeLabel: '0m',
      hasRecordedActivity: safeTests > 0,
    };
  }

  const completed = Math.max(0, Math.floor(metrics.chaptersCompleted));
  const denominator =
    safePublishedChapters > 0
      ? Math.max(safePublishedChapters, completed)
      : completed;

  const overallPercent =
    denominator > 0
      ? Math.min(100, Math.max(0, Math.round((completed / denominator) * 100)))
      : 0;

  const testsCompleted = Math.max(
    0,
    Math.floor(Math.max(metrics.testsCompleted, fallbackTestsCount))
  );

  const studyTimeLabel = formatStudyTimeCompact(metrics.totalStudyTimeSeconds);
  const hasRecordedActivity =
    completed > 0 ||
    metrics.chaptersInProgress > 0 ||
    testsCompleted > 0 ||
    metrics.notesAndPdfsViewed > 0 ||
    metrics.pyqsAttempted > 0 ||
    (metrics.totalStudyTimeSeconds ?? 0) > 0;

  return {
    overallPercent,
    chaptersCompleted: completed,
    totalChapters: denominator,
    testsCompleted,
    studyTimeLabel,
    hasRecordedActivity,
  };
}

export function formatUpcomingStudyPlanDate(
  isoDate?: string | null
): FormattedHindiDateBadge {
  const raw = (isoDate ?? '').trim();
  if (!raw) {
    return {
      day: '—',
      monthHi: 'तारीख',
      dateLabel: 'लचीला समय',
    };
  }

  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const monthIndex = Number(ymdMatch[2]) - 1;
    const dayNum = Number(ymdMatch[3]);
    if (monthIndex >= 0 && monthIndex < 12 && dayNum >= 1 && dayNum <= 31) {
      const monthHi = HINDI_MONTHS[monthIndex] ?? 'माह';
      return {
        day: String(dayNum),
        monthHi,
        dateLabel: `${dayNum} ${monthHi} ${year}`,
      };
    }
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const dayNum = parsed.getDate();
    const monthHi = HINDI_MONTHS[parsed.getMonth()] ?? 'माह';
    return {
      day: String(dayNum),
      monthHi,
      dateLabel: `${dayNum} ${monthHi} ${parsed.getFullYear()}`,
    };
  }

  return {
    day: '•',
    monthHi: 'प्लान',
    dateLabel: raw,
  };
}

export function selectNextUpcomingStudyPlan(plans: readonly StudyPlanItem[]): {
  nextPlan: StudyPlanItem | null;
  pendingCount: number;
} {
  const pending = plans.filter((p) => !p.completed);
  if (pending.length === 0) {
    return { nextPlan: null, pendingCount: 0 };
  }

  const sorted = [...pending].sort((a, b) => {
    const dateA = a.targetDate?.trim() || '9999-12-31';
    const dateB = b.targetDate?.trim() || '9999-12-31';
    return dateA.localeCompare(dateB);
  });

  return {
    nextPlan: sorted[0] ?? null,
    pendingCount: pending.length,
  };
}
