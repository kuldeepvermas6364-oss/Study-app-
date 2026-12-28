import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  HelpCircle,
  LayoutGrid,
  LayoutList,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  fetchPublishedTestQuestions,
  saveStudentTestProgress,
  startStudentTestSession,
  submitStudentTestAttempt,
} from '../../services/apiClient.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from '../../services/voiceRecognitionBridge.ts';
import { computeRemainingSeconds, parseTestDescriptionAndMeta } from '../../shared/domain/testSystem.ts';
import type {
  ActiveTestSession,
  ExtendedQuestionType,
  LearningMode,
  PracticeTest,
  RichTestAttemptRecord,
  StudentQuestionResponse,
  Subject,
  TestAttempt,
  TestQuestion,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import { TestIntroAdSlot, TestResultAdSlot } from '../ads/AdManager.tsx';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getLocalDraftKey(uid: string, testId: string): string {
  return `vidyasetu_test_draft_${uid}_${testId}`;
}

function isResponseAnswered(resp: StudentQuestionResponse | undefined, qType: ExtendedQuestionType): boolean {
  if (!resp) return false;
  if (qType === 'mcq' || qType === 'true_false') {
    return typeof resp.selectedOptionIndex === 'number' && resp.selectedOptionIndex >= 0;
  }
  if (qType === 'multiple_select') {
    return Array.isArray(resp.selectedOptionIndices) && resp.selectedOptionIndices.length > 0;
  }
  if (qType === 'numerical') {
    return Boolean((resp.numericalAnswer ?? resp.textAnswer ?? '').trim());
  }
  return Boolean((resp.textAnswer ?? '').trim());
}

const QUESTION_TYPE_LABELS: Record<ExtendedQuestionType, string> = {
  mcq: 'Multiple Choice (MCQ)',
  multiple_select: 'Multiple Select (MSQ)',
  true_false: 'True / False',
  very_short: 'Very Short Answer',
  short: 'Short Answer',
  long: 'Long Answer',
  numerical: 'Numerical Value',
  diagram: 'Diagram-Based Question',
};

interface OnlineTestRunnerProps {
  highContrast: boolean;
  mode: LearningMode;
  ttsEnabled: boolean;
  speechRecognitionEnabled?: boolean;
  audioStatus: 'idle' | 'playing' | 'paused' | 'stopped';
  test: PracticeTest;
  subject?: Subject;
  initialReviewAttempt?: TestAttempt | null;
  onStartAudio: (id: string, title: string, text: string) => void;
  onPauseAudio: () => void;
  onResumeAudio?: () => void;
  onStopAudio: () => void;
  onOpenProfile: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onAttemptCompleted: (attempt: TestAttempt) => void;
  onExamRunningChange?: (running: boolean) => void;
  onClose: () => void;
}

export function OnlineTestRunner({
  highContrast,
  mode,
  ttsEnabled,
  speechRecognitionEnabled = true,
  audioStatus,
  test,
  subject,
  initialReviewAttempt,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onOpenProfile,
  onAnnounce,
  onAttemptCompleted,
  onExamRunningChange,
  onClose,
}: OnlineTestRunnerProps) {
  const { user, getFreshToken } = useAuth();

  const { instructionsText, testMeta } = useMemo(
    () =>
      test.testMeta
        ? { instructionsText: test.instructionsText ?? '', testMeta: test.testMeta }
        : parseTestDescriptionAndMeta(test.description, test.chapterId),
    [test]
  );

  const [phase, setPhase] = useState<'instructions' | 'running' | 'result'>(
    initialReviewAttempt ? 'result' : 'instructions'
  );
  const [selectedLanguage, setSelectedLanguage] = useState(
    testMeta.availableLanguages?.[0] ?? 'English'
  );
  const [previewMeta, setPreviewMeta] = useState<{
    questionCount: number;
    questionTypes: ExtendedQuestionType[];
  } | null>(null);

  const [session, setSession] = useState<ActiveTestSession | null>(null);
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [responsesMap, setResponsesMap] = useState<Record<string, StudentQuestionResponse>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');

  const [remainingSeconds, setRemainingSeconds] = useState<number>(test.durationMinutes * 60);
  const [starting, setStarting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSyncNote, setDraftSyncNote] = useState<string>('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [completedAttempt, setCompletedAttempt] = useState<TestAttempt | null>(
    initialReviewAttempt ?? null
  );
  const [richAttempt, setRichAttempt] = useState<RichTestAttemptRecord | null>(
    initialReviewAttempt?.richAttempt ?? null
  );

  // Voice answer input (strictly opt-in, never auto-started)
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string>('');
  const [voiceTextCommand, setVoiceTextCommand] = useState('');

  const warnedFiveMinRef = useRef(false);
  const warnedOneMinRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const submitLockRef = useRef(false);
  const lastSyncedFingerprintRef = useRef<string>('');

  useEffect(() => {
    onExamRunningChange?.(phase === 'running');
    return () => {
      onExamRunningChange?.(false);
    };
  }, [phase, onExamRunningChange]);

  // Load safe non-secret summary metadata on instructions screen (NO timer started)
  useEffect(() => {
    if (phase !== 'instructions') return;
    let active = true;
    fetchPublishedTestQuestions(test.id)
      .then((res) => {
        if (!active) return;
        const typesSet = new Set<ExtendedQuestionType>();
        res.questions.forEach((q) => {
          typesSet.add(q.publicMeta?.questionType ?? 'mcq');
        });
        setPreviewMeta({
          questionCount: res.questions.length,
          questionTypes: Array.from(typesSet),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [test.id, phase]);

  // Persist in-progress answers locally on every change for crash/offline safety
  useEffect(() => {
    if (phase !== 'running' || !user || !session) return;
    try {
      localStorage.setItem(
        getLocalDraftKey(user.uid, test.id),
        JSON.stringify({
          sessionId: session.sessionId,
          responsesMap,
          currentIdx,
          selectedLanguage,
          updatedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [phase, user, session, test.id, responsesMap, currentIdx, selectedLanguage]);

  const performSubmit = useCallback(
    async (isAutoTimeout = false) => {
      if (submitLockRef.current) return;
      submitLockRef.current = true;
      setSubmitting(true);
      setError(null);
      onStopAudio();

      try {
        const token = await getFreshToken();
        if (!token) {
          throw new Error('Sign in required to submit your test attempt.');
        }

        const responsesArray: StudentQuestionResponse[] = questions.map(
          (q) => responsesMap[q.id] ?? { questionId: q.id }
        );
        const legacyAnswers = questions.map(
          (q) => responsesMap[q.id]?.selectedOptionIndex ?? -1
        );

        const elapsed = session
          ? computeRemainingSeconds(session.startedAt, session.durationMinutes).elapsedSeconds
          : Math.max(0, test.durationMinutes * 60 - remainingSeconds);

        const res = await submitStudentTestAttempt(token, test.id, {
          sessionId: session?.sessionId,
          answers: legacyAnswers,
          responses: responsesArray,
          modeUsed: mode,
          languageSelected: selectedLanguage,
          timeTakenSeconds: elapsed,
        });

        if (user) {
          try {
            localStorage.removeItem(getLocalDraftKey(user.uid, test.id));
          } catch {
            // Ignore cleanup errors
          }
        }

        setCompletedAttempt(res.attempt);
        setRichAttempt(res.richAttempt ?? res.attempt.richAttempt ?? null);
        setConfirmSubmitOpen(false);
        setPhase('result');
        onAttemptCompleted(res.attempt);

        const finalPct = res.richAttempt?.percentage ?? res.attempt.percentage;
        const finalScore = res.richAttempt?.obtainedMarksExact ?? res.attempt.score;
        const evalNote =
          res.richAttempt?.evaluationStatus === 'pending_evaluation'
            ? ' Objective marks calculated; descriptive questions await manual evaluation.'
            : '';
        onAnnounce(
          `${isAutoTimeout ? 'Time expired and test submitted automatically.' : 'Test submitted.'} Score: ${finalScore} out of ${res.attempt.totalMarks} (${finalPct}%).${evalNote}`,
          'navigation'
        );
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to submit test right now. Your responses are saved locally—please retry.'
        );
        submitLockRef.current = false;
      } finally {
        setSubmitting(false);
      }
    },
    [
      getFreshToken,
      questions,
      responsesMap,
      session,
      test.id,
      test.durationMinutes,
      remainingSeconds,
      mode,
      selectedLanguage,
      user,
      onStopAudio,
      onAttemptCompleted,
      onAnnounce,
    ]
  );

  // Authoritative refresh-safe countdown timer (ONLY active when phase === 'running' && session exists)
  useEffect(() => {
    if (phase !== 'running' || !session) return;

    const tick = () => {
      const calc = computeRemainingSeconds(session.startedAt, session.durationMinutes);
      setRemainingSeconds(calc.remainingSeconds);

      if (calc.remainingSeconds <= 300 && calc.remainingSeconds > 60 && !warnedFiveMinRef.current) {
        warnedFiveMinRef.current = true;
        onAnnounce('5 minutes remaining in this test.', 'critical');
      }
      if (calc.remainingSeconds <= 60 && calc.remainingSeconds > 0 && !warnedOneMinRef.current) {
        warnedOneMinRef.current = true;
        onAnnounce('Less than 1 minute remaining! Your answers will auto-submit at 00:00.', 'critical');
      }
      if (calc.isExpired && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void performSubmit(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, session, onAnnounce, performSubmit]);

  // Periodic server draft sync every 30s + on reconnect (skips unchanged ticks)
  const syncProgressToServer = useCallback(
    async (explicitFeedback = false) => {
      if (!session || phase !== 'running') return;
      const responsesList = Object.values(responsesMap);
      const fingerprint = JSON.stringify({
        sessionId: session.sessionId,
        currentIdx,
        selectedLanguage,
        responses: responsesList,
      });
      if (!explicitFeedback && fingerprint === lastSyncedFingerprintRef.current) {
        return;
      }
      const token = await getFreshToken().catch(() => null);
      if (!token) return;
      if (explicitFeedback) setSavingDraft(true);
      try {
        const res = await saveStudentTestProgress(token, test.id, {
          sessionId: session.sessionId,
          responses: responsesList,
          currentQuestionIndex: currentIdx,
          languageSelected: selectedLanguage,
        });
        lastSyncedFingerprintRef.current = fingerprint;
        setRemainingSeconds(res.remainingSeconds);
        setDraftSyncNote(`Saved at ${new Date().toLocaleTimeString()}`);
      } catch {
        setDraftSyncNote('Offline/local draft preserved — will sync when connected.');
      } finally {
        if (explicitFeedback) setSavingDraft(false);
      }
    },
    [session, phase, getFreshToken, test.id, responsesMap, currentIdx, selectedLanguage]
  );

  useEffect(() => {
    if (phase !== 'running' || !session) return;
    const interval = window.setInterval(() => {
      void syncProgressToServer(false);
    }, 30000);
    const onOnline = () => void syncProgressToServer(false);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
    };
  }, [phase, session, syncProgressToServer]);

  const handleStartTest = async () => {
    const token = await getFreshToken();
    if (!token) {
      setError('Please sign in to your Student Account before starting the timed test.');
      return;
    }

    setStarting(true);
    setError(null);
    warnedFiveMinRef.current = false;
    warnedOneMinRef.current = false;
    autoSubmittedRef.current = false;
    submitLockRef.current = false;

    try {
      const res = await startStudentTestSession(token, test.id, {
        modeUsed: mode,
        languageSelected: selectedLanguage,
      });

      let mergedResponses = { ...res.session.responsesByQuestionId };
      let restoredIdx = res.session.currentQuestionIndex || 0;

      // Merge any newer local draft belonging to this exact session
      if (user) {
        try {
          const rawLocal = localStorage.getItem(getLocalDraftKey(user.uid, test.id));
          if (rawLocal) {
            const parsed = JSON.parse(rawLocal) as {
              sessionId?: string;
              responsesMap?: Record<string, StudentQuestionResponse>;
              currentIdx?: number;
            };
            if (parsed.sessionId === res.session.sessionId && parsed.responsesMap) {
              mergedResponses = { ...mergedResponses, ...parsed.responsesMap };
              if (typeof parsed.currentIdx === 'number') {
                restoredIdx = parsed.currentIdx;
              }
            }
          }
        } catch {
          // Ignore malformed draft
        }
      }

      setSession(res.session);
      setQuestions(res.questions);
      setResponsesMap(mergedResponses);
      setCurrentIdx(Math.min(Math.max(0, restoredIdx), Math.max(0, res.questions.length - 1)));
      setRemainingSeconds(res.remainingSeconds);
      setDraftSyncNote(`Session started (${res.remainingSeconds > 0 ? 'timer active' : 'expired'})`);
      setPhase('running');
      onAnnounce(
        `Test started: ${res.test.title}. ${res.questions.length} questions, ${res.test.durationMinutes} minutes.`,
        'navigation'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start test session.');
    } finally {
      setStarting(false);
    }
  };

  const updateQuestionResponse = (
    qId: string,
    updater: (prev: StudentQuestionResponse) => StudentQuestionResponse
  ) => {
    setResponsesMap((prev) => {
      const current = prev[qId] ?? { questionId: qId };
      return {
        ...prev,
        [qId]: updater(current),
      };
    });
  };

  const handleClearResponse = (qId: string) => {
    setResponsesMap((prev) => ({
      ...prev,
      [qId]: {
        questionId: qId,
        markedForReview: prev[qId]?.markedForReview ?? false,
      },
    }));
    onAnnounce('Answer cleared for current question.', 'navigation');
  };

  const handleToggleReview = (qId: string) => {
    updateQuestionResponse(qId, (prev) => {
      const nextFlag = !prev.markedForReview;
      onAnnounce(nextFlag ? 'Marked question for review.' : 'Removed review mark.', 'navigation');
      return { ...prev, markedForReview: nextFlag };
    });
  };

  const buildQuestionAudioScript = (q: TestQuestion, index: number) => {
    const qType = q.publicMeta?.questionType ?? 'mcq';
    const text = q.displayQuestionText || q.questionText;
    const base = `Question ${index + 1}, ${q.marks} ${q.marks === 1 ? 'mark' : 'marks'}, ${QUESTION_TYPE_LABELS[qType]}. ${text}`;
    if (qType === 'mcq' || qType === 'multiple_select' || qType === 'true_false') {
      const optsStr = q.options
        .map((opt, oIdx) => `Option ${String.fromCharCode(65 + oIdx)}: ${opt}`)
        .join('. ');
      return `${base}. Options: ${optsStr}`;
    }
    if (qType === 'diagram' && q.publicMeta?.diagramCaption) {
      return `${base}. Diagram description: ${q.publicMeta.diagramCaption}. Enter your written answer in the text box.`;
    }
    return `${base}. Enter your response in the answer field.`;
  };

  const handleReadQuestionAloud = (q: TestQuestion, index: number) => {
    onStartAudio(`test-q-${q.id}`, `Question ${index + 1}`, buildQuestionAudioScript(q, index));
  };

  const applySpokenOrTypedAnswer = (rawCmd: string, activeQ: TestQuestion) => {
    const clean = rawCmd.trim().toLowerCase();
    if (!clean) return;
    const qType = activeQ.publicMeta?.questionType ?? 'mcq';

    if (clean.includes('next')) {
      setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      setVoiceFeedback('Moved to next question.');
      onAnnounce('Moved to next question.', 'navigation');
      return;
    }
    if (clean.includes('previous') || clean.includes('back')) {
      setCurrentIdx((i) => Math.max(0, i - 1));
      setVoiceFeedback('Moved to previous question.');
      onAnnounce('Moved to previous question.', 'navigation');
      return;
    }
    if (clean.includes('repeat') || clean.includes('read')) {
      handleReadQuestionAloud(activeQ, currentIdx);
      setVoiceFeedback('Reading active question aloud.');
      return;
    }
    if (clean.includes('clear')) {
      handleClearResponse(activeQ.id);
      setVoiceFeedback('Cleared answer.');
      return;
    }
    if (clean.includes('review') || clean.includes('mark')) {
      handleToggleReview(activeQ.id);
      setVoiceFeedback('Toggled review mark.');
      return;
    }

    const optMatch = clean.match(/\b(?:option\s*)?([a-d]|1|2|3|4|true|false)\b/);
    if (optMatch && (qType === 'mcq' || qType === 'true_false' || qType === 'multiple_select')) {
      const tok = optMatch[1];
      let targetIdx = -1;
      if (tok === 'a' || tok === '1' || tok === 'true') targetIdx = 0;
      else if (tok === 'b' || tok === '2' || tok === 'false') targetIdx = 1;
      else if (tok === 'c' || tok === '3') targetIdx = 2;
      else if (tok === 'd' || tok === '4') targetIdx = 3;

      if (targetIdx >= 0 && targetIdx < activeQ.options.length) {
        if (qType === 'multiple_select') {
          updateQuestionResponse(activeQ.id, (prev) => {
            const set = new Set(prev.selectedOptionIndices ?? []);
            if (set.has(targetIdx)) set.delete(targetIdx);
            else set.add(targetIdx);
            return { ...prev, selectedOptionIndices: Array.from(set).sort((a, b) => a - b) };
          });
        } else {
          updateQuestionResponse(activeQ.id, (prev) => ({
            ...prev,
            selectedOptionIndex: targetIdx,
          }));
        }
        const label = `Selected Option ${String.fromCharCode(65 + targetIdx)}: ${activeQ.options[targetIdx]}`;
        setVoiceFeedback(label);
        onAnnounce(label, 'navigation');
        return;
      }
    }

    setVoiceFeedback(`Unrecognized voice answer command: "${rawCmd}". Try "Option A", "Next", "Previous", "Repeat", or "Clear".`);
  };

  useEffect(() => {
    return () => {
      stopExplicitVoiceRecognition();
    };
  }, []);

  // Explicit opt-in SpeechRecognition for voice answer selection (NEVER auto-started)
  const handleExplicitVoiceAnswerCapture = (activeQ: TestQuestion) => {
    if (voiceListening) {
      stopExplicitVoiceRecognition();
      setVoiceListening(false);
      setVoiceFeedback('Microphone stopped.');
      return;
    }
    if (!speechRecognitionEnabled) {
      setVoiceFeedback('Speech Recognition microphone input is disabled in Settings.');
      onAnnounce('Speech Recognition microphone input is disabled in Settings.', 'navigation');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setVoiceFeedback(
        'Browser speech recognition is unavailable here. Use the accessible Voice Command text field or quick Option buttons.'
      );
      return;
    }
    onStopAudio(); // Coordinate playback: stop TTS before mic
    setVoiceListening(true);
    setVoiceFeedback('Listening for voice answer (say "Option A", "Next", or "Repeat")...');
    void startExplicitVoiceRecognition({
      language: selectedLanguage.toLowerCase().includes('hindi') ? 'hi-IN' : 'en-IN',
      onStatusChange: (statusMsg) => {
        setVoiceFeedback(statusMsg);
      },
      onResult: (transcript) => {
        setVoiceListening(false);
        if (transcript) {
          applySpokenOrTypedAnswer(transcript, activeQ);
        }
      },
      onError: (msg) => {
        setVoiceListening(false);
        setVoiceFeedback(msg);
      },
      onEnd: () => {
        setVoiceListening(false);
      },
    });
  };

  // Stats for summary & confirm modal
  const counts = useMemo(() => {
    let answered = 0;
    let marked = 0;
    questions.forEach((q) => {
      const qType = q.publicMeta?.questionType ?? 'mcq';
      const resp = responsesMap[q.id];
      if (isResponseAnswered(resp, qType)) answered += 1;
      if (resp?.markedForReview) marked += 1;
    });
    return {
      total: questions.length,
      answered,
      unanswered: Math.max(0, questions.length - answered),
      marked,
    };
  }, [questions, responsesMap]);

  // -------------------------------------------------------------------------
  // PHASE 1: TEST INSTRUCTIONS SCREEN (Timer does NOT start here)
  // -------------------------------------------------------------------------
  if (phase === 'instructions') {
    const qCountDisplay = previewMeta?.questionCount ?? test.questionCount ?? 0;
    const typesDisplay = previewMeta?.questionTypes ?? ['mcq'];

    return (
      <SurfacePanel highContrast={highContrast} className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-blue-700 dark:text-blue-400">
              <span>{subject?.name ?? 'Subject'}</span>
              <span>·</span>
              <span className="uppercase">{testMeta.testType.replace('_', ' ')}</span>
              <span>·</span>
              <span className="capitalize">{testMeta.difficulty} Difficulty</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50">
              {test.title}
            </h2>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Back to Tests
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Questions</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {qCountDisplay}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Maximum Marks</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {test.totalMarks}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Total Duration</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {test.durationMinutes} min
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Negative Marking</p>
            <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {testMeta.negativeMarkingEnabled
                ? `-${testMeta.negativeMarksPerWrong ?? 0.25} per wrong`
                : 'No Negative Marking'}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50 dark:bg-slate-950/60">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Test Instructions &amp; Attempt Rules
          </h3>
          {instructionsText && (
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {instructionsText}
            </p>
          )}
          <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1.5 list-disc pl-5">
            <li>
              <strong>Question Types Included:</strong>{' '}
              {typesDisplay.map((t) => QUESTION_TYPE_LABELS[t]).join(', ')}
            </li>
            <li>
              <strong>Timer Policy:</strong> The countdown timer ({test.durationMinutes} minutes) begins{' '}
              <em>only</em> after you click <strong>Start Test</strong> and continues from your start timestamp across page refreshes.
            </li>
            <li>
              <strong>Attempt Policy:</strong>{' '}
              {testMeta.allowMultipleAttempts === false
                ? 'Single attempt allowed. Once submitted, re-attempting is locked.'
                : 'Multiple attempts allowed.'}
              {testMeta.attemptRules ? ` ${testMeta.attemptRules}` : ''}
            </li>
            {testMeta.randomizeQuestions || testMeta.randomizeOptions ? (
              <li>
                <strong>Randomization:</strong>{' '}
                {testMeta.randomizeQuestions ? 'Question order is shuffled. ' : ''}
                {testMeta.randomizeOptions ? 'MCQ options are shuffled for this attempt.' : ''}
              </li>
            ) : null}
            <li>
              <strong>Auto-Save &amp; Offline Resilience:</strong> Answers are saved locally and synced to the server during the test. At 00:00 remaining, the test submits automatically.
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1 min-w-[200px]">
            <label
              htmlFor="test-lang-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Preferred Test Language
            </label>
            <select
              id="test-lang-select"
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              {(testMeta.availableLanguages ?? ['English']).map((lang, idx) => (
                <option key={`test-lang-${lang}-${idx}`} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!user && (
              <Button variant="secondary" onClick={onOpenProfile}>
                Sign In to Start Test
              </Button>
            )}
            <Button
              variant={mode === 'audio' ? 'audio' : 'primary'}
              disabled={starting || qCountDisplay === 0 || test.isCurrentlyAvailable === false}
              onClick={() => void handleStartTest()}
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>{starting ? 'Starting Session...' : 'Start Test'}</span>
            </Button>
          </div>
        </div>

        {qCountDisplay === 0 && (
          <EmptyState
            icon={<HelpCircle className="w-5 h-5" />}
            readinessLabel="Questions: 0 Published"
            title="No published questions in this test yet"
            description="Administrators must add and publish at least one question before students can start this test."
          />
        )}

        {test.isCurrentlyAvailable === false && test.availabilityMessage && (
          <div
            role="alert"
            className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200"
          >
            {test.availabilityMessage}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}

        <TestIntroAdSlot />
      </SurfacePanel>
    );
  }

  // -------------------------------------------------------------------------
  // PHASE 3: EVALUATION & RESULTS VIEW
  // -------------------------------------------------------------------------
  if (phase === 'result' && completedAttempt) {
    const isPendingManual = richAttempt?.evaluationStatus === 'pending_evaluation';

    return (
      <SurfacePanel highContrast={highContrast} className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
              Attempt Submitted · {completedAttempt.submittedAt ? new Date(completedAttempt.submittedAt).toLocaleString() : 'Recorded'}
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              {completedAttempt.testTitle} — Result Summary
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onClose}>
              Back to Tests Dashboard
            </Button>
          </div>
        </div>

        {isPendingManual && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" aria-hidden="true" />
              <span>Pending Manual Evaluation ({richAttempt?.pendingEvaluationCount} descriptive question(s))</span>
            </p>
            <p>
              Objective questions have been automatically graded. Written/descriptive answers are saved safely and marked <strong>pending_evaluation</strong> until an instructor or reviewer scores them.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Obtained Marks</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {richAttempt?.obtainedMarksExact ?? completedAttempt.score} / {completedAttempt.totalMarks}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Percentage</p>
            <p className="font-display text-lg font-bold tabular-nums text-blue-700 dark:text-blue-400">
              {completedAttempt.percentage}%
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Accuracy</p>
            <p className="font-display text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {richAttempt ? `${richAttempt.accuracyPercentage}%` : `${completedAttempt.percentage}%`}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Correct</p>
            <p className="font-display text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {richAttempt?.correctCount ?? '—'}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Incorrect / Neg</p>
            <p className="font-display text-lg font-bold tabular-nums text-red-700 dark:text-red-400">
              {richAttempt
                ? `${richAttempt.incorrectCount}${richAttempt.negativeMarksDeducted > 0 ? ` (-${richAttempt.negativeMarksDeducted})` : ''}`
                : '—'}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Time Taken</p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {richAttempt ? formatCountdown(richAttempt.timeTakenSeconds) : 'Recorded'}
            </p>
          </div>
        </div>

        {richAttempt?.reviewerSummaryNote && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
            <strong>Reviewer Note ({richAttempt.evaluatedByEmail || 'Instructor'}):</strong>{' '}
            {richAttempt.reviewerSummaryNote}
          </div>
        )}

        {richAttempt && richAttempt.results.length > 0 ? (
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Question-by-Question Review ({richAttempt.results.length})
            </h3>
            {richAttempt.results.map((r, idx) => (
              <div
                key={r.questionId}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    Q{idx + 1} · {QUESTION_TYPE_LABELS[r.questionType]}
                    {r.topicName ? ` · ${r.topicName}` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded ${
                        r.status === 'correct' || r.status === 'evaluated'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : r.status === 'incorrect'
                          ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                          : r.status === 'pending_evaluation'
                          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {r.status === 'correct' && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                      {r.status === 'incorrect' && <XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>
                        {r.status.replace('_', ' ')} ({r.marksAwarded}/{r.maxMarks}m)
                      </span>
                    </span>
                    {ttsEnabled && r.explanation && (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onStartAudio(
                              `exp-${r.questionId}`,
                              `Explanation Q${idx + 1}`,
                              `Question ${idx + 1}. ${r.questionText}. Solution explanation: ${r.explanation}`
                            )
                          }
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Listen Explanation</span>
                        </button>
                        {audioStatus === 'playing' && (
                          <button
                            type="button"
                            onClick={onPauseAudio}
                            className="text-xs text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                          >
                            Pause
                          </button>
                        )}
                        {audioStatus === 'paused' && onResumeAudio && (
                          <button
                            type="button"
                            onClick={onResumeAudio}
                            className="text-xs text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                          >
                            Resume
                          </button>
                        )}
                        {(audioStatus === 'playing' || audioStatus === 'paused') && (
                          <button
                            type="button"
                            onClick={onStopAudio}
                            className="text-xs text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                          >
                            Stop
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {r.questionText}
                </p>

                {r.textAnswer && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg">
                    <strong>Your Answer:</strong> {r.textAnswer}
                  </p>
                )}
                {r.numericalAnswer && (
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    <strong>Your Numerical Answer:</strong> {r.numericalAnswer}{' '}
                    {typeof r.expectedNumerical === 'number' && (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        (Expected: {r.expectedNumerical})
                      </span>
                    )}
                  </p>
                )}
                {r.modelAnswer && (
                  <p className="text-xs text-emerald-900 dark:text-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 rounded-lg">
                    <strong>Model Answer Key:</strong> {r.modelAnswer}
                  </p>
                )}
                {r.explanation && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg">
                    <strong>Explanation:</strong> {r.explanation}
                  </p>
                )}
                {r.reviewerComment && (
                  <p className="text-xs text-blue-900 dark:text-blue-200 bg-blue-50/70 dark:bg-blue-950/30 p-2.5 rounded-lg">
                    <strong>Evaluator Comment:</strong> {r.reviewerComment}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Detailed question-level breakdown was recorded for newer submissions; summary score is preserved above.
          </p>
        )}

        <TestResultAdSlot />
      </SurfacePanel>
    );
  }

  // -------------------------------------------------------------------------
  // PHASE 2: ACTIVE ONLINE TEST INTERFACE
  // -------------------------------------------------------------------------
  const activeQuestionsList = viewMode === 'all' ? questions : questions[currentIdx] ? [questions[currentIdx]] : [];
  const primaryActiveQ = questions[currentIdx];

  return (
    <div className="space-y-4">
      {/* Sticky Exam Bar */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
              {testMeta.testType.replace('_', ' ').toUpperCase()} · {selectedLanguage} ·{' '}
              {counts.answered}/{counts.total} Answered
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
              {test.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="timer"
              aria-live="off"
              aria-label={`Remaining time ${formatCountdown(remainingSeconds)}`}
              className={`inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg font-mono text-sm font-bold tabular-nums border ${
                remainingSeconds <= 60
                  ? 'border-red-500 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                  : remainingSeconds <= 300
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100'
              }`}
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>

            <Button
              variant="secondary"
              onClick={() => setViewMode((m) => (m === 'single' ? 'all' : 'single'))}
              aria-label={viewMode === 'single' ? 'Switch to all questions view' : 'Switch to single question view'}
            >
              {viewMode === 'single' ? (
                <>
                  <LayoutList className="w-4 h-4" aria-hidden="true" />
                  <span>All Questions</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                  <span>One by One</span>
                </>
              )}
            </Button>

            <Button
              variant="secondary"
              disabled={savingDraft}
              onClick={() => void syncProgressToServer(true)}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{savingDraft ? 'Saving...' : 'Save Progress'}</span>
            </Button>

            <Button
              variant={mode === 'audio' ? 'audio' : 'primary'}
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(true)}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>Submit Test</span>
            </Button>
          </div>
        </div>

        {draftSyncNote && (
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {draftSyncNote} · Auto-save active (survives page refresh)
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}
      </SurfacePanel>

      {/* Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <SurfacePanel
          highContrast={highContrast}
          as="section"
          ariaLabelledBy="confirm-submit-heading"
          className="border-2 border-blue-700 dark:border-blue-400 space-y-4"
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h3 id="confirm-submit-heading" className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Confirm Test Submission
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Review your question counts before submitting. Once submitted, this attempt cannot be edited.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center text-xs">
            <div className="rounded-lg border border-emerald-300 dark:border-emerald-700 p-2.5">
              <p className="font-mono font-bold text-base text-emerald-700 dark:text-emerald-400 tabular-nums">
                {counts.answered}
              </p>
              <p className="text-slate-600 dark:text-slate-300">Answered</p>
            </div>
            <div className="rounded-lg border border-slate-300 dark:border-slate-700 p-2.5">
              <p className="font-mono font-bold text-base text-slate-900 dark:text-slate-100 tabular-nums">
                {counts.unanswered}
              </p>
              <p className="text-slate-600 dark:text-slate-300">Unanswered</p>
            </div>
            <div className="rounded-lg border border-amber-300 dark:border-amber-700 p-2.5">
              <p className="font-mono font-bold text-base text-amber-700 dark:text-amber-400 tabular-nums">
                {counts.marked}
              </p>
              <p className="text-slate-600 dark:text-slate-300">Marked for Review</p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={submitting} onClick={() => setConfirmSubmitOpen(false)}>
              Resume Test
            </Button>
            <Button
              variant={mode === 'audio' ? 'audio' : 'primary'}
              disabled={submitting}
              onClick={() => void performSubmit(false)}
            >
              <span>{submitting ? 'Submitting & Grading...' : 'Yes, Submit Test Now'}</span>
            </Button>
          </div>
        </SurfacePanel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Question Area */}
        <div className="lg:col-span-8 space-y-4">
          {activeQuestionsList.map((q) => {
            const actualIndex = questions.findIndex((item) => item.id === q.id);
            const qType = q.publicMeta?.questionType ?? 'mcq';
            const resp = responsesMap[q.id];
            const isMarked = Boolean(resp?.markedForReview);
            const qTitleText = q.displayQuestionText || q.questionText;

            return (
              <SurfacePanel key={q.id} highContrast={highContrast} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="space-y-0.5">
                    <span className="text-xs font-mono text-blue-700 dark:text-blue-400">
                      Question {actualIndex + 1} of {questions.length} · {QUESTION_TYPE_LABELS[qType]}
                      {q.publicMeta?.sectionName ? ` · ${q.publicMeta.sectionName}` : ''}
                    </span>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Marks: {q.marks}
                      {q.publicMeta?.topicName ? ` · Topic: ${q.publicMeta.topicName}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {ttsEnabled && (
                      <>
                        <Button
                          variant={mode === 'audio' ? 'audio' : 'secondary'}
                          onClick={() => handleReadQuestionAloud(q, actualIndex)}
                          aria-label={`Read Question ${actualIndex + 1} aloud`}
                        >
                          <Volume2 className="w-4 h-4" aria-hidden="true" />
                          <span>Read Question &amp; Options</span>
                        </Button>
                        {audioStatus === 'playing' && (
                          <Button variant="secondary" onClick={onPauseAudio} aria-label="Pause reading">
                            <Pause className="w-4 h-4" aria-hidden="true" />
                            <span>Pause</span>
                          </Button>
                        )}
                        {audioStatus === 'paused' && onResumeAudio && (
                          <Button variant="audio" onClick={onResumeAudio} aria-label="Resume reading">
                            <Play className="w-4 h-4" aria-hidden="true" />
                            <span>Resume</span>
                          </Button>
                        )}
                        {(audioStatus === 'playing' || audioStatus === 'paused') && (
                          <Button variant="secondary" onClick={onStopAudio} aria-label="Stop reading">
                            <Square className="w-4 h-4" aria-hidden="true" />
                            <span>Stop</span>
                          </Button>
                        )}
                      </>
                    )}
                    <Button
                      variant={isMarked ? 'primary' : 'secondary'}
                      onClick={() => handleToggleReview(q.id)}
                      aria-pressed={isMarked}
                    >
                      <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isMarked ? 'Marked' : 'Mark for Review'}</span>
                    </Button>
                  </div>
                </div>

                {/* Question Prompt & Optional Diagram */}
                <div className="space-y-3">
                  <p className="text-base font-semibold text-slate-900 dark:text-slate-50 leading-relaxed">
                    {qTitleText}
                  </p>

                  {q.publicMeta?.diagramAssetId && (
                    <figure className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50 dark:bg-slate-950 space-y-2">
                      <img
                        src={`/api/files/${encodeURIComponent(q.publicMeta.diagramAssetId)}`}
                        alt={q.publicMeta.diagramCaption || `Diagram for Question ${actualIndex + 1}`}
                        className="max-h-72 rounded object-contain mx-auto"
                      />
                      {q.publicMeta.diagramCaption && (
                        <figcaption className="text-xs text-center text-slate-600 dark:text-slate-300">
                          {q.publicMeta.diagramCaption}
                        </figcaption>
                      )}
                    </figure>
                  )}
                </div>

                {/* Question Input Controls by Type */}
                {(qType === 'mcq' || qType === 'true_false') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label={`Options for question ${actualIndex + 1}`}>
                    {q.options.map((opt, oIdx) => {
                      const chosen = resp?.selectedOptionIndex === oIdx;
                      return (
                        <button
                          key={`${q.id}-opt-${oIdx}`}
                          type="button"
                          role="radio"
                          aria-checked={chosen}
                          onClick={() =>
                            updateQuestionResponse(q.id, (prev) => ({
                              ...prev,
                              selectedOptionIndex: oIdx,
                            }))
                          }
                          className={`min-h-12 px-4 py-3 rounded-xl border text-left text-sm cursor-pointer transition-colors flex items-center gap-3 ${
                            chosen
                              ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100 font-semibold'
                              : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-mono shrink-0 ${
                              chosen
                                ? 'border-blue-700 bg-blue-700 text-white'
                                : 'border-slate-400 dark:border-slate-600'
                            }`}
                          >
                            {String.fromCharCode(65 + oIdx)}
                          </span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {qType === 'multiple_select' && (
                  <div className="space-y-2" role="group" aria-label={`Multiple select options for question ${actualIndex + 1}`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Select all correct options:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, oIdx) => {
                        const selectedSet = new Set(resp?.selectedOptionIndices ?? []);
                        const chosen = selectedSet.has(oIdx);
                        return (
                          <button
                            key={`${q.id}-msq-${oIdx}`}
                            type="button"
                            aria-pressed={chosen}
                            onClick={() =>
                              updateQuestionResponse(q.id, (prev) => {
                                const next = new Set(prev.selectedOptionIndices ?? []);
                                if (next.has(oIdx)) next.delete(oIdx);
                                else next.add(oIdx);
                                return {
                                  ...prev,
                                  selectedOptionIndices: Array.from(next).sort((a, b) => a - b),
                                };
                              })
                            }
                            className={`min-h-12 px-4 py-3 rounded-xl border text-left text-sm cursor-pointer flex items-center gap-3 ${
                              chosen
                                ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100 font-semibold'
                                : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded border flex items-center justify-center text-xs shrink-0 ${
                                chosen
                                  ? 'border-blue-700 bg-blue-700 text-white'
                                  : 'border-slate-400 dark:border-slate-600'
                              }`}
                            >
                              {chosen ? '✓' : String.fromCharCode(65 + oIdx)}
                            </span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {qType === 'numerical' && (
                  <div className="space-y-1.5 max-w-sm">
                    <label
                      htmlFor={`num-${q.id}`}
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Enter Numerical Answer
                    </label>
                    <input
                      id={`num-${q.id}`}
                      type="number"
                      step="any"
                      value={resp?.numericalAnswer ?? ''}
                      onChange={(e) =>
                        updateQuestionResponse(q.id, (prev) => ({
                          ...prev,
                          numericalAnswer: e.target.value,
                        }))
                      }
                      placeholder="e.g. 9.8"
                      className="w-full min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                )}

                {(qType === 'very_short' || qType === 'short' || qType === 'long' || qType === 'diagram') && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`txt-${q.id}`}
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Written Response ({QUESTION_TYPE_LABELS[qType]} — Saved for Manual Evaluation)
                    </label>
                    <textarea
                      id={`txt-${q.id}`}
                      rows={qType === 'long' ? 6 : qType === 'short' || qType === 'diagram' ? 4 : 2}
                      value={resp?.textAnswer ?? ''}
                      onChange={(e) =>
                        updateQuestionResponse(q.id, (prev) => ({
                          ...prev,
                          textAnswer: e.target.value,
                        }))
                      }
                      placeholder="Write your clear, structured response..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {/* Question Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => handleClearResponse(q.id)}
                    >
                      <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Clear Answer</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => void syncProgressToServer(true)}
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save Answer</span>
                    </Button>
                  </div>

                  {viewMode === 'single' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        disabled={actualIndex <= 0}
                        onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                      >
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        <span>Previous</span>
                      </Button>
                      <Button
                        variant={mode === 'audio' ? 'audio' : 'primary'}
                        disabled={actualIndex >= questions.length - 1}
                        onClick={() => {
                          void syncProgressToServer(false);
                          setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
                        }}
                      >
                        <span>Save &amp; Next</span>
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </SurfacePanel>
            );
          })}

          {/* Explicit Opt-in Audio / Voice Answer Console (Helpful in Audio Mode & Keyboard Accessibility) */}
          {primaryActiveQ && (mode === 'audio' || ttsEnabled) && (
            <SurfacePanel highContrast={highContrast} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Accessible Audio &amp; Opt-In Voice Answer Control
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Microphone never starts automatically. Click below or type commands like &ldquo;Option A&rdquo;, &ldquo;Next&rdquo;, &ldquo;Repeat&rdquo;, or &ldquo;Clear&rdquo;.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => handleReadQuestionAloud(primaryActiveQ, currentIdx)}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Repeat Question</span>
                  </Button>
                  <Button
                    variant={voiceListening ? 'audio' : 'secondary'}
                    onClick={() => handleExplicitVoiceAnswerCapture(primaryActiveQ)}
                    aria-pressed={voiceListening}
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{voiceListening ? 'Listening...' : 'Voice Select Answer'}</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  aria-label="Accessible voice or keyboard test command"
                  value={voiceTextCommand}
                  onChange={(e) => setVoiceTextCommand(e.target.value)}
                  placeholder='Type command: "Option B", "Next", "Mark", "Clear"'
                  className="flex-1 min-w-[200px] min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    applySpokenOrTypedAnswer(voiceTextCommand, primaryActiveQ);
                    setVoiceTextCommand('');
                  }}
                >
                  Apply Command
                </Button>
              </div>
              {voiceFeedback && (
                <p role="status" className="text-xs text-teal-800 dark:text-teal-300 font-medium">
                  {voiceFeedback}
                </p>
              )}
            </SurfacePanel>
          )}
        </div>

        {/* Question Navigation Palette Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Question Palette ({questions.length})
            </h3>

            <div className="grid grid-cols-5 gap-2" role="navigation" aria-label="Question number navigation">
              {questions.map((q, idx) => {
                const qType = q.publicMeta?.questionType ?? 'mcq';
                const resp = responsesMap[q.id];
                const answered = isResponseAnswered(resp, qType);
                const marked = Boolean(resp?.markedForReview);
                const isCurrent = viewMode === 'single' && idx === currentIdx;

                let paletteStyle =
                  'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200';
                let statusText = 'Unanswered';

                if (answered && marked) {
                  paletteStyle =
                    'border-indigo-600 bg-indigo-100 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 font-bold';
                  statusText = 'Answered and Marked for Review';
                } else if (marked) {
                  paletteStyle =
                    'border-amber-500 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 font-bold';
                  statusText = 'Marked for Review';
                } else if (answered) {
                  paletteStyle =
                    'border-emerald-600 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-bold';
                  statusText = 'Answered';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setViewMode('single');
                    }}
                    aria-label={`Question ${idx + 1}: ${statusText}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`min-h-11 rounded-lg border text-xs font-mono cursor-pointer flex items-center justify-center relative ${paletteStyle} ${
                      isCurrent ? 'ring-2 ring-blue-700 dark:ring-blue-400' : ''
                    }`}
                  >
                    <span>{idx + 1}</span>
                    {marked && (
                      <Bookmark className="w-2.5 h-2.5 absolute top-1 right-1" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500 inline-block" aria-hidden="true" />
                <span>Answered ({counts.answered})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-400 inline-block" aria-hidden="true" />
                <span>Unanswered ({counts.unanswered})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-500 inline-block" aria-hidden="true" />
                <span>Marked ({counts.marked})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-indigo-500 inline-block" aria-hidden="true" />
                <span>Ans + Review</span>
              </div>
            </div>
          </SurfacePanel>
        </aside>
      </div>
    </div>
  );
}
