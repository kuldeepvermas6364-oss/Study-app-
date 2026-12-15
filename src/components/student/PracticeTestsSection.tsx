import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Filter,
  History,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  fetchPublishedTests,
  fetchStudentTestAttempts,
  fetchStudentTestSessions,
} from '../../services/apiClient.ts';
import { parseTestDescriptionAndMeta } from '../../shared/domain/testSystem.ts';
import type {
  AcademicStream,
  ActiveTestSession,
  Chapter,
  ClassLevel,
  DifficultyLevel,
  EducationBoard,
  LearningMode,
  PracticeTest,
  Subject,
  TestAttempt,
  TestType,
  Topic,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import { TestIntroAdSlot } from '../ads/AdManager.tsx';
import { OnlineTestRunner } from './OnlineTestRunner.tsx';
import { StudentPerformanceAnalytics } from './StudentPerformanceAnalytics.tsx';

export type TestsDashboardTab = 'available' | 'saved' | 'history' | 'analytics';

const TEST_TYPE_LABELS: Record<'all' | TestType, string> = {
  all: 'All Test Types',
  chapter: 'Chapter-wise Tests',
  subject: 'Subject-wise Tests',
  practice: 'Practice Tests',
  pyq_test: 'Previous Year Question Tests',
  mock_exam: 'Mock Examinations',
};

export function PracticeTestsSection({
  highContrast,
  mode,
  ttsEnabled,
  audioStatus = 'idle',
  tests,
  subjects,
  chapters = [],
  topics = [],
  boards = [],
  streams = [],
  selectedBoardId = '',
  selectedClass = 12,
  selectedStreamId = '',
  speechRecognitionEnabled = true,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onOpenProfile,
  initialTab,
  onExamRunningChange,
  onAnnounce,
}: {
  highContrast: boolean;
  mode: LearningMode;
  ttsEnabled: boolean;
  audioStatus?: 'idle' | 'playing' | 'paused' | 'stopped';
  tests: PracticeTest[];
  subjects: Subject[];
  chapters?: Chapter[];
  topics?: Topic[];
  boards?: EducationBoard[];
  streams?: AcademicStream[];
  selectedBoardId?: string;
  selectedClass?: ClassLevel;
  selectedStreamId?: string;
  speechRecognitionEnabled?: boolean;
  onStartAudio: (id: string, title: string, text: string) => void;
  onPauseAudio?: () => void;
  onResumeAudio?: () => void;
  onStopAudio?: () => void;
  onOpenProfile: () => void;
  initialTab?: TestsDashboardTab;
  onExamRunningChange?: (running: boolean) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}) {
  const { user, getFreshToken } = useAuth();
  const [activeTab, setActiveTab] = useState<TestsDashboardTab>(initialTab ?? 'available');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Filters
  const [filterBoardId, setFilterBoardId] = useState<string>(selectedBoardId || 'all');
  const [filterClass, setFilterClass] = useState<'all' | '10' | '12'>(
    selectedClass ? String(selectedClass) as '10' | '12' : 'all'
  );
  const [filterStreamId, setFilterStreamId] = useState<string>(selectedStreamId || 'all');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('all');
  const [filterChapterId, setFilterChapterId] = useState<string>('all');
  const [filterTopicId, setFilterTopicId] = useState<string>('all');
  const [filterTestType, setFilterTestType] = useState<'all' | TestType>('all');
  const [filterDifficulty, setFilterDifficulty] = useState<'all' | DifficultyLevel>('all');

  const [catalogTests, setCatalogTests] = useState<PracticeTest[]>(tests);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [savedSessions, setSavedSessions] = useState<
    Array<ActiveTestSession & { remainingSeconds: number; isExpired: boolean }>
  >([]);

  const [runnerTest, setRunnerTest] = useState<PracticeTest | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState<TestAttempt | null>(null);

  useEffect(() => {
    setCatalogTests(tests);
  }, [tests]);

  // Also fetch broader published tests catalog so switching filters works seamlessly
  useEffect(() => {
    let active = true;
    fetchPublishedTests()
      .then((res) => {
        if (active && res.tests.length > 0) {
          setCatalogTests(res.tests);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadStudentExamData = async () => {
    const tok = await getFreshToken().catch(() => null);
    if (!tok) {
      setAttempts([]);
      setSavedSessions([]);
      return;
    }
    const [attRes, sesRes] = await Promise.all([
      fetchStudentTestAttempts(tok).catch(() => ({ attempts: [] as TestAttempt[] })),
      fetchStudentTestSessions(tok).catch(() => ({
        sessions: [] as Array<ActiveTestSession & { remainingSeconds: number; isExpired: boolean }>,
      })),
    ]);
    setAttempts(attRes.attempts);
    setSavedSessions(sesRes.sessions);
  };

  useEffect(() => {
    if (!user) {
      setAttempts([]);
      setSavedSessions([]);
      return;
    }
    void loadStudentExamData();
  }, [user]);

  const enrichedTests = useMemo(
    () =>
      catalogTests.map((t) => {
        if (t.testMeta) return t;
        const parsed = parseTestDescriptionAndMeta(t.description, t.chapterId);
        return {
          ...t,
          instructionsText: parsed.instructionsText,
          testMeta: parsed.testMeta,
        };
      }),
    [catalogTests]
  );

  const filteredTests = useMemo(() => {
    return enrichedTests.filter((t) => {
      if (t.status !== 'published') return false;
      if (filterBoardId !== 'all' && t.boardId !== filterBoardId) return false;
      if (filterClass !== 'all' && Number(t.classLevel) !== Number(filterClass)) return false;
      if (filterStreamId !== 'all' && t.streamId !== filterStreamId) return false;
      if (filterSubjectId !== 'all' && t.subjectId !== filterSubjectId) return false;
      if (filterChapterId !== 'all' && t.chapterId !== filterChapterId) return false;
      if (filterTopicId !== 'all' && t.testMeta?.topicId !== filterTopicId) return false;
      if (filterTestType !== 'all' && t.testMeta?.testType !== filterTestType) return false;
      if (filterDifficulty !== 'all' && t.testMeta?.difficulty !== filterDifficulty) return false;
      return true;
    });
  }, [
    enrichedTests,
    filterBoardId,
    filterClass,
    filterStreamId,
    filterSubjectId,
    filterChapterId,
    filterTopicId,
    filterTestType,
    filterDifficulty,
  ]);

  const completedTestIds = useMemo(() => new Set(attempts.map((a) => a.testId)), [attempts]);

  const filteredChapters = useMemo(
    () =>
      filterSubjectId === 'all'
        ? chapters
        : chapters.filter((c) => c.subjectId === filterSubjectId),
    [chapters, filterSubjectId]
  );

  const filteredTopics = useMemo(
    () =>
      filterChapterId === 'all'
        ? topics
        : topics.filter((t) => t.chapterId === filterChapterId),
    [topics, filterChapterId]
  );

  // Active Runner View (Instructions -> Exam -> Result/Review)
  if (runnerTest) {
    const sub = subjects.find((s) => s.id === runnerTest.subjectId);
    return (
      <OnlineTestRunner
        highContrast={highContrast}
        mode={mode}
        ttsEnabled={ttsEnabled}
        speechRecognitionEnabled={speechRecognitionEnabled}
        audioStatus={audioStatus}
        test={runnerTest}
        subject={sub}
        initialReviewAttempt={reviewAttempt}
        onStartAudio={onStartAudio}
        onPauseAudio={onPauseAudio ?? (() => {})}
        onResumeAudio={onResumeAudio}
        onStopAudio={onStopAudio ?? (() => {})}
        onOpenProfile={onOpenProfile}
        onAnnounce={onAnnounce}
        onAttemptCompleted={(newAttempt) => {
          setAttempts((prev) => [newAttempt, ...prev.filter((a) => a.id !== newAttempt.id)]);
          setSavedSessions((prev) => prev.filter((s) => s.testId !== newAttempt.testId));
        }}
        onExamRunningChange={onExamRunningChange}
        onClose={() => {
          onExamRunningChange?.(false);
          setRunnerTest(null);
          setReviewAttempt(null);
          void loadStudentExamData();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-Navigation Tabs */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Online Tests, Mock Examinations &amp; Performance Analytics
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Chapter-wise, subject-wise, PYQ-based, and full-length mock examinations synced across Normal and Audio modes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tests workspace views">
            {(
              [
                { id: 'available', label: `Available Tests (${filteredTests.length})`, icon: ClipboardList },
                { id: 'saved', label: `Saved / Incomplete (${savedSessions.length})`, icon: Clock },
                { id: 'history', label: `Exam History (${attempts.length})`, icon: History },
                { id: 'analytics', label: 'Performance Analytics', icon: BarChart3 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    onAnnounce(`Opened ${tab.label}.`, 'navigation');
                  }}
                  className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? mode === 'audio'
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                        : 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </SurfacePanel>

      {/* TAB 1: AVAILABLE TESTS + MULTI-FILTER BAR */}
      {activeTab === 'available' && (
        <div className="space-y-6">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Filter className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>Filter Published Tests</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setFilterBoardId('all');
                  setFilterClass('all');
                  setFilterStreamId('all');
                  setFilterSubjectId('all');
                  setFilterChapterId('all');
                  setFilterTopicId('all');
                  setFilterTestType('all');
                  setFilterDifficulty('all');
                }}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {boards.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="flt-board" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Education Board
                  </label>
                  <select
                    id="flt-board"
                    value={filterBoardId}
                    onChange={(e) => setFilterBoardId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="all">All Boards</option>
                    {boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="flt-class" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Class
                </label>
                <select
                  id="flt-class"
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value as 'all' | '10' | '12')}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">All Classes (10 &amp; 12)</option>
                  <option value="10">Class 10</option>
                  <option value="12">Class 12</option>
                </select>
              </div>

              {streams.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="flt-stream" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Stream
                  </label>
                  <select
                    id="flt-stream"
                    value={filterStreamId}
                    onChange={(e) => setFilterStreamId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="all">All Streams</option>
                    {streams.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="flt-subject" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Subject
                </label>
                <select
                  id="flt-subject"
                  value={filterSubjectId}
                  onChange={(e) => {
                    setFilterSubjectId(e.target.value);
                    setFilterChapterId('all');
                    setFilterTopicId('all');
                  }}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              {filteredChapters.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="flt-chapter" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Chapter
                  </label>
                  <select
                    id="flt-chapter"
                    value={filterChapterId}
                    onChange={(e) => {
                      setFilterChapterId(e.target.value);
                      setFilterTopicId('all');
                    }}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="all">All Chapters</option>
                    {filteredChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        Ch {c.chapterNumber}: {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {filteredTopics.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="flt-topic" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Topic
                  </label>
                  <select
                    id="flt-topic"
                    value={filterTopicId}
                    onChange={(e) => setFilterTopicId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="all">All Topics</option>
                    {filteredTopics.map((tp) => (
                      <option key={tp.id} value={tp.id}>
                        {tp.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="flt-type" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Test Type
                </label>
                <select
                  id="flt-type"
                  value={filterTestType}
                  onChange={(e) => setFilterTestType(e.target.value as 'all' | TestType)}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {(Object.keys(TEST_TYPE_LABELS) as Array<'all' | TestType>).map((k) => (
                    <option key={k} value={k}>
                      {TEST_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="flt-diff" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Difficulty Level
                </label>
                <select
                  id="flt-diff"
                  value={filterDifficulty}
                  onChange={(e) => setFilterDifficulty(e.target.value as 'all' | DifficultyLevel)}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">All Difficulties</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>
          </SurfacePanel>

          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Published Tests &amp; Mock Exams ({filteredTests.length})
            </h3>

            {filteredTests.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="w-5 h-5" />}
                readinessLabel="Online Tests & Mock Exams"
                title="No Published Tests Match Your Filters"
                description="Try resetting filters or check back once administrators publish chapter tests, PYQ tests, or full mock examinations for this stream."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredTests.map((test) => {
                  const sub = subjects.find((s) => s.id === test.subjectId);
                  const isCompleted = completedTestIds.has(test.id);
                  const hasIncomplete = savedSessions.some((s) => s.testId === test.id);
                  const meta = test.testMeta;

                  return (
                    <div
                      key={test.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                            {(meta?.testType ?? 'practice').replace('_', ' ')} · {meta?.difficulty ?? 'medium'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {hasIncomplete && (
                              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                In Progress
                              </span>
                            )}
                            {isCompleted && (
                              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                Completed
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {sub?.name ?? `Class ${test.classLevel}`} ·{' '}
                            {typeof test.questionCount === 'number' ? `${test.questionCount} Qs · ` : ''}
                            {test.durationMinutes} min · {test.totalMarks} marks
                          </p>
                          <h4 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                            {test.title}
                          </h4>
                        </div>

                        {test.instructionsText && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {test.instructionsText}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {meta?.negativeMarkingEnabled
                            ? `-${meta.negativeMarksPerWrong ?? 0.25} neg marking`
                            : 'No negative marking'}
                        </span>
                        <Button
                          variant={mode === 'audio' ? 'audio' : 'primary'}
                          onClick={() => {
                            setReviewAttempt(null);
                            setRunnerTest(test);
                          }}
                        >
                          <Play className="w-4 h-4" aria-hidden="true" />
                          <span>{hasIncomplete ? 'Resume / View Instructions' : 'Open Test'}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfacePanel>
          <TestIntroAdSlot />
        </div>
      )}

      {/* TAB 2: SAVED / INCOMPLETE ATTEMPTS */}
      {activeTab === 'saved' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Incomplete &amp; Saved Test Sessions ({savedSessions.length})
          </h3>
          {!user ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Sign in to view and resume your saved timed test sessions across refreshes.
              </p>
              <Button variant="primary" onClick={onOpenProfile}>
                Sign In via Student Profile
              </Button>
            </div>
          ) : savedSessions.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-5 h-5" />}
              readinessLabel="Saved Test Sessions: 0"
              title="No Incomplete Tests in Progress"
              description="If you pause or refresh during an active test, your saved responses and remaining timer appear here so you can resume cleanly."
            />
          ) : (
            <div className="space-y-3">
              {savedSessions.map((ses) => {
                const matchedTest = enrichedTests.find((t) => t.id === ses.testId);
                const answeredCount = Object.keys(ses.responsesByQuestionId || {}).length;
                return (
                  <div
                    key={ses.sessionId}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <p className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                        {ses.testTitle}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                        {answeredCount} response(s) saved ·{' '}
                        {ses.isExpired
                          ? 'Time expired (ready to submit saved answers)'
                          : `${Math.ceil(ses.remainingSeconds / 60)} min remaining`}
                      </p>
                    </div>
                    {matchedTest && (
                      <Button
                        variant={mode === 'audio' ? 'audio' : 'primary'}
                        onClick={() => {
                          setReviewAttempt(null);
                          setRunnerTest(matchedTest);
                        }}
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        <span>{ses.isExpired ? 'Finalize & Submit' : 'Resume Test'}</span>
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* TAB 3: EXAM HISTORY */}
      {activeTab === 'history' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Completed Tests &amp; Exam History ({attempts.length})
          </h3>
          {!user ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Sign in to view your private exam history and detailed solution reviews.
              </p>
              <Button variant="primary" onClick={onOpenProfile}>
                Sign In via Student Profile
              </Button>
            </div>
          ) : attempts.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              readinessLabel="Exam History: 0 Submissions"
              title="No Completed Test Attempts Yet"
              description="Submit a practice test or mock examination to view scores, accuracy metrics, and detailed explanations here."
            />
          ) : (
            <div className="space-y-3">
              {attempts.map((att) => {
                const matchedTest = enrichedTests.find((t) => t.id === att.testId);
                const rich = att.richAttempt;
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                          {att.testTitle}
                        </p>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                            rich?.evaluationStatus === 'pending_evaluation'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {rich?.evaluationStatus ?? 'auto_graded'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mode: {att.modeUsed} · Submitted:{' '}
                        {att.submittedAt ? new Date(att.submittedAt).toLocaleString() : '—'}
                        {rich ? ` · Accuracy: ${rich.accuracyPercentage}% · Time: ${Math.round(rich.timeTakenSeconds / 60)}m` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {rich?.obtainedMarksExact ?? att.score} / {att.totalMarks} ({att.percentage}%)
                      </span>
                      {matchedTest && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setReviewAttempt(att);
                            setRunnerTest(matchedTest);
                          }}
                        >
                          View Details
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* TAB 4: PERFORMANCE ANALYTICS */}
      {activeTab === 'analytics' && (
        <StudentPerformanceAnalytics
          highContrast={highContrast}
          attempts={attempts}
          tests={enrichedTests}
          subjects={subjects}
          chapters={chapters}
          onSelectAttempt={(att) => {
            const matchedTest = enrichedTests.find((t) => t.id === att.testId);
            if (matchedTest) {
              setReviewAttempt(att);
              setRunnerTest(matchedTest);
            }
          }}
        />
      )}
    </div>
  );
}
