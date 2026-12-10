import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeStudentPerformanceAnalytics } from '../../shared/domain/testSystem.ts';
import type {
  Chapter,
  PracticeTest,
  Subject,
  TestAttempt,
} from '../../shared/types/academic.ts';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

export function StudentPerformanceAnalytics({
  highContrast,
  attempts,
  tests,
  subjects,
  chapters,
  onSelectAttempt,
}: {
  highContrast: boolean;
  attempts: TestAttempt[];
  tests: PracticeTest[];
  subjects: Subject[];
  chapters: Chapter[];
  onSelectAttempt?: (attempt: TestAttempt) => void;
}) {
  const [showDataTables, setShowDataTables] = useState(false);

  const analytics = useMemo(
    () =>
      computeStudentPerformanceAnalytics({
        attempts,
        tests,
        subjects,
        chapters,
      }),
    [attempts, tests, subjects, chapters]
  );

  if (analytics.totalAttempts === 0) {
    return (
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          readinessLabel="Performance Analytics: 0 Attempts Recorded"
          title="No test performance data available yet"
          description="Complete at least one practice test or mock examination while signed in to view your real scores, accuracy, subject trends, and revision suggestions."
        />
      </SurfacePanel>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SurfacePanel highContrast={highContrast} className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Tests Attempted</span>
            <ClipboardList className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {analytics.totalAttempts}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Across {analytics.completedTestsCount} unique test(s)
          </p>
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Average Percentage</span>
            <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {analytics.averagePercentage}%
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            Avg marks: {analytics.averageMarksObtained} / {analytics.averageTotalMarks}
          </p>
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Objective Accuracy</span>
            <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {analytics.overallAccuracyPercentage}%
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Correct out of attempted objective items
          </p>
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Evaluation Status</span>
            <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
            {analytics.pendingEvaluationCount === 0 ? 'All Graded' : `${analytics.pendingEvaluationCount} Pending`}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {analytics.pendingEvaluationCount === 0
              ? 'No descriptive answers awaiting review'
              : 'Written responses awaiting reviewer marks'}
          </p>
        </SurfacePanel>
      </div>

      {/* Subject-wise & Chapter-wise Performance + Accessible Tables */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              Subject &amp; Chapter Performance Breakdown
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Computed strictly from your recorded submissions. Visual bars always include text tables for screen readers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDataTables((v) => !v)}
            className="min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {showDataTables ? 'Hide Accessible Data Table' : 'Show Accessible Data Table'}
          </button>
        </div>

        {analytics.subjectPerformance.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Subject linkage metadata is unavailable for older attempts. New attempts will populate subject breakdowns automatically.
          </p>
        ) : (
          <div className="space-y-3" aria-label="Subject performance bar chart">
            {analytics.subjectPerformance.map((sp) => (
              <div key={sp.subjectId} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {sp.subjectName}{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      ({sp.attemptsCount} attempt{sp.attemptsCount === 1 ? '' : 's'})
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    Avg {sp.averagePercentage}% · Best {sp.bestPercentage}% · Accuracy {sp.averageAccuracy}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${sp.subjectName} average percentage`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={sp.averagePercentage}
                  className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className={`h-full transition-all duration-200 ${
                      sp.averagePercentage >= 75
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : sp.averagePercentage >= 50
                        ? 'bg-blue-700 dark:bg-blue-400'
                        : 'bg-amber-600 dark:bg-amber-400'
                    }`}
                    style={{ width: `${sp.averagePercentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Screen-reader always-present or user-expanded accessible table */}
        <div className={showDataTables ? 'overflow-x-auto pt-2' : 'sr-only'}>
          <table className="w-full text-left text-xs border-collapse">
            <caption className="font-semibold text-slate-900 dark:text-slate-100 mb-2 text-left">
              Subject Performance Summary Table
            </caption>
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700">
                <th scope="col" className="py-2 pr-3">Subject</th>
                <th scope="col" className="py-2 pr-3">Attempts</th>
                <th scope="col" className="py-2 pr-3">Avg Score (%)</th>
                <th scope="col" className="py-2 pr-3">Best Score (%)</th>
                <th scope="col" className="py-2">Accuracy (%)</th>
              </tr>
            </thead>
            <tbody>
              {analytics.subjectPerformance.map((sp) => (
                <tr key={sp.subjectId} className="border-b border-slate-100 dark:border-slate-800">
                  <th scope="row" className="py-2 pr-3 font-medium">{sp.subjectName}</th>
                  <td className="py-2 pr-3 tabular-nums">{sp.attemptsCount}</td>
                  <td className="py-2 pr-3 tabular-nums">{sp.averagePercentage}%</td>
                  <td className="py-2 pr-3 tabular-nums">{sp.bestPercentage}%</td>
                  <td className="py-2 tabular-nums">{sp.averageAccuracy}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          {analytics.chapterPerformance.length > 0 && (
            <table className="w-full text-left text-xs border-collapse mt-4">
              <caption className="font-semibold text-slate-900 dark:text-slate-100 mb-2 text-left">
                Chapter Performance Summary Table
              </caption>
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700">
                  <th scope="col" className="py-2 pr-3">Chapter</th>
                  <th scope="col" className="py-2 pr-3">Subject</th>
                  <th scope="col" className="py-2 pr-3">Attempts</th>
                  <th scope="col" className="py-2 pr-3">Avg (%)</th>
                  <th scope="col" className="py-2">Accuracy (%)</th>
                </tr>
              </thead>
              <tbody>
                {analytics.chapterPerformance.map((cp) => (
                  <tr key={cp.chapterId} className="border-b border-slate-100 dark:border-slate-800">
                    <th scope="row" className="py-2 pr-3 font-medium">{cp.chapterTitle}</th>
                    <td className="py-2 pr-3">{cp.subjectName}</td>
                    <td className="py-2 pr-3 tabular-nums">{cp.attemptsCount}</td>
                    <td className="py-2 pr-3 tabular-nums">{cp.averagePercentage}%</td>
                    <td className="py-2 tabular-nums">{cp.accuracyPercentage}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SurfacePanel>

      {/* Strong vs Weak Topics & Evidence-Based Revision Suggestions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>Strong Topics &amp; Topics Needing Revision</span>
          </h3>

          {analytics.topicPerformance.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Topic-level mastery appears automatically when you complete tests containing topic-tagged objective questions.
            </p>
          ) : (
            <div className="space-y-4">
              {analytics.strongTopics.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Strong Topics (75%+ Accuracy)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {analytics.strongTopics.map((t) => (
                      <span
                        key={t.topicKey}
                        className="px-2.5 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200"
                      >
                        {t.topicLabel} ({t.accuracyPercentage}%)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {analytics.weakTopics.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Topics Needing Revision (&lt;50% Accuracy)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {analytics.weakTopics.map((t) => (
                      <span
                        key={t.topicKey}
                        className="px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200"
                      >
                        {t.topicLabel} ({t.accuracyPercentage}%)
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="space-y-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Evidence-Based Revision Suggestions</span>
          </h3>
          <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200 list-disc pl-5">
            {analytics.revisionSuggestions.map((msg, idx) => (
              <li key={idx} className="leading-relaxed">
                {msg}
              </li>
            ))}
          </ul>
        </SurfacePanel>
      </div>

      {/* Recent Test Trend Table */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
          Recent Exam Trend ({analytics.recentAttempts.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
                <th scope="col" className="py-2 pr-3">Test</th>
                <th scope="col" className="py-2 pr-3">Subject</th>
                <th scope="col" className="py-2 pr-3">Date</th>
                <th scope="col" className="py-2 pr-3">Score</th>
                <th scope="col" className="py-2 pr-3">Accuracy</th>
                <th scope="col" className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {analytics.recentAttempts.map((item) => {
                const matched = attempts.find((a) => a.id === item.attemptId);
                return (
                  <tr
                    key={item.attemptId}
                    className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60"
                  >
                    <th scope="row" className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      {matched && onSelectAttempt ? (
                        <button
                          type="button"
                          onClick={() => onSelectAttempt(matched)}
                          className="text-left text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {item.testTitle}
                        </button>
                      ) : (
                        item.testTitle
                      )}
                    </th>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{item.subjectName}</td>
                    <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {item.submittedAt ? new Date(item.submittedAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {item.obtainedMarksExact} / {item.totalMarks} ({item.percentage}%)
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">{item.accuracyPercentage}%</td>
                    <td className="py-2.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-mono ${
                          item.evaluationStatus === 'pending_evaluation'
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {item.evaluationStatus}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SurfacePanel>
    </div>
  );
}
