/**
 * Cloudflare Worker + KV Public-Data Cache Client (Server-Side Only)
 *
 * Connects exclusively to the existing VidyaSetu Cloudflare Worker:
 *   - GET    /health
 *   - GET    /v1/public/{key}
 *   - PUT    /v1/admin/{key}   (requires server-side ADMIN_CACHE_TOKEN)
 *   - DELETE /v1/admin/{key}   (requires server-side ADMIN_CACHE_TOKEN)
 *
 * Strict Security Guarantees:
 * - Only explicitly allowlisted public keys/collections can be read or written.
 * - ADMIN_CACHE_TOKEN is read strictly from server-side process.env (never client/VITE_/logs).
 * - Never sends Firebase bearer tokens or private/user-specific data to Cloudflare KV.
 * - All failures degrade gracefully to server-side authoritative Firestore reads.
 */

import type { ContentVersionScope } from '../../shared/domain/quota.ts';

export const DEFAULT_CLOUDFLARE_CACHE_URL =
  'https://vidyasetu-public-cache.kuldeepvermas6364.workers.dev';

export const CF_SCHEMA_VERSION = 1;
const CF_TIMEOUT_MS = 3500;
const HEALTH_CACHE_TTL_MS = 60_000;
const MAX_TRACKED_KEYS = 40;
const SAFE_KEY_RE = /^[a-zA-Z0-9._:-]{1,120}$/;

export type CloudflareCacheScope = ContentVersionScope | 'seo' | 'sync';

export interface CloudflareCacheEnvelope<T = unknown> {
  schemaVersion: number;
  key: string;
  scope: CloudflareCacheScope;
  cachedAt: string;
  expiresAt: string;
  version?: number;
  data: T;
}

export interface CloudflareTrackedKeyInfo {
  key: string;
  scope: CloudflareCacheScope;
  cachedAt: string;
  expiresAt: string;
  lastEvent: 'hit' | 'miss' | 'write' | 'delete' | 'write_failed' | 'delete_failed';
  lastEventAt: string;
}

export interface CloudflareWorkerHealth {
  reachable: boolean;
  service?: string;
  version?: number;
  edgeCache?: boolean;
  writeConfigured?: boolean;
  checkedAt: string;
  error?: string;
}

export interface CloudflareCacheStats {
  enabled: boolean;
  workerUrl: string;
  serverWriteTokenConfigured: boolean;
  workerHealth: CloudflareWorkerHealth | null;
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
  trackedKeys: CloudflareTrackedKeyInfo[];
}

export interface CloudflareMutationResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  reason?: string;
}

// Strict allowlist of public Firestore collections eligible for Cloudflare KV caching.
// Private collections (students, bookmarks, progress, attempts, admins, logs, chunks, etc.)
// are intentionally excluded and rejected at runtime.
export const PUBLIC_CF_COLLECTION_POLICY: Readonly<
  Record<string, { scope: CloudflareCacheScope; ttlSeconds: number; supportsVerified: boolean }>
> = {
  boards: { scope: 'curriculum', ttlSeconds: 6 * 60 * 60, supportsVerified: false },
  classes: { scope: 'curriculum', ttlSeconds: 6 * 60 * 60, supportsVerified: false },
  streams: { scope: 'curriculum', ttlSeconds: 6 * 60 * 60, supportsVerified: false },
  subjects: { scope: 'curriculum', ttlSeconds: 60 * 60, supportsVerified: false },
  chapters: { scope: 'curriculum', ttlSeconds: 60 * 60, supportsVerified: false },
  topics: { scope: 'curriculum', ttlSeconds: 60 * 60, supportsVerified: false },
  notes: { scope: 'curriculum', ttlSeconds: 30 * 60, supportsVerified: false },
  pdf_documents: { scope: 'curriculum', ttlSeconds: 30 * 60, supportsVerified: true },
  audio_content: { scope: 'curriculum', ttlSeconds: 30 * 60, supportsVerified: false },
  tests: { scope: 'curriculum', ttlSeconds: 30 * 60, supportsVerified: false },
  test_questions: { scope: 'curriculum', ttlSeconds: 30 * 60, supportsVerified: false },
  pyqs: { scope: 'pyq', ttlSeconds: 30 * 60, supportsVerified: true },
  question_papers: { scope: 'pyq', ttlSeconds: 30 * 60, supportsVerified: true },
  repeated_questions: { scope: 'pyq', ttlSeconds: 30 * 60, supportsVerified: true },
  uploaded_assets: { scope: 'media', ttlSeconds: 30 * 60, supportsVerified: false },
};

export const PUBLIC_CF_DOC_KEYS = {
  appSettingsGlobal: {
    key: 'pub:v1:doc:app_settings:global',
    scope: 'curriculum' as CloudflareCacheScope,
    ttlSeconds: 30 * 60,
  },
  adControlsGlobal: {
    key: 'pub:v1:doc:ad_controls:global',
    scope: 'adControls' as CloudflareCacheScope,
    ttlSeconds: 10 * 60,
  },
  syncMetaVersions: {
    key: 'pub:v1:doc:sync_meta:versions',
    scope: 'sync' as CloudflareCacheScope,
    ttlSeconds: 5 * 60,
  },
  seoKeywords: {
    key: 'pub:v1:doc:seo_config:keywords',
    scope: 'seo' as CloudflareCacheScope,
    ttlSeconds: 60 * 60,
  },
  seoTags: {
    key: 'pub:v1:doc:seo_config:tags',
    scope: 'seo' as CloudflareCacheScope,
    ttlSeconds: 60 * 60,
  },
  seoContentMeta: {
    key: 'pub:v1:doc:seo_config:content_meta',
    scope: 'seo' as CloudflareCacheScope,
    ttlSeconds: 60 * 60,
  },
  searchCatalog: {
    key: 'pub:v1:catalog:search_index',
    scope: 'seo' as CloudflareCacheScope,
    ttlSeconds: 30 * 60,
  },
} as const;

export function buildPublicCollectionCacheKey(
  collectionName: string,
  requireVerified: boolean = false
): string | null {
  const policy = PUBLIC_CF_COLLECTION_POLICY[collectionName];
  if (!policy) return null;
  const suffix = requireVerified && policy.supportsVerified ? 'verified' : 'published';
  return `pub:v1:col:${collectionName}:${suffix}`;
}

export function getPublicKeysForScopes(scopes: CloudflareCacheScope[]): string[] {
  const scopeSet = new Set<CloudflareCacheScope>(scopes);
  const keys = new Set<string>();

  for (const [col, policy] of Object.entries(PUBLIC_CF_COLLECTION_POLICY)) {
    if (scopeSet.has(policy.scope)) {
      keys.add(`pub:v1:col:${col}:published`);
      if (policy.supportsVerified) {
        keys.add(`pub:v1:col:${col}:verified`);
      }
    }
  }

  for (const docSpec of Object.values(PUBLIC_CF_DOC_KEYS)) {
    if (scopeSet.has(docSpec.scope)) {
      keys.add(docSpec.key);
    }
  }

  // Curriculum, PYQ, or media changes also change the public search catalog
  if (scopeSet.has('curriculum') || scopeSet.has('pyq') || scopeSet.has('media')) {
    keys.add(PUBLIC_CF_DOC_KEYS.searchCatalog.key);
    keys.add(PUBLIC_CF_DOC_KEYS.syncMetaVersions.key);
  }
  if (scopeSet.has('adControls')) {
    keys.add(PUBLIC_CF_DOC_KEYS.syncMetaVersions.key);
  }

  return Array.from(keys);
}

// ---------------------------------------------------------------------------
// Config, Validation & Telemetry State
// ---------------------------------------------------------------------------

let testEnabledOverride: boolean | null = null;
let cachedWorkerHealth: CloudflareWorkerHealth | null = null;
let cachedWorkerHealthAt = 0;

const metrics = {
  hits: 0,
  misses: 0,
  errors: 0,
  writeSuccesses: 0,
  writeFailures: 0,
  writeSkipped: 0,
  deleteSuccesses: 0,
  deleteFailures: 0,
  deleteSkipped: 0,
  lastUpdatedAt: null as string | null,
  lastInvalidatedAt: null as string | null,
  lastError: null as string | null,
  trackedKeys: new Map<string, CloudflareTrackedKeyInfo>(),
};

// Track recent in-memory negative lookups to avoid hammering Worker KV on empty keys
const missingKeyCooldown = new Map<string, number>();
const MISSING_COOLDOWN_MS = 60_000;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h === '169.254.169.254' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) {
    return true;
  }
  return false;
}

export function getCloudflareCacheBaseUrl(): string | null {
  if (testEnabledOverride === false) return null;
  if (testEnabledOverride !== true && process.env.CLOUDFLARE_CACHE_DISABLED === '1') {
    return null;
  }
  const raw = (process.env.CLOUDFLARE_CACHE_URL || DEFAULT_CLOUDFLARE_CACHE_URL).trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && !(testEnabledOverride === true && parsed.protocol === 'http:')) {
      return null;
    }
    if (isPrivateOrLocalHostname(parsed.hostname) && testEnabledOverride !== true) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isCloudflareCacheEnabled(): boolean {
  return Boolean(getCloudflareCacheBaseUrl());
}

export function isServerAdminCacheTokenConfigured(): boolean {
  return Boolean(getAdminCacheToken());
}

function getAdminCacheToken(): string | null {
  const token = process.env.ADMIN_CACHE_TOKEN?.trim();
  return token && token.length >= 8 ? token : null;
}

export function isValidPublicCacheKey(key: string): boolean {
  if (!SAFE_KEY_RE.test(key)) return false;
  return key.startsWith('pub:v1:');
}

function recordTrackedKey(
  key: string,
  scope: CloudflareCacheScope,
  event: CloudflareTrackedKeyInfo['lastEvent'],
  cachedAt?: string,
  expiresAt?: string
): void {
  const nowIso = new Date().toISOString();
  const prev = metrics.trackedKeys.get(key);
  metrics.trackedKeys.set(key, {
    key,
    scope,
    cachedAt: cachedAt ?? prev?.cachedAt ?? '',
    expiresAt: expiresAt ?? prev?.expiresAt ?? '',
    lastEvent: event,
    lastEventAt: nowIso,
  });
  if (metrics.trackedKeys.size > MAX_TRACKED_KEYS) {
    const oldestKey = metrics.trackedKeys.keys().next().value;
    if (oldestKey) metrics.trackedKeys.delete(oldestKey);
  }
}

function isValidEnvelope<T>(raw: unknown, expectedKey: string): raw is CloudflareCacheEnvelope<T> {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== CF_SCHEMA_VERSION) return false;
  if (obj.key !== expectedKey) return false;
  if (typeof obj.cachedAt !== 'string' || typeof obj.expiresAt !== 'string') return false;
  if (!('data' in obj)) return false;
  const expMs = Date.parse(obj.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  return true;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CF_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Public Cache Read / Write / Invalidate
// ---------------------------------------------------------------------------

export async function getCloudflarePublicCache<T>(params: {
  key: string;
  scope: CloudflareCacheScope;
  expectedVersion?: number;
}): Promise<CloudflareCacheEnvelope<T> | null> {
  const baseUrl = getCloudflareCacheBaseUrl();
  if (!baseUrl || !isValidPublicCacheKey(params.key)) return null;

  const cooldownUntil = missingKeyCooldown.get(params.key);
  if (cooldownUntil && Date.now() < cooldownUntil) {
    metrics.misses += 1;
    recordTrackedKey(params.key, params.scope, 'miss');
    return null;
  }

  try {
    const url = `${baseUrl}/v1/public/${encodeURIComponent(params.key)}`;
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (res.status === 404) {
      missingKeyCooldown.set(params.key, Date.now() + MISSING_COOLDOWN_MS);
      metrics.misses += 1;
      recordTrackedKey(params.key, params.scope, 'miss');
      return null;
    }

    if (!res.ok) {
      metrics.errors += 1;
      metrics.lastError = `GET ${params.key} failed (${res.status})`;
      return null;
    }

    const parsed = (await res.json()) as unknown;
    // Accept either raw envelope JSON or { value: envelope } wrapper
    const candidate =
      parsed && typeof parsed === 'object' && 'value' in (parsed as Record<string, unknown>)
        ? (parsed as Record<string, unknown>).value
        : parsed;

    if (!isValidEnvelope<T>(candidate, params.key)) {
      metrics.misses += 1;
      recordTrackedKey(params.key, params.scope, 'miss');
      return null;
    }

    if (
      typeof params.expectedVersion === 'number' &&
      typeof candidate.version === 'number' &&
      candidate.version !== params.expectedVersion
    ) {
      metrics.misses += 1;
      recordTrackedKey(params.key, params.scope, 'miss', candidate.cachedAt, candidate.expiresAt);
      return null;
    }

    missingKeyCooldown.delete(params.key);
    metrics.hits += 1;
    recordTrackedKey(params.key, params.scope, 'hit', candidate.cachedAt, candidate.expiresAt);
    return candidate;
  } catch (err) {
    metrics.errors += 1;
    metrics.lastError =
      err instanceof Error ? err.message.slice(0, 140) : 'Cloudflare cache read error';
    return null;
  }
}

export async function putCloudflarePublicCache<T>(params: {
  key: string;
  scope: CloudflareCacheScope;
  data: T;
  ttlSeconds: number;
  version?: number;
}): Promise<CloudflareMutationResult> {
  const baseUrl = getCloudflareCacheBaseUrl();
  if (!baseUrl) {
    return { ok: false, skipped: true, reason: 'cache_disabled' };
  }
  if (!isValidPublicCacheKey(params.key)) {
    return { ok: false, skipped: true, reason: 'invalid_public_key' };
  }

  const token = getAdminCacheToken();
  if (!token) {
    metrics.writeSkipped += 1;
    return { ok: false, skipped: true, reason: 'admin_token_not_configured' };
  }

  const nowMs = Date.now();
  const safeTtl = Math.max(60, Math.min(24 * 60 * 60, Math.floor(params.ttlSeconds)));
  const cachedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + safeTtl * 1000).toISOString();

  const envelope: CloudflareCacheEnvelope<T> = {
    schemaVersion: CF_SCHEMA_VERSION,
    key: params.key,
    scope: params.scope,
    cachedAt,
    expiresAt,
    ...(typeof params.version === 'number' ? { version: params.version } : {}),
    data: params.data,
  };

  try {
    const url = `${baseUrl}/v1/admin/${encodeURIComponent(params.key)}?ttl=${safeTtl}`;
    const res = await fetchWithTimeout(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(envelope),
    });

    if (!res.ok) {
      metrics.writeFailures += 1;
      metrics.lastError = `PUT ${params.key} failed (${res.status})`;
      recordTrackedKey(params.key, params.scope, 'write_failed', cachedAt, expiresAt);
      return { ok: false, status: res.status, reason: `http_${res.status}` };
    }

    missingKeyCooldown.delete(params.key);
    metrics.writeSuccesses += 1;
    metrics.lastUpdatedAt = cachedAt;
    recordTrackedKey(params.key, params.scope, 'write', cachedAt, expiresAt);
    return { ok: true, status: res.status };
  } catch (err) {
    metrics.writeFailures += 1;
    metrics.lastError =
      err instanceof Error ? err.message.slice(0, 140) : 'Cloudflare cache write error';
    recordTrackedKey(params.key, params.scope, 'write_failed', cachedAt, expiresAt);
    return { ok: false, reason: 'network_error' };
  }
}

export async function deleteCloudflarePublicCacheKey(
  key: string,
  scope: CloudflareCacheScope = 'curriculum'
): Promise<CloudflareMutationResult> {
  const baseUrl = getCloudflareCacheBaseUrl();
  if (!baseUrl) {
    return { ok: false, skipped: true, reason: 'cache_disabled' };
  }
  if (!isValidPublicCacheKey(key)) {
    return { ok: false, skipped: true, reason: 'invalid_public_key' };
  }

  const token = getAdminCacheToken();
  if (!token) {
    metrics.deleteSkipped += 1;
    return { ok: false, skipped: true, reason: 'admin_token_not_configured' };
  }

  try {
    const url = `${baseUrl}/v1/admin/${encodeURIComponent(key)}`;
    const res = await fetchWithTimeout(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!res.ok && res.status !== 404) {
      metrics.deleteFailures += 1;
      metrics.lastError = `DELETE ${key} failed (${res.status})`;
      recordTrackedKey(key, scope, 'delete_failed');
      return { ok: false, status: res.status, reason: `http_${res.status}` };
    }

    missingKeyCooldown.set(key, Date.now() + 5_000);
    metrics.deleteSuccesses += 1;
    metrics.lastInvalidatedAt = new Date().toISOString();
    recordTrackedKey(key, scope, 'delete');
    return { ok: true, status: res.status };
  } catch (err) {
    metrics.deleteFailures += 1;
    metrics.lastError =
      err instanceof Error ? err.message.slice(0, 140) : 'Cloudflare cache delete error';
    recordTrackedKey(key, scope, 'delete_failed');
    return { ok: false, reason: 'network_error' };
  }
}

export async function invalidateCloudflareCacheScopes(
  scopes: CloudflareCacheScope[]
): Promise<{ attempted: number; succeeded: number; skipped: number; failed: number }> {
  if (!scopes.length) return { attempted: 0, succeeded: 0, skipped: 0, failed: 0 };
  const baseUrl = getCloudflareCacheBaseUrl();
  if (!baseUrl) return { attempted: 0, succeeded: 0, skipped: 0, failed: 0 };

  const keys = getPublicKeysForScopes(scopes);
  const token = getAdminCacheToken();
  if (!token) {
    metrics.deleteSkipped += keys.length;
    return { attempted: 0, succeeded: 0, skipped: keys.length, failed: 0 };
  }

  const results = await Promise.all(
    keys.map((key) => {
      const inferredScope: CloudflareCacheScope = key.includes(':ad_controls:')
        ? 'adControls'
        : key.includes(':seo_config:') || key.includes(':catalog:')
        ? 'seo'
        : key.includes(':sync_meta:')
        ? 'sync'
        : key.includes(':pyq') || key.includes(':question_papers:') || key.includes(':repeated_questions:')
        ? 'pyq'
        : key.includes(':uploaded_assets:')
        ? 'media'
        : 'curriculum';
      return deleteCloudflarePublicCacheKey(key, inferredScope);
    })
  );

  return {
    attempted: results.length,
    succeeded: results.filter((r) => r.ok).length,
    skipped: results.filter((r) => r.skipped).length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
  };
}

export async function probeCloudflareWorkerHealth(
  forceRefresh: boolean = false
): Promise<CloudflareWorkerHealth | null> {
  const baseUrl = getCloudflareCacheBaseUrl();
  if (!baseUrl) return null;

  const now = Date.now();
  if (!forceRefresh && cachedWorkerHealth && now - cachedWorkerHealthAt < HEALTH_CACHE_TTL_MS) {
    return cachedWorkerHealth;
  }

  try {
    const res = await fetchWithTimeout(`${baseUrl}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const checkedAt = new Date().toISOString();
    if (!res.ok) {
      cachedWorkerHealth = {
        reachable: false,
        checkedAt,
        error: `Worker returned HTTP ${res.status}`,
      };
      cachedWorkerHealthAt = now;
      return cachedWorkerHealth;
    }
    const body = (await res.json()) as {
      ok?: boolean;
      service?: string;
      version?: number;
      edgeCache?: boolean;
      writeConfigured?: boolean;
    };
    cachedWorkerHealth = {
      reachable: Boolean(body?.ok),
      service: typeof body?.service === 'string' ? body.service : undefined,
      version: typeof body?.version === 'number' ? body.version : undefined,
      edgeCache: typeof body?.edgeCache === 'boolean' ? body.edgeCache : undefined,
      writeConfigured:
        typeof body?.writeConfigured === 'boolean' ? body.writeConfigured : undefined,
      checkedAt,
    };
    cachedWorkerHealthAt = now;
    return cachedWorkerHealth;
  } catch (err) {
    cachedWorkerHealth = {
      reachable: false,
      checkedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message.slice(0, 140) : 'Worker unreachable',
    };
    cachedWorkerHealthAt = now;
    return cachedWorkerHealth;
  }
}

export function getCloudflareCacheStats(): CloudflareCacheStats {
  const baseUrl = getCloudflareCacheBaseUrl();
  return {
    enabled: Boolean(baseUrl),
    workerUrl: baseUrl ?? (process.env.CLOUDFLARE_CACHE_URL || DEFAULT_CLOUDFLARE_CACHE_URL),
    serverWriteTokenConfigured: isServerAdminCacheTokenConfigured(),
    workerHealth: cachedWorkerHealth,
    hits: metrics.hits,
    misses: metrics.misses,
    errors: metrics.errors,
    writeSuccesses: metrics.writeSuccesses,
    writeFailures: metrics.writeFailures,
    writeSkipped: metrics.writeSkipped,
    deleteSuccesses: metrics.deleteSuccesses,
    deleteFailures: metrics.deleteFailures,
    deleteSkipped: metrics.deleteSkipped,
    lastUpdatedAt: metrics.lastUpdatedAt,
    lastInvalidatedAt: metrics.lastInvalidatedAt,
    lastError: metrics.lastError,
    trackedKeys: Array.from(metrics.trackedKeys.values()).reverse(),
  };
}

export function __setCloudflareCacheEnabledForTests(enabled: boolean | null): void {
  testEnabledOverride = enabled;
}

export function __resetCloudflareCacheForTests(): void {
  metrics.hits = 0;
  metrics.misses = 0;
  metrics.errors = 0;
  metrics.writeSuccesses = 0;
  metrics.writeFailures = 0;
  metrics.writeSkipped = 0;
  metrics.deleteSuccesses = 0;
  metrics.deleteFailures = 0;
  metrics.deleteSkipped = 0;
  metrics.lastUpdatedAt = null;
  metrics.lastInvalidatedAt = null;
  metrics.lastError = null;
  metrics.trackedKeys.clear();
  missingKeyCooldown.clear();
  cachedWorkerHealth = null;
  cachedWorkerHealthAt = 0;
}
