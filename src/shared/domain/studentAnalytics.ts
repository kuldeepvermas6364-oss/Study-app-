/**
 * Pure Student Analytics, Achievements, History Filters & Bookmark Utilities
 * Zero fabricated statistics: distinguishes missing/unavailable data from zero progress.
 */

import type {
  Chapter,
  ClassLevel,
  LearningMode,
  StudentAccountRecord,
  StudentProgressRecord,
  Subject,
  TestAttempt,
} from '../types/academic.ts';
import type {
  AdminAggregateStudentReport,
  BookmarkResourceType,
  LearningActivityEvent,
  RichStudentBookmark,
  StudentAchievement,
  StudentDashboardMetrics,
  SubjectProgressBreakdown,
} from '../types/student.ts';

export const ALLOWED_BOOKMARK_TYPES: readonly BookmarkResourceType[] = [
  'note',
  'pyq',
  'paper',
  'audio',
  'video',
  'pdf',
  'pdf_page',
  'chapter',
  'topic',
  'explanation',
  'ai_explanation',
] as const;

export const FIRESTORE_NATIVE_BOOKMARK_TYPES = new Set<BookmarkResourceType>(
  ALLOWED_BOOKMARK_TYPES
);

/**
 * Class 10 must never carry Class 12 stream identifiers (Science / Arts / Commerce / Music).
 */
export function isClass12SpecificStreamId(streamId: string): boolean {
  const lower = streamId.trim().toLowerCase();
  if (!lower) return false;
  if (lower.includes('-12-')) return true;
  return (
    lower.endsWith('-science') ||
    lower.endsWith('-arts') ||
    lower.endsWith('-commerce') ||
    lower.endsWith('-music') ||
    lower.endsWith('-other')
  );
}

export function sanitizeStreamForClass(classLevel: ClassLevel, streamId: string): string {
  const trimmed = streamId.trim();
  if (classLevel === 10 && isClass12SpecificStreamId(trimmed)) {
    return '';
  }
  return trimmed;
}

export function makeBookmarkDedupeKey(params: {
  resourceType: BookmarkResourceType;
  resourceId: string;
  pageNumber?: number;
}): string {
  const pageSuffix =
    params.resourceType === 'pdf_page' && typeof params.pageNumber === 'number'
      ? `::p${Math.max(1, Math.round(params.pageNumber))}`
      : '';
  return `${params.resourceType}::${params.resourceId.trim()}${pageSuffix}`;
}

export function filterAndDeduplicateBookmarks(
  bookmarks: RichStudentBookmark[],
  filters?: {
    search?: string;
    resourceType?: 'all' | BookmarkResourceType;
    subjectId?: string;
  }
): RichStudentBookmark[] {
  const seen = new Set<string>();
  const deduped: RichStudentBookmark[] = [];

  const sorted = [...bookmarks].sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );

  for (const bm of sorted) {
    const key = makeBookmarkDedupeKey({
      resourceType: bm.resourceType,
      resourceId: bm.resourceId,
      pageNumber: bm.pageNumber,
    });
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(bm);
  }

  const q = (filters?.search ?? '').trim().toLowerCase();
  const typeFilter = filters?.resourceType ?? 'all';
  const subjectFilter = (filters?.subjectId ?? '').trim();

  return deduped.filter((bm) => {
    if (typeFilter !== 'all' && bm.resourceType !== typeFilter) {
      return false;
    }
    if (subjectFilter && subjectFilter !== 'all' && bm.subjectId !== subjectFilter) {
      return false;
    }
    if (q) {
      const haystack = `${bm.title} ${bm.snippet ?? ''} ${bm.subjectName ?? ''} ${
        bm.chapterTitle ?? ''
      } ${bm.resourceType}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function filterLearningHistory(
  events: LearningActivityEvent[],
  filters?: {
    mode?: 'all' | LearningMode;
    subjectId?: string;
    chapterId?: string;
    dateFrom?: string;
    dateTo?: string;
  }
): LearningActivityEvent[] {
  const mode = filters?.mode ?? 'all';
  const subjectId = (filters?.subjectId ?? '').trim();
  const chapterId = (filters?.chapterId ?? '').trim();
  const dateFrom = (filters?.dateFrom ?? '').trim();
  const dateTo = (filters?.dateTo ?? '').trim();

  return [...events]
    .filter((ev) => {
      if (mode !== 'all' && ev.mode !== mode) return false;
      if (subjectId && subjectId !== 'all' && ev.subjectId !== subjectId) return false;
      if (chapterId && chapterId !== 'all' && ev.chapterId !== chapterId) return false;
      const dayKey = ev.timestamp ? ev.timestamp.slice(0, 10) : '';
      if (dateFrom && dayKey && dayKey < dateFrom) return false;
      if (dateTo && dayKey && dayKey > dateTo) return false;
      return true;
    })
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

function toShiftedDayKey(iso: string, utcOffsetMinutes: number = 0): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/**
 * Computes honest consecutive learning days ending today or yesterday in the target timezone (default UTC; pass 330 for IST).
 * Returns null if no reliable activity timestamps exist yet.
 */
export function computeHonestLearningStreak(
  timestamps: string[],
  referenceNowMs: number = Date.now(),
  options?: { utcOffsetMinutes?: number }
): number | null {
  const offsetMin = Number.isFinite(options?.utcOffsetMinutes)
    ? Math.round(Number(options?.utcOffsetMinutes))
    : 0;
  const dayKeys = new Set<string>();
  for (const ts of timestamps) {
    const key = toShiftedDayKey(ts, offsetMin);
    if (key) dayKeys.add(key);
  }
  if (dayKeys.size === 0) return null;

  const shiftedNow = new Date(referenceNowMs + offsetMin * 60_000);
  const todayMs = Date.UTC(
    shiftedNow.getUTCFullYear(),
    shiftedNow.getUTCMonth(),
    shiftedNow.getUTCDate()
  );
  const oneDayMs = 86_400_000;
  const todayKey = new Date(todayMs).toISOString().slice(0, 10);
  const yesterdayKey = new Date(todayMs - oneDayMs).toISOString().slice(0, 10);

  let cursorMs: number;
  if (dayKeys.has(todayKey)) {
    cursorMs = todayMs;
  } else if (dayKeys.has(yesterdayKey)) {
    cursorMs = todayMs - oneDayMs;
  } else {
    return 0;
  }

  let streak = 0;
  while (dayKeys.has(new Date(cursorMs).toISOString().slice(0, 10))) {
    streak += 1;
    cursorMs -= oneDayMs;
  }
  return streak;
}

export function computeStudentDashboardMetrics(params: {
  progressRecords: StudentProgressRecord[];
  historyEvents: LearningActivityEvent[];
  attempts: TestAttempt[];
  publishedSubjects: Subject[];
  publishedChapters: Chapter[];
  nowMs?: number;
  utcOffsetMinutes?: number;
}): StudentDashboardMetrics {
  const {
    progressRecords,
    historyEvents,
    attempts,
    publishedSubjects,
    publishedChapters,
    nowMs = Date.now(),
    utcOffsetMinutes = 0,
  } = params;

  const completedChapterIds = new Set<string>();
  const inProgressChapterIds = new Set<string>();

  for (const ev of historyEvents) {
    if (!ev.chapterId) continue;
    if (ev.activityType === 'chapter_completed' || (ev.completed && ev.progressPercent === 100)) {
      completedChapterIds.add(ev.chapterId);
    } else {
      inProgressChapterIds.add(ev.chapterId);
    }
  }

  for (const pr of progressRecords) {
    if (!pr.chapterId) continue;
    if (!completedChapterIds.has(pr.chapterId)) {
      inProgressChapterIds.add(pr.chapterId);
    }
  }

  for (const cid of completedChapterIds) {
    inProgressChapterIds.delete(cid);
  }

  const viewedResourceIds = new Set<string>();
  for (const ev of historyEvents) {
    if (ev.activityType === 'note_opened' || ev.activityType === 'pdf_viewed') {
      viewedResourceIds.add(`${ev.activityType}:${ev.resourceId}`);
    }
  }
  const historyViewedCount = viewedResourceIds.size;
  const progressNotesFallback = progressRecords.reduce(
    (sum, r) => sum + Math.max(0, Number(r.completedNotesCount) || 0),
    0
  );
  const notesAndPdfsViewed = Math.max(historyViewedCount, progressNotesFallback);

  const pyqEventIds = new Set(
    historyEvents
      .filter((e) => e.activityType === 'pyq_attempted')
      .map((e) => e.resourceId)
  );
  const progressPyqCount = progressRecords.reduce(
    (sum, r) => sum + Math.max(0, Number(r.completedPyqCount) || 0),
    0
  );
  const pyqsAttempted = Math.max(pyqEventIds.size, progressPyqCount);

  const testsCompleted = attempts.length;
  const mockExamsCompleted = attempts.filter(
    (a) => a.richAttempt?.testType === 'mock_exam'
  ).length;

  let correctSum = 0;
  let incorrectSum = 0;
  let hasGradedCounts = false;
  let answersUnavailableCount = 0;
  for (const att of attempts) {
    if (att.richAttempt) {
      hasGradedCounts = true;
      correctSum += Math.max(0, att.richAttempt.correctCount || 0);
      incorrectSum += Math.max(0, att.richAttempt.incorrectCount || 0);
    } else {
      answersUnavailableCount += 1;
    }
  }

  // Honest study time calculation from tracked durations & timed test attempts
  let timedSeconds = 0;
  let hasTimedMeasurement = false;
  for (const ev of historyEvents) {
    if (typeof ev.durationSeconds === 'number' && ev.durationSeconds > 0) {
      timedSeconds += ev.durationSeconds;
      hasTimedMeasurement = true;
    }
  }
  for (const att of attempts) {
    if (att.richAttempt && att.richAttempt.timeTakenSeconds > 0) {
      timedSeconds += att.richAttempt.timeTakenSeconds;
      hasTimedMeasurement = true;
    }
  }

  const allTimestamps = [
    ...historyEvents.map((e) => e.timestamp),
    ...attempts.map((a) => a.submittedAt),
  ].filter(Boolean);
  const learningStreakDays = computeHonestLearningStreak(allTimestamps, nowMs, {
    utcOffsetMinutes,
  });

  const sortedHistory = [...historyEvents].sort((a, b) =>
    (b.timestamp || '').localeCompare(a.timestamp || '')
  );

  // Latest unfinished items per resourceId for "Continue Learning" (never autoplays)
  const latestByResource = new Map<string, LearningActivityEvent>();
  for (const ev of sortedHistory) {
    if (!latestByResource.has(ev.resourceId)) {
      latestByResource.set(ev.resourceId, ev);
    }
  }
  const unfinishedItems = Array.from(latestByResource.values())
    .filter((ev) => !ev.completed)
    .slice(0, 6);

  // Subject-wise breakdown across published subjects + any tracked subject IDs
  const subjectMap = new Map<string, Subject>();
  for (const sub of publishedSubjects) {
    subjectMap.set(sub.id, sub);
  }
  const trackedSubjectIds = new Set<string>([
    ...publishedSubjects.map((s) => s.id),
    ...progressRecords.map((p) => p.subjectId).filter(Boolean),
    ...historyEvents.map((e) => e.subjectId).filter(Boolean),
  ]);

  const subjectProgress: SubjectProgressBreakdown[] = Array.from(trackedSubjectIds).map(
    (subId) => {
      const sub = subjectMap.get(subId);
      const subEvents = historyEvents.filter((e) => e.subjectId === subId);
      const subChapters = publishedChapters.filter((c) => c.subjectId === subId);

      const subCompletedChapters = new Set(
        subEvents
          .filter(
            (e) =>
              e.chapterId &&
              (e.activityType === 'chapter_completed' || (e.completed && e.progressPercent === 100))
          )
          .map((e) => e.chapterId)
      );

      const subInProgressChapters = new Set<string>();
      for (const pr of progressRecords.filter((p) => p.subjectId === subId)) {
        if (pr.chapterId && !subCompletedChapters.has(pr.chapterId)) {
          subInProgressChapters.add(pr.chapterId);
        }
      }
      for (const ev of subEvents) {
        if (ev.chapterId && !subCompletedChapters.has(ev.chapterId)) {
          subInProgressChapters.add(ev.chapterId);
        }
      }

      const subNotesViewed = new Set(
        subEvents
          .filter((e) => e.activityType === 'note_opened' || e.activityType === 'pdf_viewed')
          .map((e) => e.resourceId)
      ).size;

      const subPyqsAttempted = Math.max(
        new Set(
          subEvents.filter((e) => e.activityType === 'pyq_attempted').map((e) => e.resourceId)
        ).size,
        progressRecords
          .filter((p) => p.subjectId === subId)
          .reduce((s, r) => s + (r.completedPyqCount || 0), 0)
      );

      const audioLessonsCompleted = subEvents.filter(
        (e) => e.activityType === 'audio_completed'
      ).length;

      const totalPublishedChapters = subChapters.length;
      const percentage =
        totalPublishedChapters > 0
          ? Math.min(100, Math.round((subCompletedChapters.size / totalPublishedChapters) * 100))
          : null;

      return {
        subjectId: subId,
        subjectName:
          sub?.name ||
          subEvents.find((e) => e.subjectName)?.subjectName ||
          subId,
        chaptersCompleted: subCompletedChapters.size,
        chaptersInProgress: subInProgressChapters.size,
        totalPublishedChapters,
        notesViewed: subNotesViewed,
        pyqsAttempted: subPyqsAttempted,
        audioLessonsCompleted,
        percentage,
        hasCurriculumData: totalPublishedChapters > 0,
      };
    }
  );

  return {
    chaptersCompleted: completedChapterIds.size,
    chaptersInProgress: inProgressChapterIds.size,
    notesAndPdfsViewed,
    pyqsAttempted,
    testsCompleted,
    mockExamsCompleted,
    correctAnswersCount: hasGradedCounts ? correctSum : null,
    incorrectAnswersCount: hasGradedCounts ? incorrectSum : null,
    answersUnavailableCount,
    totalStudyTimeSeconds: hasTimedMeasurement ? timedSeconds : null,
    learningStreakDays,
    recentActivity: sortedHistory.slice(0, 15),
    unfinishedItems,
    subjectProgress,
  };
}

export function evaluateStudentAchievements(params: {
  metrics: StudentDashboardMetrics;
  historyEvents: LearningActivityEvent[];
  attempts: TestAttempt[];
  utcOffsetMinutes?: number;
}): StudentAchievement[] {
  const { metrics, historyEvents, attempts, utcOffsetMinutes = 0 } = params;

  const chapterCompletedEvents = [...historyEvents]
    .filter(
      (e) =>
        e.chapterId &&
        (e.activityType === 'chapter_completed' || (e.completed && e.progressPercent === 100))
    )
    .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  const uniqueCompletedChapters: string[] = [];
  const chapterDates: Record<string, string> = {};
  for (const ev of chapterCompletedEvents) {
    if (!uniqueCompletedChapters.includes(ev.chapterId)) {
      uniqueCompletedChapters.push(ev.chapterId);
      chapterDates[ev.chapterId] = ev.timestamp;
    }
  }

  const pyqEvents = [...historyEvents]
    .filter((e) => e.activityType === 'pyq_attempted')
    .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  const audioCompletedEvents = [...historyEvents]
    .filter((e) => e.activityType === 'audio_completed')
    .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  const sortedAttempts = [...attempts].sort((a, b) =>
    (a.submittedAt || '').localeCompare(b.submittedAt || '')
  );

  const distinctStudyDays = new Set<string>();
  for (const ev of historyEvents) {
    const dk = toShiftedDayKey(ev.timestamp, utcOffsetMinutes);
    if (dk) distinctStudyDays.add(dk);
  }
  for (const att of attempts) {
    const dk = toShiftedDayKey(att.submittedAt, utcOffsetMinutes);
    if (dk) distinctStudyDays.add(dk);
  }

  const chCount = metrics.chaptersCompleted;
  const pyqCount = metrics.pyqsAttempted;
  const testCount = metrics.testsCompleted;
  const audioCompletedCount = audioCompletedEvents.length;
  const studyDaysCount = distinctStudyDays.size;

  return [
    {
      id: 'first_chapter',
      title: 'First Chapter Completed',
      description: 'Completed your very first curriculum chapter with steady focus.',
      criteriaLabel: 'Complete 1 chapter',
      earned: chCount >= 1,
      earnedAt: chCount >= 1 ? chapterCompletedEvents[0]?.timestamp : undefined,
      currentValue: Math.min(1, chCount),
      targetValue: 1,
    },
    {
      id: 'first_pyq',
      title: 'First PYQ Attempted',
      description: 'Practiced an official Previous Year Question to understand exam patterns.',
      criteriaLabel: 'Attempt 1 PYQ',
      earned: pyqCount >= 1,
      earnedAt: pyqCount >= 1 ? pyqEvents[0]?.timestamp : undefined,
      currentValue: Math.min(1, pyqCount),
      targetValue: 1,
    },
    {
      id: 'first_test',
      title: 'First Test Completed',
      description: 'Submitted your first online practice test or mock examination.',
      criteriaLabel: 'Complete 1 test',
      earned: testCount >= 1,
      earnedAt: testCount >= 1 ? sortedAttempts[0]?.submittedAt : undefined,
      currentValue: Math.min(1, testCount),
      targetValue: 1,
    },
    {
      id: 'five_chapters',
      title: 'Five Chapters Completed',
      description: 'Built momentum across five full chapters in your board syllabus.',
      criteriaLabel: 'Complete 5 chapters',
      earned: chCount >= 5,
      earnedAt:
        chCount >= 5 && uniqueCompletedChapters[4]
          ? chapterDates[uniqueCompletedChapters[4]]
          : undefined,
      currentValue: Math.min(5, chCount),
      targetValue: 5,
    },
    {
      id: 'ten_chapters',
      title: 'Ten Chapters Completed',
      description: 'Demonstrated sustained mastery across ten curriculum chapters.',
      criteriaLabel: 'Complete 10 chapters',
      earned: chCount >= 10,
      earnedAt:
        chCount >= 10 && uniqueCompletedChapters[9]
          ? chapterDates[uniqueCompletedChapters[9]]
          : undefined,
      currentValue: Math.min(10, chCount),
      targetValue: 10,
    },
    {
      id: 'first_audio_lesson',
      title: 'First Audio Lesson Completed',
      description: 'Completed a full accessible audio narration or voice-guided lesson.',
      criteriaLabel: 'Complete 1 audio lesson',
      earned: audioCompletedCount >= 1,
      earnedAt: audioCompletedCount >= 1 ? audioCompletedEvents[0]?.timestamp : undefined,
      currentValue: Math.min(1, audioCompletedCount),
      targetValue: 1,
    },
    {
      id: 'consistent_revision',
      title: 'Consistent Revision',
      description: 'Studied or revised on at least 3 distinct days at your own comfortable pace.',
      criteriaLabel: 'Study across 3 separate days',
      earned: studyDaysCount >= 3,
      currentValue: Math.min(3, studyDaysCount),
      targetValue: 3,
    },
  ];
}

export function computeAdminAggregateStudentReport(params: {
  students: StudentAccountRecord[];
  progressRecords: StudentProgressRecord[];
  attempts: TestAttempt[];
  historyEvents: LearningActivityEvent[];
}): AdminAggregateStudentReport {
  const { students, progressRecords, attempts, historyEvents } = params;

  const activeStudentsCount = students.filter((s) => s.accountStatus === 'active').length;
  const suspendedStudentsCount = students.filter((s) => s.accountStatus === 'suspended').length;
  const class10StudentsCount = students.filter((s) => Number(s.classLevel) === 10).length;
  const class12StudentsCount = students.filter((s) => Number(s.classLevel) === 12).length;
  const normalPreferredCount = students.filter((s) => s.preferredMode === 'normal').length;
  const audioPreferredCount = students.filter((s) => s.preferredMode === 'audio').length;

  const totalChaptersTracked = progressRecords.length;
  const totalNotesCompleted = progressRecords.reduce(
    (s, r) => s + Math.max(0, r.completedNotesCount || 0),
    0
  );
  const totalPyqsCompleted = progressRecords.reduce(
    (s, r) => s + Math.max(0, r.completedPyqCount || 0),
    0
  );

  const totalTestAttempts = attempts.length;
  const averageTestPercentage =
    attempts.length > 0
      ? Math.round(
          (attempts.reduce((s, a) => s + (Number(a.percentage) || 0), 0) / attempts.length) * 10
        ) / 10
      : null;

  const normalModeEventsCount = historyEvents.filter((e) => e.mode === 'normal').length;
  const audioModeEventsCount = historyEvents.filter((e) => e.mode === 'audio').length;

  const boardClassCounts = new Map<string, { boardId: string; classLevel: ClassLevel; count: number }>();
  for (const st of students) {
    const lvl: ClassLevel = Number(st.classLevel) === 10 ? 10 : 12;
    const key = `${st.boardId || 'unknown'}::${lvl}`;
    const existing = boardClassCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      boardClassCounts.set(key, { boardId: st.boardId || 'unknown', classLevel: lvl, studentCount: 1 } as never);
    }
  }

  return {
    totalRegisteredStudents: students.length,
    activeStudentsCount,
    suspendedStudentsCount,
    class10StudentsCount,
    class12StudentsCount,
    normalPreferredCount,
    audioPreferredCount,
    totalChaptersTracked,
    totalNotesCompleted,
    totalPyqsCompleted,
    totalTestAttempts,
    averageTestPercentage,
    totalLearningHistoryEvents: historyEvents.length,
    normalModeEventsCount,
    audioModeEventsCount,
    studentsByClassBoard: Array.from(boardClassCounts.values()).map((entry) => ({
      boardId: entry.boardId,
      classLevel: entry.classLevel,
      studentCount: (entry as unknown as { count?: number; studentCount?: number }).count ??
        (entry as unknown as { studentCount?: number }).studentCount ??
        0,
    })),
  };
}
