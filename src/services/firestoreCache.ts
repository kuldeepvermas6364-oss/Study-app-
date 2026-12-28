/**
 * Smart localStorage Caching Utility with Versioned Live Invalidation,
 * 24-Hour TTL, Single-Flight Sync Check, and Quota Exceeded (429) Fallback Events.
 */

import {
  QUOTA_EXCEEDED_EVENT_NAME,
  formatBilingualQuotaMessage,
  isQuotaErrorLike,
  type ContentVersionsSnapshot,
  type QuotaExceededEventDetail,
} from '../shared/domain/quota.ts';

interface CacheItem<T> {
  data: T;
  timestamp: number;
  version?: number;
}

const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours max local retention
const VERSION_CHECK_THROTTLE_MS = 3 * 60_000;

let lastVersionCheckMs = 0;
let cachedRemoteVersions: ContentVersionsSnapshot | null = null;
let inFlightVersionPromise: Promise<ContentVersionsSnapshot | null> | null = null;

export function getCachedData<T>(
  key: string,
  options?: { allowStale?: boolean; ttlMs?: number; expectedVersion?: number }
): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`vidyasetu_cache_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheItem<T>;
    if (!parsed || typeof parsed.timestamp !== 'number') {
      return null;
    }
    if (
      !options?.allowStale &&
      typeof options?.expectedVersion === 'number' &&
      parsed.version !== options.expectedVersion
    ) {
      return null;
    }
    const maxAge = options?.ttlMs ?? TTL_MS;
    const isExpired = Date.now() - parsed.timestamp > maxAge;
    if (isExpired && !options?.allowStale) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCachedData<T>(key: string, data: T, version?: number): void {
  if (typeof window === 'undefined') return;
  try {
    const item: CacheItem<T> = {
      data,
      timestamp: Date.now(),
      version,
    };
    localStorage.setItem(`vidyasetu_cache_${key}`, JSON.stringify(item));
  } catch (err) {
    console.warn('LocalStorage cache write failed:', err);
  }
}

export function clearCachedDataByPrefix(prefix: string): void {
  if (typeof window === 'undefined') return;
  try {
    const fullPrefix = `vidyasetu_cache_${prefix}`;
    const toDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchRemoteContentVersions(
  forceRefresh: boolean = false
): Promise<ContentVersionsSnapshot | null> {
  if (typeof window === 'undefined') return null;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedRemoteVersions &&
    now - lastVersionCheckMs < VERSION_CHECK_THROTTLE_MS
  ) {
    return cachedRemoteVersions;
  }
  if (inFlightVersionPromise) return inFlightVersionPromise;

  inFlightVersionPromise = fetch(
    `/api/sync/versions${forceRefresh ? '?refresh=1' : ''}`,
    { cache: 'no-store' }
  )
    .then(async (res) => {
      if (!res.ok) return cachedRemoteVersions;
      const body = (await res.json()) as { versions?: ContentVersionsSnapshot };
      if (body?.versions) {
        cachedRemoteVersions = body.versions;
        lastVersionCheckMs = Date.now();
      }
      return cachedRemoteVersions;
    })
    .catch(() => cachedRemoteVersions)
    .finally(() => {
      inFlightVersionPromise = null;
    });

  return inFlightVersionPromise;
}

export function emitQuotaExceededEvent(params: {
  source: string;
  usingCache: boolean;
  message?: string;
}): void {
  if (typeof window === 'undefined') return;
  const detail: QuotaExceededEventDetail = {
    source: params.source,
    usingCache: params.usingCache,
    message: params.message ?? formatBilingualQuotaMessage(params.usingCache),
    timestamp: Date.now(),
  };
  window.dispatchEvent(new CustomEvent<QuotaExceededEventDetail>(QUOTA_EXCEEDED_EVENT_NAME, { detail }));
}

export function isQuotaExceededError(err: unknown): boolean {
  return isQuotaErrorLike(err);
}

export function formatQuotaErrorMessage(err: unknown, usingCache: boolean = false): string {
  if (isQuotaExceededError(err)) {
    return formatBilingualQuotaMessage(usingCache);
  }
  return err instanceof Error ? err.message : 'An unexpected database error occurred.';
}
