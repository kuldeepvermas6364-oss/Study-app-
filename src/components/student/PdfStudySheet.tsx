import {
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Crop,
  FileText,
  ListChecks,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { requestAiTeacherAssist } from '../../services/apiClient.ts';
import {
  clampTimerMinutes,
  formatTimerClock,
  listAnnotatedPages,
  PDF_TIMER_PRESETS,
  type PdfPageNote,
  type PdfTimerPhase,
  type PdfTimerSettings,
} from '../../shared/domain/pdfStudyTools.ts';
import {
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import type {
  AiGeneratedPracticeItem,
  AiLanguage,
  AiTeacherResponsePayload,
} from '../../shared/types/ai.ts';
import type { ClassLevel } from '../../shared/types/academic.ts';
import { VidyaMarkdownRenderer } from './VidyaMarkdownRenderer.tsx';

export type PdfStudySheetTab = 'ai' | 'notes' | 'quiz' | 'timer';

interface PdfStudySheetProps {
  open: boolean;
  activeTab: PdfStudySheetTab;
  onTabChange: (tab: PdfStudySheetTab) => void;
  onClose: () => void;
  title: string;
  currentPage: number;
  numPages: number;
  currentPageText: string;
  token?: string | null;
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  pendingCrop: { dataUrl: string; mimeType: string } | null;
  pendingSelectionText: string;
  onClearPendingCrop: () => void;
  onClearPendingSelection: () => void;
  onStartCropMode: () => void;
  onCaptureFullPageSnapshot: () => { dataUrl: string; mimeType: string } | null;
  onJumpToPage: (pageNumber: number) => void;
  notesMap: Record<number, PdfPageNote>;
  onSaveNote: (pageNumber: number, text: string) => void;
  timerPhase: PdfTimerPhase;
  timerSeconds: number;
  timerRunning: boolean;
  timerSettings: PdfTimerSettings;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onSkipTimerPhase: () => void;
  onUpdateTimerSettings: (next: PdfTimerSettings) => void;
  onSpeakText?: (id: string, title: string, text: string) => void;
  onStopAudio?: () => void;
  isSpeakingId?: string | null;
}

const QUICK_AI_PROMPTS = [
  'Isko aasan Hinglish mein samjhao',
  'Step-by-step solve karke batao',
  'Important formulas aur points batao',
];

export function PdfStudySheet({
  open,
  activeTab,
  onTabChange,
  onClose,
  title,
  currentPage,
  numPages,
  currentPageText,
  token,
  boardId = 'board-cbse',
  classLevel = 12,
  streamId,
  subjectId,
  subjectName,
  chapterId,
  chapterTitle,
  pendingCrop,
  pendingSelectionText,
  onClearPendingCrop,
  onClearPendingSelection,
  onStartCropMode,
  onCaptureFullPageSnapshot,
  onJumpToPage,
  notesMap,
  onSaveNote,
  timerPhase,
  timerSeconds,
  timerRunning,
  timerSettings,
  onToggleTimer,
  onResetTimer,
  onSkipTimerPhase,
  onUpdateTimerSettings,
  onSpeakText,
  onStopAudio,
  isSpeakingId,
}: PdfStudySheetProps) {
  const [aiLanguage, setAiLanguage] = useState<AiLanguage>('hinglish');
  const [doubtInput, setDoubtInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiReply, setAiReply] = useState<AiTeacherResponsePayload | null>(null);
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);
  const [draftNote, setDraftNote] = useState(notesMap[currentPage]?.text ?? '');

  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryReply, setSummaryReply] = useState<AiTeacherResponsePayload | null>(null);

  const [quizBusy, setQuizBusy] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizItems, setQuizItems] = useState<AiGeneratedPracticeItem[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});

  const [customFocus, setCustomFocus] = useState(String(timerSettings.focusMinutes));
  const [customBreak, setCustomBreak] = useState(String(timerSettings.breakMinutes));

  useEffect(() => {
    setDraftNote(notesMap[currentPage]?.text ?? '');
    setNoteSavedFlag(false);
  }, [currentPage, notesMap]);

  useEffect(() => {
    setCustomFocus(String(timerSettings.focusMinutes));
    setCustomBreak(String(timerSettings.breakMinutes));
  }, [timerSettings.focusMinutes, timerSettings.breakMinutes]);

  if (!open) return null;

  const annotatedPages = listAnnotatedPages(notesMap);
  const aiSpeakId = `pdf-study-ai-${currentPage}`;
  const summarySpeakId = `pdf-study-summary-${currentPage}`;
  const totalPhaseSeconds =
    (timerPhase === 'focus' ? timerSettings.focusMinutes : timerSettings.breakMinutes) * 60;
  const progressRatio = Math.max(0, Math.min(1, 1 - timerSeconds / Math.max(1, totalPhaseSeconds)));

  const buildContext = () => ({
    boardId,
    classLevel,
    streamId,
    subjectId,
    subjectName,
    chapterId,
    chapterTitle,
    language: aiLanguage,
    explanationLevel: 'standard' as const,
  });

  const handleNoteChange = (nextVal: string) => {
    setDraftNote(nextVal);
    onSaveNote(currentPage, nextVal);
    setNoteSavedFlag(true);
  };

  const handleAppendToPageNotes = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const existing = notesMap[currentPage]?.text?.trim() ?? '';
    const merged = existing ? `${existing}\n\n---\n${clean}` : clean;
    onSaveNote(currentPage, merged);
    setDraftNote(merged);
    setNoteSavedFlag(true);
    onTabChange('notes');
  };

  const handleListenAi = (id: string, heading: string, rawText: string) => {
    if (!onSpeakText) return;
    if (isSpeakingId === id) {
      onStopAudio?.();
      return;
    }
    const shouldHindi = aiLanguage !== 'en' || hasRomanizedHinglishCues(rawText);
    const spoken = shouldHindi ? convertHinglishToSpokenHindi(rawText) : rawText;
    onSpeakText(id, heading, spoken);
  };

  const runDoubtRequest = async (promptOverride?: string, sendWholePage = false) => {
    if (aiBusy) return;
    if (!token) {
      setAiError('Sign in karein taaki AI Teacher aapka doubt solve kar sake.');
      return;
    }
    const trimmedPrompt = (promptOverride ?? doubtInput).trim();
    let imagePayload: { imageBase64: string; imageMimeType: string } | undefined;

    if (pendingCrop) {
      imagePayload = {
        imageBase64: pendingCrop.dataUrl,
        imageMimeType: pendingCrop.mimeType,
      };
    } else if (sendWholePage || (!currentPageText.trim() && !pendingSelectionText.trim())) {
      const snap = onCaptureFullPageSnapshot();
      if (snap) {
        imagePayload = {
          imageBase64: snap.dataUrl,
          imageMimeType: snap.mimeType,
        };
      }
    }

    const materialExcerpt = pendingSelectionText.trim() || currentPageText.trim().slice(0, 2200);
    const finalPrompt =
      trimmedPrompt ||
      (pendingCrop
        ? 'Is cropped part ko aasan Hinglish mein step-by-step samjhao.'
        : pendingSelectionText
        ? 'Is selected text ko aasan Hinglish mein samjhao.'
        : `PDF "${title}" ke page ${currentPage} ko aasan Hinglish mein samjhao.`);

    setAiBusy(true);
    setAiError(null);
    try {
      const res = await requestAiTeacherAssist(token, {
        toolMode: imagePayload ? 'doubt_solver' : 'chat',
        prompt: finalPrompt,
        context: buildContext(),
        selectedMaterialText: materialExcerpt || undefined,
        sourceContext: 'pdf_study_sheet',
        imageBase64: imagePayload?.imageBase64,
        imageMimeType: imagePayload?.imageMimeType,
      });
      setAiReply(res.response);
      if (!promptOverride) setDoubtInput('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI doubt solver error. Please retry.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleDoubtSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runDoubtRequest();
  };

  const handleGenerateSummary = async () => {
    if (summaryBusy) return;
    if (!token) {
      setSummaryError('Sign in karein taaki AI summary bana sake.');
      return;
    }
    const textExcerpt = currentPageText.trim().slice(0, 2400);
    const snap = !textExcerpt ? onCaptureFullPageSnapshot() : null;
    setSummaryBusy(true);
    setSummaryError(null);
    try {
      const res = await requestAiTeacherAssist(token, {
        toolMode: 'notes_generator',
        notesFormat: 'one_page_revision',
        prompt: `PDF "${title}" ke page ${currentPage} ke short revision points aur formulas Hinglish mein banao.`,
        context: buildContext(),
        selectedMaterialText: textExcerpt || undefined,
        sourceContext: 'pdf_study_sheet',
        imageBase64: snap?.dataUrl,
        imageMimeType: snap?.mimeType,
      });
      setSummaryReply(res.response);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Unable to generate page summary.');
    } finally {
      setSummaryBusy(false);
    }
  };

  const handleGenerateQuiz = async () => {
    if (quizBusy) return;
    if (!token) {
      setQuizError('Sign in karein taaki practice quiz ban sake.');
      return;
    }
    const textExcerpt = currentPageText.trim().slice(0, 2400);
    const snap = !textExcerpt ? onCaptureFullPageSnapshot() : null;
    setQuizBusy(true);
    setQuizError(null);
    setSelectedAnswers({});
    try {
      const res = await requestAiTeacherAssist(token, {
        toolMode: 'practice_generator',
        practiceType: 'mcq',
        difficulty: 'medium',
        prompt: `PDF "${title}" ke page ${currentPage} par based 3 MCQ practice questions aur Hinglish explanation do.`,
        context: buildContext(),
        selectedMaterialText: textExcerpt || undefined,
        sourceContext: 'pdf_study_sheet',
        imageBase64: snap?.dataUrl,
        imageMimeType: snap?.mimeType,
      });
      setQuizItems(res.response.generatedQuestions || []);
      if (!res.response.generatedQuestions?.length) {
        setQuizError('Is page se MCQ questions nahi ban paye. Thoda clear page try karein.');
      }
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : 'Unable to generate practice quiz.');
    } finally {
      setQuizBusy(false);
    }
  };

  const applyCustomTimer = () => {
    const f = clampTimerMinutes(Number(customFocus), timerSettings.focusMinutes);
    const b = clampTimerMinutes(Number(customBreak), timerSettings.breakMinutes);
    onUpdateTimerSettings({ ...timerSettings, focusMinutes: f, breakMinutes: b });
  };

  const tabs: ReadonlyArray<{ id: PdfStudySheetTab; label: string }> = [
    { id: 'ai', label: 'Ask AI' },
    { id: 'notes', label: 'Notes' },
    { id: 'quiz', label: 'Quiz' },
    { id: 'timer', label: 'Timer' },
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-end lg:items-stretch lg:justify-end bg-black/45 backdrop-blur-[2px]">
      <button
        type="button"
        aria-label="Close study sheet backdrop"
        onClick={onClose}
        className="absolute inset-0 cursor-pointer"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="PDF Study Tools"
        className="relative z-10 w-full lg:w-[440px] max-h-[82vh] lg:max-h-full lg:h-full rounded-t-3xl lg:rounded-none bg-white dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              Study Tools
            </h3>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Page {currentPage} / {numPages}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="AI explanation language"
              value={aiLanguage}
              onChange={(e) => {
                const v = e.target.value;
                setAiLanguage(v === 'hi' ? 'hi' : v === 'en' ? 'en' : 'hinglish');
              }}
              className="min-h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="hinglish">Hinglish</option>
              <option value="hi">हिन्दी</option>
              <option value="en">English</option>
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close study tools"
              className="min-h-10 min-w-10 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1.5 mx-3 mt-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 shrink-0">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`min-h-10 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.id === 'ai' && <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                {tab.id === 'notes' && <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />}
                {tab.id === 'quiz' && <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />}
                {tab.id === 'timer' && <Clock className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'ai' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartCropMode();
                  }}
                  className="min-h-11 px-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Crop className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Crop Doubt</span>
                </button>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void runDoubtRequest(`Is page ${currentPage} ko aasan Hinglish mein samjhao.`, true)}
                  className="min-h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Explain Page</span>
                </button>
              </div>

              {pendingCrop && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-blue-800 dark:text-blue-200">
                    <span>Cropped doubt region ready</span>
                    <button
                      type="button"
                      onClick={onClearPendingCrop}
                      className="underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <img
                    src={pendingCrop.dataUrl}
                    alt="Cropped PDF region"
                    className="max-h-36 w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                  />
                </div>
              )}

              {pendingSelectionText && (
                <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/30 p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-medium text-teal-800 dark:text-teal-200">
                    <span>Selected text</span>
                    <button
                      type="button"
                      onClick={onClearPendingSelection}
                      className="underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-200 line-clamp-3">
                    {pendingSelectionText}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {QUICK_AI_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void runDoubtRequest(qp)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <form onSubmit={handleDoubtSubmit} className="flex items-end gap-2">
                <textarea
                  value={doubtInput}
                  onChange={(e) => setDoubtInput(e.target.value)}
                  rows={2}
                  placeholder="Apna doubt likhein (Hinglish / Hindi / English)..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  disabled={aiBusy}
                  aria-label="Send doubt to AI"
                  className="min-h-11 min-w-11 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 flex items-center justify-center cursor-pointer disabled:opacity-60"
                >
                  {aiBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </form>

              {aiError && (
                <p className="text-xs text-red-700 dark:text-red-300 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-2.5">
                  {aiError}
                </p>
              )}

              {aiReply && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                      Vidya AI Explanation
                    </span>
                    <div className="flex items-center gap-1.5">
                      {onSpeakText && (
                        <button
                          type="button"
                          onClick={() =>
                            handleListenAi(
                              aiSpeakId,
                              `Page ${currentPage} AI Answer`,
                              aiReply.spokenSummary || aiReply.answerMarkdown
                            )
                          }
                          className="min-h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isSpeakingId === aiSpeakId ? (
                            <Square className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Volume2 className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{isSpeakingId === aiSpeakId ? 'Stop' : 'Listen'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAppendToPageNotes(aiReply.answerMarkdown)}
                        className="min-h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                        <span>Save Note</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-xs leading-relaxed text-slate-800 dark:text-slate-100">
                    <VidyaMarkdownRenderer
                      markdown={aiReply.answerMarkdown}
                      isHindi={aiLanguage === 'hi'}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Page {currentPage} Personal Note
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {noteSavedFlag ? 'Saved on device' : draftNote.trim() ? 'Loaded' : 'Auto-saves'}
                </span>
              </div>
              <textarea
                value={draftNote}
                onChange={(e) => handleNoteChange(e.target.value)}
                rows={7}
                placeholder="Yahan formulas, important lines, ya apna revision note likhein..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {draftNote.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => handleNoteChange('')}
                  className="min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear Page Note</span>
                </button>
              )}

              {annotatedPages.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Saved Notes ({annotatedPages.length} pages)
                  </p>
                  <div className="space-y-1.5">
                    {annotatedPages.map((entry) => (
                      <button
                        key={entry.pageNumber}
                        type="button"
                        onClick={() => onJumpToPage(entry.pageNumber)}
                        className={`w-full text-left rounded-lg border p-2.5 text-xs cursor-pointer ${
                          entry.pageNumber === currentPage
                            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">
                          Page {entry.pageNumber}
                        </span>
                        <p className="mt-0.5 text-slate-700 dark:text-slate-300 line-clamp-1">
                          {entry.text}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'quiz' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={summaryBusy}
                  onClick={() => void handleGenerateSummary()}
                  className="min-h-11 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {summaryBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>Page Summary</span>
                </button>
                <button
                  type="button"
                  disabled={quizBusy}
                  onClick={() => void handleGenerateQuiz()}
                  className="min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {quizBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ListChecks className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>Quick Quiz (3)</span>
                </button>
              </div>

              {summaryError && (
                <p className="text-xs text-red-700 dark:text-red-300 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-2.5">
                  {summaryError}
                </p>
              )}

              {summaryReply && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                      Page {currentPage} Revision Summary
                    </span>
                    <div className="flex items-center gap-1.5">
                      {onSpeakText && (
                        <button
                          type="button"
                          onClick={() =>
                            handleListenAi(
                              summarySpeakId,
                              `Page ${currentPage} Summary`,
                              summaryReply.spokenSummary || summaryReply.answerMarkdown
                            )
                          }
                          className="min-h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" aria-hidden="true" />
                          <span>{isSpeakingId === summarySpeakId ? 'Stop' : 'Listen'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAppendToPageNotes(summaryReply.answerMarkdown)}
                        className="min-h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-xs leading-relaxed text-slate-800 dark:text-slate-100">
                    <VidyaMarkdownRenderer
                      markdown={summaryReply.answerMarkdown}
                      isHindi={aiLanguage === 'hi'}
                    />
                  </div>
                </div>
              )}

              {quizError && (
                <p className="text-xs text-red-700 dark:text-red-300 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-2.5">
                  {quizError}
                </p>
              )}

              {quizItems.length > 0 && (
                <div className="space-y-3">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    AI-generated practice · Tap an option to check
                  </p>
                  {quizItems.map((q, idx) => {
                    const chosen = selectedAnswers[q.id];
                    const correct = q.correctAnswer.trim().toLowerCase();
                    return (
                      <div
                        key={q.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5"
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {q.questionText}
                        </p>
                        <div className="space-y-1.5">
                          {q.options.map((opt) => {
                            const isPicked = chosen === opt;
                            const isRightOpt =
                              opt.trim().toLowerCase() === correct ||
                              (correct.length === 1 &&
                                opt.trim().toLowerCase().startsWith(`${correct})`));
                            const tone = !chosen
                              ? 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                              : isRightOpt
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                              : isPicked
                              ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                              : 'border-slate-200 dark:border-slate-800 opacity-70';
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                className={`w-full text-left min-h-10 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer ${tone}`}
                              >
                                <span>{opt}</span>
                                {chosen && isRightOpt && (
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {chosen && q.explanation && (
                          <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2">
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'timer' && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2 py-2">
                <div className="relative flex h-36 w-36 items-center justify-center">
                  <svg className="h-36 w-36 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="8"
                      className="text-slate-200 dark:text-slate-800"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 52}
                      strokeDashoffset={2 * Math.PI * 52 * (1 - progressRatio)}
                      className={
                        timerPhase === 'break'
                          ? 'text-teal-600 dark:text-teal-400'
                          : 'text-blue-700 dark:text-blue-400'
                      }
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {timerPhase === 'focus' ? 'Focus' : 'Break'}
                    </span>
                    <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                      {formatTimerClock(timerSeconds)}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Completed focus sessions: <span className="font-mono font-bold tabular-nums">{timerSettings.completedSessions}</span>
                </p>

                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={onToggleTimer}
                    className="min-h-11 px-5 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    <span>{timerRunning ? 'Pause' : 'Start'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetTimer}
                    className="min-h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSkipTimerPhase}
                    className="min-h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    {timerPhase === 'focus' ? 'Break' : 'Focus'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Pomodoro Presets (Focus / Break min)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {PDF_TIMER_PRESETS.map((preset) => {
                    const active =
                      timerSettings.focusMinutes === preset.focusMinutes &&
                      timerSettings.breakMinutes === preset.breakMinutes;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateTimerSettings({
                            ...timerSettings,
                            focusMinutes: preset.focusMinutes,
                            breakMinutes: preset.breakMinutes,
                          })
                        }
                        className={`min-h-10 rounded-xl border text-xs font-mono font-semibold cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-950/40 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Focus (min)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={customFocus}
                    onChange={(e) => setCustomFocus(e.target.value)}
                    className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Break (min)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={customBreak}
                    onChange={(e) => setCustomBreak(e.target.value)}
                    className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-mono tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyCustomTimer}
                  className="min-h-10 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                >
                  Apply
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdateTimerSettings({
                    ...timerSettings,
                    soundEnabled: !timerSettings.soundEnabled,
                  })
                }
                className="w-full min-h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center justify-between cursor-pointer"
              >
                <span>Break alert chime</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {timerSettings.soundEnabled ? (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      On
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      Off
                    </>
                  )}
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
