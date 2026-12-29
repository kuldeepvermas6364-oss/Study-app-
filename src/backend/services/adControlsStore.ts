/**
 * Firestore-Backed Store for Live Ad Enablement Controls (ad_controls/global)
 * Syncs across Vercel serverless instances and local dev via Firestore REST API.
 */

import {
  ALL_AD_PLACEMENT_KEYS,
  ALL_AD_UNIT_IDS,
  createDefaultAdControlsConfig,
  normalizeAdControlsConfig,
  type AdControlsConfig,
  type AdPlacementAreaKey,
  type AdUnitId,
} from '../../shared/domain/ads.ts';
import {
  PUBLIC_CF_DOC_KEYS,
  getCloudflarePublicCache,
  putCloudflarePublicCache,
} from './cloudflareCache.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
} from './firestoreRest.ts';
import { bumpContentVersionAsync } from './contentVersionStore.ts';
import { recordCacheHit, registerServerCacheClearer } from './quotaTracker.ts';

const AD_CONTROLS_COLLECTION = 'ad_controls';
const AD_CONTROLS_DOC_ID = 'global';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes; invalidated immediately on admin toggle

let cachedControls: AdControlsConfig | null = null;
let cachedAtMs = 0;

registerServerCacheClearer(() => {
  cachedAtMs = 0;
}, ['adControls']);

export interface AdControlsPatchInput {
  masterEnabled?: boolean;
  units?: Partial<Record<AdUnitId, boolean>>;
  placements?: Partial<Record<AdPlacementAreaKey, boolean>>;
}

export function mergeAdControlsPatch(
  current: AdControlsConfig,
  patch: AdControlsPatchInput,
  updatedByUid: string,
  nowIso: string = new Date().toISOString()
): AdControlsConfig {
  const next = normalizeAdControlsConfig(current);

  if (typeof patch.masterEnabled === 'boolean') {
    next.masterEnabled = patch.masterEnabled;
  }

  if (patch.units && typeof patch.units === 'object') {
    for (const unitId of ALL_AD_UNIT_IDS) {
      if (typeof patch.units[unitId] === 'boolean') {
        next.units[unitId] = patch.units[unitId] as boolean;
      }
    }
  }

  if (patch.placements && typeof patch.placements === 'object') {
    for (const placementKey of ALL_AD_PLACEMENT_KEYS) {
      if (typeof patch.placements[placementKey] === 'boolean') {
        next.placements[placementKey] = patch.placements[placementKey] as boolean;
      }
    }
  }

  next.id = 'global';
  next.updatedByUid = updatedByUid.trim().slice(0, 128) || 'admin';
  next.updatedAt = nowIso;
  return next;
}

export async function getAdControlsConfigAsync(options?: {
  bearerToken?: string;
  forceRefresh?: boolean;
}): Promise<AdControlsConfig> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedControls && now - cachedAtMs < CACHE_TTL_MS) {
    recordCacheHit('ad_controls', 1);
    return cachedControls;
  }

  if (!options?.forceRefresh && !options?.bearerToken) {
    const cfHit = await getCloudflarePublicCache<AdControlsConfig>({
      key: PUBLIC_CF_DOC_KEYS.adControlsGlobal.key,
      scope: PUBLIC_CF_DOC_KEYS.adControlsGlobal.scope,
    });
    if (cfHit?.data) {
      const resolved = normalizeAdControlsConfig(cfHit.data);
      cachedControls = resolved;
      cachedAtMs = now;
      recordCacheHit('ad_controls', 1);
      return resolved;
    }
  }

  try {
    const doc = await firestoreGetDocument<AdControlsConfig>(
      AD_CONTROLS_COLLECTION,
      AD_CONTROLS_DOC_ID,
      options?.bearerToken
    );
    const resolved = doc ? normalizeAdControlsConfig(doc) : createDefaultAdControlsConfig();
    cachedControls = resolved;
    cachedAtMs = now;
    if (!options?.bearerToken) {
      void putCloudflarePublicCache({
        key: PUBLIC_CF_DOC_KEYS.adControlsGlobal.key,
        scope: PUBLIC_CF_DOC_KEYS.adControlsGlobal.scope,
        data: resolved,
        ttlSeconds: PUBLIC_CF_DOC_KEYS.adControlsGlobal.ttlSeconds,
      }).catch(() => undefined);
    }
    return resolved;
  } catch {
    return cachedControls ?? createDefaultAdControlsConfig();
  }
}

export async function updateAdControlsConfigAsync(params: {
  patch: AdControlsPatchInput;
  actorUid: string;
  bearerToken: string;
}): Promise<AdControlsConfig> {
  const existingDoc = await firestoreGetDocument<AdControlsConfig>(
    AD_CONTROLS_COLLECTION,
    AD_CONTROLS_DOC_ID,
    params.bearerToken
  ).catch(() => null);

  const current = existingDoc
    ? normalizeAdControlsConfig(existingDoc)
    : cachedControls ?? createDefaultAdControlsConfig();

  const next = mergeAdControlsPatch(current, params.patch, params.actorUid);

  await firestoreCommitDocument({
    collectionName: AD_CONTROLS_COLLECTION,
    docId: AD_CONTROLS_DOC_ID,
    isCreate: !existingDoc,
    includeUpdatedAtServerTime: true,
    bearerToken: params.bearerToken,
    data: {
      id: 'global',
      masterEnabled: next.masterEnabled,
      units: next.units,
      placements: next.placements,
      updatedByUid: params.actorUid,
    },
  });

  // Skip redundant post-write GET re-read to save 1 Firestore read unit per toggle
  cachedControls = next;
  cachedAtMs = Date.now();
  void putCloudflarePublicCache({
    key: PUBLIC_CF_DOC_KEYS.adControlsGlobal.key,
    scope: PUBLIC_CF_DOC_KEYS.adControlsGlobal.scope,
    data: next,
    ttlSeconds: PUBLIC_CF_DOC_KEYS.adControlsGlobal.ttlSeconds,
  }).catch(() => undefined);
  await bumpContentVersionAsync({
    scopes: ['adControls'],
    bearerToken: params.bearerToken,
    actorUid: params.actorUid,
    clearCaches: false,
    persistRemote: false,
  }).catch(() => undefined);
  return next;
}

export function __resetAdControlsCacheForTests() {
  cachedControls = null;
  cachedAtMs = 0;
}
