/**
 * In-Memory Pacific-Day Quota Telemetry Tracker, Single-Flight Deduplicator & Scoped Cache Registry
 * Zero extra Firestore reads/writes are consumed by tracking usage.
 */

import {
  DAILY_FREE_READ_LIMIT,
  DAILY_FREE_WRITE_LIMIT,
  computeQuotaStatus,
  getPacificDateKey,
  type ContentVersionScope,
  type ContentVersionsSnapshot,
  type QuotaDomainStats,
  type QuotaUsageSnapshot,
} from '../../shared/domain/quota.ts';

export type ServerCacheScope = ContentVersionScope | 'admin' | 'auth' | 'seo' | 'all';

interface CacheClearerEntry {
  fn: () => void;
  scopes: Set<ServerCacheScope>;
}

interface DailyBucket {
  datePacific: string;
  readOps: number;
  writeOps: number;
  cacheHits: number;
  estimatedReadsSaved: number;
  skippedWrites: number;
  quota429Hits: number;
  byDomain: Record<string, QuotaDomainStats>;
}

let bucket: DailyBucket = createEmptyBucket(getPacificDateKey());
const inFlightRequests = new Map<string, Promise<unknown>>();
const cacheClearers: CacheClearerEntry[] = [];

function createEmptyBucket(datePacific: string): DailyBucket {
  return {
    datePacific,
    readOps: 0,
    writeOps: 0,
    cacheHits: 0,
    estimatedReadsSaved: 0,
    skippedWrites: 0,
    quota429Hits: 0,
    byDomain: {},
  };
}

function ensureCurrentBucket(): DailyBucket {
  const todayPacific = getPacificDateKey();
  if (bucket.datePacific !== todayPacific) {
    bucket = createEmptyBucket(todayPacific);
  }
  return bucket;
}

function getDomainStats(domain: string): QuotaDomainStats {
  const b = ensureCurrentBucket();
  const key = domain.trim() || 'general';
  if (!b.byDomain[key]) {
    b.byDomain[key] = {
      reads: 0,
      writes: 0,
      cacheHits: 0,
      readsSaved: 0,
      skippedWrites: 0,
      hits429: 0,
    };
  }
  return b.byDomain[key];
}

/**
 * Firestore Enterprise bills 1 read unit per 4 KiB of document data read (minimum 1 per query/get).
 */
export function estimateEnterpriseReadUnits(docCount: number, byteLength: number): number {
  const byDocs = Math.max(1, Math.floor(docCount));
  if (!Number.isFinite(byteLength) || byteLength <= 0) return byDocs;
  const byBytes = Math.max(1, Math.ceil(byteLength / 4096));
  return Math.max(byDocs, byBytes);
}

export function recordReadOp(domain: string, count: number = 1): void {
  const n = Math.max(0, Math.floor(count));
  if (n <= 0) return;
  const b = ensureCurrentBucket();
  b.readOps += n;
  getDomainStats(domain).reads += n;
}

export function recordWriteOp(domain: string, count: number = 1): void {
  const n = Math.max(0, Math.floor(count));
  if (n <= 0) return;
  const b = ensureCurrentBucket();
  b.writeOps += n;
  getDomainStats(domain).writes += n;
}

export function recordCacheHit(domain: string, estimatedReadsSaved: number = 1): void {
  const saved = Math.max(0, Math.floor(estimatedReadsSaved));
  const b = ensureCurrentBucket();
  b.cacheHits += 1;
  b.estimatedReadsSaved += saved;
  const d = getDomainStats(domain);
  d.cacheHits += 1;
  d.readsSaved += saved;
}

export function recordSkippedWrite(domain: string, count: number = 1): void {
  const n = Math.max(1, Math.floor(count));
  const b = ensureCurrentBucket();
  b.skippedWrites += n;
  getDomainStats(domain).skippedWrites += n;
}

export function record429Hit(domain: string): void {
  const b = ensureCurrentBucket();
  b.quota429Hits += 1;
  getDomainStats(domain).hits429 += 1;
}

/**
 * Coalesces simultaneous identical async calls so duplicate bursts share one Firestore request.
 */
export function runSingleFlight<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    recordCacheHit('single_flight', 1);
    return existing;
  }
  const promise = loader().finally(() => {
    if (inFlightRequests.get(key) === promise) {
      inFlightRequests.delete(key);
    }
  });
  inFlightRequests.set(key, promise);
  return promise;
}

export function registerServerCacheClearer(
  fn: () => void,
  scopes: ServerCacheScope[] = ['all']
): void {
  const existing = cacheClearers.find((entry) => entry.fn === fn);
  if (existing) {
    for (const s of scopes) existing.scopes.add(s);
    return;
  }
  cacheClearers.push({ fn, scopes: new Set(scopes) });
}

export function clearServerCachesForScopes(scopes: ServerCacheScope[]): void {
  if (!scopes || scopes.length === 0) return;
  const requested = new Set<ServerCacheScope>(scopes);
  const clearEverything = requested.has('all');
  for (const entry of cacheClearers) {
    if (
      clearEverything ||
      entry.scopes.has('all') ||
      [...entry.scopes].some((s) => requested.has(s))
    ) {
      try {
        entry.fn();
      } catch {
        // keep clearing remaining caches
      }
    }
  }
}

export function clearAllServerCaches(): void {
  for (const entry of cacheClearers) {
    try {
      entry.fn();
    } catch {
      // keep clearing remaining caches
    }
  }
}

export function getQuotaUsageSnapshot(versions: ContentVersionsSnapshot): QuotaUsageSnapshot {
  const b = ensureCurrentBucket();
  const readPercent = Math.min(100, Math.round((b.readOps / DAILY_FREE_READ_LIMIT) * 1000) / 10);
  const writePercent = Math.min(100, Math.round((b.writeOps / DAILY_FREE_WRITE_LIMIT) * 1000) / 10);
  return {
    datePacific: b.datePacific,
    readOps: b.readOps,
    writeOps: b.writeOps,
    readLimit: DAILY_FREE_READ_LIMIT,
    writeLimit: DAILY_FREE_WRITE_LIMIT,
    readPercent,
    writePercent,
    cacheHits: b.cacheHits,
    estimatedReadsSaved: b.estimatedReadsSaved,
    skippedWrites: b.skippedWrites,
    quota429Hits: b.quota429Hits,
    status: computeQuotaStatus({
      readOps: b.readOps,
      writeOps: b.writeOps,
      quota429Hits: b.quota429Hits,
    }),
    versions,
    byDomain: Object.fromEntries(
      Object.entries(b.byDomain).map(([k, v]) => [k, { ...v }])
    ),
    resetTimezone: 'America/Los_Angeles',
  };
}

export function __resetQuotaTrackerForTests(): void {
  bucket = createEmptyBucket(getPacificDateKey());
  inFlightRequests.clear();
}

