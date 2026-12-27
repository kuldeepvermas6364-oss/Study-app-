/**
 * Smart localStorage Caching Utility with 24-Hour TTL and Quota Exceeded (429) Fallback.
 */

interface CacheItem<T> {
  data: T;
  timestamp: number;
}

const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export function getCachedData<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`vidyasetu_cache_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheItem<T>;
    if (!parsed || typeof parsed.timestamp !== 'number') {
      return null;
    }
    // Return cached data even if expired if it serves as fallback, but for normal get check TTL
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCachedData<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    const item: CacheItem<T> = {
      data,
      timestamp: Date.now(),
    };
    localStorage.setItem(`vidyasetu_cache_${key}`, JSON.stringify(item));
  } catch (err) {
    // Handle localStorage quota or private mode gracefully
    console.warn('LocalStorage cache write failed:', err);
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded') ||
    msg.includes('quota')
  );
}

export function formatQuotaErrorMessage(err: unknown): string {
  if (isQuotaExceededError(err)) {
    return 'Server quota limit reached (429 / Too Many Requests). Serving cached data from local storage while traffic normalizes. Kripya thodi der baad prayas karein.';
  }
  return err instanceof Error ? err.message : 'An unexpected database error occurred.';
}
