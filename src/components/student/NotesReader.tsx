import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  prepareSpeechSegments,
  type SpeechSegment,
} from '../../shared/domain/speechPreparation.ts';
import type { Chapter, StudyNote, Subject } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';
import { NotesFooterAdSlot } from '../ads/AdManager.tsx';

interface NotesReaderProps {
  highContrast: boolean;
  ttsEnabled: boolean;
  audioStatus: 'idle' | 'playing' | 'paused' | 'stopped';
  activeAudioId: string | null;
  currentSegmentIndex?: number;
  totalSegments?: number;
  publishedNotes?: StudyNote[];
  chapters?: Chapter[];
  subjects?: Subject[];
  bookmarkedNoteIds?: string[];
  initialNoteId?: string;
  onToggleNoteBookmark?: (note: StudyNote) => void;
  onPreviewPdf?: (note: StudyNote) => void;
  onAskAi?: (note: StudyNote) => void;
  onStartAudio: (
    id: string,
    title: string,
    text: string,
    segments?: SpeechSegment[],
    startSegmentIndex?: number
  ) => void;
  onPauseAudio: () => void;
  onResumeAudio?: () => void;
  onStopAudio: () => void;
  onRepeatParagraph?: () => void;
  onPreviousParagraph?: () => void;
  onNextParagraph?: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

interface ReadingGuidePage {
  pageNumber: number;
  heading: string;
  paragraphs: string[];
  formulaLabel: string;
  formulaExpression: string;
  formulaSpokenExplanation: string;
  diagramTitle: string;
  diagramDescription: string;
}

const ACCESSIBILITY_READING_FORMAT_PAGES: ReadingGuidePage[] = [
  {
    pageNumber: 1,
    heading: 'Structured Headings, Readable Prose, and Formula Blocks',
    paragraphs: [
      'Study documents in VidyaSetu open silently in visual mode so sighted learners can read comfortably and screen-reader users are never interrupted by overlapping speech. Audio playback begins only when you explicitly press Listen.',
      'Mathematical expressions are presented in high-contrast monospace blocks paired with plain-language descriptions so both visual readers and screen readers parse every variable accurately.',
    ],
    formulaLabel: 'Sample Equation Layout (Linear & Visual Parity)',
    formulaExpression: 'F = (1 / 4πϵ₀) × (q₁ · q₂ / r²)',
    formulaSpokenExplanation:
      'Force equals one divided by four pi epsilon zero, multiplied by charge q one times q two divided by distance r squared.',
    diagramTitle: 'Unified Content Sync Diagram',
    diagramDescription:
      'Diagram description: One central study note record connects simultaneously to the visual reading pane (left branch) and the optional audio narration queue (right branch), saving page position and bookmarks in one shared progress profile.',
  },
  {
    pageNumber: 2,
    heading: 'Page Navigation, Bookmarks, and Resume Position',
    paragraphs: [
      'Multi-page notes and OCR-extracted PDFs are paginated with clear Page X of Y controls, keyboard focus stability, and bookmark toggles.',
      'Your last viewed page and audio timestamp remain synchronized whether you study in Normal Mode on desktop or switch to Audio Mode on a phone.',
    ],
    formulaLabel: 'Sample Rate Calculation Layout',
    formulaExpression: 't_adjusted = t_base / playback_speed',
    formulaSpokenExplanation:
      'Adjusted listening duration equals base duration divided by selected playback speed.',
    diagramTitle: 'Distraction-Free Audio State Flow',
    diagramDescription:
      'Diagram description: Starting a new audio track stops any prior track first, preventing simultaneous speech. Lesson completion stops cleanly unless Auto-Next Lesson is explicitly enabled in Settings.',
  },
];

export function NotesReader({
  highContrast,
  ttsEnabled,
  audioStatus,
  activeAudioId,
  currentSegmentIndex = 0,
  totalSegments = 0,
  publishedNotes = [],
  chapters = [],
  subjects = [],
  bookmarkedNoteIds = [],
  initialNoteId,
  onToggleNoteBookmark,
  onPreviewPdf,
  onAskAi,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onRepeatParagraph,
  onPreviousParagraph,
  onNextParagraph,
  onAnnounce,
}: NotesReaderProps) {
  const [selectedNoteId, setSelectedNoteId] = useState<string>(initialNoteId ?? '');
  const [pageIndex, setPageIndex] = useState(0);
  const [bookmarkedPages, setBookmarkedPages] = useState<number[]>([]);
  const [resumePageNumber, setResumePageNumber] = useState<number>(1);
  const [showFormatPreview, setShowFormatPreview] = useState(publishedNotes.length === 0);

  useEffect(() => {
    if (initialNoteId) {
      setSelectedNoteId(initialNoteId);
    }
  }, [initialNoteId]);

  const activePublishedNote =
    publishedNotes.find((n) => n.id === selectedNoteId) ?? publishedNotes[0] ?? null;

  const activeNoteSegments = useMemo(() => {
    if (!activePublishedNote?.contentMarkdown?.trim()) return [];
    return prepareSpeechSegments(activePublishedNote.contentMarkdown, {
      title: activePublishedNote.title,
      preferredLang: activePublishedNote.language?.toLowerCase().includes('hindi')
        ? 'hi-IN'
        : undefined,
    });
  }, [activePublishedNote]);

  const currentPage = ACCESSIBILITY_READING_FORMAT_PAGES[pageIndex];
  const trackId = activePublishedNote
    ? `note-${activePublishedNote.id}`
    : `reading-guide-page-${currentPage.pageNumber}`;
  const isThisPlaying = activeAudioId === trackId && audioStatus === 'playing';
  const isThisPaused = activeAudioId === trackId && audioStatus === 'paused';
  const isBookmarked = bookmarkedPages.includes(currentPage.pageNumber);

  const handlePageChange = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(ACCESSIBILITY_READING_FORMAT_PAGES.length - 1, nextIndex));
    setPageIndex(bounded);
    const nextNum = ACCESSIBILITY_READING_FORMAT_PAGES[bounded].pageNumber;
    setResumePageNumber(nextNum);
    onAnnounce(`Opened page ${nextNum} of ${ACCESSIBILITY_READING_FORMAT_PAGES.length}.`, 'navigation');
  };

  const handleToggleBookmark = () => {
    setBookmarkedPages((prev) => {
      const exists = prev.includes(currentPage.pageNumber);
      const next = exists
        ? prev.filter((p) => p !== currentPage.pageNumber)
        : [...prev, currentPage.pageNumber];
      onAnnounce(
        exists
          ? `Removed bookmark from page ${currentPage.pageNumber}.`
          : `Bookmarked page ${currentPage.pageNumber}.`,
        'navigation'
      );
      return next;
    });
  };

  const pageAudioScript = `${currentPage.heading}. ${currentPage.paragraphs.join(' ')} ${currentPage.formulaLabel}: ${currentPage.formulaSpokenExplanation}. ${currentPage.diagramDescription}`;

  return (
    <div className="space-y-6">
      {publishedNotes.length > 0 && activePublishedNote ? (
        <div className="space-y-6">
          <SurfacePanel highContrast={highContrast} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                Published Curriculum Notes ({publishedNotes.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowFormatPreview((v) => !v)}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showFormatPreview ? 'Hide Reading Layout Guide' : 'Show Reading Layout Guide'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {publishedNotes.map((note) => {
                const sub = subjects.find((s) => s.id === note.subjectId);
                const ch = chapters.find((c) => c.id === note.chapterId);
                const active = note.id === activePublishedNote.id;
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => {
                      setSelectedNoteId(note.id);
                      onAnnounce(`Opened note ${note.title}.`, 'navigation');
                    }}
                    aria-pressed={active}
                    className={`min-h-11 px-3.5 py-2 rounded-lg text-left text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{note.title}</span>
                    {(sub || ch) && (
                      <span className="block text-[11px] opacity-80">
                        {sub?.name ?? ''} {ch ? `· Ch ${ch.chapterNumber}` : ''}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </SurfacePanel>

          <SurfacePanel
            highContrast={highContrast}
            as="article"
            ariaLabelledBy="published-note-heading"
            className="space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                  {activePublishedNote.contentType ?? 'text_lesson'} ·{' '}
                  {activePublishedNote.language ?? 'English'}
                  {activeNoteSegments.length > 0
                    ? ` · ${activeNoteSegments.length} readable sections`
                    : ''}
                </p>
                <h2
                  id="published-note-heading"
                  className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
                >
                  {activePublishedNote.title}
                </h2>
              </div>

              {activePublishedNote.documentAssetId && onPreviewPdf && (
                <Button variant="secondary" onClick={() => onPreviewPdf(activePublishedNote)}>
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Open Attached File</span>
                </Button>
              )}
            </div>

            {activeNoteSegments.length > 0 ? (
              <div className="max-w-3xl space-y-3">
                {activeNoteSegments.map((seg, idx) => {
                  const isActiveSeg =
                    activeAudioId === trackId &&
                    audioStatus === 'playing' &&
                    currentSegmentIndex === idx;
                  return (
                    <div
                      key={seg.id}
                      className={`rounded-lg p-3 border transition-colors ${
                        isActiveSeg
                          ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-400'
                          : 'border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {seg.label} ({idx + 1}/{activeNoteSegments.length})
                        </span>
                        {ttsEnabled && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartAudio(
                                trackId,
                                activePublishedNote.title,
                                activePublishedNote.contentMarkdown,
                                activeNoteSegments,
                                idx
                              )
                            }
                            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            Listen From Here
                          </button>
                        )}
                      </div>
                      <p className="whitespace-pre-wrap text-base leading-[1.75] text-slate-800 dark:text-slate-200">
                        {seg.displayText}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="max-w-3xl whitespace-pre-wrap text-base leading-[1.75] text-slate-800 dark:text-slate-200">
                {activePublishedNote.contentMarkdown ||
                  'This note is an attached PDF document. Use Open Attached File above to read or download.'}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              {onToggleNoteBookmark && (
                <Button
                  variant={bookmarkedNoteIds.includes(activePublishedNote.id) ? 'primary' : 'secondary'}
                  onClick={() => onToggleNoteBookmark(activePublishedNote)}
                  aria-pressed={bookmarkedNoteIds.includes(activePublishedNote.id)}
                >
                  <Bookmark className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {bookmarkedNoteIds.includes(activePublishedNote.id)
                      ? 'Bookmarked'
                      : 'Bookmark Note'}
                  </span>
                </Button>
              )}

              {onAskAi && (
                <Button variant="secondary" onClick={() => onAskAi(activePublishedNote)}>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>Ask AI Teacher</span>
                </Button>
              )}

              {ttsEnabled ? (
                <>
                  {isThisPlaying ? (
                    <Button variant="secondary" onClick={onPauseAudio}>
                      <Pause className="w-4 h-4" aria-hidden="true" />
                      <span>Pause Listening</span>
                    </Button>
                  ) : isThisPaused && onResumeAudio ? (
                    <Button variant="audio" onClick={onResumeAudio}>
                      <Play className="w-4 h-4" aria-hidden="true" />
                      <span>Resume Listening</span>
                    </Button>
                  ) : (
                    <Button
                      variant="audio"
                      onClick={() =>
                        onStartAudio(
                          trackId,
                          activePublishedNote.title,
                          `${activePublishedNote.title}. ${activePublishedNote.contentMarkdown}`,
                          activeNoteSegments,
                          0
                        )
                      }
                    >
                      <Play className="w-4 h-4" aria-hidden="true" />
                      <span>Listen to This Note</span>
                    </Button>
                  )}

                  {activeAudioId === trackId && totalSegments > 1 && (
                    <>
                      {onPreviousParagraph && (
                        <Button variant="secondary" onClick={onPreviousParagraph}>
                          <span>Prev Para</span>
                        </Button>
                      )}
                      {onRepeatParagraph && (
                        <Button variant="secondary" onClick={onRepeatParagraph}>
                          <RotateCcw className="w-4 h-4" aria-hidden="true" />
                          <span>Repeat Para</span>
                        </Button>
                      )}
                      {onNextParagraph && (
                        <Button variant="secondary" onClick={onNextParagraph}>
                          <span>Next Para</span>
                        </Button>
                      )}
                    </>
                  )}

                  {(audioStatus === 'playing' || audioStatus === 'paused') && (
                    <Button variant="secondary" onClick={onStopAudio}>
                      <Square className="w-4 h-4" aria-hidden="true" />
                      <span>Stop Audio</span>
                    </Button>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span>Text-to-Speech is turned OFF in Settings</span>
                </span>
              )}
            </div>
          </SurfacePanel>
        </div>
      ) : (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            readinessLabel="Curriculum Notes: 0 Published for Current Stream"
            title="No curriculum study notes published for this stream yet"
            description="Published board notes, chapter PDFs, and DOCX-extracted lessons created by administrators appear here automatically. Below is the built-in Accessibility Reading Layout Guide."
            actionLabel={showFormatPreview ? 'Hide Reading Layout Guide' : 'Show Reading Layout Guide'}
            onAction={() => setShowFormatPreview((v) => !v)}
          />
        </SurfacePanel>
      )}

      {showFormatPreview && (
        <SurfacePanel
          highContrast={highContrast}
          as="article"
          ariaLabelledBy="notes-reader-heading"
          className="space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Built-In Accessibility Reading Guide · Page {currentPage.pageNumber} of{' '}
                {ACCESSIBILITY_READING_FORMAT_PAGES.length} · Resume Point: Page {resumePageNumber}
              </p>
              <h2
                id="notes-reader-heading"
                className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
              >
                {currentPage.heading}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={isBookmarked ? 'primary' : 'secondary'}
                onClick={handleToggleBookmark}
                aria-pressed={isBookmarked}
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                <span>{isBookmarked ? 'Bookmarked' : 'Bookmark Page'}</span>
              </Button>
            </div>
          </div>

          <div className="max-w-3xl space-y-4 text-base leading-[1.75] text-slate-800 dark:text-slate-200">
            {currentPage.paragraphs.map((para) => (
              <p key={para}>{para}</p>
            ))}
          </div>

          <div className="max-w-3xl rounded-lg bg-slate-100/80 dark:bg-slate-950 p-4 space-y-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {currentPage.formulaLabel}
            </p>
            <p className="font-mono text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100">
              {currentPage.formulaExpression}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Screen-reader text: {currentPage.formulaSpokenExplanation}
            </p>
          </div>

          <figure className="max-w-3xl pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <figcaption className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {currentPage.diagramTitle}
            </figcaption>
            <svg
              role="img"
              aria-label={currentPage.diagramTitle}
              viewBox="0 0 560 110"
              className="w-full max-w-lg h-auto text-slate-800 dark:text-slate-200"
            >
              <rect x="8" y="25" width="150" height="60" rx="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <text x="83" y="59" textAnchor="middle" fontSize="13" fill="currentColor">Shared Note Data</text>
              <line x1="158" y1="55" x2="215" y2="35" stroke="currentColor" strokeWidth="1.5" />
              <line x1="158" y1="55" x2="215" y2="75" stroke="currentColor" strokeWidth="1.5" />
              <rect x="215" y="10" width="165" height="40" rx="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <text x="297" y="34" textAnchor="middle" fontSize="12" fill="currentColor">Normal Visual Reader</text>
              <rect x="215" y="60" width="165" height="40" rx="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <text x="297" y="84" textAnchor="middle" fontSize="12" fill="currentColor">Audio Narration Queue</text>
              <line x1="380" y1="30" x2="425" y2="55" stroke="currentColor" strokeWidth="1.5" />
              <line x1="380" y1="80" x2="425" y2="55" stroke="currentColor" strokeWidth="1.5" />
              <rect x="425" y="25" width="125" height="60" rx="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <text x="487" y="59" textAnchor="middle" fontSize="12" fill="currentColor">Progress Sync</text>
            </svg>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {currentPage.diagramDescription}
            </p>
          </figure>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              {ttsEnabled ? (
                <>
                  {activeAudioId === `reading-guide-page-${currentPage.pageNumber}` && audioStatus === 'playing' ? (
                    <Button variant="secondary" onClick={onPauseAudio}>
                      <Pause className="w-4 h-4" aria-hidden="true" />
                      <span>Pause Listening</span>
                    </Button>
                  ) : activeAudioId === `reading-guide-page-${currentPage.pageNumber}` && audioStatus === 'paused' && onResumeAudio ? (
                    <Button variant="audio" onClick={onResumeAudio}>
                      <Play className="w-4 h-4" aria-hidden="true" />
                      <span>Resume Listening</span>
                    </Button>
                  ) : (
                    <Button
                      variant="audio"
                      onClick={() =>
                        onStartAudio(
                          `reading-guide-page-${currentPage.pageNumber}`,
                          currentPage.heading,
                          pageAudioScript,
                          prepareSpeechSegments(pageAudioScript, { title: currentPage.heading }),
                          0
                        )
                      }
                    >
                      <Play className="w-4 h-4" aria-hidden="true" />
                      <span>Listen to This Page</span>
                    </Button>
                  )}
                  {activeAudioId === `reading-guide-page-${currentPage.pageNumber}` && (audioStatus === 'playing' || audioStatus === 'paused') && (
                    <>
                      <Button variant="secondary" onClick={onStopAudio}>
                        <Square className="w-4 h-4" aria-hidden="true" />
                        <span>Stop Audio</span>
                      </Button>
                      <span className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                        {audioStatus === 'playing' ? 'Playing' : 'Paused'}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span>Text-to-Speech is turned OFF in Settings</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                disabled={pageIndex === 0}
                onClick={() => handlePageChange(pageIndex - 1)}
                aria-label="Previous reading page"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous Page</span>
              </Button>
              <Button
                variant="secondary"
                disabled={pageIndex === ACCESSIBILITY_READING_FORMAT_PAGES.length - 1}
                onClick={() => handlePageChange(pageIndex + 1)}
                aria-label="Next reading page"
              >
                <span>Next Page</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </SurfacePanel>
      )}
      <NotesFooterAdSlot />
    </div>
  );
}
