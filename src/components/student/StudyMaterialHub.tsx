import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  FileText,
  Headphones,
  HelpCircle,
  Layers,
  Search,
  Video,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { PublishedMediaAsset } from '../../services/apiClient.ts';
import type {
  AudioContentItem,
  Chapter,
  LearningMode,
  PdfDocument,
  PyqQuestion,
  StudyNote,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import type { AccessibilityPreferences } from '../../shared/types/accessibility.ts';
import type { RichStudentBookmark } from '../../shared/types/student.ts';
import { AssetPreviewModal } from '../admin/AdminSharedUi.tsx';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { AdPlacement, StudyContentAdSlot } from '../ads/AdManager.tsx';
import { BannerAd } from '../ads/BannerAd.tsx';
import { NativeAd } from '../ads/NativeAd.tsx';
import { chunkStudyItemsForAds } from '../../shared/domain/ads.ts';
import { EmptyState } from '../design-system/EmptyState.tsx';

export const STUDY_MATERIAL_CATEGORIES = [
  { id: 'all', label: 'All', icon: Layers },
  { id: 'notes', label: 'Notes', icon: FileText },
  { id: 'pdf', label: 'PDF', icon: FileText },
  { id: 'pyq', label: 'PYQ', icon: HelpCircle },
  { id: 'practice', label: 'Practice', icon: CheckCircle2 },
  { id: 'mcq', label: 'MCQ', icon: HelpCircle },
  { id: 'question_bank', label: 'Question Bank', icon: HelpCircle },
  { id: 'mock_test', label: 'Mock Test', icon: FileText },
  { id: 'online_test', label: 'Online Test', icon: FileText },
  { id: 'sample_paper', label: 'Sample Paper', icon: FileText },
  { id: 'model_paper', label: 'Model Paper', icon: FileText },
  { id: 'previous_papers', label: 'Previous Papers', icon: FileText },
  { id: 'important_questions', label: 'Important Questions', icon: HelpCircle },
  { id: 'ncert_books', label: 'NCERT Books', icon: BookOpen },
  { id: 'textbooks', label: 'Textbooks', icon: BookOpen },
  { id: 'solutions', label: 'Solutions', icon: CheckCircle2 },
  { id: 'answer_keys', label: 'Answer Keys', icon: CheckCircle2 },
  { id: 'short_notes', label: 'Short Notes', icon: FileText },
  { id: 'revision_notes', label: 'Revision Notes', icon: FileText },
  { id: 'formula_sheets', label: 'Formula Sheets', icon: FileText },
  { id: 'derivations', label: 'Derivations', icon: FileText },
  { id: 'numericalst', label: 'Numericals', icon: FileText },
  { id: 'diagrams', label: 'Diagrams', icon: FileText },
  { id: 'practical_material', label: 'Practical Material', icon: FileText },
  { id: 'lab_manuals', label: 'Lab Manuals', icon: FileText },
  { id: 'projects', label: 'Projects', icon: FileText },
  { id: 'assignments', label: 'Assignments', icon: FileText },
  { id: 'worksheets', label: 'Worksheets', icon: FileText },
  { id: 'audio_lessons', label: 'Audio Lessons', icon: Headphones },
  { id: 'video_lessons', label: 'Video Lessons', icon: Video },
  { id: 'recorded_lectures', label: 'Recorded Lectures', icon: Video },
  { id: 'bookmarks', label: 'Bookmarks / Saved', icon: Bookmark },
] as const;

export type StudyMaterialCategoryKey = typeof STUDY_MATERIAL_CATEGORIES[number]['id'];

interface StudyMaterialHubProps {
  mode: LearningMode;
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  notes: StudyNote[];
  pdfDocuments: PdfDocument[];
  audioLessons?: AudioContentItem[];
  mediaAssets?: PublishedMediaAsset[];
  pyqs: PyqQuestion[];
  bookmarks: RichStudentBookmark[];
  onOpenPdf: (doc: { assetId: string; title: string; subjectId?: string; chapterId?: string; pageNumber?: number }) => void;
  onOpenNote: (note: StudyNote) => void;
  onOpenPyq: () => void;
  onOpenPractice: () => void;
  onStartAudio: (id: string, title: string, text?: string, url?: string) => void;
  onToggleBookmark: (resourceType: string, resourceId: string, title: string, subjectId: string, chapterId?: string, pageNumber?: number, snippet?: string) => void | Promise<void>;
  onAnnounce: (msg: string) => void;
}

export function StudyMaterialHub({
  mode,
  prefs,
  highContrast,
  subjects,
  chapters,
  topics,
  notes,
  pdfDocuments,
  audioLessons = [],
  mediaAssets = [],
  pyqs,
  bookmarks,
  onOpenPdf,
  onOpenNote,
  onOpenPyq,
  onOpenPractice,
  onStartAudio,
  onToggleBookmark,
  onAnnounce,
}: StudyMaterialHubProps) {
  const { getFreshToken } = useAuth();
  const [previewMedia, setPreviewMedia] = useState<{
    assetId: string;
    title: string;
    kind: 'video' | 'image';
    token: string | null;
  } | null>(null);
  const [activeCategory, setActiveCategory] = useState<StudyMaterialCategoryKey>('all');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const subjectLookup = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);
  const chapterLookup = useMemo(() => new Map(chapters.map((c) => [c.id, c.title])), [chapters]);

  const availableChapters = useMemo(() => {
    if (selectedSubjectId === 'all') return chapters;
    return chapters.filter((c) => c.subjectId === selectedSubjectId);
  }, [chapters, selectedSubjectId]);

  const unifiedItems = useMemo(() => {
    const list: Array<{
      id: string;
      category: StudyMaterialCategoryKey;
      title: string;
      subtitle: string;
      subjectId: string;
      chapterId?: string;
      snippet?: string;
      rawObject: any;
    }> = [];

    for (const n of notes) {
      list.push({
        id: `note-${n.id}`,
        category: 'notes',
        title: n.title,
        subtitle: `Note · ${subjectLookup.get(n.subjectId) ?? 'Subject'}`,
        subjectId: n.subjectId,
        chapterId: n.chapterId,
        snippet: n.contentMarkdown?.slice(0, 140),
        rawObject: n,
      });
    }

    for (const p of pdfDocuments) {
      list.push({
        id: `pdf-${p.id}`,
        category: 'pdf',
        title: p.title,
        subtitle: `PDF Document (${p.pageCount} pages) · ${subjectLookup.get(p.subjectId) ?? 'Subject'}`,
        subjectId: p.subjectId,
        chapterId: p.chapterId ?? undefined,
        snippet: p.extractedText?.slice(0, 140),
        rawObject: p,
      });
    }

    for (const q of pyqs) {
      list.push({
        id: `pyq-${q.id}`,
        category: 'pyq',
        title: q.questionText.slice(0, 90) + '...',
        subtitle: `PYQ (${q.examYear}) · ${subjectLookup.get(q.subjectId) ?? 'Subject'}`,
        subjectId: q.subjectId,
        chapterId: q.chapterId,
        snippet: q.explanationText,
        rawObject: q,
      });
    }

    for (const aud of audioLessons) {
      list.push({
        id: `aud-${aud.id}`,
        category: 'audio_lessons',
        title: aud.title,
        subtitle: `Audio Lesson (${aud.languageCode}) · ${subjectLookup.get(aud.subjectId ?? '') ?? 'Curriculum'}`,
        subjectId: aud.subjectId ?? '',
        chapterId: aud.chapterId,
        snippet: aud.description || aud.transcriptText?.slice(0, 140),
        rawObject: aud,
      });
    }

    const linkedPdfAssetIds = new Set(pdfDocuments.map((p) => p.pdfAssetId));
    const linkedAudioAssetIds = new Set(audioLessons.map((a) => a.audioAssetId).filter(Boolean));
    const validCategories = new Set<string>(STUDY_MATERIAL_CATEGORIES.map((c) => c.id));

    for (const asset of mediaAssets) {
      if (asset.kind === 'pdf' && linkedPdfAssetIds.has(asset.id)) continue;
      if (asset.kind === 'audio' && linkedAudioAssetIds.has(asset.id)) continue;

      let mappedCategory: StudyMaterialCategoryKey = 'notes';
      if (asset.studyCategory && validCategories.has(asset.studyCategory)) {
        mappedCategory = asset.studyCategory as StudyMaterialCategoryKey;
      } else if (asset.kind === 'video') {
        mappedCategory = 'video_lessons';
      } else if (asset.kind === 'audio') {
        mappedCategory = 'audio_lessons';
      } else if (asset.kind === 'pdf') {
        mappedCategory = 'pdf';
      } else if (asset.kind === 'image') {
        mappedCategory = 'diagrams';
      }

      list.push({
        id: `asset-${asset.id}`,
        category: mappedCategory,
        title: asset.title || asset.fileName,
        subtitle: `${asset.kind.toUpperCase()} Media (${Math.max(1, Math.round(asset.byteSize / 1024))} KB) · ${
          subjectLookup.get(asset.subjectId ?? '') ?? 'Curriculum'
        }`,
        subjectId: asset.subjectId ?? '',
        chapterId: asset.chapterId,
        snippet:
          asset.accessLevel === 'authenticated'
            ? 'Authenticated student media asset'
            : `${asset.fileName}`,
        rawObject: asset,
      });
    }

    for (const b of bookmarks) {
      list.push({
        id: `bm-${b.id}`,
        category: 'bookmarks',
        title: b.title,
        subtitle: `Saved Bookmark (${b.resourceType}) · ${subjectLookup.get(b.subjectId) ?? 'Subject'}`,
        subjectId: b.subjectId,
        chapterId: b.chapterId,
        snippet: b.snippet,
        rawObject: b,
      });
    }

    return list;
  }, [notes, pdfDocuments, pyqs, audioLessons, mediaAssets, bookmarks, subjectLookup]);

  const filteredItems = useMemo(() => {
    return unifiedItems.filter((item) => {
      if (activeCategory !== 'all' && activeCategory !== 'bookmarks' && item.category !== activeCategory) {
        if (activeCategory === 'revision_notes' || activeCategory === 'short_notes' || activeCategory === 'formula_sheets') {
          if (item.category !== 'notes') return false;
        } else if (activeCategory === 'sample_paper' || activeCategory === 'model_paper' || activeCategory === 'ncert_books') {
          if (item.category !== 'pdf') return false;
        } else if (activeCategory === 'mcq' || activeCategory === 'practice') {
          if (item.category !== 'pyq') return false;
        } else if (activeCategory === 'previous_papers' || activeCategory === 'pyq') {
          const isPyqMatch =
            item.category === 'pyq' ||
            item.category === 'previous_papers' ||
            ((item.category === 'pdf' || item.category === 'notes') &&
              /\b(pyq|previous|board\s*exam|sample\s*paper|model\s*paper)\b/i.test(`${item.title} ${item.subtitle}`));
          if (!isPyqMatch) return false;
        } else if (activeCategory === 'recorded_lectures') {
          if (item.category !== 'video_lessons') return false;
        } else {
          return false;
        }
      }
      if (activeCategory === 'bookmarks' && !bookmarks.some((b) => b.resourceId === item.rawObject.id || b.id === item.rawObject.id)) {
        return false;
      }
      if (selectedSubjectId !== 'all' && item.subjectId !== selectedSubjectId) {
        return false;
      }
      if (selectedChapterId !== 'all' && item.chapterId !== selectedChapterId) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchSub = item.subtitle.toLowerCase().includes(q);
        const matchSnippet = item.snippet?.toLowerCase().includes(q) ?? false;
        if (!matchTitle && !matchSub && !matchSnippet) return false;
      }
      return true;
    });
  }, [unifiedItems, activeCategory, selectedSubjectId, selectedChapterId, searchQuery, bookmarks]);

  const handleCategorySelect = useCallback((catKey: StudyMaterialCategoryKey, label: string) => {
    setActiveCategory(catKey);
    onAnnounce(`Selected study material category: ${label}`);
  }, [onAnnounce]);

  return (
    <div className="space-y-6 pb-12">
      {previewMedia && (
        <AssetPreviewModal
          assetId={previewMedia.assetId}
          title={previewMedia.title}
          kind={previewMedia.kind}
          token={previewMedia.token}
          onClose={() => setPreviewMedia(null)}
        />
      )}
      <div className="sticky top-16 z-20 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <nav
            aria-label="Study material categories"
            className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700"
          >
            {STUDY_MATERIAL_CATEGORIES.map((cat) => {
              const IconComp = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat.id, cat.label)}
                  aria-pressed={isActive}
                  className={`min-h-10 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white shadow-sm dark:bg-blue-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Layers className="w-6 h-6 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Central Study Material Hub</span>
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Explore chapter-wise notes, PDF books, PYQs, practice sets, formulae, and saved bookmarks tailored to your syllabus.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <label htmlFor="study-mat-search" className="sr-only">Search study material</label>
            <input
              id="study-mat-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes, PYQs, titles..."
              className="w-full min-h-11 pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="study-subject-filter" className="sr-only">Filter by Subject</label>
            <select
              id="study-subject-filter"
              value={selectedSubjectId}
              onChange={(e) => {
                setSelectedSubjectId(e.target.value);
                setSelectedChapterId('all');
              }}
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Subjects ({subjects.length})</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name} ({sub.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="study-chapter-filter" className="sr-only">Filter by Chapter</label>
            <select
              id="study-chapter-filter"
              value={selectedChapterId}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Chapters ({availableChapters.length})</option>
              {availableChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Ch {ch.chapterNumber}: {ch.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-6 h-6 text-blue-600" />}
            readinessLabel="Study Material Library"
            title="No study materials match this filter"
            description="Try selecting another category or resetting your subject and chapter filters above."
            actionLabel="Reset Filters"
            onAction={() => {
              setActiveCategory('all');
              setSelectedSubjectId('all');
              setSelectedChapterId('all');
              setSearchQuery('');
            }}
          />
        ) : (
          <div className="space-y-6">
            {chunkStudyItemsForAds(filteredItems, 9, 3).map((group, groupIdx, allGroups) => (
              <div key={`study-group-${groupIdx}`} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.map((item) => {
                    const subName = subjectLookup.get(item.subjectId) ?? 'General';
                    const chTitle = item.chapterId ? chapterLookup.get(item.chapterId) : undefined;
                    return (
                      <SurfacePanel
                        key={item.id}
                        highContrast={highContrast}
                        className="space-y-3 flex flex-col justify-between"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 text-[10px] font-mono uppercase font-semibold">
                              {item.category}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                              {subName} {chTitle ? `· ${chTitle}` : ''}
                            </span>
                          </div>
                          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
                            {item.title}
                          </h3>
                          {item.snippet && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                              {item.snippet}
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <Button
                            variant="primary"
                            onClick={() => {
                              if (item.rawObject?.deliveryUrl && (item.rawObject.kind === 'video' || item.rawObject.kind === 'image')) {
                                void getFreshToken()
                                  .catch(() => null)
                                  .then((tok) => {
                                    setPreviewMedia({
                                      assetId: item.rawObject.id,
                                      title: item.title,
                                      kind: item.rawObject.kind === 'video' ? 'video' : 'image',
                                      token: tok ?? null,
                                    });
                                  });
                              } else if (item.rawObject?.deliveryUrl && item.rawObject.kind === 'audio') {
                                onStartAudio(item.rawObject.id, item.title, undefined, item.rawObject.deliveryUrl);
                              } else if (item.rawObject?.transcriptText !== undefined || item.rawObject?.audioAssetId) {
                                onStartAudio(
                                  item.rawObject.id,
                                  item.title,
                                  item.rawObject.transcriptText,
                                  item.rawObject.audioAssetId
                                    ? `/api/files/${encodeURIComponent(item.rawObject.audioAssetId)}`
                                    : undefined
                                );
                              } else if (item.category === 'notes' || item.rawObject.contentMarkdown) {
                                onOpenNote(item.rawObject);
                              } else if (
                                item.category === 'pdf' ||
                                item.rawObject.pdfAssetId ||
                                (item.rawObject?.deliveryUrl && item.rawObject.kind === 'pdf')
                              ) {
                                onOpenPdf({
                                  assetId: item.rawObject.pdfAssetId || item.rawObject.id,
                                  title: item.title,
                                  subjectId: item.subjectId,
                                  chapterId: item.chapterId,
                                });
                              } else if (item.category === 'pyq') {
                                onOpenPyq();
                              } else {
                                onOpenPractice();
                              }
                            }}
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Material</span>
                          </Button>

                          <Button
                            variant="secondary"
                            onClick={() => void onToggleBookmark(item.category, item.rawObject.id || item.id, item.title, item.subjectId, item.chapterId, undefined, item.snippet)}
                          >
                            <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Bookmark</span>
                          </Button>
                        </div>
                      </SurfacePanel>
                    );
                  })}
                </div>
                {groupIdx < allGroups.length - 1 && (
                  <AdPlacement>
                    <div className="py-2 space-y-2 border-y border-slate-200/80 dark:border-slate-800/80">
                      <BannerAd bannerId="banner5" label="Sponsored Study Partner" />
                      <NativeAd label="Sponsored Study Resource" />
                    </div>
                  </AdPlacement>
                )}
              </div>
            ))}
          </div>
        )}
        <StudyContentAdSlot />
      </div>
    </div>
  );
}
