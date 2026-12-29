/**
 * Shared Server-Side Firestore Read-Through Caches & Single-Flight Helpers
 *
 * Dramatically reduces Firestore read quota consumption by:
 * 1. Sharing published collection caches across all endpoints (curriculum, pyq, scanner, ai, seoApi, student, files).
 * 2. Caching global public settings (`app_settings/global`).
 * 3. Caching per-UID student collections/docs with a short TTL + instant write invalidation.
 *
 * All shared published caches auto-clear immediately via `registerServerCacheClearer()` whenever any admin write occurs.
 */

import type {
  AppSettingsRecord,
  PyqAttemptRecord,
  StudentAccountRecord,
  StudentBookmark,
  StudentProgressRecord,
  StudyPlanItem,
  TestAttempt,
} from '../../shared/types/academic.ts';
import {
  PUBLIC_CF_COLLECTION_POLICY,
  PUBLIC_CF_DOC_KEYS,
  buildPublicCollectionCacheKey,
  getCloudflarePublicCache,
  putCloudflarePublicCache,
} from './cloudflareCache.ts';
import {
  firestoreGetDocument,
  firestoreListCollection,
  firestoreQueryPublished,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from './quotaTracker.ts';

interface TimedCacheEntry<T> {
  value: T;
  cachedAt: number;
}

const PUBLISHED_COLLECTION_TTL_MS = 30 * 60 * 1000; // 30 min (auto-cleared on scoped admin write)
const SINGLE_DOC_TTL_MS = 10 * 60 * 1000;
const STUDENT_DATA_TTL_MS = 2 * 60 * 1000; // 2 min per-UID cache (auto-invalidated on student write)

const publishedCollectionCache = new Map<string, TimedCacheEntry<unknown[]>>();
const publishedDocCache = new Map<string, TimedCacheEntry<unknown>>();
let cachedGlobalSettings: TimedCacheEntry<AppSettingsRecord | null> | null = null;

// Per-UID student read caches
const studentProfileDocCache = new Map<string, TimedCacheEntry<StudentAccountRecord | null>>();
const studentProgressCache = new Map<string, TimedCacheEntry<StudentProgressRecord[]>>();
const studentBookmarksCache = new Map<string, TimedCacheEntry<StudentBookmark[]>>();
const studentStudyPlansCache = new Map<string, TimedCacheEntry<StudyPlanItem[]>>();
const studentTestAttemptsCache = new Map<string, TimedCacheEntry<TestAttempt[]>>();
const studentPyqAttemptsCache = new Map<string, TimedCacheEntry<PyqAttemptRecord[]>>();

registerServerCacheClearer(() => {
  publishedCollectionCache.clear();
  publishedDocCache.clear();
  cachedGlobalSettings = null;
}, ['curriculum', 'pyq', 'media']);

export function __resetSharedCachesForTests(): void {
  publishedCollectionCache.clear();
  publishedDocCache.clear();
  cachedGlobalSettings = null;
  studentProfileDocCache.clear();
  studentProgressCache.clear();
  studentBookmarksCache.clear();
  studentStudyPlansCache.clear();
  studentTestAttemptsCache.clear();
  studentPyqAttemptsCache.clear();
}

function sanitizePublicRowsForCloudflare<T>(collectionName: string, rows: T[]): T[] {
  if (collectionName === 'uploaded_assets') {
    return rows.filter((row) => {
      const accessLevel = (row as Record<string, unknown> | null)?.accessLevel;
      return accessLevel !== 'authenticated';
    });
  }
  return rows;
}

export function getPublishedCollectionCached<T = Record<string, unknown>>(
  collectionName: string,
  options?: {
    requireVerified?: boolean;
    bearerToken?: string;
    forceRefresh?: boolean;
  }
): Promise<T[]> {
  if (!getFirebaseConfig()) return Promise.resolve([]);

  const verifiedKey = options?.requireVerified ? 'verified' : 'published';
  const cacheKey = `${collectionName}:${verifiedKey}`;
  const now = Date.now();
  const cached = publishedCollectionCache.get(cacheKey);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < PUBLISHED_COLLECTION_TTL_MS) {
    recordCacheHit(collectionName, Math.max(1, cached.value.length));
    return Promise.resolve(cached.value as T[]);
  }

  return runSingleFlight(`pub:${cacheKey}`, async () => {
    const insideCached = publishedCollectionCache.get(cacheKey);
    if (
      !options?.forceRefresh &&
      insideCached &&
      Date.now() - insideCached.cachedAt < PUBLISHED_COLLECTION_TTL_MS
    ) {
      return insideCached.value as T[];
    }

    const cfPolicy = PUBLIC_CF_COLLECTION_POLICY[collectionName];
    const cfKey =
      !options?.bearerToken && cfPolicy
        ? buildPublicCollectionCacheKey(collectionName, Boolean(options?.requireVerified))
        : null;

    if (!options?.forceRefresh && cfKey && cfPolicy) {
      const cfHit = await getCloudflarePublicCache<T[]>({
        key: cfKey,
        scope: cfPolicy.scope,
      });
      if (cfHit && Array.isArray(cfHit.data)) {
        publishedCollectionCache.set(cacheKey, {
          value: cfHit.data as unknown[],
          cachedAt: Date.now(),
        });
        recordCacheHit(collectionName, Math.max(1, cfHit.data.length));
        return cfHit.data;
      }
    }

    const rows = await firestoreQueryPublished<T>(collectionName, {
      requireVerified: options?.requireVerified,
      bearerToken: options?.bearerToken,
    });
    publishedCollectionCache.set(cacheKey, { value: rows as unknown[], cachedAt: Date.now() });

    if (cfKey && cfPolicy) {
      const publicSafeRows = sanitizePublicRowsForCloudflare(collectionName, rows);
      void putCloudflarePublicCache({
        key: cfKey,
        scope: cfPolicy.scope,
        data: publicSafeRows,
        ttlSeconds: cfPolicy.ttlSeconds,
      }).catch(() => undefined);
    }

    return rows;
  });
}

export async function getPublishedDocCached<T extends { id?: string } = Record<string, unknown> & { id?: string }>(
  collectionName: string,
  docId: string,
  options?: {
    bearerToken?: string;
    forceRefresh?: boolean;
  }
): Promise<T | null> {
  if (!getFirebaseConfig()) return null;

  // 1. Reuse already-cached published collection if warm in memory (0 Firestore reads)
  const now = Date.now();
  if (!options?.forceRefresh) {
    for (const suffix of ['published', 'verified']) {
      const colEntry = publishedCollectionCache.get(`${collectionName}:${suffix}`);
      if (colEntry && now - colEntry.cachedAt < PUBLISHED_COLLECTION_TTL_MS) {
        const hit = (colEntry.value as T[]).find((item) => item?.id === docId);
        if (hit) {
          recordCacheHit(collectionName, 1);
          return hit;
        }
      }
    }
  }

  const docKey = `${collectionName}/${docId}`;
  const docEntry = publishedDocCache.get(docKey);
  if (!options?.forceRefresh && docEntry && now - docEntry.cachedAt < SINGLE_DOC_TTL_MS) {
    recordCacheHit(collectionName, 1);
    return docEntry.value as T;
  }

  return runSingleFlight(`pubdoc:${docKey}:${Boolean(options?.bearerToken)}`, async () => {
    const doc = await firestoreGetDocument<T>(collectionName, docId, options?.bearerToken);
    if (doc && (doc as Record<string, unknown>).status === 'published') {
      publishedDocCache.set(docKey, { value: doc, cachedAt: Date.now() });
    }
    return doc;
  });
}

export async function getGlobalSettingsCached(options?: {
  bearerToken?: string;
  forceRefresh?: boolean;
}): Promise<AppSettingsRecord | null> {
  if (!getFirebaseConfig()) return null;
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedGlobalSettings &&
    now - cachedGlobalSettings.cachedAt < PUBLISHED_COLLECTION_TTL_MS
  ) {
    recordCacheHit('app_settings', 1);
    return cachedGlobalSettings.value;
  }

  return runSingleFlight('pub:app_settings/global', async () => {
    if (!options?.forceRefresh && !options?.bearerToken) {
      const cfHit = await getCloudflarePublicCache<AppSettingsRecord | null>({
        key: PUBLIC_CF_DOC_KEYS.appSettingsGlobal.key,
        scope: PUBLIC_CF_DOC_KEYS.appSettingsGlobal.scope,
      });
      if (cfHit && cfHit.data) {
        cachedGlobalSettings = { value: cfHit.data, cachedAt: Date.now() };
        recordCacheHit('app_settings', 1);
        return cfHit.data;
      }
    }

    try {
      const doc = await firestoreGetDocument<AppSettingsRecord>(
        'app_settings',
        'global',
        options?.bearerToken
      );
      cachedGlobalSettings = { value: doc, cachedAt: Date.now() };
      if (doc && !options?.bearerToken) {
        void putCloudflarePublicCache({
          key: PUBLIC_CF_DOC_KEYS.appSettingsGlobal.key,
          scope: PUBLIC_CF_DOC_KEYS.appSettingsGlobal.scope,
          data: doc,
          ttlSeconds: PUBLIC_CF_DOC_KEYS.appSettingsGlobal.ttlSeconds,
        }).catch(() => undefined);
      }
      return doc;
    } catch {
      return cachedGlobalSettings?.value ?? null;
    }
  });
}

// ---------------------------------------------------------------------------
// Per-UID Student Read Caches (strictly keyed by UID, invalidated on writes)
// ---------------------------------------------------------------------------

export async function getStudentProfileDocCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<StudentAccountRecord | null> {
  const now = Date.now();
  const cached = studentProfileDocCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('students', 1);
    return cached.value;
  }
  return runSingleFlight(`stu:profile:${uid}`, async () => {
    const doc = await firestoreGetDocument<StudentAccountRecord>('students', uid, bearerToken);
    studentProfileDocCache.set(uid, { value: doc, cachedAt: Date.now() });
    return doc;
  });
}

export function setStudentProfileDocCached(uid: string, doc: StudentAccountRecord | null): void {
  if (doc === null) {
    studentProfileDocCache.delete(uid);
  } else {
    studentProfileDocCache.set(uid, { value: doc, cachedAt: Date.now() });
  }
}

export async function listStudentProgressCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<StudentProgressRecord[]> {
  const now = Date.now();
  const cached = studentProgressCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('student_progress', Math.max(1, cached.value.length));
    return cached.value;
  }
  return runSingleFlight(`stu:progress:${uid}`, async () => {
    const rows = await firestoreListCollection<StudentProgressRecord>(
      'student_progress',
      bearerToken,
      { where: { fieldPath: 'studentId', value: uid } }
    );
    const mine = rows.filter((p) => p.studentId === uid);
    studentProgressCache.set(uid, { value: mine, cachedAt: Date.now() });
    return mine;
  });
}

export function upsertStudentProgressCached(uid: string, record: StudentProgressRecord): void {
  const existing = studentProgressCache.get(uid);
  if (!existing) return;
  const filtered = existing.value.filter((p) => p.id !== record.id);
  studentProgressCache.set(uid, {
    value: [record, ...filtered],
    cachedAt: Date.now(),
  });
}

export function invalidateStudentProgressCache(uid: string): void {
  studentProgressCache.delete(uid);
}

export async function listStudentBookmarksCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<StudentBookmark[]> {
  const now = Date.now();
  const cached = studentBookmarksCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('bookmarks', Math.max(1, cached.value.length));
    return cached.value;
  }
  return runSingleFlight(`stu:bookmarks:${uid}`, async () => {
    const rows = await firestoreListCollection<StudentBookmark>('bookmarks', bearerToken, {
      where: { fieldPath: 'studentId', value: uid },
    });
    const mine = rows.filter((b) => b.studentId === uid);
    studentBookmarksCache.set(uid, { value: mine, cachedAt: Date.now() });
    return mine;
  });
}

export function invalidateStudentBookmarksCache(uid: string): void {
  studentBookmarksCache.delete(uid);
}

export async function listStudentStudyPlansCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<StudyPlanItem[]> {
  const now = Date.now();
  const cached = studentStudyPlansCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('study_plans', Math.max(1, cached.value.length));
    return cached.value;
  }
  return runSingleFlight(`stu:plans:${uid}`, async () => {
    const rows = await firestoreListCollection<StudyPlanItem>('study_plans', bearerToken, {
      where: { fieldPath: 'studentId', value: uid },
    });
    const mine = rows.filter((p) => p.studentId === uid);
    studentStudyPlansCache.set(uid, { value: mine, cachedAt: Date.now() });
    return mine;
  });
}

export function invalidateStudentStudyPlansCache(uid: string): void {
  studentStudyPlansCache.delete(uid);
}

export async function listStudentTestAttemptsCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<TestAttempt[]> {
  const now = Date.now();
  const cached = studentTestAttemptsCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('test_attempts', Math.max(1, cached.value.length));
    return cached.value;
  }
  return runSingleFlight(`stu:attempts:${uid}`, async () => {
    const rows = await firestoreListCollection<TestAttempt>('test_attempts', bearerToken, {
      where: { fieldPath: 'studentId', value: uid },
    });
    const mine = rows.filter((a) => a.studentId === uid);
    studentTestAttemptsCache.set(uid, { value: mine, cachedAt: Date.now() });
    return mine;
  });
}

export function invalidateStudentTestAttemptsCache(uid: string): void {
  studentTestAttemptsCache.delete(uid);
}

export async function listStudentPyqAttemptsCached(
  uid: string,
  bearerToken: string,
  options?: { forceRefresh?: boolean }
): Promise<PyqAttemptRecord[]> {
  const now = Date.now();
  const cached = studentPyqAttemptsCache.get(uid);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < STUDENT_DATA_TTL_MS) {
    recordCacheHit('pyq_attempts', Math.max(1, cached.value.length));
    return cached.value;
  }
  return runSingleFlight(`stu:pyq_attempts:${uid}`, async () => {
    const rows = await firestoreListCollection<PyqAttemptRecord>('pyq_attempts', bearerToken, {
      where: { fieldPath: 'studentId', value: uid },
    });
    const mine = rows.filter((a) => a.studentId === uid);
    studentPyqAttemptsCache.set(uid, { value: mine, cachedAt: Date.now() });
    return mine;
  });
}

export function invalidateStudentPyqAttemptsCache(uid: string): void {
  studentPyqAttemptsCache.delete(uid);
}

export function clearAllStudentCachesForUid(uid: string): void {
  studentProfileDocCache.delete(uid);
  studentProgressCache.delete(uid);
  studentBookmarksCache.delete(uid);
  studentStudyPlansCache.delete(uid);
  studentTestAttemptsCache.delete(uid);
  studentPyqAttemptsCache.delete(uid);
}
