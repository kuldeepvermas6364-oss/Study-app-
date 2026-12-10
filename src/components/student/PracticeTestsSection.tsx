import { CheckCircle2, ClipboardList, Play, Volume2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  fetchPublishedTestQuestions,
  fetchStudentTestAttempts,
  submitStudentTestAttempt,
} from '../../services/apiClient.ts';
import type { GradedTestSummary } from '../../shared/domain/rbac.ts';
import type {
  LearningMode,
  PracticeTest,
  Subject,
  TestAttempt,
  TestQuestion,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

export function PracticeTestsSection({
  highContrast,
  mode,
  ttsEnabled,
  tests,
  subjects,
  onStartAudio,
  onOpenProfile,
  onAnnounce,
}: {
  highContrast: boolean;
  mode: LearningMode;
  ttsEnabled: boolean;
  tests: PracticeTest[];
  subjects: Subject[];
  onStartAudio: (id: string, title: string, text: string) => void;
  onOpenProfile: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}) {
  const { user, getFreshToken } = useAuth();
  const [activeTest, setActiveTest] = useState<PracticeTest | null>(null);
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [loadingTest, setLoadingTest] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [gradingResult, setGradingResult] = useState<GradedTestSummary | null>(null);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!user) {
      setAttempts([]);
      return;
    }
    getFreshToken()
      .then((tok) => (tok ? fetchStudentTestAttempts(tok) : null))
      .then((res) => {
        if (active && res) setAttempts(res.attempts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, getFreshToken]);

  const handleOpenTest = async (test: PracticeTest) => {
    setLoadingTest(true);
    setError(null);
    setGradingResult(null);
    try {
      const res = await fetchPublishedTestQuestions(test.id);
      setActiveTest(res.test);
      setQuestions(res.questions);
      setAnswers(res.questions.map(() => -1));
      onAnnounce(
        `Opened practice test ${res.test.title} with ${res.questions.length} questions.`,
        'navigation'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load practice test.');
    } finally {
      setLoadingTest(false);
    }
  };

  const handleSubmit = async () => {
    if (!activeTest) return;
    const token = await getFreshToken();
    if (!token) {
      setError('Please sign in with your Student Account to submit and grade your test.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitStudentTestAttempt(token, activeTest.id, {
        answers,
        modeUsed: mode,
      });
      setGradingResult(res.grading);
      setAttempts((prev) => [res.attempt, ...prev]);
      onAnnounce(
        `Test submitted. You scored ${res.grading.score} out of ${res.grading.totalMarks}, or ${res.grading.percentage} percent.`,
        'navigation'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to grade test attempt.');
    } finally {
      setSubmitting(false);
    }
  };

  if (activeTest) {
    return (
      <SurfacePanel highContrast={highContrast} className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
              Practice Test · {activeTest.durationMinutes} min · {activeTest.totalMarks} marks
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              {activeTest.title}
            </h2>
            {activeTest.description && (
              <p className="text-sm text-slate-600 dark:text-slate-300">{activeTest.description}</p>
            )}
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              setActiveTest(null);
              setQuestions([]);
              setGradingResult(null);
            }}
          >
            Back to All Tests
          </Button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>{error}</span>
            {!user && (
              <Button variant="primary" onClick={onOpenProfile}>
                Sign In to Submit
              </Button>
            )}
          </div>
        )}

        {gradingResult && (
          <div
            role="status"
            className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-1"
          >
            <p className="font-display text-lg font-bold text-emerald-900 dark:text-emerald-200">
              Score: {gradingResult.score} / {gradingResult.totalMarks} ({gradingResult.percentage}%)
            </p>
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              Graded securely on the server and saved to your student history.
            </p>
          </div>
        )}

        {questions.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="w-5 h-5" />}
            readinessLabel="Test Questions: 0 Published"
            title="No published questions in this test yet"
            description="Administrators can add multiple-choice questions to this practice test from the Admin Panel."
          />
        ) : (
          <div className="space-y-4">
            {questions.map((q, qIdx) => {
              const graded = gradingResult?.results.find((r) => r.questionId === q.id);
              const audioScript = `Question ${qIdx + 1}, ${q.marks} marks: ${q.questionText}. Options: ${q.options
                .map((o, idx) => `Option ${idx + 1}: ${o}`)
                .join('. ')}`;

              return (
                <fieldset
                  key={q.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <legend className="text-sm font-semibold text-slate-900 dark:text-slate-100 px-1">
                    Q{qIdx + 1}. {q.questionText}{' '}
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      ({q.marks} {q.marks === 1 ? 'mark' : 'marks'})
                    </span>
                  </legend>

                  {ttsEnabled && (
                    <div>
                      <Button
                        variant="secondary"
                        onClick={() => onStartAudio(`tq-${q.id}`, `Question ${qIdx + 1}`, audioScript)}
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Read Question Aloud</span>
                      </Button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, oIdx) => {
                      const chosen = answers[qIdx] === oIdx;
                      const isRight = graded && graded.correctOptionIndex === oIdx;
                      const isWrongSelected = graded && chosen && !graded.isCorrect;

                      return (
                        <button
                          key={`${q.id}-${oIdx}`}
                          type="button"
                          disabled={Boolean(gradingResult)}
                          onClick={() =>
                            setAnswers((prev) => {
                              const next = [...prev];
                              next[qIdx] = oIdx;
                              return next;
                            })
                          }
                          aria-pressed={chosen}
                          className={`min-h-11 px-3.5 py-2.5 rounded-lg border text-left text-xs font-medium cursor-pointer flex items-center justify-between gap-2 ${
                            isRight
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 font-semibold'
                              : isWrongSelected
                              ? 'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200'
                              : chosen
                              ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 font-semibold'
                              : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span>
                            {String.fromCharCode(65 + oIdx)}. {opt}
                          </span>
                          {isRight && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
                          {isWrongSelected && <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>

                  {graded?.explanation && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 rounded-lg p-3">
                      <strong>Explanation:</strong> {graded.explanation}
                    </p>
                  )}
                </fieldset>
              );
            })}

            {!gradingResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {!user && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                    <span>Sign in to save your graded test attempt.</span>
                  </p>
                )}
                <Button
                  variant={mode === 'audio' ? 'audio' : 'primary'}
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                >
                  <span>{submitting ? 'Grading...' : 'Submit Practice Test'}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </SurfacePanel>
    );
  }

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Published Practice Tests ({tests.length})
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Timed multiple-choice tests graded authoritatively on the server across Normal and Audio modes.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}

        {tests.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="w-5 h-5" />}
            readinessLabel="Chapter Practice & Mock Tests"
            title="No Practice Sets or Mock Tests Published Yet"
            description="Chapter-wise practice sets, timed mock tests, and answer explanations will appear here once published by administrators."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tests.map((test) => {
              const sub = subjects.find((s) => s.id === test.subjectId);
              return (
                <div
                  key={test.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                      {sub?.name ?? 'Subject'} · {test.durationMinutes} min · {test.totalMarks} marks
                    </p>
                    <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                      {test.title}
                    </h3>
                    {test.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">{test.description}</p>
                    )}
                  </div>
                  <Button
                    variant={mode === 'audio' ? 'audio' : 'primary'}
                    disabled={loadingTest}
                    onClick={() => void handleOpenTest(test)}
                  >
                    <span>{loadingTest ? 'Loading...' : 'Start Practice Test'}</span>
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </SurfacePanel>

      {user && attempts.length > 0 && (
        <SurfacePanel highContrast={highContrast} className="space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Your Recent Practice Attempts ({attempts.length})
          </h2>
          <div className="space-y-2">
            {attempts.slice(0, 8).map((att) => (
              <div
                key={att.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{att.testTitle}</p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Mode: {att.modeUsed} · {att.submittedAt ? new Date(att.submittedAt).toLocaleString() : ''}
                  </p>
                </div>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {att.score} / {att.totalMarks} ({att.percentage}%)
                </span>
              </div>
            ))}
          </div>
        </SurfacePanel>
      )}
    </div>
  );
}
