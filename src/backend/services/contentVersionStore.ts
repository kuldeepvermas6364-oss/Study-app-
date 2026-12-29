/**
 * Content Version Stamp Store (sync_meta/versions)
 * Enables instant live cache invalidation across students using 1 tiny document instead of re-scanning collections.
 */

import {
  createDefaultContentVersions,
  normalizeContentVersions,
  type ContentVersionScope,
  type ContentVersionsSnapshot,
} from '../../shared/domain/quota.ts';
import {
  PUBLIC_CF_DOC_KEYS,
  getCloudflarePublicCache,
  invalidateCloudflareCacheScopes,
  putCloudflarePublicCache,
  type CloudflareCacheScope,
} from './cloudflareCache.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
} from './firestoreRest.ts';
import {
  clearServerCachesForScopes,
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
  type ServerCacheScope,
} from './quotaTracker.ts';

const SYNC_META_COLLECTION = 'sync_meta';
const VERSIONS_DOC_ID = 'versions';
const VERSIONS_CACHE_TTL_MS = 5 * 60_000;

let cachedVersions: ContentVersionsSnapshot | null = null;
let cachedAtMs = 0;

registerServerCacheClearer(() => {
  cachedAtMs = 0;
}, ['all']);

export function getCachedContentVersions(): ContentVersionsSnapshot {
  return cachedVersions ?? createDefaultContentVersions();
}

export async function getContentVersionsAsync(options?: {
  forceRefresh?: boolean;
  bearerToken?: string;
}): Promise<ContentVersionsSnapshot> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedVersions && now - cachedAtMs < VERSIONS_CACHE_TTL_MS) {
    recordCacheHit('sync_meta', 1);
    return cachedVersions;
  }

  return runSingleFlight('sync_meta:versions', async () => {
    if (!options?.forceRefresh && !options?.bearerToken) {
      const cfHit = await getCloudflarePublicCache<ContentVersionsSnapshot>({
        key: PUBLIC_CF_DOC_KEYS.syncMetaVersions.key,
        scope: PUBLIC_CF_DOC_KEYS.syncMetaVersions.scope,
      });
      if (cfHit?.data) {
        const resolved = normalizeContentVersions(cfHit.data);
        cachedVersions = resolved;
        cachedAtMs = Date.now();
        recordCacheHit('sync_meta', 1);
        return resolved;
      }
    }

    try {
      const remote = await firestoreGetDocument<ContentVersionsSnapshot>(
        SYNC_META_COLLECTION,
        VERSIONS_DOC_ID,
        options?.bearerToken
      );
      const resolved = remote
        ? normalizeContentVersions(remote)
        : cachedVersions ?? createDefaultContentVersions();
      cachedVersions = resolved;
      cachedAtMs = Date.now();
      if (remote && !options?.bearerToken) {
        void putCloudflarePublicCache({
          key: PUBLIC_CF_DOC_KEYS.syncMetaVersions.key,
          scope: PUBLIC_CF_DOC_KEYS.syncMetaVersions.scope,
          data: resolved,
          ttlSeconds: PUBLIC_CF_DOC_KEYS.syncMetaVersions.ttlSeconds,
        }).catch(() => undefined);
      }
      return resolved;
    } catch {
      return cachedVersions ?? createDefaultContentVersions();
    }
  });
}

export async function bumpContentVersionAsync(params: {
  scopes: ContentVersionScope[];
  bearerToken?: string;
  actorUid?: string;
  clearCaches?: boolean;
  persistRemote?: boolean;
}): Promise<ContentVersionsSnapshot> {
  const base = cachedVersions ?? createDefaultContentVersions();
  const next: ContentVersionsSnapshot = {
    ...base,
    updatedAt: new Date().toISOString(),
  };

  for (const scope of params.scopes) {
    if (scope === 'curriculum') next.curriculumVersion += 1;
    if (scope === 'pyq') next.pyqVersion += 1;
    if (scope === 'media') next.mediaVersion += 1;
    if (scope === 'adControls') next.adControlsVersion += 1;
  }

  cachedVersions = next;
  cachedAtMs = Date.now();

  if (params.clearCaches !== false) {
    const scopesToClear = new Set<ServerCacheScope>(params.scopes);
    const cfScopes = new Set<CloudflareCacheScope>(params.scopes);
    if (
      scopesToClear.has('curriculum') ||
      scopesToClear.has('pyq') ||
      scopesToClear.has('media')
    ) {
      scopesToClear.add('admin');
      scopesToClear.add('seo');
      cfScopes.add('seo');
    }
    clearServerCachesForScopes([...scopesToClear]);
    void invalidateCloudflareCacheScopes([...cfScopes]).catch(() => undefined);
    // Preserve bumped version in memory after clearing caches
    cachedVersions = next;
    cachedAtMs = Date.now();
  }

  if (params.persistRemote !== false && params.bearerToken) {
    try {
      await firestoreCommitDocument({
        collectionName: SYNC_META_COLLECTION,
        docId: VERSIONS_DOC_ID,
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken: params.bearerToken,
        data: {
          curriculumVersion: next.curriculumVersion,
          pyqVersion: next.pyqVersion,
          mediaVersion: next.mediaVersion,
          adControlsVersion: next.adControlsVersion,
          updatedByUid: params.actorUid ?? 'admin',
        },
      });
    } catch {
      // Try create if doc doesn't exist yet (best-effort, never break admin action)
      await firestoreCommitDocument({
        collectionName: SYNC_META_COLLECTION,
        docId: VERSIONS_DOC_ID,
        isCreate: true,
        includeUpdatedAtServerTime: true,
        bearerToken: params.bearerToken,
        data: {
          curriculumVersion: next.curriculumVersion,
          pyqVersion: next.pyqVersion,
          mediaVersion: next.mediaVersion,
          adControlsVersion: next.adControlsVersion,
          updatedByUid: params.actorUid ?? 'admin',
        },
      }).catch(() => undefined);
    }
  }

  return next;
}

export function __resetContentVersionStoreForTests(): void {
  cachedVersions = null;
  cachedAtMs = 0;
}
