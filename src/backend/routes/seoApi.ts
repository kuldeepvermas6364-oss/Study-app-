/**
 * VidyaSetu — UP Board SEO Keywords, Public Smart Search Index & Admin SEO Management APIs
 *
 * Security & Free-Tier Rules:
 * - Public search index strictly exposes published/public study materials only (never private student/admin docs).
 * - Built index is cached for 10m with single-flight protection & automatic invalidation on admin writes.
 * - Search analytics track completed searches in memory (60s dedupe) and flush to Firestore only when admin views/refreshes.
 */

import { Router, type Request, type Response } from 'express';
import {
  KEYWORD_CATEGORY_LABELS,
  SEARCH_MODIFIERS,
  STUDY_CONTENT_CATEGORIES,
  DEFAULT_UP_BOARD_SYLLABUS,
  buildContentSeoMeta,
  normalizeSeoText,
  runSmartSearch,
  slugifySeoSegment,
  suggestTagsForContent,
  type ContentSeoMetaRecord,
  type KeywordCategoryKey,
  type SearchableStudyItem,
  type SeoKeywordEntry,
  type SeoTagEntry,
  type SmartSearchFilters,
} from '../../shared/domain/upBoardSeo.ts';
import { SITE_ORIGIN } from '../../shared/domain/seo.ts';
import type {
  AcademicStream,
  Chapter,
  EducationBoard,
  PdfDocument,
  PracticeTest,
  PyqQuestion,
  QuestionPaper,
  StudyNote,
  Subject,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import { requireAdminAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  PUBLIC_CF_DOC_KEYS,
  deleteCloudflarePublicCacheKey,
  getCloudflarePublicCache,
  putCloudflarePublicCache,
} from '../services/cloudflareCache.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';
import { getPublishedCollectionCached } from '../services/publishedContentCache.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from '../services/quotaTracker.ts';
import {
  flushSearchAnalyticsWithToken,
  getContentSeoMetaMapAsync,
  getSearchAnalyticsAsync,
  getSeoKeywordsAsync,
  getSeoTagsAsync,
  recordCompletedSearchInMemory,
  saveSeoKeywordsAsync,
  saveSeoTagsAsync,
  upsertContentSeoMetaAsync,
} from '../services/seoRegistryStore.ts';

export const seoApiRouter = Router();
export const adminSeoRouter = Router();

const INDEX_CACHE_TTL_MS = 10 * 60 * 1000;
const VALID_KEYWORD_CATEGORIES = new Set<KeywordCategoryKey>([
  'pyq',
  'model_papers',
  'important_questions',
  'chapter_wise',
  'study_material',
  'hindi_keywords',
]);

let cachedCatalog: { items: SearchableStudyItem[]; builtAt: number } | null = null;

registerServerCacheClearer(() => {
  cachedCatalog = null;
}, ['seo', 'curriculum', 'pyq']);

function inferYearFromText(text: string): number | null {
  const m = text.match(/\b(202[0-7])\b/);
  return m ? Number(m[1]) : null;
}

function inferContentCategory(sourceType: SearchableStudyItem['sourceType'], title: string): string {
  const norm = normalizeSeoText(title);
  if (norm.includes('model paper') || norm.includes('sample paper') || norm.includes('मॉडल पेपर')) return 'Model Papers';
  if (norm.includes('question paper') || norm.includes('previous year') || norm.includes('old paper') || sourceType === 'paper') return 'Previous Year Papers';
  if (norm.includes('pyq') || sourceType === 'pyq') return 'PYQ';
  if (norm.includes('vvi') || norm.includes('अति महत्वपूर्ण')) return 'VVI Questions';
  if (norm.includes('important') || norm.includes('महत्वपूर्ण')) return 'Important Questions';
  if (norm.includes('repeated')) return 'Repeated Questions';
  if (norm.includes('question bank') || norm.includes('प्रश्न बैंक')) return 'Question Bank';
  if (norm.includes('mcq') || norm.includes('objective') || norm.includes('बहुविकल्पीय')) return 'MCQ';
  if (norm.includes('writebyhand') || norm.includes('handwritten') || norm.includes('हस्तलिखित')) return 'Handwritten Notes';
  if (norm.includes('solved') || norm.includes('solution') || norm.includes('हल')) return 'Solved Papers';
  if (norm.includes('answer key') || norm.includes('उत्तर कुंजी')) return 'Answer Keys';
  if (norm.includes('revision') || norm.includes('रिवीजन')) return 'Revision Notes';
  if (sourceType === 'test') return 'Mock Tests';
  if (sourceType === 'note' || sourceType === 'pdf') return 'Chapter-wise Notes';
  return 'Chapter-wise Notes';
}

function normalizeBoardLabel(rawName?: string, rawCode?: string): string {
  const combined = `${rawName ?? ''} ${rawCode ?? ''}`.toLowerCase();
  if (
    combined.includes('uttar pradesh') ||
    combined.includes('upmsp') ||
    combined.includes('up board') ||
    combined.includes('madyamik') ||
    combined.includes('madhyamik') ||
    rawCode === '54321'
  ) {
    return 'UP Board';
  }
  return rawName?.trim() || 'UP Board';
}

function parseClassLevelStrict(val: unknown): 10 | 12 | undefined {
  const n = Number(val);
  if (n === 10 || n === 12) return n;
  return undefined;
}

export async function getPublicSearchCatalogAsync(options?: {
  forceRefresh?: boolean;
  includeHiddenOverrides?: boolean;
  bearerToken?: string;
}): Promise<SearchableStudyItem[]> {
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    !options?.includeHiddenOverrides &&
    cachedCatalog &&
    now - cachedCatalog.builtAt < INDEX_CACHE_TTL_MS
  ) {
    recordCacheHit('seo_search_index', 1);
    return cachedCatalog.items;
  }

  if (!getFirebaseConfig()) {
    return [];
  }

  const build = async (): Promise<SearchableStudyItem[]> => {
    const forceRefresh = Boolean(options?.forceRefresh);
    const bearerToken = options?.bearerToken;
    const [boards, streams, subjects, chapters, notes, pdfDocs, pyqs, papers, tests, assets, metaMap] =
      await Promise.all([
        getPublishedCollectionCached<EducationBoard>('boards', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<AcademicStream>('streams', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<Subject>('subjects', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<Chapter>('chapters', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<StudyNote>('notes', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<PdfDocument>('pdf_documents', {
          requireVerified: true,
          forceRefresh,
          bearerToken,
        }).catch(() => []),
        getPublishedCollectionCached<PyqQuestion>('pyqs', {
          requireVerified: true,
          forceRefresh,
          bearerToken,
        }).catch(() => []),
        getPublishedCollectionCached<QuestionPaper>('question_papers', {
          requireVerified: true,
          forceRefresh,
          bearerToken,
        }).catch(() => []),
        getPublishedCollectionCached<PracticeTest>('tests', { forceRefresh, bearerToken }).catch(() => []),
        getPublishedCollectionCached<UploadedAssetRecord>('uploaded_assets', {
          forceRefresh,
          bearerToken,
        }).catch(() => []),
        getContentSeoMetaMapAsync({ bearerToken }),
      ]);

    const boardMap = new Map(boards.map((b) => [b.id, b]));
    const streamMap = new Map(streams.map((s) => [s.id, s]));
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const chapterMap = new Map(chapters.map((c) => [c.id, c]));
    const publicAssetMap = new Map(
      assets
        .filter((a) => a.accessLevel !== 'authenticated')
        .map((a) => [a.id, a])
    );

    const items: SearchableStudyItem[] = [];

    const pushItem = (base: Omit<SearchableStudyItem, 'tags' | 'slug' | 'seoTitle' | 'metaDescription' | 'isPublic'>) => {
      const override = metaMap[base.id];
      const isPublic = override ? override.isPublic !== false : true;
      if (!isPublic && !options?.includeHiddenOverrides) return;

      const generated = buildContentSeoMeta({
        id: base.id,
        title: base.title,
        boardName: base.boardName,
        classLevel: base.classLevel,
        subjectName: base.subjectName,
        chapterName: base.chapterTitle,
        year: base.year,
        contentType: base.sourceType === 'note' ? 'pdf_note' : base.sourceType,
        siteOrigin: SITE_ORIGIN,
      });

      const autoTags = suggestTagsForContent({
        title: base.title,
        boardName: base.boardName,
        classLevel: base.classLevel,
        streamName: base.streamName,
        subjectName: base.subjectName,
        chapterTitle: base.chapterTitle,
        contentType: base.contentCategory || base.sourceType,
        language: base.language,
        year: base.year,
      });

      const mergedTags = Array.from(
        new Set([...(override?.tags ?? []), ...autoTags])
      ).slice(0, 18);

      items.push({
        ...base,
        tags: mergedTags,
        keywords: override?.keywords?.length ? override.keywords : mergedTags,
        slug: override?.slug || generated.slug,
        seoTitle: override?.seoTitle || generated.seoTitle,
        metaDescription: override?.metaDescription || generated.metaDescription,
        isPublic,
      });
    };

    for (const note of notes) {
      const board = boardMap.get(note.boardId);
      const stream = streamMap.get(note.streamId);
      const subject = subjectMap.get(note.subjectId);
      const chapter = chapterMap.get(note.chapterId);
      const year = inferYearFromText(note.title);
      const asset = note.documentAssetId ? publicAssetMap.get(note.documentAssetId) : undefined;
      pushItem({
        id: note.id,
        sourceType: 'note',
        title: note.title,
        subtitle: [subject?.name, chapter ? `Ch ${chapter.chapterNumber}: ${chapter.title}` : ''].filter(Boolean).join(' · '),
        boardId: note.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(note.classLevel),
        streamId: note.streamId,
        streamName: stream?.name,
        subjectId: note.subjectId,
        subjectName: subject?.name,
        chapterId: note.chapterId,
        chapterNumber: chapter?.chapterNumber,
        chapterTitle: chapter?.title,
        year,
        contentCategory: inferContentCategory('note', note.title),
        language: note.language || subject?.medium || 'Hindi',
        documentAssetId: note.documentAssetId || undefined,
        deliveryUrl: asset?.cloudinarySecureUrl || (note.documentAssetId ? `/api/files/${encodeURIComponent(note.documentAssetId)}` : undefined),
      });
    }

    for (const doc of pdfDocs) {
      const board = boardMap.get(doc.boardId);
      const stream = streamMap.get(doc.streamId);
      const subject = subjectMap.get(doc.subjectId);
      const chapter = doc.chapterId ? chapterMap.get(doc.chapterId) : undefined;
      const asset = doc.pdfAssetId ? publicAssetMap.get(doc.pdfAssetId) : undefined;
      pushItem({
        id: doc.id,
        sourceType: 'pdf',
        title: doc.title,
        subtitle: doc.fileName,
        boardId: doc.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(doc.classLevel),
        streamId: doc.streamId,
        streamName: stream?.name,
        subjectId: doc.subjectId,
        subjectName: subject?.name,
        chapterId: doc.chapterId || undefined,
        chapterNumber: chapter?.chapterNumber,
        chapterTitle: chapter?.title,
        year: inferYearFromText(`${doc.title} ${doc.fileName}`),
        contentCategory: inferContentCategory('pdf', doc.title),
        language: doc.language || 'Hindi',
        documentAssetId: doc.pdfAssetId || undefined,
        deliveryUrl: asset?.cloudinarySecureUrl || (doc.pdfAssetId ? `/api/files/${encodeURIComponent(doc.pdfAssetId)}` : undefined),
      });
    }

    for (const pyq of pyqs) {
      const board = boardMap.get(pyq.boardId);
      const stream = streamMap.get(pyq.streamId);
      const subject = subjectMap.get(pyq.subjectId);
      const chapter = chapterMap.get(pyq.chapterId);
      pushItem({
        id: pyq.id,
        sourceType: 'pyq',
        title: pyq.questionText.slice(0, 120),
        subtitle: [subject?.name, pyq.paperSetCode, pyq.marks ? `${pyq.marks} Marks` : ''].filter(Boolean).join(' · '),
        boardId: pyq.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(pyq.classLevel),
        streamId: pyq.streamId,
        streamName: stream?.name,
        subjectId: pyq.subjectId,
        subjectName: subject?.name,
        chapterId: pyq.chapterId,
        chapterNumber: chapter?.chapterNumber,
        chapterTitle: chapter?.title,
        year: pyq.examYear,
        contentCategory: inferContentCategory('pyq', pyq.questionText),
        language: pyq.language || 'Hindi',
      });
    }

    for (const paper of papers) {
      const board = boardMap.get(paper.boardId);
      const stream = streamMap.get(paper.streamId);
      const subject = subjectMap.get(paper.subjectId);
      const asset = paper.pdfAssetId ? publicAssetMap.get(paper.pdfAssetId) : undefined;
      pushItem({
        id: paper.id,
        sourceType: 'paper',
        title: paper.title,
        subtitle: [subject?.name, String(paper.examYear)].filter(Boolean).join(' · '),
        boardId: paper.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(paper.classLevel),
        streamId: paper.streamId,
        streamName: stream?.name,
        subjectId: paper.subjectId,
        subjectName: subject?.name,
        year: paper.examYear,
        contentCategory: inferContentCategory('paper', paper.title),
        language: paper.language || 'Hindi',
        documentAssetId: paper.pdfAssetId || undefined,
        deliveryUrl: asset?.cloudinarySecureUrl || (paper.pdfAssetId ? `/api/files/${encodeURIComponent(paper.pdfAssetId)}` : undefined),
      });
    }

    for (const test of tests) {
      const board = boardMap.get(test.boardId);
      const stream = streamMap.get(test.streamId);
      const subject = subjectMap.get(test.subjectId);
      const chapter = test.chapterId ? chapterMap.get(test.chapterId) : undefined;
      pushItem({
        id: test.id,
        sourceType: 'test',
        title: test.title,
        subtitle: test.description || `${test.durationMinutes} min · ${test.totalMarks} marks`,
        boardId: test.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(test.classLevel),
        streamId: test.streamId,
        streamName: stream?.name,
        subjectId: test.subjectId,
        subjectName: subject?.name,
        chapterId: test.chapterId || undefined,
        chapterNumber: chapter?.chapterNumber,
        chapterTitle: chapter?.title,
        year: inferYearFromText(test.title),
        contentCategory: 'Mock Tests',
        language: subject?.medium || 'Hindi',
      });
    }

    for (const subj of subjects) {
      const board = boardMap.get(subj.boardId);
      const stream = streamMap.get(subj.streamId);
      pushItem({
        id: subj.id,
        sourceType: 'subject',
        title: `${subj.name} (Class ${subj.classLevel})`,
        subtitle: subj.description || `${stream?.name ?? ''} Subject`,
        boardId: subj.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(subj.classLevel),
        streamId: subj.streamId,
        streamName: stream?.name,
        subjectId: subj.id,
        subjectName: subj.name,
        contentCategory: 'Chapter-wise Notes',
        language: subj.medium || 'Hindi',
      });
    }

    for (const ch of chapters) {
      const board = ch.boardId ? boardMap.get(ch.boardId) : undefined;
      const stream = ch.streamId ? streamMap.get(ch.streamId) : undefined;
      const subject = subjectMap.get(ch.subjectId);
      pushItem({
        id: ch.id,
        sourceType: 'chapter',
        title: `Chapter ${ch.chapterNumber}: ${ch.title}`,
        subtitle: [subject?.name, `Class ${ch.classLevel}`].filter(Boolean).join(' · '),
        boardId: ch.boardId,
        boardName: normalizeBoardLabel(board?.name, board?.code),
        classLevel: parseClassLevelStrict(ch.classLevel),
        streamId: ch.streamId,
        streamName: stream?.name,
        subjectId: ch.subjectId,
        subjectName: subject?.name,
        chapterId: ch.id,
        chapterNumber: ch.chapterNumber,
        chapterTitle: ch.title,
        contentCategory: 'Chapter-wise Notes',
        language: subject?.medium || 'Hindi',
      });
    }

    return items;
  };

  if (options?.includeHiddenOverrides) {
    return build();
  }

  const items = await runSingleFlight('seo:public_search_index', async () => {
    if (!options?.forceRefresh && !options?.bearerToken) {
      const cfHit = await getCloudflarePublicCache<SearchableStudyItem[]>({
        key: PUBLIC_CF_DOC_KEYS.searchCatalog.key,
        scope: PUBLIC_CF_DOC_KEYS.searchCatalog.scope,
      });
      if (cfHit && Array.isArray(cfHit.data)) {
        recordCacheHit('seo_search_index', 1);
        return cfHit.data;
      }
    }
    const built = await build();
    if (!options?.bearerToken) {
      void putCloudflarePublicCache({
        key: PUBLIC_CF_DOC_KEYS.searchCatalog.key,
        scope: PUBLIC_CF_DOC_KEYS.searchCatalog.scope,
        data: built,
        ttlSeconds: PUBLIC_CF_DOC_KEYS.searchCatalog.ttlSeconds,
      }).catch(() => undefined);
    }
    return built;
  });
  cachedCatalog = { items, builtAt: Date.now() };
  return items;
}

/**
 * GET /api/seo/keywords
 */
seoApiRouter.get('/keywords', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1';
  const keywords = await getSeoKeywordsAsync({ forceRefresh });
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
  res.json({
    ok: true,
    keywords,
    categoryLabels: KEYWORD_CATEGORY_LABELS,
    modifiers: SEARCH_MODIFIERS,
    contentCategories: STUDY_CONTENT_CATEGORIES,
    syllabus: DEFAULT_UP_BOARD_SYLLABUS,
  });
});

/**
 * GET /api/seo/search-index
 * Public Smart Search endpoint returning strictly real, published items.
 */
seoApiRouter.get('/search-index', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1';
  const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 140) : '';
  const limitRaw = Number(req.query.limit ?? 40);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.floor(limitRaw)), 100) : 40;

  const classRaw = Number(req.query.classLevel);
  const filters: SmartSearchFilters = {
    classLevel: classRaw === 10 || classRaw === 12 ? classRaw : null,
    subjectName: typeof req.query.subject === 'string' ? req.query.subject.trim().slice(0, 80) : undefined,
    chapterNumber:
      req.query.chapter && Number.isFinite(Number(req.query.chapter)) && Number(req.query.chapter) > 0
        ? Number(req.query.chapter)
        : null,
    year:
      req.query.year && Number.isFinite(Number(req.query.year)) && Number(req.query.year) >= 2020
        ? Number(req.query.year)
        : null,
    contentCategory:
      typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 80) : undefined,
    language:
      typeof req.query.language === 'string' ? req.query.language.trim().slice(0, 40) : undefined,
  };

  try {
    const catalog = await getPublicSearchCatalogAsync({ forceRefresh });
    const { parsed, results, suggestions } = runSmartSearch(catalog, query, filters);

    // Build honest facets exclusively from real published items
    const subjects = Array.from(new Set(catalog.map((i) => i.subjectName).filter(Boolean) as string[])).sort();
    const years = Array.from(
      new Set(catalog.map((i) => i.year).filter((y): y is number => typeof y === 'number' && y >= 2020))
    ).sort((a, b) => b - a);
    const chapters = Array.from(
      new Set(catalog.map((i) => i.chapterNumber).filter((c): c is number => typeof c === 'number' && c > 0))
    ).sort((a, b) => a - b);
    const languages = Array.from(new Set(catalog.map((i) => i.language).filter(Boolean) as string[])).sort();

    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      ok: true,
      parsed,
      results: results.slice(0, limit),
      totalMatches: results.length,
      totalCatalogCount: catalog.length,
      suggestions,
      facets: { subjects, years, chapters, languages },
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to load search catalog.',
      results: [],
      totalMatches: 0,
      totalCatalogCount: 0,
      suggestions: [],
      facets: { subjects: [], years: [], chapters: [], languages: [] },
    });
  }
});

/**
 * POST /api/seo/track-search
 * Records completed searches in memory (60s deduplicated, zero Firestore write per keystroke).
 */
seoApiRouter.post('/track-search', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { query?: unknown; resultCount?: unknown; sessionKey?: unknown };
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 120) : '';
  const resultCount = Number.isFinite(Number(body.resultCount))
    ? Math.max(0, Math.floor(Number(body.resultCount)))
    : 0;
  const sessionKey =
    typeof body.sessionKey === 'string'
      ? body.sessionKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : req.ip?.slice(0, 32) || 'anon';

  if (query.length < 2) {
    res.json({ ok: true, recorded: false });
    return;
  }

  const recorded = recordCompletedSearchInMemory({ query, resultCount, sessionKey });
  res.json({ ok: true, recorded });
});

// ================= ADMIN SEO & SEARCH MANAGEMENT =================

adminSeoRouter.use(requireAdminAuth);

function computeTagUsage(items: SearchableStudyItem[], savedTags: SeoTagEntry[]): SeoTagEntry[] {
  const counts = new Map<string, { name: string; count: number; category: SeoTagEntry['category'] }>();

  for (const tag of savedTags) {
    const norm = normalizeSeoText(tag.name);
    if (!norm) continue;
    counts.set(norm, { name: tag.name, count: 0, category: tag.category || 'custom' });
  }

  for (const item of items) {
    const seenOnItem = new Set<string>();
    for (const rawTag of item.tags) {
      const norm = normalizeSeoText(rawTag);
      if (!norm || seenOnItem.has(norm)) continue;
      seenOnItem.add(norm);
      const existing = counts.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(norm, { name: rawTag, count: 1, category: 'custom' });
      }
    }
  }

  return Array.from(counts.entries())
    .map(([normalized, info], idx) => {
      const saved = savedTags.find((t) => normalizeSeoText(t.name) === normalized);
      return {
        id: saved?.id || `tag-${idx + 1}`,
        name: info.name,
        normalized,
        category: info.category,
        usageCount: info.count,
      };
    })
    .sort((a, b) => (b.usageCount ?? 0) - (a.usageCount ?? 0));
}

adminSeoRouter.get('/overview', async (req: AuthenticatedRequest, res: Response) => {
  const bearerToken = req.adminContext?.bearerToken;
  const forceRefresh = req.query.refresh === '1';

  try {
    if (bearerToken) {
      await flushSearchAnalyticsWithToken(bearerToken).catch(() => undefined);
    }

    const [keywords, savedTags, analytics, metaMap, catalog] = await Promise.all([
      getSeoKeywordsAsync({ forceRefresh, bearerToken }),
      getSeoTagsAsync({ forceRefresh, bearerToken }),
      getSearchAnalyticsAsync({ forceRefresh, bearerToken }),
      getContentSeoMetaMapAsync({ forceRefresh, bearerToken }),
      getPublicSearchCatalogAsync({ forceRefresh, includeHiddenOverrides: true, bearerToken }),
    ]);

    const tags = computeTagUsage(catalog, savedTags);
    const contentItems = catalog.map((item) => {
      const override = metaMap[item.id];
      const hasCustomSeo = Boolean(override?.seoTitle?.trim() && override?.metaDescription?.trim());
      return {
        id: item.id,
        sourceType: item.sourceType,
        title: item.title,
        boardName: item.boardName,
        classLevel: item.classLevel,
        subjectName: item.subjectName,
        chapterTitle: item.chapterTitle,
        year: item.year,
        slug: item.slug || `/up-board/${slugifySeoSegment(item.title)}`,
        seoTitle: item.seoTitle || '',
        metaDescription: item.metaDescription || '',
        tags: item.tags,
        keywords: item.keywords || item.tags,
        isPublic: item.isPublic !== false,
        hasCustomSeo,
      };
    });

    const missingSeoCount = contentItems.filter((c) => !c.hasCustomSeo).length;

    res.json({
      ok: true,
      keywords,
      categoryLabels: KEYWORD_CATEGORY_LABELS,
      modifiers: SEARCH_MODIFIERS,
      contentCategories: STUDY_CONTENT_CATEGORIES,
      tags,
      analytics,
      contentItems,
      missingSeoCount,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load SEO overview.',
    });
  }
});

adminSeoRouter.put('/keywords', async (req: AuthenticatedRequest, res: Response) => {
  const bearerToken = req.adminContext?.bearerToken;
  const actorUid = req.adminContext?.uid;
  if (!bearerToken || !actorUid) {
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }

  const rawItems = (req.body as { items?: unknown })?.items;
  if (!Array.isArray(rawItems)) {
    res.status(400).json({ error: 'items array is required.' });
    return;
  }

  const validated: SeoKeywordEntry[] = [];
  for (const entry of rawItems.slice(0, 500)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<SeoKeywordEntry>;
    if (typeof obj.keyword !== 'string' || !obj.keyword.trim()) continue;
    const category: KeywordCategoryKey =
      obj.category && VALID_KEYWORD_CATEGORIES.has(obj.category) ? obj.category : 'study_material';
    validated.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `kw-${Date.now()}-${validated.length}`,
      keyword: obj.keyword.trim(),
      category,
      englishVariation: typeof obj.englishVariation === 'string' ? obj.englishVariation : '',
      hindiVariation: typeof obj.hindiVariation === 'string' ? obj.hindiVariation : '',
      hinglishVariation: typeof obj.hinglishVariation === 'string' ? obj.hinglishVariation : '',
      isDefault: Boolean(obj.isDefault),
    });
  }

  try {
    const saved = await saveSeoKeywordsAsync({ items: validated, bearerToken, actorUid });
    res.json({ ok: true, keywords: saved });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save keywords.' });
  }
});

adminSeoRouter.put('/tags', async (req: AuthenticatedRequest, res: Response) => {
  const bearerToken = req.adminContext?.bearerToken;
  const actorUid = req.adminContext?.uid;
  if (!bearerToken || !actorUid) {
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }

  const body = (req.body ?? {}) as {
    items?: SeoTagEntry[];
    merge?: { sourceTagName?: string; targetTagName?: string };
  };

  try {
    let workingTags = Array.isArray(body.items) ? body.items : await getSeoTagsAsync({ bearerToken });

    if (body.merge?.sourceTagName && body.merge?.targetTagName) {
      const sourceNorm = normalizeSeoText(body.merge.sourceTagName);
      const targetName = body.merge.targetTagName.trim().slice(0, 60);
      const targetNorm = normalizeSeoText(targetName);
      if (sourceNorm && targetNorm && sourceNorm !== targetNorm) {
        const nextTags = workingTags.filter((t) => normalizeSeoText(t.name) !== sourceNorm);
        if (!nextTags.some((t) => normalizeSeoText(t.name) === targetNorm)) {
          nextTags.push({
            id: `tag-${Date.now()}`,
            name: targetName,
            normalized: targetNorm,
            category: 'custom',
            usageCount: 0,
          });
        }
        workingTags = nextTags;

        // Also replace merged tag in existing saved content SEO metadata
        const metaMap = await getContentSeoMetaMapAsync({ bearerToken });
        for (const rec of Object.values(metaMap)) {
          if (rec.tags.some((t) => normalizeSeoText(t) === sourceNorm)) {
            const replaced = Array.from(
              new Set(rec.tags.map((t) => (normalizeSeoText(t) === sourceNorm ? targetName : t)))
            );
            await upsertContentSeoMetaAsync({
              record: { ...rec, tags: replaced },
              bearerToken,
              actorUid,
            });
          }
        }
      }
    }

    const saved = await saveSeoTagsAsync({ items: workingTags, bearerToken, actorUid });
    cachedCatalog = null;
    void deleteCloudflarePublicCacheKey(PUBLIC_CF_DOC_KEYS.searchCatalog.key, 'seo').catch(
      () => undefined
    );
    res.json({ ok: true, tags: saved });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save tags.' });
  }
});

adminSeoRouter.put('/content-meta', async (req: AuthenticatedRequest, res: Response) => {
  const bearerToken = req.adminContext?.bearerToken;
  const actorUid = req.adminContext?.uid;
  if (!bearerToken || !actorUid) {
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }

  const record = req.body as Partial<ContentSeoMetaRecord>;
  if (!record || typeof record.contentId !== 'string' || !record.contentId.trim()) {
    res.status(400).json({ error: 'contentId is required.' });
    return;
  }

  const safeSlug = record.slug?.trim().startsWith('/')
    ? record.slug.trim()
    : `/up-board/${slugifySeoSegment(record.slug || record.title || record.contentId)}`;

  const payload: ContentSeoMetaRecord = {
    contentId: record.contentId.trim().slice(0, 128),
    contentType: String(record.contentType || 'note').slice(0, 40),
    title: String(record.title || '').trim().slice(0, 200),
    slug: safeSlug.slice(0, 160),
    seoTitle: String(record.seoTitle || '').trim().slice(0, 120),
    metaDescription: String(record.metaDescription || '').trim().slice(0, 220),
    keywords: Array.isArray(record.keywords)
      ? record.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 20)
      : [],
    tags: Array.isArray(record.tags)
      ? record.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
      : [],
    boardName: record.boardName?.trim().slice(0, 80),
    classLevel: parseClassLevelStrict(record.classLevel),
    subjectName: record.subjectName?.trim().slice(0, 80),
    chapterName: record.chapterName?.trim().slice(0, 120),
    year:
      record.year && Number.isFinite(Number(record.year)) && Number(record.year) >= 2020
        ? Number(record.year)
        : undefined,
    isPublic: record.isPublic !== false,
    updatedAt: new Date().toISOString(),
  };

  try {
    await upsertContentSeoMetaAsync({ record: payload, bearerToken, actorUid });
    cachedCatalog = null;
    res.json({ ok: true, record: payload });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save content SEO.' });
  }
});

adminSeoRouter.post('/suggest-tags', (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    title?: string;
    boardName?: string;
    classLevel?: number;
    streamName?: string;
    subjectName?: string;
    chapterTitle?: string;
    topicTitle?: string;
    contentType?: string;
    language?: string;
    examType?: string;
    year?: number | null;
  };
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const tags = suggestTagsForContent({
    title,
    boardName: typeof body.boardName === 'string' ? body.boardName : undefined,
    classLevel: parseClassLevelStrict(body.classLevel),
    streamName: typeof body.streamName === 'string' ? body.streamName : undefined,
    subjectName: typeof body.subjectName === 'string' ? body.subjectName : undefined,
    chapterTitle: typeof body.chapterTitle === 'string' ? body.chapterTitle : undefined,
    topicTitle: typeof body.topicTitle === 'string' ? body.topicTitle : undefined,
    contentType: typeof body.contentType === 'string' ? body.contentType : undefined,
    language: typeof body.language === 'string' ? body.language : undefined,
    examType: typeof body.examType === 'string' ? body.examType : undefined,
    year: body.year && Number.isFinite(Number(body.year)) ? Number(body.year) : null,
  });
  res.json({ ok: true, tags });
});
