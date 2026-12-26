import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Headphones,
  HelpCircle,
  History,
  Layers,
  Repeat,
  RotateCcw,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  PublishedMediaAsset,
  PyqRecordsResponse,
} from '../../services/apiClient.ts';
import {
  ALL_YEARS_KEY,
  GENERAL_SUBJECT_ID,
  GENERAL_YEAR_KEY,
  aggregatePyqBank,
  type PyqBankAggregate,
  type SubjectPyqBucket,
  type UnifiedPyqEntry,
} from '../../shared/domain/pyqBank.ts';
import type {
  ClassLevel,
  PdfDocument,
  PyqQuestion,
  QuestionPaper,
  StudyNote,
  Subject,
} from '../../shared/types/academic.ts';
import type { LearningMode } from '../../shared/types/academic.ts';
import type { RichStudentBookmark } from '../../shared/types/student.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { EmptyState } from '../design-system/EmptyState.tsx';

export interface SubjectYearPyqBankProps {
  highContrast: boolean;
  mode: LearningMode;
  ttsEnabled: boolean;
  boardId: string;
  classLevel: ClassLevel;
  subjects: Subject[];
  pyqState: PyqRecordsResponse | null;
  pdfDocuments?: PdfDocument[];
  mediaAssets?: PublishedMediaAsset[];
  notes?: StudyNote[];
  bookmarks: RichStudentBookmark[];
  onOpenPdf: (doc: {
    assetId: string;
    title: string;
    extractedOcrText?: string;
    pageCount?: number;
    subjectId?: string;
    chapterId?: string;
  }) => void;
  onPreviewAsset?: (asset: PublishedMediaAsset) => void;
  onOpenNote?: (note: StudyNote) => void;
  onAskAiQuestion?: (q: PyqQuestion) => void;
  onAskAiMaterial?: (title: string, text: string, subjectId?: string, chapterId?: string) => void;
  onToggleBookmark: (
    resourceType: string,
    resourceId: string,
    title: string,
    subjectId: string,
    chapterId?: string
  ) => Promise<void> | void;
  onStartAudio: (
    id: string,
    title: string,
    text?: string,
    audioUrl?: string,
    sourceType?: 'pyq' | 'explanation' | 'note' | 'pdf'
  ) => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

type TypeFilterKey = 'all' | 'question' | 'paper_pdf' | 'note_file';
const ALL_SUBJECTS_ID = '__all_subjects__';

export function SubjectYearPyqBank({
  highContrast,
  mode,
  ttsEnabled,
  boardId: _boardId,
  classLevel: _classLevel,
  subjects,
  pyqState,
  pdfDocuments = [],
  mediaAssets = [],
  notes = [],
  bookmarks,
  onOpenPdf,
  onPreviewAsset,
  onOpenNote,
  onAskAiQuestion,
  onAskAiMaterial,
  onToggleBookmark,
  onStartAudio,
  onAnnounce,
}: SubjectYearPyqBankProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [selectedYearKey, setSelectedYearKey] = useState<string>(ALL_YEARS_KEY);
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [revealedAnswers, setRevealedAnswers] = useState<Record<string, boolean>>({});

  // Aggregate all sources into a unified PYQ Bank structure
  const bank: PyqBankAggregate = useMemo(() => {
    return aggregatePyqBank({
      subjects,
      questions: pyqState?.questions ?? [],
      papers: pyqState?.papers ?? [],
      pdfDocuments,
      mediaAssets,
      notes,
    });
  }, [subjects, pyqState, pdfDocuments, mediaAssets, notes]);

  // Combined "All Subjects" virtual bucket so every PYQ item is always 1 tap away
  const allSubjectsBucket: SubjectPyqBucket = useMemo(() => {
    const itemsByYear = new Map<string, UnifiedPyqEntry[]>();
    const allItems: UnifiedPyqEntry[] = [];
    let questionCount = 0;
    let paperCount = 0;
    let pdfCount = 0;
    let fileCount = 0;
    let noteCount = 0;
    for (const b of bank.subjects) {
      questionCount += b.questionCount;
      paperCount += b.paperCount;
      pdfCount += b.pdfCount;
      fileCount += b.fileCount;
      noteCount += b.noteCount;
      for (const item of b.allItems) {
        allItems.push(item);
        const list = itemsByYear.get(item.yearKey) ?? [];
        list.push(item);
        itemsByYear.set(item.yearKey, list);
      }
    }
    allItems.sort((a, b) => {
      if (a.numericYear && b.numericYear && a.numericYear !== b.numericYear) {
        return b.numericYear - a.numericYear;
      }
      return a.title.localeCompare(b.title);
    });
    return {
      subjectId: ALL_SUBJECTS_ID,
      subjectCode: 'ALL',
      subjectName: 'All Subjects',
      totalCount: allItems.length,
      questionCount,
      paperCount,
      pdfCount,
      fileCount,
      noteCount,
      availableYears: bank.allAvailableYears,
      itemsByYear,
      allItems,
    };
  }, [bank]);

  // Sort subjects with items first so students don't accidentally land on empty ones first
  const orderedSubjects = useMemo(() => {
    return [...bank.subjects].sort((a, b) => {
      if ((a.totalCount > 0) !== (b.totalCount > 0)) {
        return b.totalCount - a.totalCount;
      }
      if (a.subjectId === GENERAL_SUBJECT_ID) return 1;
      if (b.subjectId === GENERAL_SUBJECT_ID) return -1;
      return b.totalCount - a.totalCount;
    });
  }, [bank.subjects]);

  // Active Subject Bucket
  const activeBucket: SubjectPyqBucket | null = useMemo(() => {
    if (!selectedSubjectId) return null;
    if (selectedSubjectId === ALL_SUBJECTS_ID) return allSubjectsBucket;
    return bank.subjectLookup.get(selectedSubjectId) ?? null;
  }, [bank, selectedSubjectId, allSubjectsBucket]);

  // Filtered items when a subject is active
  const displayedItems = useMemo(() => {
    if (!activeBucket) return [];
    let items = activeBucket.allItems;

    // Filter by selected year
    if (selectedYearKey !== ALL_YEARS_KEY) {
      items = activeBucket.itemsByYear.get(selectedYearKey) ?? [];
    }

    // Filter by resource type
    if (typeFilter === 'question') {
      items = items.filter((item) => item.sourceType === 'question');
    } else if (typeFilter === 'paper_pdf') {
      items = items.filter(
        (item) => item.sourceType === 'paper' || item.sourceType === 'pdf_document'
      );
    } else if (typeFilter === 'note_file') {
      items = items.filter(
        (item) => item.sourceType === 'media_asset' || item.sourceType === 'note'
      );
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      items = items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.searchHaystack.includes(q) ||
          item.yearKey.includes(q)
      );
    }

    return items;
  }, [activeBucket, selectedYearKey, typeFilter, searchQuery]);

  const handleSelectSubject = (bucket: SubjectPyqBucket) => {
    setSelectedSubjectId(bucket.subjectId);
    setSelectedYearKey(ALL_YEARS_KEY);
    setTypeFilter('all');
    setSearchQuery('');
    onAnnounce(`Selected ${bucket.subjectName}. ${bucket.totalCount} PYQ items available.`);
  };

  const handleBackToSubjects = () => {
    setSelectedSubjectId(null);
    setSelectedYearKey(ALL_YEARS_KEY);
    setTypeFilter('all');
    setSearchQuery('');
    onAnnounce('Back to all subjects.');
  };

  const handleToggleAnswer = (itemId: string) => {
    setRevealedAnswers((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  // Repeated question clusters summary
  const exactCount = pyqState?.repeatedClusters.exactRepeat.length ?? 0;
  const similarCount = pyqState?.repeatedClusters.similarWording.length ?? 0;
  const conceptCount = pyqState?.repeatedClusters.repeatedConcept.length ?? 0;

  const totalClusters = exactCount + similarCount + conceptCount;

  return (
    <div className="space-y-4">
      {/* Compact PYQ Header */}
      <SurfacePanel highContrast={highContrast} className="space-y-3 p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <History className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>PYQ Bank</span>
          </h2>
          <span className="text-xs font-mono font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {bank.totalPyqItems} items · {bank.allAvailableYears.length} years
          </span>
        </div>

        {totalClusters > 0 && (
          <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-3 text-center sm:text-left">
            <div className="pr-2 sm:pr-4 space-y-0.5">
              <p className="font-semibold text-xs text-slate-900 dark:text-slate-100 leading-tight">
                Exact Repeats
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                {exactCount} clusters
              </p>
            </div>
            <div className="px-2 sm:px-4 space-y-0.5">
              <p className="font-semibold text-xs text-slate-900 dark:text-slate-100 leading-tight">
                Similar Wording
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                {similarCount} clusters
              </p>
            </div>
            <div className="pl-2 sm:pl-4 space-y-0.5">
              <p className="font-semibold text-xs text-slate-900 dark:text-slate-100 leading-tight">
                Repeated Concepts
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                {conceptCount} clusters
              </p>
            </div>
          </div>
        )}
      </SurfacePanel>

      {/* STEP 1: SUBJECT SELECTION VIEW */}
      {!selectedSubjectId && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                1. Choose a Subject (विषय चुनें)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Tap a subject card or view all PYQ files together.
              </p>
            </div>
            {bank.totalPyqItems > 0 && (
              <Button
                variant="primary"
                onClick={() => handleSelectSubject(allSubjectsBucket)}
              >
                <span>View All ({bank.totalPyqItems})</span>
              </Button>
            )}
          </div>

          {orderedSubjects.length === 0 && bank.totalPyqItems === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-6 h-6 text-blue-600" />}
              readinessLabel="0 Subjects Found"
              title="No subjects available for this class and stream"
              description="Subjects will appear here once published in the Admin Portal."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {orderedSubjects.map((bucket) => {
                const yearSpan =
                  bucket.availableYears.length > 0
                    ? `${bucket.availableYears[bucket.availableYears.length - 1]}–${bucket.availableYears[0]}`
                    : 'No years added';

                return (
                  <button
                    key={bucket.subjectId}
                    type="button"
                    onClick={() => handleSelectSubject(bucket)}
                    className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 sm:p-4.5 hover:border-blue-500 dark:hover:border-blue-500 transition-all cursor-pointer group flex flex-col justify-between space-y-3 min-h-[110px]"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase">
                          {bucket.subjectCode} {bucket.medium ? `· ${bucket.medium}` : ''}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          {bucket.totalCount} {bucket.totalCount === 1 ? 'item' : 'items'}
                        </span>
                      </div>
                      <h4 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {bucket.subjectName}
                      </h4>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {bucket.totalCount > 0 ? (
                          <>
                            {bucket.questionCount > 0 ? `${bucket.questionCount} Qs · ` : ''}
                            {bucket.paperCount + bucket.pdfCount + bucket.fileCount > 0
                              ? `${bucket.paperCount + bucket.pdfCount + bucket.fileCount} papers & files`
                              : ''}
                          </>
                        ) : (
                          'No PYQs yet'
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400">
                        <span>{yearSpan}</span>
                        <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STEP 2 & 3: SUBJECT SELECTED -> YEAR TABS & PYQ CONTENT FEED */}
      {selectedSubjectId && activeBucket && (
        <div className="space-y-5">
          {/* Back Navigation & Breadcrumb */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Button variant="secondary" onClick={handleBackToSubjects}>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>All Subjects</span>
              </Button>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activeBucket.subjectName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeBucket.subjectCode} · {activeBucket.totalCount} total items available
                </p>
              </div>
            </div>

            {/* In-subject Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search this subject..."
                className="w-full min-h-10 pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* STEP 2: HORIZONTALLY SCROLLABLE YEAR TABS (SINGLE ROW ON MOBILE) */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              2. Select Exam Year (वर्ष चुनें):
            </p>
            <div
              role="tablist"
              aria-label="Exam years"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedYearKey === ALL_YEARS_KEY}
                onClick={() => {
                  setSelectedYearKey(ALL_YEARS_KEY);
                  onAnnounce(`Showing all years for ${activeBucket.subjectName}`);
                }}
                className={`min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedYearKey === ALL_YEARS_KEY
                    ? mode === 'audio'
                      ? 'bg-teal-700 text-white shadow-xs dark:bg-teal-400 dark:text-slate-950'
                      : 'bg-blue-700 text-white shadow-xs dark:bg-blue-500 dark:text-slate-950'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                All Years ({activeBucket.totalCount})
              </button>

              {activeBucket.availableYears.map((yearKey) => {
                const count = activeBucket.itemsByYear.get(yearKey)?.length ?? 0;
                const isSelected = selectedYearKey === yearKey;

                return (
                  <button
                    key={yearKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelectedYearKey(yearKey);
                      onAnnounce(`Showing year ${yearKey}`);
                    }}
                    className={`min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? mode === 'audio'
                          ? 'bg-teal-700 text-white shadow-xs dark:bg-teal-400 dark:text-slate-950'
                          : 'bg-blue-700 text-white shadow-xs dark:bg-blue-500 dark:text-slate-950'
                        : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {yearKey} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Secondary Type Filter Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 text-xs">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`min-h-9 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              All ({activeBucket.totalCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('question')}
              className={`min-h-9 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                typeFilter === 'question'
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Questions ({activeBucket.questionCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('paper_pdf')}
              className={`min-h-9 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                typeFilter === 'paper_pdf'
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Papers &amp; PDFs ({activeBucket.paperCount + activeBucket.pdfCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('note_file')}
              className={`min-h-9 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                typeFilter === 'note_file'
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Files &amp; Notes ({activeBucket.fileCount + activeBucket.noteCount})
            </button>
          </div>

          {/* STEP 3: UNIFIED PYQ FEED */}
          {displayedItems.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6 text-blue-600" />}
              readinessLabel="0 items matching"
              title={
                activeBucket.totalCount === 0
                  ? `No PYQ items found in ${activeBucket.subjectName}`
                  : `No PYQ items found for ${selectedYearKey === ALL_YEARS_KEY ? 'this filter' : selectedYearKey}`
              }
              description={
                activeBucket.totalCount === 0 && bank.totalPyqItems > 0
                  ? `All ${bank.totalPyqItems} PYQ items are available under View All PYQs.`
                  : 'Try switching the year tab or clearing your search filter above.'
              }
              actionLabel={
                activeBucket.totalCount === 0 && bank.totalPyqItems > 0
                  ? `View All PYQs (${bank.totalPyqItems})`
                  : 'Show All Years'
              }
              onAction={() => {
                if (activeBucket.totalCount === 0 && bank.totalPyqItems > 0) {
                  handleSelectSubject(allSubjectsBucket);
                } else {
                  setSelectedYearKey(ALL_YEARS_KEY);
                  setTypeFilter('all');
                  setSearchQuery('');
                }
              }}
            />
          ) : (
            <div className="space-y-3">
              {displayedItems.map((item) => {
                const isBookmarked = bookmarks.some(
                  (b) =>
                    (b.resourceId === item.id ||
                      (item.rawQuestion && b.resourceId === item.rawQuestion.id) ||
                      (item.rawPaper && b.resourceId === item.rawPaper.id) ||
                      (item.rawPdfDoc && b.resourceId === item.rawPdfDoc.id)) &&
                    (b.resourceType === 'pyq' || b.resourceType === 'paper' || b.resourceType === 'pdf')
                );

                const answerVisible = Boolean(revealedAnswers[item.id]);

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-3 transition-colors"
                  >
                    {/* Item Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 font-semibold tabular-nums">
                          {item.yearKey}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-semibold uppercase text-[10px]">
                          {item.sourceType === 'question'
                            ? 'PYQ Question'
                            : item.sourceType === 'paper'
                              ? 'Board Paper'
                              : item.sourceType === 'pdf_document'
                                ? 'Study PDF'
                                : item.sourceType === 'media_asset'
                                  ? 'Exam File'
                                  : 'Exam Note'}
                        </span>
                        {item.subtitle && (
                          <span className="text-slate-500 dark:text-slate-400">· {item.subtitle}</span>
                        )}
                      </div>
                    </div>

                    {/* Question or Title Body */}
                    {item.sourceType === 'question' && item.rawQuestion ? (
                      <div className="space-y-2">
                        <p className="text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                          {item.rawQuestion.questionText}
                        </p>

                        {/* MCQ Options */}
                        {item.rawQuestion.questionFormat === 'mcq' &&
                          Array.isArray(item.rawQuestion.options) &&
                          item.rawQuestion.options.length > 0 && (
                            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs text-slate-700 dark:text-slate-300">
                              {item.rawQuestion.options.map((opt, optIdx) => (
                                <li
                                  key={optIdx}
                                  className={`px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 ${
                                    answerVisible && item.rawQuestion?.correctOptionIndex === optIdx
                                      ? 'bg-emerald-50 text-emerald-900 border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700 font-semibold'
                                      : ''
                                  }`}
                                >
                                  <strong>{String.fromCharCode(65 + optIdx)}.</strong> {opt}
                                </li>
                              ))}
                            </ul>
                          )}

                        {/* Revealed Answer */}
                        {answerVisible && (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5 text-xs">
                            <p className="text-slate-900 dark:text-slate-100">
                              <strong>Verified Answer:</strong> {item.rawQuestion.answerText || 'Answer key available in full marking scheme.'}
                            </p>
                            {item.rawQuestion.explanationText && (
                              <p className="text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
                                <strong>Explanation:</strong> {item.rawQuestion.explanationText}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <h4 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {item.title}
                        </h4>
                        {item.rawPdfDoc?.extractedText && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {item.rawPdfDoc.extractedText}
                          </p>
                        )}
                        {item.rawNote?.contentMarkdown && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {item.rawNote.contentMarkdown}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Action Controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-medium">
                      {/* Open PDF or Preview File */}
                      {item.sourceType === 'paper' && item.rawPaper && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            onOpenPdf({
                              assetId: item.rawPaper!.pdfAssetId,
                              title: item.rawPaper!.title,
                              subjectId: item.subjectId,
                            })
                          }
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                          <span>Open PDF Paper</span>
                        </Button>
                      )}

                      {item.sourceType === 'pdf_document' && item.rawPdfDoc && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            onOpenPdf({
                              assetId: item.rawPdfDoc!.pdfAssetId,
                              title: item.rawPdfDoc!.title,
                              extractedOcrText: item.rawPdfDoc!.extractedText,
                              pageCount: item.rawPdfDoc!.pageCount,
                              subjectId: item.subjectId,
                              chapterId: item.chapterId,
                            })
                          }
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                          <span>Open PDF</span>
                        </Button>
                      )}

                      {item.sourceType === 'media_asset' && item.rawMediaAsset && (
                        <>
                          {item.rawMediaAsset.kind === 'pdf' ? (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                onOpenPdf({
                                  assetId: item.rawMediaAsset!.id,
                                  title: item.title,
                                  subjectId: item.subjectId,
                                  chapterId: item.chapterId,
                                })
                              }
                            >
                              <Eye className="w-4 h-4" aria-hidden="true" />
                              <span>Open PDF</span>
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              onClick={() => onPreviewAsset?.(item.rawMediaAsset!)}
                            >
                              <Eye className="w-4 h-4" aria-hidden="true" />
                              <span>Preview File</span>
                            </Button>
                          )}
                        </>
                      )}

                      {item.sourceType === 'note' && item.rawNote && (
                        <Button
                          variant="secondary"
                          onClick={() => onOpenNote?.(item.rawNote!)}
                        >
                          <FileText className="w-4 h-4" aria-hidden="true" />
                          <span>Read Note</span>
                        </Button>
                      )}

                      {/* Question specific Answer Reveal */}
                      {item.sourceType === 'question' && item.rawQuestion && (
                        <Button
                          variant="secondary"
                          onClick={() => handleToggleAnswer(item.id)}
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                          <span>{answerVisible ? 'Hide Answer' : 'Show Answer'}</span>
                        </Button>
                      )}

                      {/* Ask AI / Explain with AI */}
                      {item.sourceType === 'question' && item.rawQuestion && onAskAiQuestion && (
                        <Button
                          variant="secondary"
                          onClick={() => onAskAiQuestion(item.rawQuestion!)}
                        >
                          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          <span>Explain with AI</span>
                        </Button>
                      )}

                      {item.sourceType !== 'question' && onAskAiMaterial && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            onAskAiMaterial(
                              item.title,
                              item.rawPdfDoc?.extractedText || item.rawNote?.contentMarkdown || item.title,
                              item.subjectId,
                              item.chapterId
                            )
                          }
                        >
                          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          <span>Ask AI</span>
                        </Button>
                      )}

                      {/* Bookmark Toggle */}
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void onToggleBookmark(
                            item.sourceType === 'question'
                              ? 'pyq'
                              : item.sourceType === 'paper'
                                ? 'paper'
                                : 'pdf',
                            item.rawQuestion?.id || item.rawPaper?.id || item.rawPdfDoc?.pdfAssetId || item.id,
                            item.title,
                            item.subjectId,
                            item.chapterId
                          )
                        }
                      >
                        <Bookmark className="w-4 h-4" aria-hidden="true" />
                        <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                      </Button>

                      {/* TTS Listen */}
                      {ttsEnabled && (
                        <Button
                          variant={mode === 'audio' ? 'audio' : 'secondary'}
                          onClick={() => {
                            if (item.sourceType === 'question' && item.rawQuestion) {
                              onStartAudio(
                                `pyq-${item.rawQuestion.id}`,
                                `PYQ ${item.yearKey}`,
                                `Question: ${item.rawQuestion.questionText}. Verified Answer: ${item.rawQuestion.answerText || ''}`,
                                undefined,
                                'pyq'
                              );
                            } else if (item.rawPdfDoc?.extractedText) {
                              onStartAudio(
                                `pdf-doc-${item.rawPdfDoc.id}`,
                                item.title,
                                item.rawPdfDoc.extractedText,
                                undefined,
                                'pdf'
                              );
                            } else if (item.rawNote?.contentMarkdown) {
                              onStartAudio(
                                `note-${item.rawNote.id}`,
                                item.title,
                                item.rawNote.contentMarkdown,
                                undefined,
                                'note'
                              );
                            } else {
                              onStartAudio(
                                item.id,
                                item.title,
                                `${item.title}. ${item.subtitle}`,
                                item.deliveryUrl,
                                'pyq'
                              );
                            }
                          }}
                        >
                          <Headphones className="w-4 h-4" aria-hidden="true" />
                          <span>Listen</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
