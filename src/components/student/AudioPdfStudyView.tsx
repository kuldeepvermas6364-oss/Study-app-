import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  prepareOcrPagesSpeechSegments,
  prepareSpeechSegments,
  type SpeechSegment,
} from '../../shared/domain/speechPreparation.ts';
import type { Chapter, PdfDocument, StudyNote, Subject } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

interface AudioPdfStudyViewProps {
  highContrast: boolean;
  ttsEnabled: boolean;
  speechLang: 'en-IN' | 'hi-IN';
  pdfDocuments: PdfDocument[];
  pdfNotes: StudyNote[];
  subjects: Subject[];
  chapters: Chapter[];
  audioStatus: 'idle' | 'playing' | 'paused' | 'stopped';
  activeAudioId: string | null;
  currentSegmentIndex: number;
  selectedPdfId?: string;
  activePdfPage: number;
  onSelectPdfPage: (pageNumber: number) => void;
  onOpenVisualPdfModal: (params: {
    assetId: string;
    title: string;
    extractedOcrText?: string;
    ocrPages?: PdfDocument['ocrPages'];
    ocrStatus?: PdfDocument['ocrStatus'];
    allowDownload?: boolean;
    initialPage?: number;
  }) => void;
  onStartAudio: (
    id: string,
    title: string,
    text: string,
    audioUrl?: string,
    segments?: SpeechSegment[],
    startSegmentIndex?: number
  ) => void;
  onPauseAudio: () => void;
  onResumeAudio: () => void;
  onStopAudio: () => void;
  onRepeatParagraph: () => void;
  onPreviousParagraph: () => void;
  onNextParagraph: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

export function AudioPdfStudyView({
  highContrast,
  ttsEnabled,
  speechLang,
  pdfDocuments,
  pdfNotes,
  subjects,
  chapters,
  audioStatus,
  activeAudioId,
  currentSegmentIndex,
  activePdfPage,
  onSelectPdfPage,
  onOpenVisualPdfModal,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onRepeatParagraph,
  onPreviousParagraph,
  onNextParagraph,
  onAnnounce,
}: AudioPdfStudyViewProps) {
  const unifiedItems = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      assetId: string;
      subjectId: string;
      chapterId: string | null;
      language: string;
      pageCount: number;
      extractedText: string;
      ocrPages: PdfDocument['ocrPages'];
      ocrStatus: PdfDocument['ocrStatus'];
      allowDownload: boolean;
      sourceKind: 'pdf_document' | 'pdf_note';
    }> = [
      ...pdfDocuments.map((d) => ({
        id: d.id,
        title: d.title,
        assetId: d.pdfAssetId,
        subjectId: d.subjectId,
        chapterId: d.chapterId,
        language: d.language,
        pageCount: Math.max(1, d.pageCount || d.ocrPages?.length || 1),
        extractedText: d.extractedText || '',
        ocrPages: d.ocrPages,
        ocrStatus: d.ocrStatus,
        allowDownload: d.allowDownload,
        sourceKind: 'pdf_document' as const,
      })),
      ...pdfNotes
        .filter((n) => n.documentAssetId)
        .map((n) => ({
          id: `note-pdf-${n.id}`,
          title: n.title,
          assetId: n.documentAssetId!,
          subjectId: n.subjectId,
          chapterId: n.chapterId,
          language: n.language ?? 'English',
          pageCount: 1,
          extractedText: n.contentMarkdown || '',
          ocrPages: undefined,
          ocrStatus: n.contentMarkdown?.trim() ? ('completed' as const) : ('none' as const),
          allowDownload: true,
          sourceKind: 'pdf_note' as const,
        })),
    ];
    return items;
  }, [pdfDocuments, pdfNotes]);

  const [selectedId, setSelectedId] = useState<string>('');
  const activeItem =
    unifiedItems.find((i) => i.id === selectedId) ?? unifiedItems[0] ?? null;

  useEffect(() => {
    if (activeItem && !selectedId) {
      setSelectedId(activeItem.id);
    }
  }, [activeItem, selectedId]);

  const orderedOcrPages = useMemo(() => {
    if (!activeItem?.ocrPages || activeItem.ocrPages.length === 0) return [];
    return [...activeItem.ocrPages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [activeItem]);

  const totalLogicalPages = Math.max(
    activeItem?.pageCount ?? 1,
    orderedOcrPages.length > 0 ? orderedOcrPages[orderedOcrPages.length - 1].pageNumber : 1
  );
  const clampedPage = Math.max(1, Math.min(totalLogicalPages, activePdfPage));

  const currentPageOcr = orderedOcrPages.find((p) => Number(p.pageNumber) === clampedPage) ?? null;

  const currentPageText = useMemo(() => {
    if (!activeItem) return '';
    if (currentPageOcr) {
      return currentPageOcr.readable ? currentPageOcr.text : '';
    }
    if (totalLogicalPages === 1) {
      return activeItem.extractedText;
    }
    return '';
  }, [activeItem, currentPageOcr, totalLogicalPages]);

  const currentPageSegments = useMemo(() => {
    if (!activeItem || !currentPageText.trim()) return [];
    return prepareSpeechSegments(`## Page ${clampedPage}\n\n${currentPageText}`, {
      title: activeItem.title,
      preferredLang: speechLang,
      pageNumber: clampedPage,
    });
  }, [activeItem, currentPageText, clampedPage, speechLang]);

  const fullDocSegments = useMemo(() => {
    if (!activeItem) return [];
    return prepareOcrPagesSpeechSegments(orderedOcrPages, activeItem.extractedText, {
      title: activeItem.title,
      preferredLang: speechLang,
    });
  }, [activeItem, orderedOcrPages, speechLang]);

  const sectionHeadings = useMemo(
    () =>
      fullDocSegments.filter(
        (s) => s.kind === 'title' || s.kind === 'chapter_heading' || s.kind === 'section_heading'
      ),
    [fullDocSegments]
  );

  if (unifiedItems.length === 0 || !activeItem) {
    return (
      <SurfacePanel highContrast={highContrast}>
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          readinessLabel="PDF & OCR Audio Library: 0 Published"
          title="No PDF Study Documents Published Yet"
          description="Published PDFs and scanned OCR transcripts created by administrators appear here with page-by-page and paragraph-by-paragraph audio controls."
        />
      </SurfacePanel>
    );
  }

  const sub = subjects.find((s) => s.id === activeItem.subjectId);
  const ch = chapters.find((c) => c.id === activeItem.chapterId);
  const pageTrackId = `pdf-audio-${activeItem.id}-p${clampedPage}`;
  const docTrackId = `pdf-audio-${activeItem.id}-full`;
  const isThisPlaying =
    (activeAudioId === pageTrackId || activeAudioId === docTrackId) &&
    audioStatus === 'playing';
  const isThisPaused =
    (activeAudioId === pageTrackId || activeAudioId === docTrackId) &&
    audioStatus === 'paused';

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="pdf-library-list-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pdf-library-list-heading" className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            PDF &amp; Scanned Document Audio Reader ({unifiedItems.length})
          </h2>
          <span className="text-xs font-mono text-teal-700 dark:text-teal-400">
            Voice commands: &ldquo;Next Page&rdquo;, &ldquo;Previous Page&rdquo;, &ldquo;Read This Page&rdquo;, &ldquo;Repeat&rdquo;
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {unifiedItems.map((item) => {
            const selected = item.id === activeItem.id;
            const itemSub = subjects.find((s) => s.id === item.subjectId);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  onSelectPdfPage(1);
                  onAnnounce(`Selected PDF ${item.title}.`, 'navigation');
                }}
                aria-pressed={selected}
                className={`min-h-14 text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                  selected
                    ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-400'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{item.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {itemSub?.name ?? 'Subject'} · {item.pageCount} page(s) · {item.language} · OCR:{' '}
                  {item.ocrStatus}
                </p>
              </button>
            );
          })}
        </div>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} as="article" ariaLabelledBy="active-pdf-audio-title" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
              {sub?.name ?? 'Study Material'} {ch ? `· Chapter ${ch.chapterNumber}: ${ch.title}` : ''} · Page{' '}
              {clampedPage} of {totalLogicalPages}
            </p>
            <h3 id="active-pdf-audio-title" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              {activeItem.title}
            </h3>
          </div>

          <Button
            variant="secondary"
            onClick={() =>
              onOpenVisualPdfModal({
                assetId: activeItem.assetId,
                title: activeItem.title,
                extractedOcrText: activeItem.extractedText,
                ocrPages: activeItem.ocrPages,
                ocrStatus: activeItem.ocrStatus,
                allowDownload: activeItem.allowDownload,
                initialPage: clampedPage,
              })
            }
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>Open Full PDF Viewer</span>
          </Button>
        </div>

        {/* Audio Document Playback Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {ttsEnabled ? (
            <>
              {isThisPlaying ? (
                <Button variant="audio" onClick={onPauseAudio}>
                  <Pause className="w-4 h-4" aria-hidden="true" />
                  <span>Pause Reading</span>
                </Button>
              ) : isThisPaused ? (
                <Button variant="audio" onClick={onResumeAudio}>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Resume Reading</span>
                </Button>
              ) : (
                <Button
                  variant="audio"
                  disabled={currentPageSegments.length === 0 && fullDocSegments.length === 0}
                  onClick={() => {
                    const segs =
                      currentPageSegments.length > 0 ? currentPageSegments : fullDocSegments;
                    const text = segs.map((s) => s.displayText).join('\n\n');
                    onStartAudio(
                      pageTrackId,
                      `${activeItem.title} (Page ${clampedPage})`,
                      text,
                      undefined,
                      segs
                    );
                  }}
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Listen to Page {clampedPage}</span>
                </Button>
              )}

              <Button
                variant="secondary"
                disabled={fullDocSegments.length === 0}
                onClick={() =>
                  onStartAudio(
                    docTrackId,
                    `${activeItem.title} (Complete Document)`,
                    fullDocSegments.map((s) => s.displayText).join('\n\n'),
                    undefined,
                    fullDocSegments
                  )
                }
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Read Complete Document</span>
              </Button>

              <Button variant="secondary" onClick={onRepeatParagraph} disabled={!activeAudioId}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Repeat Paragraph</span>
              </Button>

              <Button variant="secondary" onClick={onPreviousParagraph} disabled={!activeAudioId}>
                <span>Previous Paragraph</span>
              </Button>

              <Button variant="secondary" onClick={onNextParagraph} disabled={!activeAudioId}>
                <span>Next Paragraph</span>
              </Button>

              {(audioStatus === 'playing' || audioStatus === 'paused') && (
                <Button variant="secondary" onClick={onStopAudio}>
                  <Square className="w-4 h-4" aria-hidden="true" />
                  <span>Stop Reading</span>
                </Button>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Text-to-Speech is OFF in Audio Settings.</span>
            </p>
          )}
        </div>

        {/* Page-by-Page Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200 dark:border-slate-800 py-3">
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              disabled={clampedPage <= 1}
              onClick={() => {
                const nextP = Math.max(1, clampedPage - 1);
                onSelectPdfPage(nextP);
                onAnnounce(`Moved to PDF page ${nextP} of ${totalLogicalPages}.`, 'navigation');
              }}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Previous Page</span>
            </Button>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 px-2">
              Page {clampedPage} / {totalLogicalPages}
            </span>
            <Button
              variant="secondary"
              disabled={clampedPage >= totalLogicalPages}
              onClick={() => {
                const nextP = Math.min(totalLogicalPages, clampedPage + 1);
                onSelectPdfPage(nextP);
                onAnnounce(`Moved to PDF page ${nextP} of ${totalLogicalPages}.`, 'navigation');
              }}
            >
              <span>Next Page</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Section Jump Selector */}
        {sectionHeadings.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Select a Reading Section ({sectionHeadings.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {sectionHeadings.slice(0, 12).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    if (sec.pageNumber) onSelectPdfPage(sec.pageNumber);
                    onStartAudio(
                      docTrackId,
                      `${activeItem.title} — ${sec.displayText}`,
                      fullDocSegments.map((s) => s.displayText).join('\n\n'),
                      undefined,
                      fullDocSegments,
                      sec.index
                    );
                  }}
                  className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {sec.displayText.slice(0, 52)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Current Page Structured Content or Honest Scanned/Missing OCR Notice */}
        {currentPageSegments.length > 0 ? (
          <div className="space-y-3">
            {currentPageSegments.map((seg, idx) => {
              const isActiveSeg =
                (activeAudioId === pageTrackId || activeAudioId === docTrackId) &&
                currentSegmentIndex === idx &&
                audioStatus === 'playing';
              return (
                <div
                  key={seg.id}
                  className={`rounded-lg border p-3.5 space-y-1.5 ${
                    isActiveSeg
                      ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-400'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400">
                      {seg.label}
                    </span>
                    {ttsEnabled && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartAudio(
                            pageTrackId,
                            `${activeItem.title} (Page ${clampedPage})`,
                            currentPageText,
                            undefined,
                            currentPageSegments,
                            idx
                          )
                        }
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        Read From Here
                      </button>
                    )}
                  </div>
                  <p className="text-sm sm:text-base leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {seg.displayText}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            role="status"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2 text-sm text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Readable Text Unavailable on Page {clampedPage}</span>
            </div>
            <p className="text-xs leading-relaxed">
              {currentPageOcr && !currentPageOcr.readable
                ? `OCR could not extract readable text on Page ${clampedPage} (${currentPageOcr.note || 'unreadable or blank scan'}). No text is fabricated.`
                : activeItem.extractedText.trim()
                ? 'Page-specific OCR breakdown is unavailable; use "Read Complete Document" above to listen to the verified full-document OCR transcript.'
                : 'This PDF appears to be a scanned image without verified OCR text yet. Open the visual PDF viewer or ask an Administrator to run Gemini OCR in the Admin Panel.'}
            </p>
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}
