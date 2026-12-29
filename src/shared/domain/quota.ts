/**
 * Shared Firestore Free-Tier Quota Control Types, Constants & Helpers
 */

export const DAILY_FREE_READ_LIMIT = 50_000;
export const DAILY_FREE_WRITE_LIMIT = 40_000;
export const DAILY_FREE_REALTIME_LIMIT = 50_000;

export const DEFAULT_LIST_PAGE_SIZE = 20;
export const MAX_LIST_PAGE_SIZE = 50;

export const QUOTA_EXCEEDED_EVENT_NAME = 'vidyasetu:quota-exceeded';

export type QuotaHealthStatus = 'nominal' | 'approaching' | 'reached';

export type ContentVersionScope = 'curriculum' | 'pyq' | 'media' | 'adControls';

export interface ContentVersionsSnapshot {
  curriculumVersion: number;
  pyqVersion: number;
  mediaVersion: number;
  adControlsVersion: number;
  updatedAt: string;
}

export interface QuotaDomainStats {
  reads: number;
  writes: number;
  cacheHits: number;
  readsSaved: number;
  skippedWrites: number;
  hits429: number;
}

export interface CloudflareCacheSummary {
  enabled: boolean;
  workerUrl: string;
  serverWriteTokenConfigured: boolean;
  workerHealth: {
    reachable: boolean;
    service?: string;
    version?: number;
    edgeCache?: boolean;
    writeConfigured?: boolean;
    checkedAt: string;
    error?: string;
  } | null;
  hits: number;
  misses: number;
  errors: number;
  writeSuccesses: number;
  writeFailures: number;
  writeSkipped: number;
  deleteSuccesses: number;
  deleteFailures: number;
  deleteSkipped: number;
  lastUpdatedAt: string | null;
  lastInvalidatedAt: string | null;
  lastError: string | null;
  trackedKeys: Array<{
    key: string;
    scope: string;
    cachedAt: string;
    expiresAt: string;
    lastEvent: string;
    lastEventAt: string;
  }>;
}

export interface QuotaUsageSnapshot {
  datePacific: string;
  readOps: number;
  writeOps: number;
  readLimit: number;
  writeLimit: number;
  readPercent: number;
  writePercent: number;
  cacheHits: number;
  estimatedReadsSaved: number;
  skippedWrites: number;
  quota429Hits: number;
  status: QuotaHealthStatus;
  versions: ContentVersionsSnapshot;
  byDomain: Record<string, QuotaDomainStats>;
  resetTimezone: 'America/Los_Angeles';
  cloudflareCache?: CloudflareCacheSummary;
}

export interface QuotaExceededEventDetail {
  message: string;
  source: string;
  usingCache: boolean;
  timestamp: number;
}

export function createDefaultContentVersions(nowIso: string = new Date().toISOString()): ContentVersionsSnapshot {
  return {
    curriculumVersion: 1,
    pyqVersion: 1,
    mediaVersion: 1,
    adControlsVersion: 1,
    updatedAt: nowIso,
  };
}

export function normalizeContentVersions(raw: unknown): ContentVersionsSnapshot {
  const base = createDefaultContentVersions();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const toPositiveInt = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
  };
  return {
    curriculumVersion: toPositiveInt(obj.curriculumVersion, base.curriculumVersion),
    pyqVersion: toPositiveInt(obj.pyqVersion, base.pyqVersion),
    mediaVersion: toPositiveInt(obj.mediaVersion, base.mediaVersion),
    adControlsVersion: toPositiveInt(obj.adControlsVersion, base.adControlsVersion),
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : base.updatedAt,
  };
}

/**
 * Returns YYYY-MM-DD in Pacific Time (America/Los_Angeles), matching Firestore daily reset.
 */
export function getPacificDateKey(now: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function computeQuotaStatus(params: {
  readOps: number;
  writeOps: number;
  quota429Hits: number;
}): QuotaHealthStatus {
  if (
    params.quota429Hits > 0 ||
    params.readOps >= DAILY_FREE_READ_LIMIT ||
    params.writeOps >= DAILY_FREE_WRITE_LIMIT
  ) {
    return 'reached';
  }
  const readRatio = params.readOps / DAILY_FREE_READ_LIMIT;
  const writeRatio = params.writeOps / DAILY_FREE_WRITE_LIMIT;
  if (readRatio >= 0.75 || writeRatio >= 0.75) {
    return 'approaching';
  }
  return 'nominal';
}

export function isQuotaErrorLike(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded') ||
    msg.includes('quota exceeded')
  );
}

export function formatBilingualQuotaMessage(usingCache: boolean): string {
  return usingCache
    ? 'Firestore daily free limit reached (429). Cached study data dikhaya ja raha hai — midnight Pacific par reset hoga.'
    : 'Firestore daily free limit reached (429). Quota midnight Pacific par reset hoga — kripya thodi der baad Retry karein.';
}

export function clampListPageLimit(raw: unknown, fallback: number = DEFAULT_LIST_PAGE_SIZE): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(MAX_LIST_PAGE_SIZE, Math.floor(n)));
}
