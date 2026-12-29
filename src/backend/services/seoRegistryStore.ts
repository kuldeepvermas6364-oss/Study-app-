/**
 * Free-Tier Optimized SEO Registry Store
 * Stores Keywords, Tags, Content SEO Metadata, and Completed Search Analytics
 * in 4 compact Firestore documents (seo_config/* + search_analytics/summary) with
 * in-memory caching and deduplicated, throttled writes.
 */

import {
  DEFAULT_SEO_KEYWORDS,
  createEmptySearchAnalytics,
  normalizeSeoText,
  parseSmartSearchQuery,
  type ContentSeoMetaRecord,
  type SearchAnalyticsSummary,
  type SeoKeywordEntry,
  type SeoTagEntry,
} from '../../shared/domain/upBoardSeo.ts';
import {
  PUBLIC_CF_DOC_KEYS,
  deleteCloudflarePublicCacheKey,
  getCloudflarePublicCache,
  putCloudflarePublicCache,
} from './cloudflareCache.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
} from './firestoreRest.ts';
import {
  recordCacheHit,
  recordSkippedWrite,
  registerServerCacheClearer,
} from './quotaTracker.ts';

const SEO_CONFIG_COLLECTION = 'seo_config';
const ANALYTICS_COLLECTION = 'search_analytics';
const CACHE_TTL_MS = 10 * 60 * 1000;
const SEARCH_DEDUPE_WINDOW_MS = 60_000;

let cachedKeywords: SeoKeywordEntry[] | null = null;
let cachedKeywordsAt = 0;

let cachedTags: SeoTagEntry[] | null = null;
let cachedTagsAt = 0;

let cachedContentMeta: Record<string, ContentSeoMetaRecord> | null = null;
let cachedContentMetaAt = 0;

let cachedAnalytics: SearchAnalyticsSummary | null = null;
let cachedAnalyticsAt = 0;
let analyticsDirty = false;
let analyticsFlushTimer: ReturnType<typeof setTimeout> | null = null;
const recentSearchDedupe = new Map<string, number>();

registerServerCacheClearer(() => {
  cachedKeywordsAt = 0;
  cachedTagsAt = 0;
  cachedContentMetaAt = 0;
  cachedAnalyticsAt = 0;
}, ['seo']);

function incrementMapCounter(target: Record<string, number>, key: string, maxKeys: number = 80): void {
  const clean = key.trim().slice(0, 80);
  if (!clean) return;
  target[clean] = (target[clean] ?? 0) + 1;
  const entries = Object.entries(target);
  if (entries.length > maxKeys) {
    entries.sort((a, b) => b[1] - a[1]);
    for (const keyToDrop of Object.keys(target)) {
      delete target[keyToDrop];
    }
    for (const [k, v] of entries.slice(0, maxKeys)) {
      target[k] = v;
    }
  }
}

export async function getSeoKeywordsAsync(options?: {
  forceRefresh?: boolean;
  bearerToken?: string;
}): Promise<SeoKeywordEntry[]> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedKeywords && now - cachedKeywordsAt < CACHE_TTL_MS) {
    recordCacheHit('seo_keywords', 1);
    return cachedKeywords;
  }
  if (!options?.forceRefresh && !options?.bearerToken) {
    const cfHit = await getCloudflarePublicCache<SeoKeywordEntry[]>({
      key: PUBLIC_CF_DOC_KEYS.seoKeywords.key,
      scope: PUBLIC_CF_DOC_KEYS.seoKeywords.scope,
    });
    if (cfHit && Array.isArray(cfHit.data) && cfHit.data.length > 0) {
      cachedKeywords = cfHit.data;
      cachedKeywordsAt = now;
      recordCacheHit('seo_keywords', 1);
      return cfHit.data;
    }
  }
  try {
    const doc = await firestoreGetDocument<{ items?: SeoKeywordEntry[] }>(
      SEO_CONFIG_COLLECTION,
      'keywords',
      options?.bearerToken
    );
    const resolved =
      doc?.items && Array.isArray(doc.items) && doc.items.length > 0
        ? doc.items
        : DEFAULT_SEO_KEYWORDS;
    cachedKeywords = resolved;
    cachedKeywordsAt = now;
    if (!options?.bearerToken) {
      void putCloudflarePublicCache({
        key: PUBLIC_CF_DOC_KEYS.seoKeywords.key,
        scope: PUBLIC_CF_DOC_KEYS.seoKeywords.scope,
        data: resolved,
        ttlSeconds: PUBLIC_CF_DOC_KEYS.seoKeywords.ttlSeconds,
      }).catch(() => undefined);
    }
    return resolved;
  } catch {
    return cachedKeywords ?? DEFAULT_SEO_KEYWORDS;
  }
}

export async function saveSeoKeywordsAsync(params: {
  items: SeoKeywordEntry[];
  bearerToken: string;
  actorUid: string;
}): Promise<SeoKeywordEntry[]> {
  const sanitized = params.items
    .filter((item) => item && typeof item.keyword === 'string' && item.keyword.trim().length > 0)
    .slice(0, 500)
    .map((item) => ({
      id: String(item.id || `kw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 64),
      keyword: item.keyword.trim().slice(0, 100),
      category: item.category,
      englishVariation: item.englishVariation?.trim().slice(0, 100) || '',
      hindiVariation: item.hindiVariation?.trim().slice(0, 100) || '',
      hinglishVariation: item.hinglishVariation?.trim().slice(0, 100) || '',
      isDefault: Boolean(item.isDefault),
    }));

  const isCreate = !cachedKeywords;
  try {
    await firestoreCommitDocument({
      collectionName: SEO_CONFIG_COLLECTION,
      docId: 'keywords',
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: params.bearerToken,
      data: { items: sanitized, updatedByUid: params.actorUid },
    });
  } catch {
    if (isCreate || true) {
      await firestoreCommitDocument({
        collectionName: SEO_CONFIG_COLLECTION,
        docId: 'keywords',
        isCreate: true,
        includeUpdatedAtServerTime: true,
        bearerToken: params.bearerToken,
        data: { items: sanitized, updatedByUid: params.actorUid },
      });
    }
  }

  cachedKeywords = sanitized;
  cachedKeywordsAt = Date.now();
  void putCloudflarePublicCache({
    key: PUBLIC_CF_DOC_KEYS.seoKeywords.key,
    scope: PUBLIC_CF_DOC_KEYS.seoKeywords.scope,
    data: sanitized,
    ttlSeconds: PUBLIC_CF_DOC_KEYS.seoKeywords.ttlSeconds,
  }).catch(() => undefined);
  return sanitized;
}

export async function getSeoTagsAsync(options?: {
  forceRefresh?: boolean;
  bearerToken?: string;
}): Promise<SeoTagEntry[]> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedTags && now - cachedTagsAt < CACHE_TTL_MS) {
    recordCacheHit('seo_tags', 1);
    return cachedTags;
  }
  if (!options?.forceRefresh && !options?.bearerToken) {
    const cfHit = await getCloudflarePublicCache<SeoTagEntry[]>({
      key: PUBLIC_CF_DOC_KEYS.seoTags.key,
      scope: PUBLIC_CF_DOC_KEYS.seoTags.scope,
    });
    if (cfHit && Array.isArray(cfHit.data)) {
      cachedTags = cfHit.data;
      cachedTagsAt = now;
      recordCacheHit('seo_tags', 1);
      return cfHit.data;
    }
  }
  try {
    const doc = await firestoreGetDocument<{ items?: SeoTagEntry[] }>(
      SEO_CONFIG_COLLECTION,
      'tags',
      options?.bearerToken
    );
    const resolved = doc?.items && Array.isArray(doc.items) ? doc.items : [];
    cachedTags = resolved;
    cachedTagsAt = now;
    if (!options?.bearerToken) {
      void putCloudflarePublicCache({
        key: PUBLIC_CF_DOC_KEYS.seoTags.key,
        scope: PUBLIC_CF_DOC_KEYS.seoTags.scope,
        data: resolved,
        ttlSeconds: PUBLIC_CF_DOC_KEYS.seoTags.ttlSeconds,
      }).catch(() => undefined);
    }
    return resolved;
  } catch {
    return cachedTags ?? [];
  }
}

export async function saveSeoTagsAsync(params: {
  items: SeoTagEntry[];
  bearerToken: string;
  actorUid: string;
}): Promise<SeoTagEntry[]> {
  const seen = new Set<string>();
  const sanitized: SeoTagEntry[] = [];
  for (const tag of params.items) {
    if (!tag || typeof tag.name !== 'string') continue;
    const name = tag.name.trim().slice(0, 60);
    const normalized = normalizeSeoText(name);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    sanitized.push({
      id: String(tag.id || `tag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 64),
      name,
      normalized,
      category: tag.category || 'custom',
      usageCount: Math.max(0, Number(tag.usageCount) || 0),
    });
    if (sanitized.length >= 400) break;
  }

  try {
    await firestoreCommitDocument({
      collectionName: SEO_CONFIG_COLLECTION,
      docId: 'tags',
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: params.bearerToken,
      data: { items: sanitized, updatedByUid: params.actorUid },
    });
  } catch {
    await firestoreCommitDocument({
      collectionName: SEO_CONFIG_COLLECTION,
      docId: 'tags',
      isCreate: true,
      includeUpdatedAtServerTime: true,
      bearerToken: params.bearerToken,
      data: { items: sanitized, updatedByUid: params.actorUid },
    });
  }

  cachedTags = sanitized;
  cachedTagsAt = Date.now();
  void putCloudflarePublicCache({
    key: PUBLIC_CF_DOC_KEYS.seoTags.key,
    scope: PUBLIC_CF_DOC_KEYS.seoTags.scope,
    data: sanitized,
    ttlSeconds: PUBLIC_CF_DOC_KEYS.seoTags.ttlSeconds,
  }).catch(() => undefined);
  return sanitized;
}

export async function getContentSeoMetaMapAsync(options?: {
  forceRefresh?: boolean;
  bearerToken?: string;
}): Promise<Record<string, ContentSeoMetaRecord>> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedContentMeta && now - cachedContentMetaAt < CACHE_TTL_MS) {
    recordCacheHit('seo_content_meta', 1);
    return cachedContentMeta;
  }
  if (!options?.forceRefresh && !options?.bearerToken) {
    const cfHit = await getCloudflarePublicCache<Record<string, ContentSeoMetaRecord>>({
      key: PUBLIC_CF_DOC_KEYS.seoContentMeta.key,
      scope: PUBLIC_CF_DOC_KEYS.seoContentMeta.scope,
    });
    if (cfHit?.data && typeof cfHit.data === 'object') {
      cachedContentMeta = cfHit.data;
      cachedContentMetaAt = now;
      recordCacheHit('seo_content_meta', 1);
      return cfHit.data;
    }
  }
  try {
    const doc = await firestoreGetDocument<{ records?: Record<string, ContentSeoMetaRecord> }>(
      SEO_CONFIG_COLLECTION,
      'content_meta',
      options?.bearerToken
    );
    const resolved = doc?.records && typeof doc.records === 'object' ? doc.records : {};
    cachedContentMeta = resolved;
    cachedContentMetaAt = now;
    if (!options?.bearerToken) {
      void putCloudflarePublicCache({
        key: PUBLIC_CF_DOC_KEYS.seoContentMeta.key,
        scope: PUBLIC_CF_DOC_KEYS.seoContentMeta.scope,
        data: resolved,
        ttlSeconds: PUBLIC_CF_DOC_KEYS.seoContentMeta.ttlSeconds,
      }).catch(() => undefined);
    }
    return resolved;
  } catch {
    return cachedContentMeta ?? {};
  }
}

export async function upsertContentSeoMetaAsync(params: {
  record: ContentSeoMetaRecord;
  bearerToken: string;
  actorUid: string;
}): Promise<Record<string, ContentSeoMetaRecord>> {
  const current = { ...(await getContentSeoMetaMapAsync({ bearerToken: params.bearerToken })) };
  current[params.record.contentId] = {
    ...params.record,
    seoTitle: params.record.seoTitle.trim().slice(0, 120),
    metaDescription: params.record.metaDescription.trim().slice(0, 220),
    slug: params.record.slug.trim().slice(0, 160),
    keywords: params.record.keywords.slice(0, 20),
    tags: params.record.tags.slice(0, 20),
    updatedAt: new Date().toISOString(),
  };

  try {
    await firestoreCommitDocument({
      collectionName: SEO_CONFIG_COLLECTION,
      docId: 'content_meta',
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: params.bearerToken,
      data: { records: current, updatedByUid: params.actorUid },
    });
  } catch {
    await firestoreCommitDocument({
      collectionName: SEO_CONFIG_COLLECTION,
      docId: 'content_meta',
      isCreate: true,
      includeUpdatedAtServerTime: true,
      bearerToken: params.bearerToken,
      data: { records: current, updatedByUid: params.actorUid },
    });
  }

  cachedContentMeta = current;
  cachedContentMetaAt = Date.now();
  void putCloudflarePublicCache({
    key: PUBLIC_CF_DOC_KEYS.seoContentMeta.key,
    scope: PUBLIC_CF_DOC_KEYS.seoContentMeta.scope,
    data: current,
    ttlSeconds: PUBLIC_CF_DOC_KEYS.seoContentMeta.ttlSeconds,
  }).catch(() => undefined);
  void deleteCloudflarePublicCacheKey(PUBLIC_CF_DOC_KEYS.searchCatalog.key, 'seo').catch(
    () => undefined
  );
  return current;
}

export async function getSearchAnalyticsAsync(options?: {
  forceRefresh?: boolean;
  bearerToken?: string;
}): Promise<SearchAnalyticsSummary> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedAnalytics && now - cachedAnalyticsAt < CACHE_TTL_MS) {
    recordCacheHit('search_analytics', 1);
    return cachedAnalytics;
  }
  try {
    const doc = await firestoreGetDocument<SearchAnalyticsSummary>(
      ANALYTICS_COLLECTION,
      'summary',
      options?.bearerToken
    );
    const resolved = doc ? { ...createEmptySearchAnalytics(), ...doc } : createEmptySearchAnalytics();
    cachedAnalytics = resolved;
    cachedAnalyticsAt = now;
    return resolved;
  } catch {
    return cachedAnalytics ?? createEmptySearchAnalytics();
  }
}

/**
 * Records a completed search in memory immediately, deduplicated inside a 60s window.
 * Never writes per keystroke — flushes to Firestore only when an admin token is provided or explicitly requested.
 */
export function recordCompletedSearchInMemory(params: {
  query: string;
  resultCount: number;
  sessionKey?: string;
}): boolean {
  const parsed = parseSmartSearchQuery(params.query);
  if (!parsed.normalized || parsed.normalized.length < 2) {
    recordSkippedWrite('search_analytics');
    return false;
  }

  const now = Date.now();
  const dedupeKey = `${params.sessionKey ?? 'anon'}:${parsed.normalized}`;
  const lastSeen = recentSearchDedupe.get(dedupeKey);
  if (lastSeen && now - lastSeen < SEARCH_DEDUPE_WINDOW_MS) {
    recordSkippedWrite('search_analytics');
    return false;
  }
  recentSearchDedupe.set(dedupeKey, now);
  if (recentSearchDedupe.size > 500) {
    for (const [k, ts] of recentSearchDedupe.entries()) {
      if (now - ts > SEARCH_DEDUPE_WINDOW_MS) recentSearchDedupe.delete(k);
    }
  }

  if (!cachedAnalytics) {
    cachedAnalytics = createEmptySearchAnalytics();
    cachedAnalyticsAt = now;
  }

  cachedAnalytics.totalCompletedSearches += 1;
  incrementMapCounter(cachedAnalytics.keywords, parsed.normalized);
  for (const subj of parsed.detectedSubjects) {
    incrementMapCounter(cachedAnalytics.subjects, subj);
  }
  if (parsed.detectedChapterNumber) {
    incrementMapCounter(cachedAnalytics.chapters, `Chapter ${parsed.detectedChapterNumber}`);
  }
  if (params.resultCount === 0) {
    incrementMapCounter(cachedAnalytics.zeroResultQueries, parsed.normalized);
  }
  if (parsed.isPyqQuery) {
    incrementMapCounter(cachedAnalytics.pyqSearches, parsed.normalized);
  }
  if (parsed.isModelPaperQuery) {
    incrementMapCounter(cachedAnalytics.modelPaperSearches, parsed.normalized);
  }
  const dayKey = new Date().toISOString().slice(0, 10);
  incrementMapCounter(cachedAnalytics.dailyTrends, dayKey, 30);
  cachedAnalytics.updatedAt = new Date().toISOString();
  analyticsDirty = true;

  if (analyticsFlushTimer) {
    clearTimeout(analyticsFlushTimer);
    analyticsFlushTimer = null;
  }
  return true;
}

export async function flushSearchAnalyticsWithToken(bearerToken: string): Promise<void> {
  if (!analyticsDirty || !cachedAnalytics) return;
  try {
    await firestoreCommitDocument({
      collectionName: ANALYTICS_COLLECTION,
      docId: 'summary',
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: { ...cachedAnalytics },
    });
    analyticsDirty = false;
  } catch {
    await firestoreCommitDocument({
      collectionName: ANALYTICS_COLLECTION,
      docId: 'summary',
      isCreate: true,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: { ...cachedAnalytics },
    }).catch(() => undefined);
    analyticsDirty = false;
  }
}

export function __resetSeoRegistryStoreForTests(): void {
  cachedKeywords = null;
  cachedKeywordsAt = 0;
  cachedTags = null;
  cachedTagsAt = 0;
  cachedContentMeta = null;
  cachedContentMetaAt = 0;
  cachedAnalytics = null;
  cachedAnalyticsAt = 0;
  analyticsDirty = false;
  recentSearchDedupe.clear();
}
