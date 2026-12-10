import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Copy,
  FileText,
  Flag,
  HelpCircle,
  History,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  clearStudentAiConversations,
  createStudentBookmark,
  deleteStudentAiConversation,
  fetchAiServiceStatus,
  fetchStudentAiConversations,
  reportAiResponseIssue,
  requestAiTeacherAssist,
  type AiServiceStatusResponse,
} from '../../services/apiClient.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from '../../services/voiceRecognitionBridge.ts';
import {
  buildSelectedQuestionPayload,
  getFollowUpInstruction,
} from '../../shared/domain/aiTeacher.ts';
import { prepareSpeechSegments, type SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import type {
  AcademicStream,
  Chapter,
  ClassLevel,
  DifficultyLevel,
  EducationBoard,
  LearningMode,
  PdfDocument,
  PyqQuestion,
  StudyNote,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import type { AccessibilityPreferences, AudioSourceType } from '../../shared/types/accessibility.ts';
import type {
  AiAcademicContext,
  AiChatMessage,
  AiConversationRecord,
  AiExplanationLevel,
  AiFollowUpIntent,
  AiLanguage,
  AiNotesFormat,
  AiPracticeQuestionType,
  AiToolMode,
} from '../../shared/types/ai.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

interface AiStudyAssistantProps {
  mode: LearningMode;
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  notes: StudyNote[];
  pdfDocuments?: PdfDocument[];
  pyqs: PyqQuestion[];
  selectedBoardId: string;
  selectedClass: ClassLevel;
  selectedStreamId: string;
  initialSubjectId?: string;
  initialChapterId?: string;
  initialMaterialContext?: {
    title: string;
    text: string;
    toolMode?: AiToolMode;
  } | null;
  initialQuestionContext?: PyqQuestion | null;
  audioState: CoordinatedAudioState;
  onSelectBoard?: (boardId: string) => void;
  onSelectClass?: (level: ClassLevel) => void;
  onSelectStream?: (streamId: string) => void;
  onStartAudio: (
    id: string,
    title?: string,
    text?: string,
    audioUrl?: string,
    sourceType?: AudioSourceType,
    segments?: SpeechSegment[]
  ) => void;
  onPauseAudio: () => void;
  onResumeAudio?: () => void;
  onStopAudio: () => void;
  onOpenProfile: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

const TOOL_TABS: Array<{ id: AiToolMode; label: string; description: string }> = [
  { id: 'chat', label: 'AI Teacher Chat', description: 'Interactive Q&A & follow-ups' },
  { id: 'concept_explainer', label: 'Concept Explainer', description: 'Definition, steps & summary' },
  { id: 'notes_generator', label: 'Notes Generator', description: 'Short, revision & formula sheets' },
  { id: 'question_explainer', label: 'Question Explainer', description: 'PYQ & step-by-step solutions' },
  { id: 'doubt_solver', label: 'Doubt Solver', description: 'Text, pasted or image doubts' },
  { id: 'practice_generator', label: 'Practice Generator', description: 'AI practice questions' },
];

const NOTES_FORMATS: Array<{ id: AiNotesFormat; label: string }> = [
  { id: 'short_notes', label: 'Short Notes' },
  { id: 'detailed_notes', label: 'Detailed Notes' },
  { id: 'one_page_revision', label: 'One-Page Revision Notes' },
  { id: 'important_definitions', label: 'Important Definitions' },
  { id: 'formula_sheet', label: 'Formula Sheet' },
  { id: 'key_points', label: 'Key Points' },
];

const PRACTICE_TYPES: Array<{ id: AiPracticeQuestionType; label: string }> = [
  { id: 'mcq', label: 'MCQ' },
  { id: 'very_short', label: 'Very Short Answer' },
  { id: 'short', label: 'Short Answer' },
  { id: 'long', label: 'Long Answer' },
  { id: 'numerical', label: 'Numerical' },
  { id: 'conceptual', label: 'Conceptual' },
];

export function AiStudyAssistant({
  mode,
  prefs,
  highContrast,
  boards,
  streams,
  subjects,
  chapters,
  topics,
  notes,
  pdfDocuments = [],
  pyqs,
  selectedBoardId,
  selectedClass,
  selectedStreamId,
  initialSubjectId,
  initialChapterId,
  initialMaterialContext,
  initialQuestionContext,
  audioState,
  onSelectBoard,
  onSelectClass,
  onSelectStream,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onOpenProfile,
  onAnnounce,
}: AiStudyAssistantProps) {
  const { user, getFreshToken } = useAuth();

  const [aiStatus, setAiStatus] = useState<AiServiceStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [toolMode, setToolMode] = useState<AiToolMode>(
    initialQuestionContext
      ? 'question_explainer'
      : initialMaterialContext?.toolMode ?? (initialMaterialContext ? 'doubt_solver' : 'chat')
  );
  const [subjectId, setSubjectId] = useState<string>(initialSubjectId || subjects[0]?.id || '');
  const [chapterId, setChapterId] = useState<string>(initialChapterId || '');
  const [topicId, setTopicId] = useState<string>('');
  const [language, setLanguage] = useState<AiLanguage>(
    prefs.speechLanguage === 'hi-IN' ? 'hi' : 'en'
  );
  const [explanationLevel, setExplanationLevel] = useState<AiExplanationLevel>('standard');
  const [notesFormat, setNotesFormat] = useState<AiNotesFormat>('short_notes');
  const [practiceType, setPracticeType] = useState<AiPracticeQuestionType>('mcq');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');

  const [selectedPyqId, setSelectedPyqId] = useState<string>(initialQuestionContext?.id || '');
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [pastedMaterial, setPastedMaterial] = useState<string>(initialMaterialContext?.text || '');

  const [promptInput, setPromptInput] = useState<string>('');
  const [imagePreview, setImagePreview] = useState<{
    fileName: string;
    mimeType: string;
    base64Data: string;
    dataUrl: string;
  } | null>(null);

  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [localMessages, setLocalMessages] = useState<AiChatMessage[]>([]);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [lastFailedRequest, setLastFailedRequest] = useState<{
    prompt: string;
    tool: AiToolMode;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string>('');
  const [bookmarkedMsgIds, setBookmarkedMsgIds] = useState<Record<string, boolean>>({});
  const [reportingMsgId, setReportingMsgId] = useState<string>('');
  const [reportReason, setReportReason] = useState<string>('');
  const [reportNotice, setReportNotice] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Voice recognition for explicit microphone doubt entry (never auto-starts)
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string>('');

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialSubjectId) setSubjectId(initialSubjectId);
  }, [initialSubjectId]);

  useEffect(() => {
    if (initialChapterId) setChapterId(initialChapterId);
  }, [initialChapterId]);

  useEffect(() => {
    if (initialMaterialContext?.text) {
      setPastedMaterial(initialMaterialContext.text);
      setToolMode(initialMaterialContext.toolMode ?? 'doubt_solver');
    }
  }, [initialMaterialContext]);

  useEffect(() => {
    if (initialQuestionContext) {
      setSelectedPyqId(initialQuestionContext.id);
      setToolMode('question_explainer');
    }
  }, [initialQuestionContext]);

  useEffect(() => {
    fetchAiServiceStatus()
      .then((res) => {
        setAiStatus(res);
        setStatusError(null);
      })
      .catch((err: unknown) => {
        setStatusError(err instanceof Error ? err.message : 'Unable to check AI service status.');
      });
  }, []);

  const loadConversations = useCallback(async () => {
    if (!user) {
      setConversations([]);
      return;
    }
    try {
      const token = await getFreshToken();
      if (!token) return;
      const res = await fetchStudentAiConversations(token);
      setConversations(res.conversations);
    } catch {
      // Ignore silent history fetch error until user triggers action
    }
  }, [user, getFreshToken]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopExplicitVoiceRecognition();
    };
  }, []);

  const filteredChapters = useMemo(() => {
    if (!subjectId) return chapters;
    return chapters.filter((c) => c.subjectId === subjectId);
  }, [chapters, subjectId]);

  const filteredTopics = useMemo(() => {
    if (!chapterId) return [];
    return topics.filter((t) => t.chapterId === chapterId);
  }, [topics, chapterId]);

  const filteredPyqs = useMemo(() => {
    return pyqs.filter((q) => {
      if (chapterId && q.chapterId === chapterId) return true;
      if (!chapterId && subjectId && q.subjectId === subjectId) return true;
      return !subjectId && !chapterId;
    });
  }, [pyqs, subjectId, chapterId]);

  const filteredNotes = useMemo(() => {
    return notes.filter((n) => {
      if (chapterId && n.chapterId === chapterId) return true;
      if (!chapterId && subjectId && n.subjectId === subjectId) return true;
      return !subjectId && !chapterId;
    });
  }, [notes, subjectId, chapterId]);

  const activeBoard = boards.find((b) => b.id === selectedBoardId);
  const activeStream = streams.find((s) => s.id === selectedStreamId);
  const activeSubject = subjects.find((s) => s.id === subjectId);
  const activeChapter = chapters.find((c) => c.id === chapterId);
  const activeTopic = topics.find((t) => t.id === topicId);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;
  const displayedMessages = activeConversation ? activeConversation.messages : localMessages;

  const buildCurrentContext = (): AiAcademicContext => ({
    boardId: selectedBoardId,
    boardName: activeBoard?.name || activeBoard?.code || selectedBoardId,
    classLevel: selectedClass,
    streamId: selectedStreamId,
    streamName: activeStream?.name,
    subjectId: subjectId || undefined,
    subjectName: activeSubject?.name,
    chapterId: chapterId || undefined,
    chapterTitle: activeChapter ? `Ch ${activeChapter.chapterNumber}: ${activeChapter.title}` : undefined,
    topicId: topicId || undefined,
    topicTitle: activeTopic?.title,
    language,
    explanationLevel,
  });

  const handleImageSelect = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setRequestError('Please upload a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setRequestError('Image must be 3 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64Data = dataUrl.split(',')[1] || '';
      if (!base64Data) {
        setRequestError('Unable to read image file.');
        return;
      }
      setImagePreview({
        fileName: file.name,
        mimeType: file.type,
        base64Data,
        dataUrl,
      });
      setRequestError(null);
      onAnnounce(`Attached doubt image ${file.name}.`, 'navigation');
    };
    reader.readAsDataURL(file);
  };

  const submitToAiTeacher = async (customPrompt?: string, overrideTool?: AiToolMode) => {
    if (busy) return;
    const token = await getFreshToken();
    if (!token) {
      onAnnounce('Please sign in to ask AI Teacher.', 'navigation');
      onOpenProfile();
      return;
    }

    const effectiveTool = overrideTool ?? toolMode;
    const rawPrompt = (customPrompt ?? promptInput).trim();
    const chosenPyq = filteredPyqs.find((q) => q.id === selectedPyqId);
    const chosenNote = filteredNotes.find((n) => n.id === selectedNoteId);
    const selectedMaterial =
      pastedMaterial.trim() || chosenNote?.contentMarkdown || undefined;

    let finalPrompt = rawPrompt;
    if (!finalPrompt) {
      if (effectiveTool === 'notes_generator') {
        finalPrompt = `Create ${notesFormat.replace(/_/g, ' ')} for ${
          activeChapter?.title || activeSubject?.name || `Class ${selectedClass}`
        }.`;
      } else if (effectiveTool === 'practice_generator') {
        finalPrompt = `Generate ${difficulty} ${practiceType.replace(/_/g, ' ')} practice questions for ${
          activeTopic?.title || activeChapter?.title || activeSubject?.name || 'this topic'
        }.`;
      } else if (effectiveTool === 'question_explainer' && chosenPyq) {
        finalPrompt = 'Explain this question, its solution steps, and the final answer clearly.';
      } else if (effectiveTool === 'doubt_solver' && imagePreview) {
        finalPrompt = 'Solve and explain the question shown in the attached image.';
      } else {
        setRequestError('Please enter a concept, question, or doubt first.');
        return;
      }
    }

    setBusy(true);
    setRequestError(null);
    setLastFailedRequest(null);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await requestAiTeacherAssist(
        token,
        {
          toolMode: effectiveTool,
          prompt: finalPrompt,
          context: buildCurrentContext(),
          conversationId: activeConversationId || undefined,
          notesFormat: effectiveTool === 'notes_generator' ? notesFormat : undefined,
          practiceType: effectiveTool === 'practice_generator' ? practiceType : undefined,
          difficulty: effectiveTool === 'practice_generator' ? difficulty : undefined,
          selectedQuestion: chosenPyq
            ? buildSelectedQuestionPayload('pyq', chosenPyq)
            : undefined,
          selectedMaterialText: selectedMaterial,
          imageBase64: effectiveTool === 'doubt_solver' ? imagePreview?.base64Data : undefined,
          imageMimeType: effectiveTool === 'doubt_solver' ? imagePreview?.mimeType : undefined,
        },
        controller.signal
      );

      setConversations((prev) => [
        res.conversation,
        ...prev.filter((c) => c.id !== res.conversation.id),
      ]);
      setActiveConversationId(res.conversation.id);
      setLocalMessages([]);
      setRemainingQuota(res.remainingQuotaToday);
      if (!customPrompt) setPromptInput('');
      setImagePreview(null);

      onAnnounce('AI Teacher response ready.', 'navigation');

      if (prefs.ttsEnabled && prefs.aiVoiceRepliesEnabled && prefs.autoSpeakAiReplies) {
        const latestTeacherMsg = [...res.conversation.messages]
          .reverse()
          .find((m) => m.role === 'assistant');
        if (latestTeacherMsg) {
          handleSpeakMessage(latestTeacherMsg);
        }
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setRequestError('AI request canceled.');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach AI Teacher.';
        setRequestError(msg);
        setLastFailedRequest({ prompt: finalPrompt, tool: effectiveTool });
        onAnnounce(`AI Teacher error: ${msg}`, 'critical');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitToAiTeacher();
  };

  const handleFollowUp = (intent: AiFollowUpIntent) => {
    const prompt = getFollowUpInstruction(intent, language);
    void submitToAiTeacher(prompt, 'chat');
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveConversationId('');
    setLocalMessages([]);
    setRequestError(null);
    setReportNotice('');
    onAnnounce('Started a new AI Teacher conversation.', 'navigation');
  };

  const handleDeleteConversation = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    await deleteStudentAiConversation(token, id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId('');
      setLocalMessages([]);
    }
    onAnnounce('Deleted conversation from history.', 'navigation');
  };

  const handleClearAllConversations = async () => {
    const token = await getFreshToken();
    if (!token) return;
    await clearStudentAiConversations(token);
    setConversations([]);
    setActiveConversationId('');
    setLocalMessages([]);
    setConfirmClearAll(false);
    onAnnounce('Cleared all AI Teacher chat history.', 'navigation');
  };

  const handleSpeakMessage = (msg: AiChatMessage) => {
    const textToRead = msg.responseMeta?.spokenSummary || msg.text;
    const segments = prepareSpeechSegments(textToRead, {
      title: 'AI Teacher Response',
      preferredLang: language === 'hi' ? 'hi-IN' : 'en-IN',
      mode: prefs.readingPreference,
    });
    onStartAudio(
      `ai-msg-${msg.id}`,
      'AI Teacher Response',
      textToRead,
      undefined,
      'explanation',
      segments
    );
  };

  const handleCopyMessage = async (msg: AiChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      onAnnounce('Copied AI response to clipboard.', 'navigation');
      window.setTimeout(() => setCopiedId(''), 2200);
    } catch {
      setRequestError('Clipboard copy failed in this browser.');
    }
  };

  const handleBookmarkMessage = async (msg: AiChatMessage) => {
    const token = await getFreshToken();
    if (!token) {
      onAnnounce('Sign in to bookmark AI explanations.', 'navigation');
      onOpenProfile();
      return;
    }
    try {
      const firstLine = msg.text.split('\n').find((l) => l.trim()) || 'AI Teacher Explanation';
      await createStudentBookmark(token, {
        resourceType: 'ai_explanation',
        resourceId: msg.id,
        title: `AI Teacher: ${firstLine.replace(/^#+\s*/, '').slice(0, 80)}`,
        subjectId: subjectId || undefined,
        chapterId: chapterId || undefined,
        topicId: topicId || undefined,
        subjectName: activeSubject?.name,
        chapterTitle: activeChapter ? `Ch ${activeChapter.chapterNumber}: ${activeChapter.title}` : undefined,
        snippet: msg.text.slice(0, 220),
      });
      setBookmarkedMsgIds((prev) => ({ ...prev, [msg.id]: true }));
      onAnnounce('Saved AI Teacher explanation to your bookmarks.', 'navigation');
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : 'Unable to bookmark AI explanation.');
    }
  };

  const handleSubmitReport = async (msg: AiChatMessage) => {
    const token = await getFreshToken();
    if (!token || reportReason.trim().length < 4) return;
    const prevQuestion =
      displayedMessages
        .slice(
          0,
          Math.max(
            0,
            displayedMessages.findIndex((m) => m.id === msg.id)
          )
        )
        .reverse()
        .find((m) => m.role === 'student')?.text || '';

    await reportAiResponseIssue(token, {
      conversationId: activeConversationId || undefined,
      messageId: msg.id,
      reason: reportReason.trim(),
      questionExcerpt: prevQuestion,
      responseExcerpt: msg.text,
    });
    setReportingMsgId('');
    setReportReason('');
    setReportNotice('Response flagged for Administrator review. Thank you for helping keep content accurate.');
    onAnnounce('Reported AI response for admin review.', 'navigation');
  };

  const handleToggleVoiceDoubt = () => {
    if (voiceListening) {
      stopExplicitVoiceRecognition();
      setVoiceListening(false);
      setVoiceFeedback('Microphone stopped.');
      return;
    }
    if (!prefs.speechRecognitionEnabled) {
      setVoiceFeedback('Speech Recognition microphone input is turned OFF in Settings.');
      onAnnounce('Speech Recognition is turned OFF in Settings.', 'navigation');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setVoiceFeedback('Voice input is not supported in this browser. Type your doubt below.');
      return;
    }
    onStopAudio();
    setVoiceListening(true);
    setVoiceFeedback('Listening for your doubt...');
    void startExplicitVoiceRecognition({
      language: language === 'hi' ? 'hi-IN' : 'en-IN',
      onStatusChange: (statusMsg) => {
        setVoiceFeedback(statusMsg);
      },
      onResult: (transcript) => {
        setVoiceListening(false);
        setPromptInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setVoiceFeedback(`Captured voice doubt: "${transcript}"`);
        onAnnounce('Captured voice question. Review or press Send.', 'navigation');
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

  const accentBorder =
    mode === 'audio'
      ? 'border-teal-300 dark:border-teal-800'
      : 'border-blue-200 dark:border-blue-900';

  return (
    <div className="space-y-6">
      {/* Header & Server Availability Notice */}
      <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="ai-teacher-heading" className={`space-y-4 ${accentBorder}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Personalized AI Teacher · {language === 'hi' ? 'हिन्दी' : 'English'} · Class {selectedClass}
            </p>
            <h2 id="ai-teacher-heading" className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50">
              VidyaSetu AI Study Assistant
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Ask concepts, generate revision notes, solve image or text doubts, and practice questions grounded in your board syllabus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {remainingQuota !== null && (
              <span className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                Quota today: {remainingQuota} left
              </span>
            )}
            <Button variant="secondary" onClick={handleNewChat}>
              <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
              <span>New Chat</span>
            </Button>
          </div>
        </div>

        {/* Service configuration / Admin disable notice */}
        {statusError && (
          <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-900 dark:text-red-200">
            {statusError}
          </div>
        )}
        {aiStatus && !aiStatus.aiEnabled && (
          <div role="status" className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>The AI Study Assistant is currently disabled by an administrator.</span>
          </div>
        )}
        {aiStatus && aiStatus.aiEnabled && !aiStatus.configured && (
          <div role="status" className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Live AI Provider Configuration Required</p>
              <p className="mt-0.5">
                Server environment variable <code>GROQ_API_KEY</code> is not set yet. Configure it in <code>.env.local</code> or Vercel Environment Variables to activate live AI responses.
              </p>
            </div>
          </div>
        )}

        {/* Academic Context Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label htmlFor="ai-board-select" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Education Board
            </label>
            <select
              id="ai-board-select"
              value={selectedBoardId}
              onChange={(e) => onSelectBoard?.(e.target.value)}
              className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ai-class-select" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Class &amp; Stream
            </label>
            <div className="flex gap-1.5">
              <select
                id="ai-class-select"
                value={selectedClass}
                onChange={(e) => onSelectClass?.(Number(e.target.value) as ClassLevel)}
                className="min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value={10}>Class 10</option>
                <option value={12}>Class 12</option>
              </select>
              <select
                aria-label="Academic stream"
                value={selectedStreamId}
                onChange={(e) => onSelectStream?.(e.target.value)}
                className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ai-subject-select" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Subject &amp; Chapter
            </label>
            <div className="flex gap-1.5">
              <select
                id="ai-subject-select"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setChapterId('');
                  setTopicId('');
                }}
                className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select Chapter"
                value={chapterId}
                onChange={(e) => {
                  setChapterId(e.target.value);
                  setTopicId('');
                }}
                className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">All Chapters</option>
                {filteredChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Ch {c.chapterNumber}: {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ai-language-select" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Language &amp; Depth
            </label>
            <div className="flex gap-1.5">
              <select
                id="ai-language-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value === 'hi' ? 'hi' : 'en')}
                className="min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </select>
              <select
                aria-label="Explanation depth level"
                value={explanationLevel}
                onChange={(e) => setExplanationLevel(e.target.value as AiExplanationLevel)}
                className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="very_simple">Very Simple</option>
                <option value="standard">Standard</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
          </div>
        </div>

        {/* Optional Topic selector when chapter is selected */}
        {filteredTopics.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="ai-topic-select" className="font-semibold text-slate-700 dark:text-slate-300">
              Topic focus:
            </label>
            <select
              id="ai-topic-select"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">All Topics in Chapter</option>
              {filteredTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Tool Selector */}
        <nav aria-label="AI Study Tools" className="flex flex-wrap gap-2 pt-1">
          {TOOL_TABS.map((t) => {
            const disabled = aiStatus ? !aiStatus.enabledTools[t.id] : false;
            const selected = toolMode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setToolMode(t.id);
                  onAnnounce(`Switched AI tool to ${t.label}.`, 'navigation');
                }}
                aria-pressed={selected}
                className={`min-h-11 px-3 py-2 rounded-lg text-left text-xs border transition-colors cursor-pointer disabled:opacity-40 ${
                  selected
                    ? mode === 'audio'
                      ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-400 dark:text-slate-950 font-semibold'
                      : 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 font-semibold'
                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="block font-semibold">{t.label}</span>
                <span className="block text-[11px] opacity-80">{t.description}</span>
              </button>
            );
          })}
        </nav>
      </SurfacePanel>

      {/* Sign-in gate notice when visitor is not authenticated */}
      {!user && (
        <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="ai-signin-heading" className="space-y-3">
          <h3 id="ai-signin-heading" className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
            Sign in with your Student Account to use AI Teacher
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            AI conversations, image doubts, and study progress personalization are private to your authenticated student account.
          </p>
          <Button variant="primary" onClick={onOpenProfile}>
            <UserCheck className="w-4 h-4" aria-hidden="true" />
            <span>Open Student Sign-In</span>
          </Button>
        </SurfacePanel>
      )}

      {user && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Conversation History Sidebar */}
          <aside className="lg:col-span-4 space-y-3">
            <SurfacePanel highContrast={highContrast} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <History className="w-4 h-4" aria-hidden="true" />
                  <span>Conversation History ({conversations.length})</span>
                </h3>
                {conversations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="text-xs text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {confirmClearAll && (
                <div role="alertdialog" aria-label="Confirm clearing chat history" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-2.5 space-y-2 text-xs">
                  <p className="text-red-900 dark:text-red-200">
                    Delete all saved AI Teacher conversations?
                  </p>
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => void handleClearAllConversations()}>
                      Confirm Clear
                    </Button>
                    <Button variant="secondary" onClick={() => setConfirmClearAll(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {conversations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No saved AI conversations yet. Ask your first question to start a history thread.
                </p>
              ) : (
                <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {conversations.map((conv) => {
                    const active = conv.id === activeConversationId;
                    return (
                      <li
                        key={conv.id}
                        className={`rounded-lg border p-2.5 text-xs flex items-start justify-between gap-2 ${
                          active
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-400'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveConversationId(conv.id)}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {conv.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Class {conv.context.classLevel} · {conv.messages.length} messages
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversation(conv.id)}
                          aria-label={`Delete conversation ${conv.title}`}
                          className="p-1 text-slate-500 hover:text-red-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SurfacePanel>

            {/* Grounding Snapshot */}
            <SurfacePanel highContrast={highContrast} className="space-y-2 text-xs">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Verified Material Available</span>
              </h3>
              <p className="text-slate-600 dark:text-slate-300">
                Notes: <strong>{filteredNotes.length}</strong> · PDFs/OCR:{' '}
                <strong>{pdfDocuments.length}</strong> · Verified PYQs:{' '}
                <strong>{filteredPyqs.length}</strong>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Responses prefer verified VidyaSetu content and clearly label general knowledge or AI-generated study aids.
              </p>
            </SurfacePanel>
          </aside>

          {/* Main Teacher Workspace & Prompt Composer */}
          <div className="lg:col-span-8 space-y-4">
            {/* Tool-specific options panel */}
            {toolMode === 'notes_generator' && (
              <SurfacePanel highContrast={highContrast} className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  AI Notes Format (Labeled AI-Generated until admin review)
                </p>
                <div className="flex flex-wrap gap-2">
                  {NOTES_FORMATS.map((nf) => (
                    <button
                      key={nf.id}
                      type="button"
                      onClick={() => setNotesFormat(nf.id)}
                      className={`min-h-10 px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                        notesFormat === nf.id
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 font-semibold'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {nf.label}
                    </button>
                  ))}
                </div>
              </SurfacePanel>
            )}

            {toolMode === 'practice_generator' && (
              <SurfacePanel highContrast={highContrast} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ai-practice-type" className="block text-xs font-semibold mb-1">
                    Question Type
                  </label>
                  <select
                    id="ai-practice-type"
                    value={practiceType}
                    onChange={(e) => setPracticeType(e.target.value as AiPracticeQuestionType)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    {PRACTICE_TYPES.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-practice-diff" className="block text-xs font-semibold mb-1">
                    Difficulty Level
                  </label>
                  <select
                    id="ai-practice-diff"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                    className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </SurfacePanel>
            )}

            {toolMode === 'question_explainer' && (
              <SurfacePanel highContrast={highContrast} className="space-y-2">
                <label htmlFor="ai-pyq-select" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Select Published PYQ to Explain (or paste your own question below)
                </label>
                <select
                  id="ai-pyq-select"
                  value={selectedPyqId}
                  onChange={(e) => setSelectedPyqId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">-- Choose a verified PYQ --</option>
                  {filteredPyqs.map((q) => (
                    <option key={q.id} value={q.id}>
                      [{q.examYear} · {q.marks}m] {q.questionText.slice(0, 90)}
                    </option>
                  ))}
                </select>
              </SurfacePanel>
            )}

            {toolMode === 'doubt_solver' && (
              <SurfacePanel highContrast={highContrast} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ai-ref-note" className="block text-xs font-semibold mb-1">
                      Optional Study Note Reference
                    </label>
                    <select
                      id="ai-ref-note"
                      value={selectedNoteId}
                      onChange={(e) => setSelectedNoteId(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="">None selected</option>
                      {filteredNotes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="ai-image-upload" className="block text-xs font-semibold mb-1">
                      Upload Doubt Photo (PNG/JPEG/WebP, max 3 MB)
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-2 min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                        <ImagePlus className="w-4 h-4" aria-hidden="true" />
                        <span>{imagePreview ? imagePreview.fileName : 'Choose Image'}</span>
                        <input
                          id="ai-image-upload"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={aiStatus ? !aiStatus.allowImageDoubts : false}
                          onChange={(e) => handleImageSelect(e.target.files?.[0])}
                          className="sr-only"
                        />
                      </label>
                      {imagePreview && (
                        <button
                          type="button"
                          onClick={() => setImagePreview(null)}
                          aria-label="Remove attached image"
                          className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {imagePreview && (
                  <div className="flex items-center gap-3">
                    <img
                      src={imagePreview.dataUrl}
                      alt="Uploaded student doubt"
                      className="h-20 w-auto rounded-lg border border-slate-300 dark:border-slate-700 object-contain"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      Ready to analyze. If text is unclear, the AI Teacher will ask for a clearer photo.
                    </span>
                  </div>
                )}

                <div>
                  <label htmlFor="ai-pasted-material" className="block text-xs font-semibold mb-1">
                    Pasted Question or Study Excerpt (Optional)
                  </label>
                  <textarea
                    id="ai-pasted-material"
                    rows={2}
                    value={pastedMaterial}
                    onChange={(e) => setPastedMaterial(e.target.value)}
                    placeholder="Paste a textbook paragraph, formula, or problem here..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </SurfacePanel>
            )}

            {/* Prompt Input + Explicit Voice Doubt Button */}
            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="ai-composer-heading" className="space-y-3">
              <h3 id="ai-composer-heading" className="sr-only">
                Ask VidyaSetu AI Teacher
              </h3>
              <form onSubmit={handleFormSubmit} className="space-y-3">
                <div>
                  <label htmlFor="ai-prompt-input" className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    {language === 'hi'
                      ? 'अपना प्रश्न या विषय यहाँ लिखें (हिन्दी या English)'
                      : 'Ask your question, concept, or instruction'}
                  </label>
                  <textarea
                    id="ai-prompt-input"
                    rows={3}
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    maxLength={aiStatus?.maxPromptChars || 3500}
                    placeholder={
                      toolMode === 'notes_generator'
                        ? 'Optional focus area (or leave blank to generate notes for the selected chapter)...'
                        : toolMode === 'practice_generator'
                        ? 'Optional topic focus (or leave blank to generate chapter practice questions)...'
                        : language === 'hi'
                        ? 'उदाहरण: कूलॉम का नियम सरल उदाहरण सहित समझाएँ...'
                        : 'Example: Explain Gauss Law step by step with an exam example...'
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                {voiceFeedback && (
                  <p role="status" className="text-xs text-teal-800 dark:text-teal-300">
                    {voiceFeedback}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={voiceListening ? 'primary' : 'secondary'}
                      onClick={handleToggleVoiceDoubt}
                    >
                      {voiceListening ? (
                        <>
                          <MicOff className="w-4 h-4" aria-hidden="true" />
                          <span>Stop Voice Input</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" aria-hidden="true" />
                          <span>Ask by Voice</span>
                        </>
                      )}
                    </Button>
                    {busy && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => abortRef.current?.abort()}
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                        <span>Cancel Request</span>
                      </Button>
                    )}
                  </div>

                  <Button
                    type="submit"
                    variant={mode === 'audio' ? 'audio' : 'primary'}
                    disabled={busy || (aiStatus ? !aiStatus.aiEnabled || !aiStatus.configured : false)}
                  >
                    {busy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Thinking...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>Ask AI Teacher</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>

              {requestError && (
                <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900 dark:text-red-200">
                  <span>{requestError}</span>
                  {lastFailedRequest && (
                    <Button
                      variant="secondary"
                      onClick={() => void submitToAiTeacher(lastFailedRequest.prompt, lastFailedRequest.tool)}
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry</span>
                    </Button>
                  )}
                </div>
              )}

              {reportNotice && (
                <div role="status" className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{reportNotice}</span>
                </div>
              )}
            </SurfacePanel>

            {/* Chat & Teacher Explanation Stream */}
            {displayedMessages.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="w-5 h-5" />}
                readinessLabel={`AI Teacher Ready · ${language === 'hi' ? 'हिन्दी' : 'English'}`}
                title="Start Learning with VidyaSetu AI Teacher"
                description="Choose a tool above, enter a concept or doubt, or generate revision notes grounded in your board curriculum."
              />
            ) : (
              <div className="space-y-4" aria-live="polite">
                {displayedMessages.map((msg) => {
                  const isTrackActive = audioState.activeTrackId === `ai-msg-${msg.id}`;
                  const isPlaying = isTrackActive && audioState.status === 'playing';
                  const isPaused = isTrackActive && audioState.status === 'paused';
                  const meta = msg.responseMeta;

                  if (msg.role === 'student') {
                    return (
                      <div
                        key={msg.id}
                        className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-4 space-y-1"
                      >
                        <p className="text-[11px] font-mono uppercase text-blue-800 dark:text-blue-300">
                          Student ({msg.toolMode.replace(/_/g, ' ')})
                          {msg.hasImageAttachment ? ' · With Image Attachment' : ''}
                        </p>
                        <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                          {msg.text}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <SurfacePanel key={msg.id} highContrast={highContrast} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            VidyaSetu AI Teacher
                          </span>
                          {meta && (
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                                meta.sourceClassification === 'verified_vidyasetu'
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                  : meta.isOutOfSyllabus
                                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                  : 'border-blue-300 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                              }`}
                            >
                              {meta.contentLabel}
                            </span>
                          )}
                          {isTrackActive && (audioState.status === 'playing' || audioState.status === 'paused') && (
                            <span
                              role="status"
                              className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                                audioState.status === 'playing'
                                  ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {audioState.status === 'playing' ? 'Playing Audio' : 'Paused'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {prefs.ttsEnabled && (
                            <>
                              {isPlaying ? (
                                <Button variant="secondary" onClick={onPauseAudio}>
                                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Pause</span>
                                </Button>
                              ) : isPaused && onResumeAudio ? (
                                <Button variant="audio" onClick={onResumeAudio}>
                                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Resume</span>
                                </Button>
                              ) : (
                                <Button variant="audio" onClick={() => handleSpeakMessage(msg)}>
                                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Read Aloud</span>
                                </Button>
                              )}
                              {isTrackActive && (
                                <>
                                  <Button variant="secondary" onClick={() => handleSpeakMessage(msg)}>
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Repeat</span>
                                  </Button>
                                  <Button variant="secondary" onClick={onStopAudio}>
                                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Stop</span>
                                  </Button>
                                </>
                              )}
                            </>
                          )}
                          <Button variant="secondary" onClick={() => void handleCopyMessage(msg)}>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                          </Button>
                          <Button variant="secondary" onClick={() => void handleBookmarkMessage(msg)}>
                            <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{bookmarkedMsgIds[msg.id] ? 'Bookmarked' : 'Bookmark'}</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() =>
                              setReportingMsgId((prev) => (prev === msg.id ? '' : msg.id))
                            }
                            aria-label="Report inaccurate AI answer"
                            className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Report</span>
                          </button>
                        </div>
                      </div>

                      {meta?.imageReadable === false && (
                        <div role="alert" className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                          <strong>Image Clarity Notice:</strong>{' '}
                          {meta.imageReadabilityNote ||
                            'This image could not be read reliably. Please upload a sharper photo or type the question.'}
                        </div>
                      )}

                      {meta?.isOutOfSyllabus && (
                        <div role="status" className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                          <strong>Out-of-Syllabus Additional Information:</strong>{' '}
                          {meta.syllabusNotice ||
                            'This question appears outside the selected board/class/chapter syllabus. Treated as general educational knowledge.'}
                        </div>
                      )}

                      {!meta?.isOutOfSyllabus && meta?.syllabusNotice && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                          {meta.syllabusNotice}
                        </p>
                      )}

                      {/* Main Answer Prose */}
                      <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {msg.text}
                      </div>

                      {/* Structured Teacher Breakdown */}
                      {meta?.structured && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                          {meta.structured.formulas && meta.structured.formulas.length > 0 && (
                            <div className="rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                Important Formulas
                              </p>
                              <ul className="font-mono space-y-1">
                                {meta.structured.formulas.map((f, i) => (
                                  <li key={i}>{f}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {meta.structured.accessibleDiagramDescription && (
                            <div className="rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 p-3">
                              <p className="font-semibold text-teal-900 dark:text-teal-200">
                                Accessible Diagram Description
                              </p>
                              <p className="mt-1 text-teal-900 dark:text-teal-100">
                                {meta.structured.accessibleDiagramDescription}
                              </p>
                            </div>
                          )}

                          {meta.structured.shortSummary && (
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                              <p className="font-semibold">Quick Revision Summary</p>
                              <p className="mt-0.5 text-slate-700 dark:text-slate-300">
                                {meta.structured.shortSummary}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Generated Practice Questions */}
                      {meta?.generatedQuestions && meta.generatedQuestions.length > 0 && (
                        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <p className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <HelpCircle className="w-4 h-4" aria-hidden="true" />
                            <span>AI-Generated Practice Questions (Not Official PYQs)</span>
                          </p>
                          {meta.generatedQuestions.map((gq, qIdx) => (
                            <div
                              key={gq.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  Practice Q{qIdx + 1}: {gq.questionText}
                                </span>
                                <span className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-mono text-[11px]">
                                  {gq.difficulty} · {gq.questionType}
                                </span>
                              </div>
                              {gq.options.length > 0 && (
                                <ul className="space-y-1 pl-3 list-disc text-slate-700 dark:text-slate-300">
                                  {gq.options.map((opt, oi) => (
                                    <li key={oi}>
                                      {String.fromCharCode(65 + oi)}) {opt}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <details className="pt-1">
                                <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-400">
                                  Show Answer &amp; Explanation
                                </summary>
                                <div className="mt-2 space-y-1 text-slate-700 dark:text-slate-300">
                                  <p>
                                    <strong>Answer:</strong> {gq.correctAnswer}
                                  </p>
                                  <p>
                                    <strong>Explanation:</strong> {gq.explanation}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Concept: {gq.concept} · {gq.relatedChapterOrTopic}
                                    {gq.isSubjectiveModelFeedback
                                      ? ' · Subjective guidance is model feedback, not officially graded marks.'
                                      : ''}
                                  </p>
                                </div>
                              </details>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Verified Sources Footer */}
                      {meta?.verifiedSourcesUsed && meta.verifiedSourcesUsed.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Verified VidyaSetu Sources Referenced:</span>
                          {meta.verifiedSourcesUsed.map((src) => (
                            <span
                              key={`${src.type}-${src.id}`}
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                            >
                              {src.title}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Report Inaccurate Response Inline Drawer */}
                      {reportingMsgId === msg.id && (
                        <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
                          <label htmlFor={`report-reason-${msg.id}`} className="block font-semibold">
                            Describe what looks inaccurate or needs syllabus verification:
                          </label>
                          <input
                            id={`report-reason-${msg.id}`}
                            type="text"
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            placeholder="e.g., Formula sign is incorrect or does not match UP Board chapter"
                            className="w-full min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <div className="flex gap-2">
                            <Button
                              variant="primary"
                              onClick={() => void handleSubmitReport(msg)}
                              disabled={reportReason.trim().length < 4}
                            >
                              Submit Report
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setReportingMsgId('');
                                setReportReason('');
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </SurfacePanel>
                  );
                })}

                {/* Personalized Quick Follow-up Actions */}
                <SurfacePanel highContrast={highContrast} className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Personalized Follow-up Actions
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['explain_simpler', 'Explain More Simply'],
                        ['another_example', 'Give Another Example'],
                        ['step_by_step', 'Explain Step by Step'],
                        ['summarize_topic', 'Summarize This Topic'],
                        ['give_practice_questions', 'Give Practice Questions'],
                        ['explain_my_mistake', 'Explain My Mistake'],
                      ] as Array<[AiFollowUpIntent, string]>
                    ).map(([intent, label]) => (
                      <Button
                        key={intent}
                        variant="secondary"
                        disabled={busy}
                        onClick={() => handleFollowUp(intent)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </SurfacePanel>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
