/**
 * Adsterra Publisher API v3 Service & Persistent Snapshot Store
 *
 * Connects securely to https://api3.adsterratools.com/publisher using X-API-Key.
 * Token priority:
 *   1. Server Environment Variable: process.env.ADSTERRA_API_KEY (recommended for Vercel)
 *   2. AES-256-GCM sealed server secret configured from Admin Panel -> Monetization -> API Settings
 *
 * ZERO DUMMY DATA POLICY:
 * - Never fabricates revenue, impressions, clicks, CTR, CPM, or placements.
 * - Returns honest not_configured / error / empty states until real Adsterra API data is synced.
 * - Never leaks API tokens to frontend JavaScript, logs, Firestore, or Vidya AI prompts.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { WORKSPACE_OAUTH_CONFIG } from '../../config/workspaceOAuthConfig.ts';
import {
  ADSTERRA_API_BASE_URL,
  ADSTERRA_ENV_VAR_NAME,
  VIDYASETU_AD_PLACEMENT_REGISTRY,
  buildChartSeriesFromDailyRows,
  buildCountryAnalytics,
  buildDeviceAnalytics,
  buildGroupedReport,
  buildPlacementAnalytics,
  buildSmartLinkAnalytics,
  computeAdsterraKpis,
  formatAdsterraReportCsv,
  formatUtcDateKey,
  normalizeAdsterraDomains,
  normalizeAdsterraPlacements,
  normalizeAdsterraStatsRows,
  resolveAdsterraDateRange,
  shiftUtcDateKey,
} from '../../shared/domain/adsterra.ts';
import type {
  AdsterraAiSnapshot,
  AdsterraConnectionStatus,
  AdsterraDashboardResponse,
  AdsterraDatePreset,
  AdsterraGroupBy,
  AdsterraPlacementMetadata,
  AdsterraStatRow,
  AdsterraSyncStatusInfo,
  AdsterraTokenSource,
  AdsterraWebsiteRecord,
} from '../../shared/types/adsterra.ts';

interface SealedSecretPayload {
  iv: string;
  tag: string;
  ciphertext: string;
}

interface PersistedAdsterraCache {
  sealedApiKey: SealedSecretPayload | null;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  status: AdsterraConnectionStatus;
  lastAttemptAt: string | null;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  websites: AdsterraWebsiteRecord[];
  placements: AdsterraPlacementMetadata[];
  dailyRows: AdsterraStatRow[];
  placementRows: AdsterraStatRow[];
  subIdRows: AdsterraStatRow[];
  countryRows: AdsterraStatRow[];
  osRows: AdsterraStatRow[];
  browserRows: AdsterraStatRow[];
}

const DEFAULT_CACHE_PATH = path.join(os.tmpdir(), 'vidyasetu-adsterra-cache-v1.json');
const DATA_DELAY_NOTICE =
  'Adsterra Publisher API reports aggregated statistics that may reflect short provider reporting delays (typically 5–30 minutes), not instant per-second telemetry.';

let activeCachePath = DEFAULT_CACHE_PATH;
let loaded = false;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let syncInFlight: Promise<AdsterraSyncResult> | null = null;

function createEmptyCache(): PersistedAdsterraCache {
  return {
    sealedApiKey: null,
    autoSyncEnabled: true,
    autoSyncIntervalMinutes: 30,
    status: 'not_configured',
    lastAttemptAt: null,
    lastSyncedAt: null,
    lastSuccessAt: null,
    lastError: null,
    websites: [],
    placements: [],
    dailyRows: [],
    placementRows: [],
    subIdRows: [],
    countryRows: [],
    osRows: [],
    browserRows: [],
  };
}

let cache: PersistedAdsterraCache = createEmptyCache();

function getEncryptionKey(): Buffer {
  const raw =
    process.env.INTEGRATION_CONFIG_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    `vidyasetu-adsterra-seal-${WORKSPACE_OAUTH_CONFIG.projectId}`;
  return crypto.createHash('sha256').update(raw).digest();
}

function sealSecret(secret: string): SealedSecretPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function unsealSecret(payload: SealedSecretPayload | null): string {
  if (!payload || !payload.iv || !payload.tag || !payload.ciphertext) return '';
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(payload.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(payload.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8').trim();
  } catch {
    return '';
  }
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(activeCachePath)) {
      const raw = JSON.parse(fs.readFileSync(activeCachePath, 'utf8')) as Partial<PersistedAdsterraCache>;
      cache = {
        ...createEmptyCache(),
        ...raw,
        websites: Array.isArray(raw.websites) ? raw.websites : [],
        placements: Array.isArray(raw.placements) ? raw.placements : [],
        dailyRows: Array.isArray(raw.dailyRows) ? raw.dailyRows : [],
        placementRows: Array.isArray(raw.placementRows) ? raw.placementRows : [],
        subIdRows: Array.isArray(raw.subIdRows) ? raw.subIdRows : [],
        countryRows: Array.isArray(raw.countryRows) ? raw.countryRows : [],
        osRows: Array.isArray(raw.osRows) ? raw.osRows : [],
        browserRows: Array.isArray(raw.browserRows) ? raw.browserRows : [],
      };
    }
  } catch {
    cache = createEmptyCache();
  }
}

function flushCache() {
  try {
    fs.writeFileSync(activeCachePath, JSON.stringify(cache), 'utf8');
  } catch {
    // Ignore read-only filesystem edge cases
  }
}

export function __resetAdsterraServiceForTests(customPath?: string) {
  activeCachePath =
    customPath ??
    path.join(
      os.tmpdir(),
      `vidyasetu-adsterra-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    );
  cache = createEmptyCache();
  loaded = true;
  syncInFlight = null;
}

export function resolveAdsterraTokenInfo(): {
  token: string;
  source: AdsterraTokenSource;
} {
  ensureLoaded();
  const envToken = process.env.ADSTERRA_API_KEY?.trim();
  if (envToken) {
    return { token: envToken, source: 'env_var' };
  }
  const sealed = unsealSecret(cache.sealedApiKey);
  if (sealed) {
    return { token: sealed, source: 'sealed_admin_secret' };
  }
  return { token: '', source: 'none' };
}

export function saveAdsterraConfig(params: {
  apiKey?: string;
  autoSyncEnabled?: boolean;
  autoSyncIntervalMinutes?: number;
}): AdsterraSyncStatusInfo {
  ensureLoaded();
  if (typeof params.apiKey === 'string') {
    const cleanKey = params.apiKey.trim();
    if (!cleanKey) {
      throw new Error('Adsterra API token cannot be empty.');
    }
    cache.sealedApiKey = sealSecret(cleanKey);
    cache.lastError = null;
  }
  if (typeof params.autoSyncEnabled === 'boolean') {
    cache.autoSyncEnabled = params.autoSyncEnabled;
  }
  if (typeof params.autoSyncIntervalMinutes === 'number' && Number.isFinite(params.autoSyncIntervalMinutes)) {
    cache.autoSyncIntervalMinutes = Math.max(5, Math.min(360, Math.round(params.autoSyncIntervalMinutes)));
  }
  flushCache();
  return getAdsterraSyncStatus();
}

export function clearAdsterraSealedToken(): AdsterraSyncStatusInfo {
  ensureLoaded();
  cache.sealedApiKey = null;
  if (!process.env.ADSTERRA_API_KEY?.trim()) {
    cache.status = 'not_configured';
    cache.lastError = null;
  }
  flushCache();
  return getAdsterraSyncStatus();
}

export function getAdsterraSyncStatus(): AdsterraSyncStatusInfo {
  ensureLoaded();
  const tokenInfo = resolveAdsterraTokenInfo();
  const tokenConfigured = Boolean(tokenInfo.token);

  let effectiveStatus: AdsterraConnectionStatus = cache.status;
  if (!tokenConfigured) {
    effectiveStatus = 'not_configured';
  } else if (cache.status === 'not_configured') {
    effectiveStatus = cache.lastError ? 'error' : 'connected';
  }

  return {
    status: effectiveStatus,
    tokenSource: tokenInfo.source,
    tokenConfigured,
    apiBaseUrl: ADSTERRA_API_BASE_URL,
    envVarName: ADSTERRA_ENV_VAR_NAME,
    autoSyncEnabled: cache.autoSyncEnabled,
    autoSyncIntervalMinutes: cache.autoSyncIntervalMinutes,
    lastAttemptAt: cache.lastAttemptAt,
    lastSyncedAt: cache.lastSyncedAt,
    lastSuccessAt: cache.lastSuccessAt,
    lastError: cache.lastError,
    dataDelayNotice: DATA_DELAY_NOTICE,
    cachedSnapshotsCount:
      cache.dailyRows.length +
      cache.placementRows.length +
      cache.countryRows.length +
      cache.subIdRows.length,
  };
}

function buildAdsterraUrl(
  endpoint: string,
  params?: Record<string, string | number | string[] | undefined>
): string {
  const cleanEndpoint = endpoint.replace(/^\//, '');
  const url = new URL(`${ADSTERRA_API_BASE_URL}/${cleanEndpoint}`);
  if (params) {
    for (const [key, val] of Object.entries(params)) {
      if (val === undefined || val === null || val === '') continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item !== undefined && item !== null && String(item).trim() !== '') {
            url.searchParams.append(key, String(item).trim());
          }
        }
      } else {
        url.searchParams.set(key, String(val));
      }
    }
  }
  return url.toString();
}

function sanitizeProviderError(status: number, rawMessage: string): string {
  const cleaned = rawMessage.replace(/(X-API-Key|Bearer)\s*[:=]?\s*\S+/gi, '[REDACTED]').trim();
  if (status === 401 || status === 403) {
    return 'Adsterra API rejected authentication (HTTP 401/403). Verify ADSTERRA_API_KEY in Vercel or API Connection Settings.';
  }
  if (status === 429) {
    return 'Adsterra API rate limit reached (HTTP 429). Please retry after a short pause.';
  }
  return cleaned || `Adsterra API returned HTTP ${status}.`;
}

export async function callAdsterraApi<T = unknown>(params: {
  endpoint: string;
  query?: Record<string, string | number | string[] | undefined>;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}): Promise<{ ok: boolean; status: number; data: T | null; errorMessage?: string }> {
  const tokenInfo = resolveAdsterraTokenInfo();
  if (!tokenInfo.token) {
    return {
      ok: false,
      status: 412,
      data: null,
      errorMessage: `Adsterra API token not configured. Add ${ADSTERRA_ENV_VAR_NAME} in Vercel Environment Variables or save it in API Connection Settings.`,
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const maxRetries = params.maxRetries ?? 2;
  const url = buildAdsterraUrl(params.endpoint, params.query);

  let lastStatus = 500;
  let lastError = 'Adsterra API request failed.';

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12_000);
      const res = await fetchFn(url, {
        method: 'GET',
        headers: {
          'X-API-Key': tokenInfo.token,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }

      if (res.ok) {
        return { ok: true, status: res.status, data: (parsed ?? {}) as T };
      }

      lastStatus = res.status;
      const errField =
        parsed && typeof parsed === 'object'
          ? String(
              (parsed as Record<string, unknown>).message ??
                (parsed as Record<string, unknown>).error ??
                ''
            )
          : '';
      lastError = sanitizeProviderError(res.status, errField || `HTTP ${res.status}`);

      // Retry transient 429 / 5xx errors
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      return { ok: false, status: res.status, data: null, errorMessage: lastError };
    } catch (err) {
      lastStatus = 503;
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'Adsterra API request timed out.'
          : err instanceof Error
          ? err.message
          : 'Network error reaching Adsterra API.';
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
    }
  }

  return { ok: false, status: lastStatus, data: null, errorMessage: lastError };
}

function mergeDeduplicatedStatRows(
  existing: readonly AdsterraStatRow[],
  incoming: readonly AdsterraStatRow[],
  windowStartDate: string,
  windowFinishDate: string,
  dimensionPrefix: string
): AdsterraStatRow[] {
  const map = new Map<string, AdsterraStatRow>();
  const makeKey = (row: AdsterraStatRow) =>
    [
      dimensionPrefix,
      row.date || 'nodate',
      row.websiteId || '',
      row.placementId || '',
      row.subId || '',
      row.country || '',
      row.os || '',
      row.browser || '',
    ].join('|');

  for (const row of existing) {
    // Replace rows inside the freshly fetched date window so corrected/delayed provider numbers stay accurate
    if (row.date && row.date >= windowStartDate && row.date <= windowFinishDate) {
      continue;
    }
    if (!row.date && incoming.length > 0) {
      continue;
    }
    map.set(makeKey(row), row);
  }

  for (const row of incoming) {
    map.set(makeKey(row), row);
  }

  // Keep up to 365 days / 5000 rows sorted chronologically descending
  return Array.from(map.values())
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.revenue - a.revenue)
    .slice(0, 5000);
}

export interface AdsterraTestConnectionResult {
  ok: boolean;
  status: AdsterraConnectionStatus;
  tokenSource: AdsterraTokenSource;
  domainsCount: number;
  placementsCount: number;
  message: string;
  testedAt: string;
}

export async function testAdsterraConnection(params?: {
  fetchImpl?: typeof fetch;
}): Promise<AdsterraTestConnectionResult> {
  ensureLoaded();
  const nowIso = new Date().toISOString();
  cache.lastAttemptAt = nowIso;

  const tokenInfo = resolveAdsterraTokenInfo();
  if (!tokenInfo.token) {
    cache.status = 'not_configured';
    cache.lastError = `Adsterra API token not configured. Add ${ADSTERRA_ENV_VAR_NAME} in Vercel Environment Variables or save a token below.`;
    flushCache();
    return {
      ok: false,
      status: 'not_configured',
      tokenSource: 'none',
      domainsCount: 0,
      placementsCount: 0,
      message: cache.lastError,
      testedAt: nowIso,
    };
  }

  const domainsRes = await callAdsterraApi({
    endpoint: 'domains.json',
    fetchImpl: params?.fetchImpl,
  });

  if (!domainsRes.ok) {
    cache.status = 'error';
    cache.lastError = domainsRes.errorMessage || 'Failed to authenticate Adsterra API token.';
    flushCache();
    return {
      ok: false,
      status: 'error',
      tokenSource: tokenInfo.source,
      domainsCount: 0,
      placementsCount: 0,
      message: cache.lastError,
      testedAt: nowIso,
    };
  }

  const websites = normalizeAdsterraDomains(domainsRes.data);
  const placementsRes = await callAdsterraApi({
    endpoint: 'placements.json',
    fetchImpl: params?.fetchImpl,
  });
  const placements = placementsRes.ok ? normalizeAdsterraPlacements(placementsRes.data, websites) : [];

  cache.websites = websites;
  if (placementsRes.ok) {
    cache.placements = placements;
  }
  cache.status = 'connected';
  cache.lastSuccessAt = nowIso;
  cache.lastError = null;
  flushCache();

  return {
    ok: true,
    status: 'connected',
    tokenSource: tokenInfo.source,
    domainsCount: websites.length,
    placementsCount: placements.length,
    message: `Authenticated with Adsterra Publisher API (${websites.length} domain(s), ${placements.length} placement(s) retrieved).`,
    testedAt: nowIso,
  };
}

export interface AdsterraSyncResult {
  ok: boolean;
  message: string;
  sync: AdsterraSyncStatusInfo;
  domainsCount: number;
  placementsCount: number;
  dailyRowsCount: number;
}

async function fetchStatsWithOptionalFallback(params: {
  startDate: string;
  finishDate: string;
  primaryGroupBy: string[];
  fallbackGroupBy?: string[];
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; data: unknown; errorMessage?: string }> {
  const primary = await callAdsterraApi({
    endpoint: 'stats.json',
    query: {
      start_date: params.startDate,
      finish_date: params.finishDate,
      'group_by[]': params.primaryGroupBy,
    },
    fetchImpl: params.fetchImpl,
  });

  if (primary.ok) {
    return { ok: true, data: primary.data };
  }

  if (params.fallbackGroupBy && (primary.status === 400 || primary.status === 422)) {
    const fallback = await callAdsterraApi({
      endpoint: 'stats.json',
      query: {
        start_date: params.startDate,
        finish_date: params.finishDate,
        'group_by[]': params.fallbackGroupBy,
      },
      fetchImpl: params.fetchImpl,
    });
    if (fallback.ok) {
      return { ok: true, data: fallback.data };
    }
    return { ok: false, data: null, errorMessage: fallback.errorMessage };
  }

  return { ok: false, data: null, errorMessage: primary.errorMessage };
}

export async function syncAdsterraData(params?: {
  startDate?: string;
  finishDate?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<AdsterraSyncResult> {
  if (syncInFlight && !params?.fetchImpl) {
    return syncInFlight;
  }

  const runSync = async (): Promise<AdsterraSyncResult> => {
    ensureLoaded();
    const now = params?.now ?? new Date();
    const nowIso = now.toISOString();
    cache.lastAttemptAt = nowIso;

    const tokenInfo = resolveAdsterraTokenInfo();
    if (!tokenInfo.token) {
      cache.status = 'not_configured';
      cache.lastError = `Adsterra API token not configured. Add ${ADSTERRA_ENV_VAR_NAME} in Vercel Environment Variables or save a token below.`;
      flushCache();
      return {
        ok: false,
        message: cache.lastError,
        sync: getAdsterraSyncStatus(),
        domainsCount: 0,
        placementsCount: 0,
        dailyRowsCount: 0,
      };
    }

    const todayKey = formatUtcDateKey(now);
    const finishDate = params?.finishDate || todayKey;
    const startDate = params?.startDate || shiftUtcDateKey(finishDate, -89);

    const [domainsRes, placementsRes] = await Promise.all([
      callAdsterraApi({ endpoint: 'domains.json', fetchImpl: params?.fetchImpl }),
      callAdsterraApi({ endpoint: 'placements.json', fetchImpl: params?.fetchImpl }),
    ]);

    if (!domainsRes.ok) {
      cache.status = 'error';
      cache.lastError = domainsRes.errorMessage || 'Failed to retrieve Adsterra domains.';
      flushCache();
      return {
        ok: false,
        message: cache.lastError,
        sync: getAdsterraSyncStatus(),
        domainsCount: cache.websites.length,
        placementsCount: cache.placements.length,
        dailyRowsCount: cache.dailyRows.length,
      };
    }

    const websites = normalizeAdsterraDomains(domainsRes.data);
    const placements = placementsRes.ok
      ? normalizeAdsterraPlacements(placementsRes.data, websites)
      : cache.placements;

    const [dailyRes, placementStatsRes, countryRes, subIdRes, osRes, browserRes] = await Promise.all([
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['date'],
        fetchImpl: params?.fetchImpl,
      }),
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['date', 'placement'],
        fallbackGroupBy: ['placement'],
        fetchImpl: params?.fetchImpl,
      }),
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['date', 'country'],
        fallbackGroupBy: ['country'],
        fetchImpl: params?.fetchImpl,
      }),
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['date', 'placement_sub_id'],
        fallbackGroupBy: ['placement_sub_id'],
        fetchImpl: params?.fetchImpl,
      }),
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['os'],
        fetchImpl: params?.fetchImpl,
      }),
      fetchStatsWithOptionalFallback({
        startDate,
        finishDate,
        primaryGroupBy: ['browser'],
        fetchImpl: params?.fetchImpl,
      }),
    ]);

    if (!dailyRes.ok && !placementStatsRes.ok) {
      cache.status = 'error';
      cache.lastError = dailyRes.errorMessage || placementStatsRes.errorMessage || 'Failed to fetch Adsterra statistics.';
      flushCache();
      return {
        ok: false,
        message: cache.lastError,
        sync: getAdsterraSyncStatus(),
        domainsCount: websites.length,
        placementsCount: placements.length,
        dailyRowsCount: cache.dailyRows.length,
      };
    }

    const incomingDaily = dailyRes.ok ? normalizeAdsterraStatsRows(dailyRes.data, websites, placements) : [];
    const incomingPlacement = placementStatsRes.ok
      ? normalizeAdsterraStatsRows(placementStatsRes.data, websites, placements)
      : [];
    const incomingCountry = countryRes.ok
      ? normalizeAdsterraStatsRows(countryRes.data, websites, placements)
      : [];
    const incomingSubId = subIdRes.ok
      ? normalizeAdsterraStatsRows(subIdRes.data, websites, placements)
      : [];
    const incomingOs = osRes.ok ? normalizeAdsterraStatsRows(osRes.data, websites, placements) : [];
    const incomingBrowser = browserRes.ok
      ? normalizeAdsterraStatsRows(browserRes.data, websites, placements)
      : [];

    cache.websites = websites;
    cache.placements = placements;
    cache.dailyRows = mergeDeduplicatedStatRows(cache.dailyRows, incomingDaily, startDate, finishDate, 'd');
    cache.placementRows = mergeDeduplicatedStatRows(
      cache.placementRows,
      incomingPlacement,
      startDate,
      finishDate,
      'p'
    );
    cache.countryRows = mergeDeduplicatedStatRows(
      cache.countryRows,
      incomingCountry,
      startDate,
      finishDate,
      'c'
    );
    cache.subIdRows = mergeDeduplicatedStatRows(cache.subIdRows, incomingSubId, startDate, finishDate, 's');
    cache.osRows = incomingOs.filter((r) => Boolean(r.os));
    cache.browserRows = incomingBrowser.filter((r) => Boolean(r.browser));

    cache.status = 'connected';
    cache.lastSyncedAt = nowIso;
    cache.lastSuccessAt = nowIso;
    cache.lastError = null;
    flushCache();

    return {
      ok: true,
      message: `Synced Adsterra Publisher API (${websites.length} domain(s), ${placements.length} placement(s), ${cache.dailyRows.length} daily row(s)).`,
      sync: getAdsterraSyncStatus(),
      domainsCount: websites.length,
      placementsCount: placements.length,
      dailyRowsCount: cache.dailyRows.length,
    };
  };

  if (params?.fetchImpl) {
    return runSync();
  }

  syncInFlight = runSync().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

function filterStatRowsInWindow(
  rows: readonly AdsterraStatRow[],
  startDate: string,
  finishDate: string
): AdsterraStatRow[] {
  // Include un-dated aggregate rows only when rows don't carry dates (fallback group_by without date)
  const hasDated = rows.some((r) => Boolean(r.date));
  if (!hasDated) return [...rows];
  return rows.filter((r) => !r.date || (r.date >= startDate && r.date <= finishDate));
}

export async function getAdsterraDashboardData(params?: {
  preset?: AdsterraDatePreset;
  startDate?: string;
  finishDate?: string;
  groupBy?: AdsterraGroupBy;
  autoSyncIfStale?: boolean;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<AdsterraDashboardResponse> {
  ensureLoaded();
  const now = params?.now ?? new Date();
  const tokenInfo = resolveAdsterraTokenInfo();

  // If token is configured and we have not synced yet (or stale > 15m), attempt a live sync automatically
  if (params?.autoSyncIfStale !== false && tokenInfo.token) {
    const staleMs = cache.lastSuccessAt ? now.getTime() - Date.parse(cache.lastSuccessAt) : Infinity;
    if (!cache.lastSuccessAt || staleMs > 15 * 60_000) {
      await syncAdsterraData({ now, fetchImpl: params?.fetchImpl }).catch(() => null);
    }
  }

  const range = resolveAdsterraDateRange({
    preset: params?.preset,
    startDate: params?.startDate,
    finishDate: params?.finishDate,
    now,
  });
  const groupBy: AdsterraGroupBy = params?.groupBy || 'date';
  const sync = getAdsterraSyncStatus();

  const effectiveDaily = filterStatRowsInWindow(cache.dailyRows, range.startDate, range.finishDate);
  const effectivePlacements = filterStatRowsInWindow(cache.placementRows, range.startDate, range.finishDate);
  const effectiveSubIds = filterStatRowsInWindow(cache.subIdRows, range.startDate, range.finishDate);
  const effectiveCountries = filterStatRowsInWindow(cache.countryRows, range.startDate, range.finishDate);

  const kpis = computeAdsterraKpis({
    dailyRows: cache.dailyRows,
    startDate: range.startDate,
    finishDate: range.finishDate,
    prevStartDate: range.prevStartDate,
    prevFinishDate: range.prevFinishDate,
    now,
  });

  const charts = buildChartSeriesFromDailyRows(effectiveDaily);
  const fullCharts = buildChartSeriesFromDailyRows(cache.dailyRows);
  const { placements, bestPlacement } = buildPlacementAnalytics({
    placementsMeta: cache.placements,
    placementRows: effectivePlacements,
  });
  const { smartLinks, rewardCenterSummary } = buildSmartLinkAnalytics({
    placementsMeta: cache.placements,
    placementRows: effectivePlacements,
    subIdRows: effectiveSubIds,
  });
  const countries = buildCountryAnalytics(effectiveCountries);
  const devices = buildDeviceAnalytics(cache.osRows, cache.browserRows);
  const groupedReport = buildGroupedReport({
    groupBy,
    dailyRows: effectiveDaily,
    placementRows: effectivePlacements,
    subIdRows: effectiveSubIds,
    countryRows: effectiveCountries,
  });

  const rewardLastDate =
    smartLinks.find((s) => s.isRewardCenter)?.lastActivityDate ?? null;

  const appRegistry = VIDYASETU_AD_PLACEMENT_REGISTRY.map((entry) => ({
    ...entry,
    lastActivityDate: entry.id === 'reward_center_daily_offer' ? rewardLastDate : null,
  }));

  return {
    ok: true,
    filter: {
      preset: range.preset,
      startDate: range.startDate,
      finishDate: range.finishDate,
      groupBy,
    },
    sync,
    kpis,
    charts,
    websites: cache.websites,
    placements,
    bestPlacement,
    smartLinks,
    rewardCenterSummary,
    countries,
    devices,
    groupedReport,
    dailySummaries: [...charts.daily].reverse(),
    monthlySummaries: [...fullCharts.monthly].reverse(),
    appRegistry,
  };
}

export async function buildAdsterraReportCsv(params?: {
  preset?: AdsterraDatePreset;
  startDate?: string;
  finishDate?: string;
  groupBy?: AdsterraGroupBy;
}): Promise<{ filename: string; csv: string }> {
  const data = await getAdsterraDashboardData({
    preset: params?.preset,
    startDate: params?.startDate,
    finishDate: params?.finishDate,
    groupBy: params?.groupBy || 'placement',
    autoSyncIfStale: false,
  });
  const csv = formatAdsterraReportCsv({
    groupBy: data.filter.groupBy,
    startDate: data.filter.startDate,
    finishDate: data.filter.finishDate,
    rows: data.groupedReport,
  });
  const filename = `vidyasetu_adsterra_${data.filter.groupBy}_${data.filter.startDate}_to_${data.filter.finishDate}.csv`;
  return { filename, csv };
}

export async function tickAdsterraAutoSync(params?: {
  force?: boolean;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<{ synced: boolean; reason: string; result?: AdsterraSyncResult }> {
  ensureLoaded();
  const now = params?.now ?? new Date();
  const tokenInfo = resolveAdsterraTokenInfo();
  if (!tokenInfo.token) {
    return { synced: false, reason: 'ADSTERRA_API_KEY is not configured.' };
  }
  if (!cache.autoSyncEnabled && !params?.force) {
    return { synced: false, reason: 'Automatic synchronization is disabled.' };
  }
  const intervalMs = Math.max(5, cache.autoSyncIntervalMinutes) * 60_000;
  const lastMs = cache.lastAttemptAt ? Date.parse(cache.lastAttemptAt) : 0;
  if (!params?.force && lastMs > 0 && now.getTime() - lastMs < intervalMs) {
    return { synced: false, reason: 'Sync interval has not elapsed yet.' };
  }
  const result = await syncAdsterraData({ now, fetchImpl: params?.fetchImpl });
  return { synced: result.ok, reason: result.message, result };
}

export function startAdsterraAutoSyncScheduler(checkIntervalMs = 60_000) {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    void tickAdsterraAutoSync().catch(() => null);
  }, Math.max(15_000, checkIntervalMs));
  schedulerInterval.unref?.();
}

export async function getAdsterraSnapshotForAi(now: Date = new Date()): Promise<AdsterraAiSnapshot> {
  const dashboard = await getAdsterraDashboardData({
    preset: 'last_30_days',
    autoSyncIfStale: true,
    now,
  });
  const activePlacements = dashboard.placements.filter((p) => p.status === 'active');
  const inactivePlacements = dashboard.placements.filter((p) => p.status === 'historical_inactive');

  return {
    configured: dashboard.sync.tokenConfigured,
    status: dashboard.sync.status,
    lastSyncedAt: dashboard.sync.lastSyncedAt,
    lastError: dashboard.sync.lastError,
    currency: 'USD',
    kpis: dashboard.kpis,
    bestPlacement: dashboard.bestPlacement,
    inactivePlacements,
    activePlacements,
    rewardCenterSummary: dashboard.rewardCenterSummary,
    topCountries: dashboard.countries.slice(0, 8),
  };
}
