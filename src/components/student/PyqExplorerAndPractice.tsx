import {
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  Eye,
  FileText,
  Filter,
  Flag,
  History,
  Layers,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Search,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  fetchProtectedAssetObjectUrl,
  fetchStudentPyqAttempts,
  submitStudentPyqAttempt,
  type PyqRecordsResponse,
} from '../../services/apiClient.ts';
import { ALLOWED_QUESTION_FORMATS } from '../../shared/domain/adminValidation.ts';
import {
  computeBoardLatestFiveYears,
  computeStudentPyqAnalytics,
  evaluatePyqPracticeSubmission,
  filterPyqQuestions,
  type EnrichedRepeatedCluster,
  type PyqPracticeEvaluation,
} from '../../shared/domain/pyqEngine.ts';
import type {
  ClassLevel,
  DifficultyLevel,
  LearningMode,
  PyqAttemptRecord,
  PyqQuestion,
  QuestionPaper,
  StudentBookmark,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

type ExplorerTab =
  | 'chapter'
  | 'year'
  | 'topic'
  | 'papers'
  | 'repeated'
  | 'bookmarks';

type RepetitionSubTab = 'exact_repeat' | 'similar_wording' | 'repeated_concept';

export interface PyqExplorerAndPracticeProps {
  highContrast: boolean;
  mode: LearningMode;
  ttsEnabled: boolean;
  boardId: string;
  classLevel: ClassLevel;
  pyqState: PyqRecordsResponse | null;
  bookmarks: StudentBookmark[];
  activeAudioId?: string | null;
  audioStatus?: 'idle' | 'playing' | 'paused' | 'stopped';
  onToggleBookmark: (
    resourceType: 'pyq' | 'paper',
    resourceId: string,
    title: string,
    subjectId: string,
    chapterId: string,
    revisionFlag?: boolean
  ) => Promise<void> | void;
  onStartAudio: (id: string, title: string, text: string) => void;
  onPauseAudio?: () => void;
  onStopAudio?: () => void;
  onOpenPdfPaper: (paper: QuestionPaper) => void;
  onOpenProfile?: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

function ProtectedDiagramImage({
  assetId,
  alt,
  token,
}: {
  assetId: string;
  alt: string;
  token?: string | null;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    fetchProtectedAssetObjectUrl(assetId, token)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [assetId, token]);

  if (failed || !src) return null;
  return (
    <img
      src={src}
      alt={alt}
      className="max-h-56 w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white object-contain p-1"
    />
  );
}

export function buildPyqSpokenScript(q: PyqQuestion): string {
  const parts: string[] = [
    `Previous year question from ${q.examYear}, ${q.marks} marks, ${q.questionFormat.replace(/_/g, ' ')}.`,
    q.questionText,
  ];
  if (q.questionFormat === 'mcq' && Array.isArray(q.options) && q.options.length > 0) {
    parts.push(
      `Options: ${q.options
        .map((opt, idx) => `Option ${String.fromCharCode(65 + idx)}: ${opt}`)
        .join('. ')}.`
    );
  }
  if (q.answerText?.trim()) {
    parts.push(`Verified answer: ${q.answerText.trim()}.`);
  }
  if (q.explanationText?.trim()) {
    parts.push(`Explanation: ${q.explanationText.trim()}.`);
  }
  return parts.join(' ');
}

export function PyqExplorerAndPractice({
  highContrast,
  mode,
  ttsEnabled,
  boardId,
  classLevel,
  pyqState,
  bookmarks,
  activeAudioId,
  audioStatus,
  onToggleBookmark,
  onStartAudio,
  onPauseAudio,
  onStopAudio,
  onOpenPdfPaper,
  onOpenProfile,
  onAnnounce,
}: PyqExplorerAndPracticeProps) {
  const { user, getFreshToken } = useAuth();
  const [activeTab, setActiveTab] = useState<ExplorerTab>('chapter');
  const [repetitionSubTab, setRepetitionSubTab] =
    useState<RepetitionSubTab>('exact_repeat');
  const [showFilters, setShowFilters] = useState(true);

  // Filters
  const [subjectId, setSubjectId] = useState('');
  const [year, setYear] = useState<string>('');
  const [chapterId, setChapterId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [questionFormat, setQuestionFormat] = useState('');
  const [marksFilter, setMarksFilter] = useState<string>('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel | ''>('');
  const [language, setLanguage] = useState('');
  const [searchText, setSearchText] = useState('');
  const [focusedPyqIds, setFocusedPyqIds] = useState<string[] | null>(null);

  // Student practice state
  const [attempts, setAttempts] = useState<PyqAttemptRecord[]>([]);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<string, boolean>>({});
  const [selectedOptions, setSelectedOptions] = useState<Record<string, number>>({});
  const [descriptiveDrafts, setDescriptiveDrafts] = useState<Record<string, string>>({});
  const [localEvaluations, setLocalEvaluations] = useState<
    Record<string, PyqPracticeEvaluation>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [practiceNotice, setPracticeNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!user) {
      setAttempts([]);
      setAuthToken(null);
      return;
    }
    getFreshToken()
      .then((tok) => {
        if (!active || !tok) return null;
        setAuthToken(tok);
        return fetchStudentPyqAttempts(tok);
      })
      .then((res) => {
        if (!active || !res) return;
        setAttempts(res.attempts);
        const sel: Record<string, number> = {};
        const desc: Record<string, string> = {};
        for (const a of res.attempts) {
          if (a.selectedOptionIndex >= 0) sel[a.pyqId] = a.selectedOptionIndex;
          if (a.descriptiveResponse) desc[a.pyqId] = a.descriptiveResponse;
        }
        setSelectedOptions((prev) => ({ ...sel, ...prev }));
        setDescriptiveDrafts((prev) => ({ ...desc, ...prev }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, getFreshToken]);

  const allQuestions = pyqState?.questions ?? [];
  const allPapers = pyqState?.papers ?? [];
  const subjects = pyqState?.subjects ?? [];
  const chapters = pyqState?.chapters ?? [];
  const topics = pyqState?.topics ?? [];

  const fiveYearWindow = useMemo(
    () =>
      pyqState?.fiveYearWindow ??
      computeBoardLatestFiveYears({
        boardId,
        papers: allPapers,
        pyqs: allQuestions,
        lookbackYears: pyqState?.lookbackYears ?? 5,
      }),
    [pyqState, boardId, allPapers, allQuestions]
  );

  const availableChapters = useMemo(
    () => (subjectId ? chapters.filter((c) => c.subjectId === subjectId) : chapters),
    [chapters, subjectId]
  );
  const availableTopics = useMemo(
    () => (chapterId ? topics.filter((t) => t.chapterId === chapterId) : topics),
    [topics, chapterId]
  );

  const filteredQuestions = useMemo(() => {
    const base = filterPyqQuestions(allQuestions, {
      subjectId: subjectId || undefined,
      year: year ? Number(year) : null,
      chapterId: chapterId || undefined,
      topicId: topicId || undefined,
      questionFormat: questionFormat || undefined,
      marks: marksFilter ? Number(marksFilter) : null,
      difficulty: difficulty || '',
      language: language || undefined,
      searchText,
    });
    if (focusedPyqIds && focusedPyqIds.length > 0) {
      const idSet = new Set(focusedPyqIds);
      return base.filter((q) => idSet.has(q.id));
    }
    return base;
  }, [
    allQuestions,
    subjectId,
    year,
    chapterId,
    topicId,
    questionFormat,
    marksFilter,
    difficulty,
    language,
    searchText,
    focusedPyqIds,
  ]);

  const studentAnalytics = useMemo(
    () =>
      computeStudentPyqAnalytics({
        availablePyqs: allQuestions,
        attempts,
        bookmarks,
      }),
    [allQuestions, attempts, bookmarks]
  );

  const latestAttemptByPyq = useMemo(() => {
    const map = new Map<string, PyqAttemptRecord>();
    for (const att of attempts) {
      const prev = map.get(att.pyqId);
      if (!prev || (att.submittedAt || '') >= (prev.submittedAt || '')) {
        map.set(att.pyqId, att);
      }
    }
    return map;
  }, [attempts]);

  const availableYears = useMemo(
    () =>
      Array.from(
        new Set([...fiveYearWindow.availableYears, ...allQuestions.map((q) => q.examYear)])
      ).sort((a, b) => b - a),
    [fiveYearWindow.availableYears, allQuestions]
  );

  const availableMarks = useMemo(
    () => Array.from(new Set(allQuestions.map((q) => q.marks))).sort((a, b) => a - b),
    [allQuestions]
  );

  const clearAllFilters = () => {
    setSubjectId('');
    setYear('');
    setChapterId('');
    setTopicId('');
    setQuestionFormat('');
    setMarksFilter('');
    setDifficulty('');
    setLanguage('');
    setSearchText('');
    setFocusedPyqIds(null);
  };

  const handleEvaluateOrSavePractice = async (
    q: PyqQuestion,
    overrides?: { markedForRevision?: boolean; completed?: boolean }
  ) => {
    setSavingId(q.id);
    setPracticeNotice(null);
    const prev = latestAttemptByPyq.get(q.id);
    const chosenOption =
      selectedOptions[q.id] ?? (prev && prev.selectedOptionIndex >= 0 ? prev.selectedOptionIndex : -1);
    const respText = descriptiveDrafts[q.id] ?? prev?.descriptiveResponse ?? '';
    const nextRevision = overrides?.markedForRevision ?? prev?.markedForRevision ?? false;
    const nextCompleted = overrides?.completed ?? prev?.completed ?? true;

    const evalSummary = evaluatePyqPracticeSubmission({
      question: q,
      selectedOptionIndex: chosenOption,
      descriptiveResponse: respText,
    });
    setLocalEvaluations((m) => ({ ...m, [q.id]: evalSummary }));
    setRevealedAnswers((m) => ({ ...m, [q.id]: true }));

    const token = await getFreshToken();
    if (!token) {
      setSavingId(null);
      setPracticeNotice(
        'Checked locally. Sign in from Profile to permanently save your PYQ attempts and revision marks.'
      );
      if (evalSummary.isMcqAutoChecked) {
        onAnnounce(
          evalSummary.isCorrect
            ? 'Correct option selected.'
            : 'Incorrect option selected. Check the verified answer below.',
          'critical'
        );
      }
      return;
    }

    try {
      const res = await submitStudentPyqAttempt(token, {
        pyqId: q.id,
        selectedOptionIndex: chosenOption,
        descriptiveResponse: respText,
        markedForRevision: nextRevision,
        completed: nextCompleted,
        modeUsed: mode,
      });
      setAttempts((prevList) => [
        res.attempt,
        ...prevList.filter((a) => a.id !== res.attempt.id && a.pyqId !== q.id),
      ]);
      setLocalEvaluations((m) => ({ ...m, [q.id]: res.evaluation }));
      onAnnounce(
        res.evaluation.isMcqAutoChecked
          ? res.evaluation.isCorrect
            ? 'Correct answer saved.'
            : 'Attempt saved. Review the verified answer below.'
          : 'PYQ practice progress saved.',
        'critical'
      );
    } catch (err: unknown) {
      setPracticeNotice(
        err instanceof Error ? err.message : 'Unable to save PYQ practice attempt.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const renderPyqCard = (q: PyqQuestion) => {
    const ch = chapters.find((c) => c.id === q.chapterId);
    const sub = subjects.find((s) => s.id === q.subjectId);
    const att = latestAttemptByPyq.get(q.id);
    const evaluation = localEvaluations[q.id];
    const isBookmarked = bookmarks.some(
      (b) => b.resourceType === 'pyq' && b.resourceId === q.id
    );
    const isRevision = Boolean(att?.markedForRevision);
    const isCompleted = Boolean(att?.completed);
    const answerVisible = Boolean(revealedAnswers[q.id]);
    const trackId = `pyq-${q.id}`;
    const isAudioActive = activeAudioId === trackId && audioStatus === 'playing';
    const isMcq =
      q.questionFormat === 'mcq' && Array.isArray(q.options) && q.options.length >= 2;
    const selectedIdx =
      selectedOptions[q.id] ?? (att && att.selectedOptionIndex >= 0 ? att.selectedOptionIndex : -1);

    return (
      <article
        key={q.id}
        className={`rounded-xl border p-4 sm:p-5 space-y-4 ${
          highContrast
            ? 'border-slate-900 dark:border-slate-100 bg-white dark:bg-slate-900'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        {/* Header Metadata */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 font-semibold">
              {q.examYear}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-semibold">
              {q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}
            </span>
            <span className="text-slate-600 dark:text-slate-300 capitalize">
              {q.questionFormat.replace(/_/g, ' ')} · {q.difficulty}
            </span>
            {q.language && (
              <span className="text-slate-500 dark:text-slate-400">· {q.language}</span>
            )}
            {q.examName && (
              <span className="text-slate-500 dark:text-slate-400">· {q.examName}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {isCompleted && (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Completed
              </span>
            )}
            {isRevision && (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                Revision
              </span>
            )}
          </div>
        </div>

        {(sub || ch) && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {sub ? `${sub.name}` : ''}
            {sub && ch ? ' · ' : ''}
            {ch ? `Ch ${ch.chapterNumber}: ${ch.title}` : ''}
            {q.paperSetCode ? ` · Set: ${q.paperSetCode}` : ''}
          </p>
        )}

        {/* Question Body (English & Hindi Devanagari supported seamlessly) */}
        <p className="text-sm sm:text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-line">
          {q.questionText}
        </p>

        {/* Optional Verified Diagram Image */}
        {q.questionImageAssetId && (
          <ProtectedDiagramImage
            assetId={q.questionImageAssetId}
            alt={`Diagram for ${q.examYear} ${sub?.name ?? 'PYQ'} question`}
            token={authToken}
          />
        )}

        {/* Interactive MCQ Options OR Subjective Practice Box */}
        {isMcq ? (
          <fieldset className="space-y-2 pt-1">
            <legend className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Select an option to check against the verified key:
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {q.options!.map((opt, idx) => {
                const chosen = selectedIdx === idx;
                const showCorrectHighlight =
                  answerVisible &&
                  typeof q.correctOptionIndex === 'number' &&
                  q.correctOptionIndex === idx;
                return (
                  <label
                    key={idx}
                    className={`flex items-start gap-2.5 min-h-11 px-3 py-2.5 rounded-lg border text-xs sm:text-sm cursor-pointer ${
                      showCorrectHighlight
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 dark:border-emerald-600'
                        : chosen
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`pyq-opt-${q.id}`}
                      checked={chosen}
                      onChange={() =>
                        setSelectedOptions((prev) => ({ ...prev, [q.id]: idx }))
                      }
                      className="mt-0.5 w-4 h-4 shrink-0"
                    />
                    <span className="text-slate-900 dark:text-slate-100">
                      <strong className="font-mono mr-1.5">
                        {String.fromCharCode(65 + idx)}.
                      </strong>
                      {opt}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="pt-1">
              <Button
                variant={mode === 'audio' ? 'audio' : 'primary'}
                disabled={savingId === q.id || selectedIdx < 0}
                onClick={() => void handleEvaluateOrSavePractice(q, { completed: true })}
              >
                {savingId === q.id ? 'Checking...' : 'Check MCQ Answer'}
              </Button>
            </div>
          </fieldset>
        ) : (
          <div className="space-y-2 pt-1">
            <label
              htmlFor={`pyq-resp-${q.id}`}
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Practice Response / Self-Check Notes (Optional)
            </label>
            <textarea
              id={`pyq-resp-${q.id}`}
              rows={2}
              value={descriptiveDrafts[q.id] ?? ''}
              onChange={(e) =>
                setDescriptiveDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
              }
              placeholder="Write key points or steps, then compare honestly against the verified answer and marking scheme..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
            />
            <Button
              variant="secondary"
              disabled={savingId === q.id}
              onClick={() => void handleEvaluateOrSavePractice(q, { completed: true })}
            >
              {savingId === q.id
                ? 'Saving...'
                : 'Save Practice Response & Reveal Marking Scheme'}
            </Button>
          </div>
        )}

        {/* Evaluation Banner */}
        {evaluation && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
              evaluation.isMcqAutoChecked
                ? evaluation.isCorrect
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                : 'border-blue-200 bg-blue-50/70 text-slate-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-slate-200'
            }`}
          >
            {evaluation.isMcqAutoChecked ? (
              evaluation.isCorrect ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{evaluation.guidanceNote}</span>
          </div>
        )}

        {/* Revealed Verified Answer & Explanation */}
        {answerVisible && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-2 text-xs sm:text-sm">
            {q.answerText ? (
              <p className="text-slate-900 dark:text-slate-100 whitespace-pre-line">
                <strong className="font-semibold">Verified Answer: </strong>
                {q.answerText}
              </p>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">
                Verified answer key text has not been added for this question yet.
              </p>
            )}
            {q.explanationText && (
              <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line border-t border-slate-200 dark:border-slate-800 pt-2">
                <strong className="font-semibold">Explanation / Marking Scheme: </strong>
                {q.explanationText}
              </p>
            )}
          </div>
        )}

        {/* Accessible Action Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <Button
            variant="secondary"
            onClick={() =>
              setRevealedAnswers((prev) => ({ ...prev, [q.id]: !answerVisible }))
            }
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>{answerVisible ? 'Hide Answer' : 'Show Verified Answer'}</span>
          </Button>

          <Button
            variant="secondary"
            onClick={() =>
              void onToggleBookmark(
                'pyq',
                q.id,
                `PYQ (${q.examYear}): ${q.questionText.slice(0, 80)}`,
                q.subjectId,
                q.chapterId,
                isRevision
              )
            }
          >
            <Bookmark className="w-4 h-4" aria-hidden="true" />
            <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
          </Button>

          <Button
            variant="secondary"
            disabled={savingId === q.id}
            onClick={() =>
              void handleEvaluateOrSavePractice(q, { markedForRevision: !isRevision })
            }
          >
            <Flag className="w-4 h-4" aria-hidden="true" />
            <span>{isRevision ? 'Remove Revision Flag' : 'Mark for Revision'}</span>
          </Button>

          {ttsEnabled && (
            <>
              {activeAudioId === trackId && audioStatus === 'playing' ? (
                <>
                  {onPauseAudio && (
                    <Button variant="audio" onClick={onPauseAudio}>
                      <Pause className="w-4 h-4" aria-hidden="true" />
                      <span>Pause Audio</span>
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() =>
                      onStartAudio(trackId, `PYQ ${q.examYear} (${q.marks}m)`, buildPyqSpokenScript(q))
                    }
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    <span>Replay</span>
                  </Button>
                  {onStopAudio && (
                    <Button variant="secondary" onClick={onStopAudio}>
                      <Square className="w-4 h-4" aria-hidden="true" />
                      <span>Stop</span>
                    </Button>
                  )}
                  <span className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                    Playing
                  </span>
                </>
              ) : activeAudioId === trackId && audioStatus === 'paused' ? (
                <>
                  <Button
                    variant="audio"
                    onClick={() =>
                      onStartAudio(trackId, `PYQ ${q.examYear} (${q.marks}m)`, buildPyqSpokenScript(q))
                    }
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>Resume / Replay</span>
                  </Button>
                  {onStopAudio && (
                    <Button variant="secondary" onClick={onStopAudio}>
                      <Square className="w-4 h-4" aria-hidden="true" />
                      <span>Stop</span>
                    </Button>
                  )}
                  <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                    Paused
                  </span>
                </>
              ) : (
                <Button
                  variant={mode === 'audio' ? 'audio' : 'secondary'}
                  onClick={() =>
                    onStartAudio(trackId, `PYQ ${q.examYear} (${q.marks}m)`, buildPyqSpokenScript(q))
                  }
                >
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span>Listen to Question</span>
                </Button>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  const renderRepetitionList = (
    list: EnrichedRepeatedCluster[],
    emptyTitle: string,
    emptyDesc: string
  ) => {
    if (list.length === 0) {
      return (
        <EmptyState
          icon={<Repeat className="w-5 h-5" />}
          readinessLabel="Strictly Verified Evidence Only"
          title={emptyTitle}
          description={emptyDesc}
        />
      );
    }

    return (
      <div className="space-y-3">
        {list.map((cluster) => (
          <div
            key={cluster.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-white dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 font-semibold">
                    {cluster.appearanceCount} Verified Appearances
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    Years: {cluster.examYears.join(', ')}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {cluster.canonicalConceptTitle}
                </h3>
                {cluster.reviewerNotes && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {cluster.reviewerNotes}
                  </p>
                )}
              </div>

              {cluster.linkedPyqIds.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    clearAllFilters();
                    setFocusedPyqIds(cluster.linkedPyqIds);
                    setActiveTab('chapter');
                    onAnnounce(
                      `Showing ${cluster.linkedPyqIds.length} linked PYQs from cluster.`,
                      'navigation'
                    );
                  }}
                >
                  Practice Linked Questions ({cluster.linkedPyqIds.length})
                </Button>
              )}
            </div>

            {cluster.marksByYear.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                {cluster.marksByYear.map((m) => (
                  <span
                    key={m.pyqId}
                    className="text-xs font-mono px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                  >
                    {m.year} · {m.marks} Marks · {m.paperTitle || m.paperSetCode}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  // Grouping helpers
  const chapterGroups = useMemo(() => {
    const map = new Map<string, PyqQuestion[]>();
    for (const q of filteredQuestions) {
      const list = map.get(q.chapterId) ?? [];
      list.push(q);
      map.set(q.chapterId, list);
    }
    return Array.from(map.entries()).map(([chId, list]) => {
      const ch = chapters.find((c) => c.id === chId);
      const sub = ch ? subjects.find((s) => s.id === ch.subjectId) : undefined;
      return {
        key: chId || 'general',
        label: ch
          ? `${sub ? `${sub.name} · ` : ''}Chapter ${ch.chapterNumber}: ${ch.title}`
          : 'General Questions',
        sortOrder: ch?.chapterNumber ?? 999,
        items: list,
      };
    }).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [filteredQuestions, chapters, subjects]);

  const yearGroups = useMemo(() => {
    const map = new Map<number, PyqQuestion[]>();
    for (const q of filteredQuestions) {
      const list = map.get(q.examYear) ?? [];
      list.push(q);
      map.set(q.examYear, list);
    }
    return Array.from(map.entries())
      .map(([yr, list]) => ({ year: yr, items: list }))
      .sort((a, b) => b.year - a.year);
  }, [filteredQuestions]);

  const topicGroups = useMemo(() => {
    const map = new Map<string, PyqQuestion[]>();
    for (const q of filteredQuestions) {
      const key = q.topicId || 'general';
      const list = map.get(key) ?? [];
      list.push(q);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([tId, list]) => {
      const t = topics.find((item) => item.id === tId);
      return {
        key: tId,
        label: t ? t.title : 'Core Chapter Concepts (No Sub-Topic Assigned)',
        items: list,
      };
    });
  }, [filteredQuestions, topics]);

  const bookmarkedOrRevisionQuestions = useMemo(() => {
    const bmIds = new Set(
      bookmarks.filter((b) => b.resourceType === 'pyq').map((b) => b.resourceId)
    );
    return allQuestions.filter(
      (q) => bmIds.has(q.id) || latestAttemptByPyq.get(q.id)?.markedForRevision
    );
  }, [allQuestions, bookmarks, latestAttemptByPyq]);

  const tabItems: Array<{ id: ExplorerTab; label: string; count?: number }> = [
    { id: 'chapter', label: 'Chapter-Wise', count: filteredQuestions.length },
    { id: 'year', label: 'Year-Wise', count: availableYears.length },
    { id: 'topic', label: 'Topic-Wise' },
    { id: 'papers', label: 'Question Papers', count: allPapers.length },
    {
      id: 'repeated',
      label: 'Repeated Analysis',
      count:
        (pyqState?.repeatedClusters.exactRepeat.length ?? 0) +
        (pyqState?.repeatedClusters.similarWording.length ?? 0) +
        (pyqState?.repeatedClusters.repeatedConcept.length ?? 0),
    },
    {
      id: 'bookmarks',
      label: 'Bookmarks & Revision',
      count: bookmarkedOrRevisionQuestions.length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* 5-Year Board Coverage & Student Progress Strip */}
      <SurfacePanel highContrast={highContrast} className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50">
              Latest 5-Year Verified PYQ Workspace
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {fiveYearWindow.latestExamYear ? (
                <>
                  Active 5-Year Window:{' '}
                  <strong className="font-mono">
                    {fiveYearWindow.windowYears[fiveYearWindow.windowYears.length - 1]}–
                    {fiveYearWindow.latestExamYear}
                  </strong>{' '}
                  · Published years:{' '}
                  <span className="font-mono">
                    {fiveYearWindow.availableYears.join(', ') || 'None'}
                  </span>
                </>
              ) : (
                'Exam years populate dynamically from verified board question papers and PYQs.'
              )}
            </p>
            {fiveYearWindow.missingYears.length > 0 && (
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Years in 5-year window awaiting verified upload:{' '}
                <span className="font-mono">{fiveYearWindow.missingYears.join(', ')}</span> (missing years are never fabricated).
              </p>
            )}
          </div>

          {!user && onOpenProfile && (
            <Button variant="secondary" onClick={onOpenProfile}>
              Sign In to Save Progress
            </Button>
          )}
        </div>

        {/* Evidence-based Student PYQ Progress Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Available PYQs</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.totalAvailablePyqs}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Practiced</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.attemptedPyqsCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Completed</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.completedPyqsCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Chapters Done</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.completedChaptersCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">For Revision</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.revisionMarkedCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">MCQ Accuracy</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {studentAnalytics.mcqAccuracyPercent !== null
                ? `${studentAnalytics.mcqAccuracyPercent}%`
                : 'N/A'}
            </p>
          </div>
        </div>

        {/* Strictly Separated 3 Repetition Summary Counters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('repeated');
              setRepetitionSubTab('exact_repeat');
            }}
            className="text-left py-2 sm:py-0 sm:pr-4 space-y-0.5 hover:opacity-80 cursor-pointer"
          >
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">Category 01</p>
            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">Exact Repeats</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {pyqState?.repeatedClusters.exactRepeat.length ?? 0} verified clusters
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('repeated');
              setRepetitionSubTab('similar_wording');
            }}
            className="text-left py-2 sm:py-0 sm:px-4 space-y-0.5 hover:opacity-80 cursor-pointer"
          >
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">Category 02</p>
            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">Similar Wording</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {pyqState?.repeatedClusters.similarWording.length ?? 0} verified clusters
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('repeated');
              setRepetitionSubTab('repeated_concept');
            }}
            className="text-left py-2 sm:py-0 sm:pl-4 space-y-0.5 hover:opacity-80 cursor-pointer"
          >
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">Category 03</p>
            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              Repeated Concepts
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              {pyqState?.repeatedClusters.repeatedConcept.length ?? 0} verified clusters
            </p>
          </button>
        </div>
      </SurfacePanel>

      {/* Primary View Mode Tabs */}
      <div
        role="tablist"
        aria-label="PYQ explorer views"
        className="flex flex-wrap gap-2"
      >
        {tabItems.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setActiveTab(tab.id);
                onAnnounce(`Switched PYQ view to ${tab.label}.`, 'navigation');
              }}
              className={`min-h-11 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                selected
                  ? mode === 'audio'
                    ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                    : 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
              {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Multi-Filters (Shown on Question Explorer Views) */}
      {(activeTab === 'chapter' || activeTab === 'year' || activeTab === 'topic') && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Filter Verified Questions ({filteredQuestions.length} matching)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {(subjectId ||
                year ||
                chapterId ||
                topicId ||
                questionFormat ||
                marksFilter ||
                difficulty ||
                language ||
                searchText ||
                focusedPyqIds) && (
                <Button variant="secondary" onClick={clearAllFilters}>
                  Clear Filters
                </Button>
              )}
              <Button variant="secondary" onClick={() => setShowFilters((s) => !s)}>
                {showFilters ? 'Hide Filters' : 'Show Filters'}
              </Button>
            </div>
          </div>

          {focusedPyqIds && focusedPyqIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 px-3 py-2 text-xs text-teal-900 dark:text-teal-200">
              <span>Showing questions linked to the selected repeated cluster.</span>
              <button
                type="button"
                onClick={() => setFocusedPyqIds(null)}
                className="font-semibold underline cursor-pointer"
              >
                Show All Matching Questions
              </button>
            </div>
          )}

          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="lg:col-span-2 relative">
                <label htmlFor="pyq-search-input" className="sr-only">
                  Search PYQ text in English or Hindi
                </label>
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-3.5"
                  aria-hidden="true"
                />
                <input
                  id="pyq-search-input"
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search questions or keywords (English / हिन्दी)..."
                  className="w-full min-h-11 pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <select
                aria-label="Filter by Subject"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setChapterId('');
                  setTopicId('');
                }}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Exam Year"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Years</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Chapter"
                value={chapterId}
                onChange={(e) => {
                  setChapterId(e.target.value);
                  setTopicId('');
                }}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Chapters</option>
                {availableChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Ch {c.chapterNumber}: {c.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Topic"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Topics</option>
                {availableTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Question Format"
                value={questionFormat}
                onChange={(e) => setQuestionFormat(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Question Types</option>
                {ALLOWED_QUESTION_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Marks"
                value={marksFilter}
                onChange={(e) => setMarksFilter(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">Any Marks</option>
                {availableMarks.map((m) => (
                  <option key={m} value={String(m)}>
                    {m} {m === 1 ? 'Mark' : 'Marks'}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel | '')}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">Any Difficulty</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>

              <select
                aria-label="Filter by Language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              >
                <option value="">All Languages</option>
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Bilingual">Bilingual</option>
              </select>
            </div>
          )}
        </SurfacePanel>
      )}

      {practiceNotice && (
        <div
          role="status"
          className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-2.5 text-xs sm:text-sm text-blue-900 dark:text-blue-200"
        >
          {practiceNotice}
        </div>
      )}

      {/* VIEW 1: Chapter-Wise */}
      {activeTab === 'chapter' && (
        <div className="space-y-6">
          {chapterGroups.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              readinessLabel={`Verified Papers: ${pyqState?.verifiedPaperCount ?? 0} · Window: 5 Years`}
              title={
                allQuestions.length === 0
                  ? 'No Verified PYQs Published Yet'
                  : 'No PYQs Match Selected Filters'
              }
              description={
                allQuestions.length === 0
                  ? 'Verified previous year questions published by administrators for this board and class appear here. Missing exam years are never fabricated.'
                  : 'Clear or adjust your filters to inspect other verified chapters, years, or question types.'
              }
              actionLabel={allQuestions.length > 0 ? 'Clear Filters' : undefined}
              onAction={allQuestions.length > 0 ? clearAllFilters : undefined}
            />
          ) : (
            chapterGroups.map((grp) => (
              <section key={grp.key} className="space-y-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    {grp.label} ({grp.items.length})
                  </h3>
                </div>
                <div className="space-y-3">{grp.items.map(renderPyqCard)}</div>
              </section>
            ))
          )}
        </div>
      )}

      {/* VIEW 2: Year-Wise */}
      {activeTab === 'year' && (
        <div className="space-y-6">
          {availableYears.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setYear('')}
                className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                  year === ''
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                All Years
              </button>
              {availableYears.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setYear(String(y))}
                  className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                    year === String(y)
                      ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          )}

          {yearGroups.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-5 h-5" />}
              readinessLabel="Latest 5-Year Board Coverage"
              title="No PYQs Found for Selected Year"
              description="Only verified board questions uploaded and published by administrators appear here."
            />
          ) : (
            yearGroups.map((grp) => (
              <section key={grp.year} className="space-y-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    Exam Year {grp.year} ({grp.items.length} Questions)
                  </h3>
                </div>
                <div className="space-y-3">{grp.items.map(renderPyqCard)}</div>
              </section>
            ))
          )}
        </div>
      )}

      {/* VIEW 3: Topic-Wise */}
      {activeTab === 'topic' && (
        <div className="space-y-6">
          {topicGroups.length === 0 ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              readinessLabel="Topic Organization"
              title="No Topic-Tagged PYQs Yet"
              description="Verified previous year questions matched to topics appear here."
            />
          ) : (
            topicGroups.map((grp) => (
              <section key={grp.key} className="space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    {grp.label} ({grp.items.length})
                  </h3>
                </div>
                <div className="space-y-3">{grp.items.map(renderPyqCard)}</div>
              </section>
            ))
          )}
        </div>
      )}

      {/* VIEW 4: Official Question Papers (Opens Mobile-Friendly PDF Reader) */}
      {activeTab === 'papers' && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Verified Board Question Papers ({allPapers.length})
          </h3>
          {allPapers.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              readinessLabel="Verified PDF Papers: 0"
              title="No Verified Question Papers Published Yet"
              description="Original official board question paper PDFs uploaded and verified by administrators appear here."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {allPapers.map((paper) => {
                const sub = subjects.find((s) => s.id === paper.subjectId);
                const bookmarkedPaper = bookmarks.some(
                  (b) => b.resourceType === 'paper' && b.resourceId === paper.id
                );
                return (
                  <div
                    key={paper.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-blue-700 dark:text-blue-400">
                        <span>{paper.examYear}</span>
                        <span>· {paper.language}</span>
                        {paper.totalMarks ? <span>· {paper.totalMarks} Marks</span> : null}
                      </div>
                      <p className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                        {paper.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {sub ? `${sub.name} · ` : ''}
                        {paper.examName || paper.fileName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button variant="primary" onClick={() => onOpenPdfPaper(paper)}>
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Open PDF Reader</span>
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void onToggleBookmark(
                            'paper',
                            paper.id,
                            `${paper.examYear}: ${paper.title}`,
                            paper.subjectId,
                            ''
                          )
                        }
                      >
                        <Bookmark className="w-4 h-4" aria-hidden="true" />
                        <span>{bookmarkedPaper ? 'Bookmarked' : 'Bookmark'}</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfacePanel>
      )}

      {/* VIEW 5: Strictly Separated Repeated Question Analysis */}
      {activeTab === 'repeated' && (
        <SurfacePanel highContrast={highContrast} className="space-y-5">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Verified Repeated Question Analysis (Strictly Separated)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Exact Repeats, Similar Wording, and Repeated Concepts remain strictly separated and show only verified paper counts and marks.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Repeated question categories"
            className="flex flex-wrap gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={repetitionSubTab === 'exact_repeat'}
              onClick={() => setRepetitionSubTab('exact_repeat')}
              className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                repetitionSubTab === 'exact_repeat'
                  ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              Exact Repeats ({pyqState?.repeatedClusters.exactRepeat.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={repetitionSubTab === 'similar_wording'}
              onClick={() => setRepetitionSubTab('similar_wording')}
              className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                repetitionSubTab === 'similar_wording'
                  ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              Similar Wording ({pyqState?.repeatedClusters.similarWording.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={repetitionSubTab === 'repeated_concept'}
              onClick={() => setRepetitionSubTab('repeated_concept')}
              className={`min-h-11 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                repetitionSubTab === 'repeated_concept'
                  ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              Repeated Concepts ({pyqState?.repeatedClusters.repeatedConcept.length ?? 0})
            </button>
          </div>

          {repetitionSubTab === 'exact_repeat' &&
            renderRepetitionList(
              pyqState?.repeatedClusters.exactRepeat ?? [],
              'No Verified Exact Repeat Clusters Yet',
              'Identical questions asked verbatim across multiple verified board exam years appear here once verified by an administrator.'
            )}
          {repetitionSubTab === 'similar_wording' &&
            renderRepetitionList(
              pyqState?.repeatedClusters.similarWording ?? [],
              'No Verified Similar-Wording Clusters Yet',
              'Questions rephrased with minor wording changes across verified exam papers appear in this dedicated section.'
            )}
          {repetitionSubTab === 'repeated_concept' &&
            renderRepetitionList(
              pyqState?.repeatedClusters.repeatedConcept ?? [],
              'No Verified Repeated-Concept Clusters Yet',
              'Distinct questions testing the same recurring syllabus concept across board years appear here.'
            )}
        </SurfacePanel>
      )}

      {/* VIEW 6: Bookmarked & Revision Queue */}
      {activeTab === 'bookmarks' && (
        <div className="space-y-4">
          {bookmarkedOrRevisionQuestions.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="w-5 h-5" />}
              readinessLabel="Personal Revision Queue"
              title="No Bookmarked or Revision PYQs Yet"
              description="Bookmark important questions or flag items for revision while practicing in Normal or Audio mode. They synchronize cleanly here."
            />
          ) : (
            <div className="space-y-3">{bookmarkedOrRevisionQuestions.map(renderPyqCard)}</div>
          )}
        </div>
      )}
    </div>
  );
}
