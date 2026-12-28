/**
 * Centralized Integration Registry & Activity Log Store
 *
 * Persists non-secret per-integration configuration, module-level permissions,
 * redacted activity logs, and optional write-only encrypted credentials.
 * Syncs with Cloud Firestore (`integration_registry`, `integration_activity_logs`)
 * when a verified Admin Bearer Token is present and maintains local fallback state.
 *
 * SECURITY: Access tokens, API keys, and passwords are NEVER persisted to disk,
 * Firestore, or activity logs.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_CATALOG_BY_ID,
  VIDYA_MODULES_LIST,
  createDefaultIntegrationConfig,
  maskSecretString,
  redactSensitiveText,
  resolveIntegrationStatus,
  buildIntegrationSummary,
} from '../../shared/domain/integrations.ts';
import type {
  IntegrationActivityLogEntry,
  IntegrationCenterOverviewResponse,
  IntegrationHealthStatus,
  IntegrationId,
  IntegrationPersistedConfig,
  IntegrationRuntimeSignals,
  IntegrationViewModel,
  VidyaModuleId,
} from '../../shared/types/integrations.ts';
import { WORKSPACE_OAUTH_CONFIG } from '../../config/workspaceOAuthConfig.ts';
import { formatIstTimestamp, getIstDateKey } from './aiAdminKnowledgeBase.ts';
import {
  firestoreCommitDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import { recordCacheHit, runSingleFlight } from './quotaTracker.ts';

interface EphemeralWorkspaceSession {
  accountEmail: string;
  grantedScopes: string[];
  verifiedAtMs: number;
  expiresAtMs: number;
}

interface PersistedIntegrationStoreData {
  configs: Record<string, IntegrationPersistedConfig>;
  encryptedSecrets: Record<string, { iv: string; tag: string; ciphertext: string }>;
  activityLogs: IntegrationActivityLogEntry[];
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-integration-registry-v1.json');
const INTEGRATION_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;
let lastSyncedAtMs = 0;

const store: PersistedIntegrationStoreData = {
  configs: {},
  encryptedSecrets: {},
  activityLogs: [],
};

// Ephemeral in-memory metadata about verified Google Workspace browser tokens (NO raw tokens stored)
const ephemeralSessionsByUid = new Map<string, EphemeralWorkspaceSession>();

function getEncryptionKey(): Buffer {
  const raw =
    process.env.INTEGRATION_CONFIG_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    `vidyasetu-local-seal-${WORKSPACE_OAUTH_CONFIG.projectId}`;
  return crypto.createHash('sha256').update(raw).digest();
}

function encryptSecretPayload(payload: Record<string, string>): {
  iv: string;
  tag: string;
  ciphertext: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encoded = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encoded.toString('base64'),
  };
}

function initializeDefaultConfigs() {
  for (const def of INTEGRATION_CATALOG) {
    if (!store.configs[def.id]) {
      store.configs[def.id] = createDefaultIntegrationConfig(def);
    }
  }
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  initializeDefaultConfigs();
  try {
    if (fs.existsSync(activeStorePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(activeStorePath, 'utf8')
      ) as Partial<PersistedIntegrationStoreData>;
      if (parsed.configs && typeof parsed.configs === 'object') {
        for (const def of INTEGRATION_CATALOG) {
          const remote = parsed.configs[def.id];
          if (remote) {
            store.configs[def.id] = normalizeIntegrationConfig(def.id, remote);
          }
        }
      }
      if (parsed.encryptedSecrets && typeof parsed.encryptedSecrets === 'object') {
        store.encryptedSecrets = parsed.encryptedSecrets;
      }
      if (Array.isArray(parsed.activityLogs)) {
        store.activityLogs = parsed.activityLogs.slice(0, 800);
      }
    }
  } catch {
    initializeDefaultConfigs();
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(activeStorePath, JSON.stringify(store), 'utf8');
  } catch {
    // Ignore read-only filesystems
  }
}

export function __resetIntegrationRegistryForTests(customPath?: string) {
  activeStorePath =
    customPath ??
    path.join(
      os.tmpdir(),
      `vidyasetu-integration-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    );
  loaded = true;
  lastSyncedAtMs = 0;
  store.configs = {};
  store.encryptedSecrets = {};
  store.activityLogs = [];
  ephemeralSessionsByUid.clear();
  initializeDefaultConfigs();
}

export function normalizeIntegrationConfig(
  id: IntegrationId,
  raw: Partial<IntegrationPersistedConfig>
): IntegrationPersistedConfig {
  const def = INTEGRATION_CATALOG_BY_ID[id];
  const base = createDefaultIntegrationConfig(def);
  const allowedModules = { ...base.allowedModules };

  if (raw.allowedModules && typeof raw.allowedModules === 'object') {
    for (const mod of VIDYA_MODULES_LIST) {
      if (typeof raw.allowedModules[mod.id] === 'boolean') {
        allowedModules[mod.id] = raw.allowedModules[mod.id];
      }
    }
  }

  const customSettings: Record<string, string> = {};
  if (raw.customSettings && typeof raw.customSettings === 'object') {
    for (const [k, v] of Object.entries(raw.customSettings)) {
      if (typeof v === 'string' && !/(token|secret|password|apikey|api_key|private)/i.test(k)) {
        customSettings[k.slice(0, 64)] = redactSensitiveText(v.slice(0, 240));
      }
    }
  }

  return {
    id,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    allowedModules,
    customSettings,
    hasEncryptedSecretConfig: Boolean(raw.hasEncryptedSecretConfig),
    secretHint: typeof raw.secretHint === 'string' ? raw.secretHint.slice(0, 32) : undefined,
    lastHealthStatus: raw.lastHealthStatus,
    lastHealthMessage:
      typeof raw.lastHealthMessage === 'string'
        ? redactSensitiveText(raw.lastHealthMessage).slice(0, 400)
        : undefined,
    lastTestedAt: typeof raw.lastTestedAt === 'string' ? raw.lastTestedAt : undefined,
    lastSuccessAt: typeof raw.lastSuccessAt === 'string' ? raw.lastSuccessAt : undefined,
    lastErrorAt: typeof raw.lastErrorAt === 'string' ? raw.lastErrorAt : undefined,
    lastErrorMessage:
      typeof raw.lastErrorMessage === 'string'
        ? redactSensitiveText(raw.lastErrorMessage).slice(0, 400)
        : undefined,
    lastLatencyMs: typeof raw.lastLatencyMs === 'number' ? raw.lastLatencyMs : undefined,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
    updatedByUid:
      typeof raw.updatedByUid === 'string' && raw.updatedByUid ? raw.updatedByUid : base.updatedByUid,
  };
}

export function getIntegrationConfig(id: IntegrationId): IntegrationPersistedConfig {
  ensureLoaded();
  const cfg = store.configs[id] ?? createDefaultIntegrationConfig(INTEGRATION_CATALOG_BY_ID[id]);
  return normalizeIntegrationConfig(id, cfg);
}

export async function syncIntegrationRegistryFromFirestore(
  bearerToken?: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!bearerToken || !getFirebaseConfig()) return;
  ensureLoaded();

  const now = Date.now();
  if (!options?.force && lastSyncedAtMs > 0 && now - lastSyncedAtMs < INTEGRATION_SYNC_COOLDOWN_MS) {
    recordCacheHit('integration_registry', 2);
    return;
  }

  return runSingleFlight('integration_registry_sync', async () => {
    if (!options?.force && lastSyncedAtMs > 0 && Date.now() - lastSyncedAtMs < INTEGRATION_SYNC_COOLDOWN_MS) {
      return;
    }

  try {
    const remoteConfigs = await firestoreListCollection<IntegrationPersistedConfig>(
      'integration_registry',
      bearerToken,
      { limit: 50 }
    );
    for (const remote of remoteConfigs) {
      if (remote?.id && INTEGRATION_CATALOG_BY_ID[remote.id]) {
        const local = store.configs[remote.id];
        if (!local || new Date(remote.updatedAt).getTime() >= new Date(local.updatedAt).getTime()) {
          store.configs[remote.id] = normalizeIntegrationConfig(remote.id, remote);
        }
      }
    }
  } catch {
    // Non-fatal if collection does not exist yet
  }

  try {
    const remoteLogs = await firestoreListCollection<IntegrationActivityLogEntry>(
      'integration_activity_logs',
      bearerToken,
      { limit: 200 }
    );
    if (remoteLogs.length > 0) {
      const seen = new Set(store.activityLogs.map((l) => l.id));
      for (const row of remoteLogs) {
        if (row?.id && !seen.has(row.id)) {
          store.activityLogs.push(row);
        }
      }
      store.activityLogs.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      if (store.activityLogs.length > 800) store.activityLogs.length = 800;
    }
  } catch {
    // Ignore transient failure
  }

    flushToDisk();
    lastSyncedAtMs = Date.now();
  });
}

export async function updateIntegrationConfigRecord(params: {
  id: IntegrationId;
  patch: {
    enabled?: boolean;
    allowedModules?: Partial<Record<VidyaModuleId, boolean>>;
    customSettings?: Record<string, string>;
    secretFields?: Record<string, string>;
    lastHealthStatus?: IntegrationHealthStatus;
    lastHealthMessage?: string;
    lastTestedAt?: string;
    lastSuccessAt?: string;
    lastErrorAt?: string;
    lastErrorMessage?: string;
    lastLatencyMs?: number;
  };
  adminUid: string;
  bearerToken?: string;
}): Promise<IntegrationPersistedConfig> {
  ensureLoaded();
  const current = getIntegrationConfig(params.id);

  let hasEncryptedSecretConfig = current.hasEncryptedSecretConfig;
  let secretHint = current.secretHint;

  if (params.patch.secretFields && Object.keys(params.patch.secretFields).length > 0) {
    const cleanedEntries = Object.entries(params.patch.secretFields).filter(
      ([, v]) => typeof v === 'string' && v.trim().length > 0
    );
    if (cleanedEntries.length > 0) {
      const secretMap = Object.fromEntries(cleanedEntries.map(([k, v]) => [k, v.trim()]));
      store.encryptedSecrets[params.id] = encryptSecretPayload(secretMap);
      hasEncryptedSecretConfig = true;
      const firstVal = cleanedEntries[0][1];
      secretHint = maskSecretString(firstVal);
    }
  }

  const next = normalizeIntegrationConfig(params.id, {
    ...current,
    enabled: typeof params.patch.enabled === 'boolean' ? params.patch.enabled : current.enabled,
    allowedModules: params.patch.allowedModules
      ? { ...current.allowedModules, ...params.patch.allowedModules }
      : current.allowedModules,
    customSettings: params.patch.customSettings
      ? { ...current.customSettings, ...params.patch.customSettings }
      : current.customSettings,
    hasEncryptedSecretConfig,
    secretHint,
    lastHealthStatus: params.patch.lastHealthStatus ?? current.lastHealthStatus,
    lastHealthMessage: params.patch.lastHealthMessage ?? current.lastHealthMessage,
    lastTestedAt: params.patch.lastTestedAt ?? current.lastTestedAt,
    lastSuccessAt: params.patch.lastSuccessAt ?? current.lastSuccessAt,
    lastErrorAt: params.patch.lastErrorAt ?? current.lastErrorAt,
    lastErrorMessage: params.patch.lastErrorMessage ?? current.lastErrorMessage,
    lastLatencyMs: params.patch.lastLatencyMs ?? current.lastLatencyMs,
    updatedAt: new Date().toISOString(),
    updatedByUid: params.adminUid,
  });

  store.configs[params.id] = next;
  flushToDisk();

  if (params.bearerToken && getFirebaseConfig()) {
    try {
      const existsAlready = Boolean(current.updatedByUid && current.updatedByUid !== 'system');
      await firestoreCommitDocument({
        collectionName: 'integration_registry',
        docId: params.id,
        data: { ...next },
        isCreate: !existsAlready,
        includeUpdatedAtServerTime: true,
        bearerToken: params.bearerToken,
      }).catch(async () => {
        await firestoreCommitDocument({
          collectionName: 'integration_registry',
          docId: params.id,
          data: { ...next },
          isCreate: existsAlready,
          includeUpdatedAtServerTime: true,
          bearerToken: params.bearerToken!,
        });
      });
    } catch {
      // Resilient local fallback
    }
  }

  return next;
}

export async function clearIntegrationSecretAndHealth(
  id: IntegrationId,
  adminUid: string,
  bearerToken?: string
): Promise<IntegrationPersistedConfig> {
  ensureLoaded();
  delete store.encryptedSecrets[id];
  const current = getIntegrationConfig(id);
  const next = normalizeIntegrationConfig(id, {
    ...current,
    hasEncryptedSecretConfig: false,
    secretHint: undefined,
    lastHealthStatus: undefined,
    lastHealthMessage: 'Disconnected by administrator.',
    lastErrorMessage: undefined,
    updatedAt: new Date().toISOString(),
    updatedByUid: adminUid,
  });
  store.configs[id] = next;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      await firestoreCommitDocument({
        collectionName: 'integration_registry',
        docId: id,
        data: { ...next },
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken,
      }).catch(() => {});
    } catch {
      // Ignore
    }
  }

  return next;
}

export function setEphemeralWorkspaceSession(
  adminUid: string,
  session: EphemeralWorkspaceSession | null
): void {
  if (!session) {
    ephemeralSessionsByUid.delete(adminUid);
    return;
  }
  ephemeralSessionsByUid.set(adminUid, session);
}

export function getEphemeralWorkspaceSession(
  adminUid: string,
  nowMs = Date.now()
): EphemeralWorkspaceSession | null {
  const session = ephemeralSessionsByUid.get(adminUid);
  if (!session) return null;
  if (session.expiresAtMs <= nowMs) {
    ephemeralSessionsByUid.delete(adminUid);
    return null;
  }
  return session;
}

export async function appendIntegrationActivityLog(
  input: Omit<IntegrationActivityLogEntry, 'id' | 'istTimestamp' | 'createdAt'>,
  bearerToken?: string
): Promise<IntegrationActivityLogEntry> {
  ensureLoaded();
  const now = new Date();
  const entry: IntegrationActivityLogEntry = {
    ...input,
    id: createSafeId('intlog', input.integrationId),
    summary: redactSensitiveText(input.summary).slice(0, 500),
    errorMessage: input.errorMessage
      ? redactSensitiveText(input.errorMessage).slice(0, 400)
      : undefined,
    istTimestamp: formatIstTimestamp(now),
    createdAt: now.toISOString(),
  };

  store.activityLogs.unshift(entry);
  if (store.activityLogs.length > 800) store.activityLogs.length = 800;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      await firestoreCommitDocument({
        collectionName: 'integration_activity_logs',
        docId: entry.id,
        data: { ...entry },
        isCreate: true,
        includeCreatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Non-fatal
    }
  }

  return entry;
}

export interface ActivityLogFilterOptions {
  integrationId?: IntegrationId;
  moduleId?: VidyaModuleId;
  outcome?: 'all' | 'success' | 'blocked' | 'error';
  dateFilter?: 'today' | '7d' | '30d' | 'custom' | 'all';
  fromDateIst?: string;
  toDateIst?: string;
  limit?: number;
  now?: Date;
}

export function listIntegrationActivityLogs(
  filters: ActivityLogFilterOptions = {}
): IntegrationActivityLogEntry[] {
  ensureLoaded();
  const now = filters.now ?? new Date();
  const todayIst = getIstDateKey(now);
  const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;
  const thirtyDaysAgoMs = now.getTime() - 30 * 86_400_000;

  let items = [...store.activityLogs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  if (filters.integrationId) {
    items = items.filter((l) => l.integrationId === filters.integrationId);
  }
  if (filters.moduleId) {
    items = items.filter((l) => l.moduleId === filters.moduleId);
  }
  if (filters.outcome && filters.outcome !== 'all') {
    items = items.filter((l) => l.outcome === filters.outcome);
  }

  const df = filters.dateFilter ?? 'all';
  if (df === 'today') {
    items = items.filter((l) => getIstDateKey(l.createdAt) === todayIst);
  } else if (df === '7d') {
    items = items.filter((l) => new Date(l.createdAt).getTime() >= sevenDaysAgoMs);
  } else if (df === '30d') {
    items = items.filter((l) => new Date(l.createdAt).getTime() >= thirtyDaysAgoMs);
  } else if (df === 'custom') {
    items = items.filter((l) => {
      const k = getIstDateKey(l.createdAt);
      if (filters.fromDateIst && k < filters.fromDateIst) return false;
      if (filters.toDateIst && k > filters.toDateIst) return false;
      return true;
    });
  }

  const limit = Math.max(1, Math.min(300, filters.limit ?? 100));
  return items.slice(0, limit);
}

export function collectRuntimeSignals(params: {
  integrationId: IntegrationId;
  adminUid: string;
  now?: Date;
}): IntegrationRuntimeSignals {
  ensureLoaded();
  const now = params.now ?? new Date();
  const fbCfg = getFirebaseConfig();
  const sqlHost = process.env.SQL_HOST?.trim() || '';
  const sqlUser = process.env.SQL_USER?.trim() || '';
  const sqlDb = process.env.SQL_DB_NAME?.trim() || '';
  const sqlPass = process.env.SQL_PASSWORD?.trim() || '';
  const mapsKey =
    process.env.GOOGLE_MAPS_API_KEY?.trim() || process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';

  const session = getEphemeralWorkspaceSession(params.adminUid, now.getTime());
  const logsForId = store.activityLogs.filter((l) => l.integrationId === params.integrationId);
  const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;
  const recentLogs = logsForId.filter((l) => new Date(l.createdAt).getTime() >= sevenDaysAgoMs);

  return {
    firebaseConfigured: Boolean(fbCfg),
    firebaseProjectId: fbCfg?.projectId,
    firebaseDatabaseId: fbCfg?.firestoreDatabaseId,
    cloudSqlEnvConfigured: Boolean(sqlHost && sqlUser && sqlDb && sqlPass),
    cloudSqlHostLabel: sqlHost ? maskSecretString(sqlHost) : undefined,
    mapsKeyConfigured: Boolean(mapsKey),
    oauthBrandConfigured: Boolean(WORKSPACE_OAUTH_CONFIG.oAuthClientId),
    oauthProjectId: WORKSPACE_OAUTH_CONFIG.projectId,
    oauthClientId: WORKSPACE_OAUTH_CONFIG.oAuthClientId,
    workspaceTokenPresent: Boolean(session),
    workspaceTokenEmail: session?.accountEmail,
    grantedWorkspaceScopes: session?.grantedScopes ?? [],
    executionCountTotal: logsForId.filter((l) => l.outcome === 'success').length,
    executionCountLast7Days: recentLogs.filter((l) => l.outcome === 'success').length,
    errorCountLast7Days: recentLogs.filter((l) => l.outcome === 'error').length,
  };
}

export function buildIntegrationViewModel(params: {
  integrationId: IntegrationId;
  adminUid: string;
  now?: Date;
}): IntegrationViewModel {
  const def = INTEGRATION_CATALOG_BY_ID[params.integrationId];
  const config = getIntegrationConfig(params.integrationId);
  const signals = collectRuntimeSignals(params);
  const resolved = resolveIntegrationStatus(def, config, signals);

  const nonSecretConfigSummary: Array<{ label: string; value: string }> = [
    { label: 'API Endpoint', value: def.apiEndpointHost },
    {
      label: 'Auth Type',
      value:
        def.authType === 'firebase_project'
          ? 'Firebase Project'
          : def.authType === 'api_key'
          ? 'Provisioned API Key'
          : def.authType === 'sql_credentials'
          ? 'Server SQL Env'
          : def.authType === 'oauth_enterprise_dwd'
          ? 'Enterprise DWD'
          : 'OAuth 2.0 (In-Memory)',
    },
  ];

  if (def.id === 'firebase' && signals.firebaseProjectId) {
    nonSecretConfigSummary.push({ label: 'Project ID', value: signals.firebaseProjectId });
    nonSecretConfigSummary.push({
      label: 'Firestore DB',
      value: signals.firebaseDatabaseId || '(default)',
    });
  } else if (def.id === 'google_maps') {
    nonSecretConfigSummary.push({
      label: 'Key Status',
      value: signals.mapsKeyConfigured ? 'Provisioned (masked)' : 'Not configured',
    });
  } else if (def.id === 'cloud_sql') {
    nonSecretConfigSummary.push({
      label: 'SQL Environment',
      value: signals.cloudSqlEnvConfigured ? `Configured (${signals.cloudSqlHostLabel})` : 'Not set',
    });
  } else {
    nonSecretConfigSummary.push({
      label: 'OAuth Project',
      value: WORKSPACE_OAUTH_CONFIG.projectId,
    });
    if (signals.workspaceTokenEmail) {
      nonSecretConfigSummary.push({ label: 'Session Account', value: signals.workspaceTokenEmail });
    }
  }

  for (const [k, v] of Object.entries(config.customSettings)) {
    if (v) nonSecretConfigSummary.push({ label: k, value: v });
  }
  if (config.hasEncryptedSecretConfig && config.secretHint) {
    nonSecretConfigSummary.push({ label: 'Sealed Credential', value: config.secretHint });
  }

  const activeModuleCount = Object.values(config.allowedModules).filter(Boolean).length;

  return {
    definition: def,
    config,
    connectionStatus: resolved.connectionStatus,
    healthStatus: resolved.healthStatus,
    healthMessage: resolved.healthMessage,
    authorizedScopes: resolved.authorizedScopes,
    missingScopes: resolved.missingScopes,
    activeModuleCount,
    executionCountTotal: signals.executionCountTotal,
    executionCountLast7Days: signals.executionCountLast7Days,
    errorCountLast7Days: signals.errorCountLast7Days,
    nonSecretConfigSummary,
  };
}

export function buildIntegrationCenterOverview(params: {
  adminUid: string;
  now?: Date;
}): IntegrationCenterOverviewResponse {
  const now = params.now ?? new Date();
  const integrations = INTEGRATION_CATALOG.map((def) =>
    buildIntegrationViewModel({ integrationId: def.id, adminUid: params.adminUid, now })
  );
  const summary = buildIntegrationSummary(integrations);
  const recentActivity = listIntegrationActivityLogs({ limit: 50, now });
  const session = getEphemeralWorkspaceSession(params.adminUid, now.getTime());

  return {
    summary,
    integrations,
    recentActivity,
    workspaceSession: {
      connected: Boolean(session),
      accountEmail: session?.accountEmail,
      grantedScopes: session?.grantedScopes ?? [],
      oauthProjectId: WORKSPACE_OAUTH_CONFIG.projectId,
      oauthClientId: WORKSPACE_OAUTH_CONFIG.oAuthClientId,
    },
    generatedAtIst: formatIstTimestamp(now),
  };
}
