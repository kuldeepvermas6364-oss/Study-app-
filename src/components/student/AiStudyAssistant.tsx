import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileText,
  Flag,
  Globe,
  HelpCircle,
  History,
  Image as ImageIcon,
  MessageSquarePlus,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  clearStudentAiConversations,
  createStudentBookmark,
  deleteStudentAiConversation,
  fetchAiServiceStatus,
  fetchStudentAiConversations,
  renameStudentAiConversation,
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
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import { prepareSpeechSegments, type SpeechSegment } from '../../shared/domain/speechPreparation.ts';
import {
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import { safelyExtractDocxPlainText } from '../../shared/domain/uploadSecurity.ts';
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
import {
  compressChatImageFile,
  type CompressedChatImageResult,
} from '../../utils/imageProcessing.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { VidyaAiComposer, type VidyaComposerAttachment } from './VidyaAiComposer.tsx';
import { VidyaCameraModal } from './VidyaCameraModal.tsx';
import { VidyaMarkdownRenderer } from './VidyaMarkdownRenderer.tsx';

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
  { id: 'chat', label: 'AI Chat', description: 'Interactive Q&A & doubts' },
  { id: 'concept_explainer', label: 'Concept Explainer', description: 'Definitions & steps' },
  { id: 'notes_generator', label: 'Notes Generator', description: 'Revision & formula sheets' },
  { id: 'question_explainer', label: 'PYQ Explainer', description: 'Board question solutions' },
  { id: 'doubt_solver', label: 'Doubt Solver', description: 'Photo, text & derivations' },
  { id: 'practice_generator', label: 'Practice Generator', description: 'AI practice sets' },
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

const STARTER_SUGGESTIONS: Array<{ label: string; hiLabel: string; promptEn: string; promptHi: string }> = [
  {
    label: 'Explain a Law with Formula',
    hiLabel: 'सूत्र सहित नियम समझाएँ',
    promptEn: 'Explain Gauss Law with formula, SI units, derivation steps, and an exam example.',
    promptHi: 'गॉस का नियम सूत्र, SI मात्रक और एक परीक्षा उदाहरण सहित समझाएँ।',
  },
  {
    label: 'Compare Concepts Table',
    hiLabel: 'तुलना तालिका बनाएँ',
    promptEn: 'Create a comparison table of SN1 vs SN2 reactions with key conditions.',
    promptHi: 'SN1 और SN2 अभिक्रियाओं के बीच अंतर की एक स्पष्ट तालिका बनाएँ।',
  },
  {
    label: 'Write & Explain Code',
    hiLabel: 'कोड लिखें और समझाएँ',
    promptEn: 'Write a clean Python program for binary search and explain its time complexity.',
    promptHi: 'बाइनरी सर्च का Python कोड लिखें और चरण-दर-चरण समझाएँ।',
  },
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
    prefs.speechLanguage === 'hi-IN' ? 'hinglish' : 'en'
  );
  const [explanationLevel, setExplanationLevel] = useState<AiExplanationLevel>('standard');
  const [notesFormat, setNotesFormat] = useState<AiNotesFormat>('short_notes');
  const [practiceType, setPracticeType] = useState<AiPracticeQuestionType>('mcq');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [useWebSearch, setUseWebSearch] = useState<boolean>(true);

  const [selectedPyqId, setSelectedPyqId] = useState<string>(initialQuestionContext?.id || '');
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [pastedMaterial, setPastedMaterial] = useState<string>(initialMaterialContext?.text || '');
  const [attachedDoc, setAttachedDoc] = useState<{ fileName: string; charCount: number } | null>(null);

  const [promptInput, setPromptInput] = useState<string>('');
  const [attachments, setAttachments] = useState<VidyaComposerAttachment[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [localMessages, setLocalMessages] = useState<AiChatMessage[]>([]);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);

  // History management states (Rename + Delete confirmation + Mobile drawer toggle)
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [contextExpanded, setContextExpanded] = useState<boolean>(false);
  const [renamingConvId, setRenamingConvId] = useState<string>('');
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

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

  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string>('');

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const reducedMotion = prefs.reducedMotion === 'reduce';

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
        setStatusError(err instanceof Error ? err.message : 'Unable to check Vidya AI status.');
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

  // Smooth auto-scroll on new messages or typing start
  useEffect(() => {
    if (displayedMessages.length === 0 && !busy) return;
    messagesEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [displayedMessages.length, busy, reducedMotion]);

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

  const maxImages = aiStatus?.maxImagesPerMessage ?? 4;
  const allowImageDoubts = aiStatus ? aiStatus.allowImageDoubts : true;
  const webSearchAllowed = aiStatus ? aiStatus.webSearchEnabled !== false : true;

  const processIncomingImageFile = async (file: File, tempId: string) => {
    try {
      const compressed = await compressChatImageFile(file);
      setAttachments((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? {
                ...item,
                mimeType: compressed.mimeType,
                base64Data: compressed.base64Data,
                dataUrl: compressed.dataUrl,
                byteSize: compressed.byteSize,
                status: 'ready',
                errorMessage: undefined,
              }
            : item
        )
      );
      onAnnounce(`Attached ${file.name}.`, 'navigation');
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unable to process image.';
      setAttachments((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? { ...item, status: 'error', errorMessage: errMsg }
            : item
        )
      );
      setRequestError(errMsg);
    }
  };

  const handleAddImageFiles = (files: FileList | File[]) => {
    if (!allowImageDoubts) {
      setRequestError('Image-based uploads are currently disabled by an administrator.');
      return;
    }
    const list = Array.from(files);
    const availableSlots = Math.max(0, maxImages - attachments.length);
    if (availableSlots <= 0) {
      setRequestError(`You can attach up to ${maxImages} images per message.`);
      return;
    }

    const toProcess = list.slice(0, availableSlots);
    const newEntries: VidyaComposerAttachment[] = toProcess.map((file, i) => ({
      id: `img-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      base64Data: '',
      dataUrl: '',
      byteSize: file.size,
      status: 'compressing',
      sourceFile: file,
    }));

    setAttachments((prev) => [...prev, ...newEntries]);
    setRequestError(null);
    newEntries.forEach((entry, idx) => {
      void processIncomingImageFile(toProcess[idx], entry.id);
    });
  };

  const handleRetryAttachment = (id: string) => {
    const target = attachments.find((a) => a.id === id);
    if (!target?.sourceFile) return;
    setAttachments((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: 'compressing', errorMessage: undefined } : item
      )
    );
    void processIncomingImageFile(target.sourceFile, id);
  };

  const handleCameraConfirm = (captured: CompressedChatImageResult) => {
    if (attachments.length >= maxImages) {
      setRequestError(`You can attach up to ${maxImages} images per message.`);
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: `cam-${Date.now()}`,
        fileName: captured.fileName,
        mimeType: captured.mimeType,
        base64Data: captured.base64Data,
        dataUrl: captured.dataUrl,
        byteSize: captured.byteSize,
        status: 'ready',
      },
    ]);
    setRequestError(null);
    onAnnounce('Camera photo attached and ready.', 'navigation');
  };

  const handlePickDocumentText = async (file: File) => {
    try {
      const lower = file.name.toLowerCase();
      let extracted = '';
      if (lower.endsWith('.docx')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        extracted = await safelyExtractDocxPlainText(buf);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        extracted = (await file.text()).trim().slice(0, 6000);
      } else {
        setRequestError('Supported study documents for text extraction are .txt, .md, and .docx.');
        return;
      }

      if (!extracted.trim()) {
        setRequestError(`"${file.name}" contained no readable text.`);
        return;
      }
      setPastedMaterial(extracted.slice(0, 3500));
      setAttachedDoc({ fileName: file.name, charCount: Math.min(3500, extracted.length) });
      setRequestError(null);
      onAnnounce(`Extracted text from ${file.name} for Vidya AI context.`, 'navigation');
    } catch (err: unknown) {
      setRequestError(
        err instanceof Error ? err.message : 'Unable to read text from selected document.'
      );
    }
  };

  const handleSpeakMessage = (msg: AiChatMessage) => {
    const rawText = msg.responseMeta?.spokenSummary || msg.text;
    const speakHindi = language !== 'en' || hasRomanizedHinglishCues(rawText);
    const textToRead = speakHindi ? convertHinglishToSpokenHindi(rawText) : rawText;
    const segments = prepareSpeechSegments(textToRead, {
      title: 'Vidya AI Response',
      preferredLang: speakHindi ? 'hi-IN' : 'en-IN',
      mode: prefs.readingPreference,
    });
    onStartAudio(
      `ai-msg-${msg.id}`,
      'Vidya AI Response',
      textToRead,
      undefined,
      'explanation',
      segments
    );
  };

  const submitToAiTeacher = async (customPrompt?: string, overrideTool?: AiToolMode) => {
    if (busy) return;
    const token = await getFreshToken();
    if (!token) {
      onAnnounce('Please sign in to chat with Vidya AI.', 'navigation');
      onOpenProfile();
      return;
    }

    const effectiveTool = overrideTool ?? toolMode;
    const rawPrompt = (customPrompt ?? promptInput).trim();
    const chosenPyq = filteredPyqs.find((q) => q.id === selectedPyqId);
    const chosenNote = filteredNotes.find((n) => n.id === selectedNoteId);
    const selectedMaterial =
      pastedMaterial.trim() || chosenNote?.contentMarkdown || undefined;
    const readyImages = customPrompt
      ? []
      : attachments
          .filter((a) => a.status === 'ready' && a.base64Data)
          .map((a) => ({ imageBase64: a.base64Data, imageMimeType: a.mimeType }));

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
      } else if (readyImages.length > 0) {
        finalPrompt =
          readyImages.length > 1
            ? `Examine these ${readyImages.length} attached images and solve/explain clearly.`
            : 'Solve and explain the question or diagram shown in the attached image.';
      } else if (attachedDoc) {
        finalPrompt = `Summarize and explain the key points from ${attachedDoc.fileName}.`;
      } else {
        setRequestError('Please enter a question, attach an image, or select a study mode.');
        return;
      }
    }

    // Snapshot previous attachments in case student stops or needs retry, and clear composer cleanly on custom/normal send
    const sentPrompt = finalPrompt;
    const optimisticUserMsg: AiChatMessage = {
      id: `local-u-${Date.now()}`,
      role: 'student',
      text: sentPrompt,
      toolMode: effectiveTool,
      createdAt: new Date().toISOString(),
      hasImageAttachment: readyImages.length > 0,
      imageCount: readyImages.length || undefined,
    };

    if (!activeConversationId) {
      setLocalMessages((prev) => [...prev, optimisticUserMsg]);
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
          prompt: sentPrompt,
          context: buildCurrentContext(),
          conversationId: activeConversationId || undefined,
          notesFormat: effectiveTool === 'notes_generator' ? notesFormat : undefined,
          practiceType: effectiveTool === 'practice_generator' ? practiceType : undefined,
          difficulty: effectiveTool === 'practice_generator' ? difficulty : undefined,
          selectedQuestion: chosenPyq ? buildSelectedQuestionPayload('pyq', chosenPyq) : undefined,
          selectedMaterialText: selectedMaterial,
          useWebSearch: webSearchAllowed ? useWebSearch : false,
          imageBase64: readyImages[0]?.imageBase64,
          imageMimeType: readyImages[0]?.imageMimeType,
          images: readyImages.length > 0 ? readyImages : undefined,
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
      if (!customPrompt) {
        setPromptInput('');
        setAttachments([]);
      }

      onAnnounce('Vidya AI response ready.', 'navigation');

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
        setRequestError('Response generation stopped.');
        if (!customPrompt && !promptInput.trim()) {
          setPromptInput(sentPrompt);
        }
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach Vidya AI.';
        setRequestError(msg);
        setLastFailedRequest({ prompt: sentPrompt, tool: effectiveTool });
        onAnnounce(`Vidya AI error: ${msg}`, 'critical');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateMessage = (assistantMsgIndex: number) => {
    if (busy) return;
    const precedingStudent = [...displayedMessages.slice(0, assistantMsgIndex)]
      .reverse()
      .find((m) => m.role === 'student');
    if (!precedingStudent) return;
    void submitToAiTeacher(precedingStudent.text, precedingStudent.toolMode);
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
    setLastFailedRequest(null);
    setReportNotice('');
    setHistoryOpen(false);
    onAnnounce('Started a new Vidya AI conversation.', 'navigation');
  };

  const handleRenameSubmit = async (convId: string) => {
    const cleaned = renameDraft.trim();
    if (!cleaned) {
      setRenamingConvId('');
      return;
    }
    const token = await getFreshToken();
    if (!token) return;
    try {
      const res = await renameStudentAiConversation(token, convId, cleaned);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? res.conversation : c))
      );
      setRenamingConvId('');
      setRenameDraft('');
      onAnnounce(`Renamed chat to ${res.conversation.title}.`, 'navigation');
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : 'Unable to rename conversation.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    const token = await getFreshToken();
    if (!token) return;
    await deleteStudentAiConversation(token, id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    setConfirmDeleteConvId('');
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
    onAnnounce('Cleared all Vidya AI chat history.', 'navigation');
  };

  const handleCopyMessage = async (msg: AiChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      onAnnounce('Copied Vidya AI response.', 'navigation');
      window.setTimeout(() => setCopiedId(''), 2000);
    } catch {
      setRequestError('Clipboard copy failed in this browser.');
    }
  };

  const handleBookmarkMessage = async (msg: AiChatMessage) => {
    const token = await getFreshToken();
    if (!token) {
      onAnnounce('Sign in to bookmark Vidya AI explanations.', 'navigation');
      onOpenProfile();
      return;
    }
    try {
      const firstLine = msg.text.split('\n').find((l) => l.trim()) || 'Vidya AI Explanation';
      await createStudentBookmark(token, {
        resourceType: 'ai_explanation',
        resourceId: msg.id,
        title: `Vidya AI: ${firstLine.replace(/^#+\s*/, '').slice(0, 80)}`,
        subjectId: subjectId || undefined,
        chapterId: chapterId || undefined,
        topicId: topicId || undefined,
        subjectName: activeSubject?.name,
        chapterTitle: activeChapter ? `Ch ${activeChapter.chapterNumber}: ${activeChapter.title}` : undefined,
        snippet: msg.text.slice(0, 220),
      });
      setBookmarkedMsgIds((prev) => ({ ...prev, [msg.id]: true }));
      onAnnounce('Saved Vidya AI explanation to bookmarks.', 'navigation');
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : 'Unable to bookmark response.');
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
    setReportNotice('Response flagged for Admin review. Thank you for helping keep explanations accurate.');
    onAnnounce('Reported response for admin review.', 'navigation');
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
      setVoiceFeedback('Voice input is not supported in this browser. Type your question below.');
      return;
    }
    onStopAudio();
    setVoiceListening(true);
    setVoiceFeedback('Listening for your question...');
    void startExplicitVoiceRecognition({
      language: language === 'en' ? 'en-IN' : 'hi-IN',
      onStatusChange: (statusMsg) => {
        setVoiceFeedback(statusMsg);
      },
      onResult: (transcript) => {
        setVoiceListening(false);
        setPromptInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setVoiceFeedback(`Captured voice question: "${transcript}"`);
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

  const handleAskAboutSelection = (selectedSnippet: string) => {
    const prefix = language === 'hi'
      ? `कृपया इसे और विस्तार से समझाएँ:\n"${selectedSnippet}"\n\n`
      : `Explain this part in more detail:\n"${selectedSnippet}"\n\n`;
    setPromptInput(prefix);
    composerTextareaRef.current?.focus();
    composerTextareaRef.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const accentBorder =
    mode === 'audio'
      ? 'border-teal-300 dark:border-teal-800'
      : 'border-[var(--vidya-border)]';

  return (
    <div className="space-y-4">
      {/* Header & Compact Academic Context */}
      <SurfacePanel
        highContrast={highContrast}
        as="section"
        ariaLabelledBy="ai-teacher-heading"
        className={`space-y-3.5 bg-[var(--vidya-surface)] ${accentBorder}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-mono uppercase tracking-wider text-[var(--vidya-primary)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Vidya AI · {activeBoard?.code || 'CBSE'} · Class {selectedClass} ·{' '}
                {language === 'hi' ? 'हिन्दी' : language === 'hinglish' ? 'Hinglish' : 'English'}
              </span>
            </p>
            <h2
              id="ai-teacher-heading"
              className="font-display text-xl sm:text-2xl font-bold text-[var(--vidya-text)] tracking-tight"
            >
              Vidya AI Study Assistant
            </h2>
            <p className="text-xs sm:text-sm text-[var(--vidya-text-muted)]">
              Ask concepts, analyze photos or camera captures, generate notes, and solve board questions step by step.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {remainingQuota !== null && (
              <span className="px-2.5 py-1.5 rounded-lg border border-[var(--vidya-border)] bg-[var(--vidya-surface-elevated)] text-xs font-mono text-[var(--vidya-text-muted)] tabular-nums">
                {remainingQuota} left today
              </span>
            )}
            {webSearchAllowed && (
              <button
                type="button"
                onClick={() => {
                  setUseWebSearch((prev) => {
                    const next = !prev;
                    onAnnounce(
                      next
                        ? 'DuckDuckGo live web search grounding enabled.'
                        : 'DuckDuckGo live web search grounding turned off.',
                      'navigation'
                    );
                    return next;
                  });
                }}
                aria-pressed={useWebSearch}
                className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                  useWebSearch
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                    : 'border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)]'
                }`}
              >
                <Globe className="w-4 h-4" aria-hidden="true" />
                <span>{useWebSearch ? 'Web Search: On' : 'Web Search: Off'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setContextExpanded((prev) => !prev)}
              aria-expanded={contextExpanded}
              className="min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] hover:bg-[var(--vidya-surface-elevated)] text-xs font-semibold text-[var(--vidya-text)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>Syllabus &amp; Depth</span>
              {contextExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            <Button variant="secondary" onClick={() => setHistoryOpen((p) => !p)} className="lg:hidden">
              <History className="w-4 h-4" aria-hidden="true" />
              <span>Chats ({conversations.length})</span>
            </Button>
            <Button variant="primary" onClick={handleNewChat}>
              <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
              <span>New Chat</span>
            </Button>
          </div>
        </div>

        {/* Service configuration / Admin disable notice */}
        {statusError && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-900 dark:text-red-200"
          >
            {statusError}
          </div>
        )}
        {aiStatus && !aiStatus.aiEnabled && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Vidya AI is currently disabled by an administrator.</span>
          </div>
        )}
        {aiStatus && aiStatus.aiEnabled && !aiStatus.configured && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Live AI Provider Configuration Required</p>
              <p className="mt-0.5">
                Server environment variable <code>GROQ_API_KEY</code> is not configured yet. Configure it on the server to enable live AI responses.
              </p>
            </div>
          </div>
        )}

        {/* Collapsible Academic Context Controls (Expanded cleanly when toggled) */}
        {contextExpanded && (
          <div className="space-y-3 pt-3 border-t border-[var(--vidya-border)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="ai-board-select" className="block text-[11px] font-semibold text-[var(--vidya-text-muted)] mb-1">
                  Education Board
                </label>
                <select
                  id="ai-board-select"
                  value={selectedBoardId}
                  onChange={(e) => onSelectBoard?.(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ai-class-select" className="block text-[11px] font-semibold text-[var(--vidya-text-muted)] mb-1">
                  Class &amp; Stream
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="ai-class-select"
                    value={selectedClass}
                    onChange={(e) => onSelectClass?.(Number(e.target.value) as ClassLevel)}
                    className="min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
                  >
                    <option value={10}>Class 10</option>
                    <option value={12}>Class 12</option>
                  </select>
                  <select
                    aria-label="Academic stream"
                    value={selectedStreamId}
                    onChange={(e) => onSelectStream?.(e.target.value)}
                    className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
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
                <label htmlFor="ai-subject-select" className="block text-[11px] font-semibold text-[var(--vidya-text-muted)] mb-1">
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
                    className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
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
                    className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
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
                <label htmlFor="ai-language-select" className="block text-[11px] font-semibold text-[var(--vidya-text-muted)] mb-1">
                  Language &amp; Depth
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="ai-language-select"
                    value={language}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLanguage(val === 'hi' ? 'hi' : val === 'hinglish' ? 'hinglish' : 'en');
                    }}
                    className="min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
                  >
                    <option value="hinglish">Hinglish (Natural)</option>
                    <option value="en">English</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                  </select>
                  <select
                    aria-label="Explanation depth level"
                    value={explanationLevel}
                    onChange={(e) => setExplanationLevel(e.target.value as AiExplanationLevel)}
                    className="flex-1 min-w-0 min-h-11 px-2.5 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs text-[var(--vidya-text)]"
                  >
                    <option value="very_simple">Very Simple</option>
                    <option value="standard">Standard</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>
              </div>
            </div>

            {filteredTopics.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="ai-topic-select" className="font-semibold text-[var(--vidya-text-muted)]">
                  Topic focus:
                </label>
                <select
                  id="ai-topic-select"
                  value={topicId}
                  onChange={(e) => setTopicId(e.target.value)}
                  className="min-h-10 px-3 py-1.5 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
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
          </div>
        )}

        {/* Tool Mode Strip */}
        <nav
          aria-label="Vidya AI Study Modes"
          className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 border-t border-[var(--vidya-border)]"
        >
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
                  onAnnounce(`Switched Vidya AI mode to ${t.label}.`, 'navigation');
                }}
                aria-pressed={selected}
                className={`min-h-11 px-3.5 py-2 rounded-xl text-left text-xs border whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                  selected
                    ? mode === 'audio'
                      ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-400 dark:text-slate-950 font-semibold'
                      : 'bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] border-[var(--vidya-primary)] font-semibold'
                    : 'bg-[var(--vidya-surface)] border-[var(--vidya-border)] text-[var(--vidya-text)] hover:bg-[var(--vidya-surface-elevated)]'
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
        <SurfacePanel
          highContrast={highContrast}
          as="section"
          ariaLabelledBy="ai-signin-heading"
          className="space-y-3 bg-[var(--vidya-surface)]"
        >
          <h3 id="ai-signin-heading" className="font-display text-base font-bold text-[var(--vidya-text)]">
            Sign in with your Student Account to use Vidya AI
          </h3>
          <p className="text-xs sm:text-sm text-[var(--vidya-text-muted)]">
            Conversations, photo &amp; camera doubts, and curriculum-grounded study notes are saved privately to your student account.
          </p>
          <Button variant="primary" onClick={onOpenProfile}>
            <UserCheck className="w-4 h-4" aria-hidden="true" />
            <span>Open Student Sign-In</span>
          </Button>
        </SurfacePanel>
      )}

      {user && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Conversation History Sidebar */}
          <aside className={`lg:col-span-4 space-y-3 ${historyOpen ? 'block' : 'hidden lg:block'}`}>
            <SurfacePanel highContrast={highContrast} className="space-y-3 bg-[var(--vidya-surface)]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[var(--vidya-text)] flex items-center gap-1.5">
                  <History className="w-4 h-4 text-[var(--vidya-primary)]" aria-hidden="true" />
                  <span>Chat History ({conversations.length})</span>
                </h3>
                {conversations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {confirmClearAll && (
                <div
                  role="alertdialog"
                  aria-label="Confirm clearing chat history"
                  className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 space-y-2 text-xs"
                >
                  <p className="text-red-900 dark:text-red-200 font-medium">
                    Delete all saved Vidya AI conversations?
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
                <p className="text-xs text-[var(--vidya-text-muted)]">
                  No saved conversations yet. Start asking questions to build your study history.
                </p>
              ) : (
                <ul className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {conversations.map((conv) => {
                    const active = conv.id === activeConversationId;
                    const isRenaming = renamingConvId === conv.id;
                    const isConfirmingDelete = confirmDeleteConvId === conv.id;

                    return (
                      <li
                        key={conv.id}
                        className={`rounded-xl border p-2.5 text-xs space-y-2 transition-colors ${
                          active
                            ? 'border-[var(--vidya-primary)] bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-[var(--vidya-border)] bg-[var(--vidya-surface)]'
                        }`}
                      >
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleRenameSubmit(conv.id);
                                if (e.key === 'Escape') setRenamingConvId('');
                              }}
                              aria-label="New conversation title"
                              autoFocus
                              maxLength={120}
                              className="flex-1 min-w-0 min-h-9 px-2.5 py-1 rounded-lg border border-[var(--vidya-primary)] bg-[var(--vidya-surface)] text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameSubmit(conv.id)}
                              aria-label="Save conversation name"
                              className="min-h-9 min-w-9 rounded-lg bg-[var(--vidya-primary)] text-white inline-flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingConvId('')}
                              aria-label="Cancel rename"
                              className="min-h-9 min-w-9 rounded-lg border border-[var(--vidya-border)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveConversationId(conv.id);
                                setHistoryOpen(false);
                              }}
                              className="text-left flex-1 min-w-0 cursor-pointer"
                            >
                              <p className="font-semibold text-[var(--vidya-text)] truncate">
                                {conv.title}
                              </p>
                              <p className="text-[11px] text-[var(--vidya-text-muted)] mt-0.5">
                                Class {conv.context.classLevel} · {conv.messages.length} msgs
                              </p>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingConvId(conv.id);
                                  setRenameDraft(conv.title);
                                  setConfirmDeleteConvId('');
                                }}
                                aria-label={`Rename conversation ${conv.title}`}
                                title="Rename"
                                className="min-h-8 min-w-8 rounded-lg text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] hover:text-[var(--vidya-text)] inline-flex items-center justify-center cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteConvId(isConfirmingDelete ? '' : conv.id);
                                  setRenamingConvId('');
                                }}
                                aria-label={`Delete conversation ${conv.title}`}
                                title="Delete"
                                className="min-h-8 min-w-8 rounded-lg text-[var(--vidya-text-muted)] hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}

                        {isConfirmingDelete && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--vidya-border)]">
                            <span className="text-[11px] text-red-700 dark:text-red-300 font-medium">
                              Delete this chat?
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteConversation(conv.id)}
                                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteConvId('')}
                                className="px-2.5 py-1 rounded-lg border border-[var(--vidya-border)] text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </SurfacePanel>

            {/* Grounding Snapshot */}
            <SurfacePanel highContrast={highContrast} className="space-y-2 text-xs bg-[var(--vidya-surface)]">
              <h3 className="font-display text-sm font-bold text-[var(--vidya-text)] flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[var(--vidya-secondary)]" aria-hidden="true" />
                <span>Curriculum Grounding</span>
              </h3>
              <p className="text-[var(--vidya-text-muted)]">
                Notes: <strong>{filteredNotes.length}</strong> · PDFs/OCR:{' '}
                <strong>{pdfDocuments.length}</strong> · Verified PYQs:{' '}
                <strong>{filteredPyqs.length}</strong>
              </p>
              <p className="text-[11px] text-[var(--vidya-text-muted)]">
                Vidya AI prioritizes verified syllabus sources and clearly distinguishes general educational explanations.
              </p>
            </SurfacePanel>
          </aside>

          {/* Main Chat Stream + Bottom-Pinned Smart Composer */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            {/* Tool-specific options panel */}
            {toolMode === 'notes_generator' && (
              <SurfacePanel highContrast={highContrast} className="space-y-2 bg-[var(--vidya-surface)]">
                <p className="text-xs font-semibold text-[var(--vidya-text)]">
                  AI Notes Format (Labeled AI-Generated until admin review)
                </p>
                <div className="flex flex-wrap gap-2">
                  {NOTES_FORMATS.map((nf) => (
                    <button
                      key={nf.id}
                      type="button"
                      onClick={() => setNotesFormat(nf.id)}
                      className={`min-h-10 px-3 py-1.5 rounded-xl text-xs border cursor-pointer ${
                        notesFormat === nf.id
                          ? 'bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] border-[var(--vidya-primary)] font-semibold'
                          : 'border-[var(--vidya-border)] text-[var(--vidya-text)] hover:bg-[var(--vidya-surface-elevated)]'
                      }`}
                    >
                      {nf.label}
                    </button>
                  ))}
                </div>
              </SurfacePanel>
            )}

            {toolMode === 'practice_generator' && (
              <SurfacePanel highContrast={highContrast} className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[var(--vidya-surface)]">
                <div>
                  <label htmlFor="ai-practice-type" className="block text-xs font-semibold mb-1">
                    Question Type
                  </label>
                  <select
                    id="ai-practice-type"
                    value={practiceType}
                    onChange={(e) => setPracticeType(e.target.value as AiPracticeQuestionType)}
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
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
                    className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </SurfacePanel>
            )}

            {toolMode === 'question_explainer' && (
              <SurfacePanel highContrast={highContrast} className="space-y-2 bg-[var(--vidya-surface)]">
                <label htmlFor="ai-pyq-select" className="block text-xs font-semibold text-[var(--vidya-text)]">
                  Select Published PYQ to Explain (or type your question below)
                </label>
                <select
                  id="ai-pyq-select"
                  value={selectedPyqId}
                  onChange={(e) => setSelectedPyqId(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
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
              <SurfacePanel highContrast={highContrast} className="space-y-3 bg-[var(--vidya-surface)]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ai-ref-note" className="block text-xs font-semibold mb-1">
                      Optional Study Note Reference
                    </label>
                    <select
                      id="ai-ref-note"
                      value={selectedNoteId}
                      onChange={(e) => setSelectedNoteId(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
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
                    <label htmlFor="ai-pasted-material" className="block text-xs font-semibold mb-1">
                      Pasted Excerpt / Context
                    </label>
                    <input
                      id="ai-pasted-material"
                      type="text"
                      value={pastedMaterial}
                      onChange={(e) => setPastedMaterial(e.target.value)}
                      placeholder="Paste a paragraph, formula, or textbook line..."
                      className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-xs"
                    />
                  </div>
                </div>
              </SurfacePanel>
            )}

            {/* Chat Stream Area */}
            <div className="space-y-4 min-h-[260px]" aria-live="polite">
              {displayedMessages.length === 0 ? (
                <SurfacePanel
                  highContrast={highContrast}
                  className="bg-[var(--vidya-surface)] py-8 px-4 sm:px-6 text-center space-y-5"
                >
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-[var(--vidya-primary)] mx-auto flex items-center justify-center">
                    <Sparkles className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 max-w-lg mx-auto">
                    <h3 className="font-display text-lg font-bold text-[var(--vidya-text)]">
                      {language === 'hi'
                        ? 'Vidya AI के साथ अपनी पढ़ाई शुरू करें'
                        : 'What would you like to master today?'}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--vidya-text-muted)]">
                      {language === 'hi'
                        ? 'प्रश्न पूछें, किताब का फोटो अपलोड करें, कैमरा से स्कैन करें, या सूत्र और कोड चरण-दर-चरण समझें।'
                        : 'Ask a concept question, upload study photos or camera captures, or generate syllabus-aligned notes and practice problems.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left max-w-2xl mx-auto">
                    {STARTER_SUGGESTIONS.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() =>
                          void submitToAiTeacher(
                            language === 'hi' ? s.promptHi : s.promptEn,
                            'chat'
                          )
                        }
                        className="p-3 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface-elevated)] hover:border-[var(--vidya-primary)] text-xs transition-colors cursor-pointer space-y-1"
                      >
                        <p className="font-semibold text-[var(--vidya-text)]">
                          {language === 'hi' ? s.hiLabel : s.label}
                        </p>
                        <p className="text-[11px] text-[var(--vidya-text-muted)] line-clamp-2">
                          {language === 'hi' ? s.promptHi : s.promptEn}
                        </p>
                      </button>
                    ))}
                  </div>
                </SurfacePanel>
              ) : (
                displayedMessages.map((msg, msgIdx) => {
                  const isTrackActive = audioState.activeTrackId === `ai-msg-${msg.id}`;
                  const isPlaying = isTrackActive && audioState.status === 'playing';
                  const isPaused = isTrackActive && audioState.status === 'paused';
                  const meta = msg.responseMeta;

                  if (msg.role === 'student') {
                    return (
                      <div key={msg.id} className="flex justify-end vidya-msg-enter">
                        <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-br-sm bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] px-4 py-3 shadow-xs space-y-1.5">
                          {(msg.hasImageAttachment || msg.toolMode !== 'chat') && (
                            <div className="flex flex-wrap items-center gap-2 text-[11px] opacity-90">
                              <span>{msg.toolMode.replace(/_/g, ' ')}</span>
                              {msg.hasImageAttachment && (
                                <span className="inline-flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3" aria-hidden="true" />
                                  {msg.imageCount && msg.imageCount > 1
                                    ? `${msg.imageCount} images`
                                    : 'Image attached'}
                                </span>
                              )}
                            </div>
                          )}
                          <p className="text-sm whitespace-pre-wrap leading-relaxed select-text">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <SurfacePanel
                      key={msg.id}
                      highContrast={highContrast}
                      className="space-y-3 bg-[var(--vidya-surface)] vidya-msg-enter"
                    >
                      {/* Assistant Message Header & Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vidya-border)] pb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[var(--vidya-primary)] flex items-center justify-center shrink-0">
                            <Sparkles className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-[var(--vidya-text)] block leading-tight">
                              Vidya AI
                            </span>
                            {meta && (
                              <span className="text-[11px] text-[var(--vidya-text-muted)] block leading-tight">
                                {meta.contentLabel}
                              </span>
                            )}
                          </div>
                          {isTrackActive &&
                            (audioState.status === 'playing' || audioState.status === 'paused') && (
                              <span role="status" className="text-[11px] font-mono text-[var(--vidya-secondary)]">
                                · {audioState.status === 'playing' ? 'Reading Aloud' : 'Paused'}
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
                                  <span>Listen</span>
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
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => handleRegenerateMessage(msgIdx)}
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Regenerate</span>
                          </Button>
                          <Button variant="secondary" onClick={() => void handleBookmarkMessage(msg)}>
                            <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{bookmarkedMsgIds[msg.id] ? 'Saved' : 'Bookmark'}</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() =>
                              setReportingMsgId((prev) => (prev === msg.id ? '' : msg.id))
                            }
                            aria-label="Report inaccurate Vidya AI answer"
                            className="min-h-10 px-2.5 py-1.5 rounded-xl border border-[var(--vidya-border)] text-xs text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Report</span>
                          </button>
                        </div>
                      </div>

                      {meta?.imageReadable === false && (
                        <div
                          role="alert"
                          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200"
                        >
                          <strong>Image Clarity Notice:</strong>{' '}
                          {meta.imageReadabilityNote ||
                            'This image could not be read reliably. Capture a sharper photo or type the question.'}
                        </div>
                      )}

                      {meta?.isOutOfSyllabus && (
                        <div
                          role="status"
                          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200"
                        >
                          <strong>General Knowledge Notice:</strong>{' '}
                          {meta.syllabusNotice ||
                            'This question falls outside the selected board/class/chapter syllabus.'}
                        </div>
                      )}

                      {!meta?.isOutOfSyllabus && meta?.syllabusNotice && (
                        <p className="text-xs text-[var(--vidya-text-muted)] italic">
                          {meta.syllabusNotice}
                        </p>
                      )}

                      {/* Rich Formatted Markdown, Math, Code & Table Response */}
                      <VidyaMarkdownRenderer
                        markdown={msg.text}
                        isHindi={language === 'hi'}
                        onAskAboutSelection={handleAskAboutSelection}
                      />

                      {/* Structured Teacher Breakdown */}
                      {meta?.structured && (
                        <div className="space-y-2.5 pt-3 border-t border-[var(--vidya-border)] text-xs">
                          {meta.structured.formulas && meta.structured.formulas.length > 0 && (
                            <div className="rounded-xl bg-[var(--vidya-surface-elevated)] border border-[var(--vidya-border)] p-3 space-y-1.5">
                              <p className="font-semibold text-[var(--vidya-text)]">
                                Key Formulas
                              </p>
                              <ul className="font-mono space-y-1 text-[var(--vidya-text)]">
                                {meta.structured.formulas.map((f, i) => (
                                  <li key={i}>{f}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {meta.structured.accessibleDiagramDescription && (
                            <div className="rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 p-3">
                              <p className="font-semibold text-teal-900 dark:text-teal-200">
                                Accessible Diagram Description
                              </p>
                              <p className="mt-1 text-teal-900 dark:text-teal-100 leading-relaxed">
                                {meta.structured.accessibleDiagramDescription}
                              </p>
                            </div>
                          )}

                          {meta.structured.shortSummary && (
                            <div className="rounded-xl bg-[var(--vidya-surface-elevated)] border border-[var(--vidya-border)] p-3">
                              <p className="font-semibold text-[var(--vidya-text)]">Quick Revision Summary</p>
                              <p className="mt-0.5 text-[var(--vidya-text-muted)] leading-relaxed">
                                {meta.structured.shortSummary}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Generated Practice Questions */}
                      {meta?.generatedQuestions && meta.generatedQuestions.length > 0 && (
                        <div className="space-y-3 pt-3 border-t border-[var(--vidya-border)]">
                          <p className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <HelpCircle className="w-4 h-4" aria-hidden="true" />
                            <span>AI-Generated Practice Questions (Not Official PYQs)</span>
                          </p>
                          {meta.generatedQuestions.map((gq, qIdx) => (
                            <div
                              key={gq.id}
                              className="rounded-xl border border-[var(--vidya-border)] p-3 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--vidya-text)]">
                                  Practice Q{qIdx + 1}: {gq.questionText}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--vidya-text-muted)]">
                                  {gq.difficulty} · {gq.questionType}
                                </span>
                              </div>
                              {gq.options.length > 0 && (
                                <ul className="space-y-1 pl-4 list-disc text-[var(--vidya-text-muted)]">
                                  {gq.options.map((opt, oi) => (
                                    <li key={oi}>
                                      {String.fromCharCode(65 + oi)}) {opt}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <details className="pt-1">
                                <summary className="cursor-pointer font-semibold text-[var(--vidya-primary)]">
                                  Show Answer &amp; Explanation
                                </summary>
                                <div className="mt-2 space-y-1 text-[var(--vidya-text-muted)]">
                                  <p>
                                    <strong>Answer:</strong> {gq.correctAnswer}
                                  </p>
                                  <p>
                                    <strong>Explanation:</strong> {gq.explanation}
                                  </p>
                                  <p className="text-[11px] opacity-80">
                                    Concept: {gq.concept} · {gq.relatedChapterOrTopic}
                                  </p>
                                </div>
                              </details>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Verified Sources Footer */}
                      {meta?.verifiedSourcesUsed && meta.verifiedSourcesUsed.length > 0 && (
                        <div className="pt-2.5 border-t border-[var(--vidya-border)] text-[11px] text-[var(--vidya-text-muted)] flex flex-wrap items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Verified Sources:</span>
                          {meta.verifiedSourcesUsed.map((src) => (
                            <span
                              key={`${src.type}-${src.id}`}
                              className="px-2 py-0.5 rounded-md bg-[var(--vidya-surface-elevated)] text-[var(--vidya-text)]"
                            >
                              {src.title}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Live DuckDuckGo Web Sources Footer */}
                      {meta?.webSourcesUsed && meta.webSourcesUsed.length > 0 && (
                        <div className="pt-2 border-t border-[var(--vidya-border)] text-[11px] text-[var(--vidya-text-muted)] flex flex-wrap items-center gap-2">
                          <Globe className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          <span>DuckDuckGo Web Sources:</span>
                          {meta.webSourcesUsed.slice(0, 4).map((src, sIdx) => (
                            <a
                              key={`${src.url}-${sIdx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              referrerPolicy="no-referrer"
                              title={src.extractedContent ? src.extractedContent.slice(0, 260) : src.snippet}
                              className="px-2 py-0.5 rounded-md bg-[var(--vidya-surface-elevated)] text-blue-700 dark:text-blue-400 underline hover:opacity-85 max-w-[240px] truncate"
                            >
                              {src.title}
                              {src.contentFetched ? ' · Full Content' : ''}
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Report Inaccurate Response Inline Drawer */}
                      {reportingMsgId === msg.id && (
                        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
                          <label htmlFor={`report-reason-${msg.id}`} className="block font-semibold">
                            Describe what looks inaccurate or needs syllabus verification:
                          </label>
                          <input
                            id={`report-reason-${msg.id}`}
                            type="text"
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            placeholder="e.g., Formula sign is incorrect or does not match board chapter"
                            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)]"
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
                })
              )}

              {/* Honest Active Request Indicator */}
              {busy && (
                <div
                  role="status"
                  className="rounded-2xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] px-4 py-3.5 flex items-center gap-3 text-xs sm:text-sm text-[var(--vidya-text-muted)] vidya-msg-enter"
                >
                  <div className="flex items-center gap-1" aria-hidden="true">
                    <span className="w-2 h-2 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot" />
                    <span
                      className="w-2 h-2 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot"
                      style={{ animationDelay: '180ms' }}
                    />
                    <span
                      className="w-2 h-2 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot"
                      style={{ animationDelay: '360ms' }}
                    />
                  </div>
                  <span>Vidya AI is analyzing and preparing your answer...</span>
                </div>
              )}

              {/* Personalized Quick Follow-up Actions */}
              {displayedMessages.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {(
                    [
                      ['explain_simpler', 'Explain More Simply'],
                      ['another_example', 'Another Example'],
                      ['step_by_step', 'Step by Step'],
                      ['summarize_topic', 'Summarize'],
                      ['give_practice_questions', 'Practice Questions'],
                      ['explain_my_mistake', 'Check Mistake'],
                    ] as Array<[AiFollowUpIntent, string]>
                  ).map(([intent, label]) => (
                    <button
                      key={intent}
                      type="button"
                      disabled={busy}
                      onClick={() => handleFollowUp(intent)}
                      className="min-h-10 px-3 py-1.5 rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] hover:bg-[var(--vidya-surface-elevated)] text-xs font-semibold text-[var(--vidya-text)] transition-colors cursor-pointer disabled:opacity-45"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Sticky Smart Bottom Composer */}
            <div className="sticky bottom-16 sm:bottom-2 z-20 space-y-2 pt-1 bg-[var(--vidya-bg)]/85 backdrop-blur-xs">
              {voiceFeedback && (
                <p role="status" className="text-xs font-medium text-[var(--vidya-secondary)] px-1">
                  {voiceFeedback}
                </p>
              )}

              {requestError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900 dark:text-red-200"
                >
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
                <div
                  role="status"
                  className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{reportNotice}</span>
                </div>
              )}

              <VidyaAiComposer
                composerRef={composerTextareaRef}
                value={promptInput}
                onChange={setPromptInput}
                onSubmit={() => void submitToAiTeacher()}
                onStop={() => abortRef.current?.abort()}
                busy={busy}
                disabled={aiStatus ? !aiStatus.aiEnabled || !aiStatus.configured : false}
                maxLength={aiStatus?.maxPromptChars || 3500}
                allowImages={allowImageDoubts}
                maxImages={maxImages}
                attachments={attachments}
                onAddImageFiles={handleAddImageFiles}
                onRetryAttachment={handleRetryAttachment}
                onRemoveAttachment={(id) =>
                  setAttachments((prev) => prev.filter((item) => item.id !== id))
                }
                onOpenCamera={() => setCameraOpen(true)}
                attachedDoc={attachedDoc}
                onPickDocFile={(file) => void handlePickDocumentText(file)}
                onClearDoc={() => {
                  setAttachedDoc(null);
                  setPastedMaterial('');
                }}
                voiceListening={voiceListening}
                onToggleVoice={handleToggleVoiceDoubt}
                voiceDisabled={!prefs.speechRecognitionEnabled}
                placeholder={
                  toolMode === 'notes_generator'
                    ? 'Optional topic focus (or press Send to generate notes)...'
                    : toolMode === 'practice_generator'
                    ? 'Optional topic focus (or press Send to generate practice questions)...'
                    : language === 'hi'
                    ? 'अपना प्रश्न लिखें, फ़ोटो या कैमरा जोड़ें, या माइक से बोलें...'
                    : 'Message Vidya AI, attach photos, or open camera...'
                }
                sendLabel="Send message to Vidya AI"
              />
            </div>
          </div>
        </div>
      )}

      <VidyaCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onConfirmCapture={handleCameraConfirm}
        onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
      />
    </div>
  );
}
