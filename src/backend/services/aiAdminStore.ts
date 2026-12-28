/**
 * AI Admin Manager Persistence & Audit Store
 *
 * Syncs `ai_admin_config`, `ai_admin_tasks`, `ai_admin_audit_logs`, and `content_revisions`
 * with Firestore (when called with a verified Admin Bearer Token) AND persists operational state
 * locally so background IST scheduler ticks and tests work reliably without leaking tokens.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import type {
  AiAdminAuditLogEntry,
  AiAdminChatMessage,
  AiAdminConfig,
  AiAdminMemoryState,
  AiAdminTask,
  AiAdminTaskStatus,
  AiConversationSession,
  AiMemoryCategory,
  AiMemoryItem,
  ContentRevisionRecord,
} from '../../shared/types/aiAdmin.ts';
import {
  DEFAULT_AI_ADMIN_PERMISSIONS,
  DEFAULT_PROVIDER_GOVERNANCE_CONFIG,
  DEFAULT_VOICE_SETTINGS,
  createDefaultAiAdminConfig,
  formatIstTimestamp,
} from './aiAdminKnowledgeBase.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import { recordCacheHit, runSingleFlight } from './quotaTracker.ts';

interface PersistedAiAdminStore {
  config: AiAdminConfig;
  tasks: AiAdminTask[];
  auditLogs: AiAdminAuditLogEntry[];
  revisions: ContentRevisionRecord[];
  chatByAdminUid: Record<string, AiAdminChatMessage[]>;
  conversationsByAdminUid: Record<string, AiConversationSession[]>;
  memoryByAdminUid: Record<string, AiAdminMemoryState>;
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-ai-admin-store-v1.json');
const AI_ADMIN_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;
let lastSyncedAtMs = 0;

const state: PersistedAiAdminStore = {
  config: createDefaultAiAdminConfig(),
  tasks: [],
  auditLogs: [],
  revisions: [],
  chatByAdminUid: {},
  conversationsByAdminUid: {},
  memoryByAdminUid: {},
};

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(activeStorePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(activeStorePath, 'utf8')
      ) as Partial<PersistedAiAdminStore>;
      if (parsed.config && typeof parsed.config === 'object') {
        state.config = normalizeAiAdminConfig(parsed.config);
      }
      if (Array.isArray(parsed.tasks)) state.tasks = parsed.tasks;
      if (Array.isArray(parsed.auditLogs)) state.auditLogs = parsed.auditLogs;
      if (Array.isArray(parsed.revisions)) state.revisions = parsed.revisions;
      if (parsed.chatByAdminUid && typeof parsed.chatByAdminUid === 'object') {
        state.chatByAdminUid = parsed.chatByAdminUid;
      }
      if (parsed.conversationsByAdminUid && typeof parsed.conversationsByAdminUid === 'object') {
        state.conversationsByAdminUid = parsed.conversationsByAdminUid;
      }
      if (parsed.memoryByAdminUid && typeof parsed.memoryByAdminUid === 'object') {
        state.memoryByAdminUid = parsed.memoryByAdminUid;
      }
    }
  } catch {
    // Keep clean in-memory defaults
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(activeStorePath, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only filesystems
  }
}

export function __resetAiAdminStoreForTests(customPath?: string) {
  activeStorePath =
    customPath ??
    path.join(os.tmpdir(), `vidyasetu-ai-admin-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  loaded = true;
  lastSyncedAtMs = 0;
  state.config = createDefaultAiAdminConfig();
  state.tasks = [];
  state.auditLogs = [];
  state.revisions = [];
  state.chatByAdminUid = {};
  state.conversationsByAdminUid = {};
  state.memoryByAdminUid = {};
}

export function normalizeAiAdminConfig(raw: Partial<AiAdminConfig>): AiAdminConfig {
  const base = createDefaultAiAdminConfig(raw.updatedByUid || 'system');
  const permissions = { ...DEFAULT_AI_ADMIN_PERMISSIONS };
  if (raw.permissions && typeof raw.permissions === 'object') {
    for (const key of Object.keys(permissions) as Array<keyof typeof permissions>) {
      if (typeof raw.permissions[key] === 'boolean') {
        permissions[key] = raw.permissions[key];
      }
    }
  }

  const approvalPolicies = { ...base.approvalPolicies };
  if (raw.approvalPolicies && typeof raw.approvalPolicies === 'object') {
    for (const key of Object.keys(approvalPolicies) as Array<keyof typeof approvalPolicies>) {
      if (typeof raw.approvalPolicies[key] === 'boolean') {
        approvalPolicies[key] = raw.approvalPolicies[key];
      }
    }
  }

  const rawProv = raw.providerSettings;
  const providerSettings = {
    preferredModel:
      typeof rawProv?.preferredModel === 'string' && rawProv.preferredModel.trim()
        ? rawProv.preferredModel.trim().slice(0, 120)
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.preferredModel,
    fallbackModel:
      typeof rawProv?.fallbackModel === 'string' && rawProv.fallbackModel.trim()
        ? rawProv.fallbackModel.trim().slice(0, 120)
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.fallbackModel,
    temperature:
      typeof rawProv?.temperature === 'number' && Number.isFinite(rawProv.temperature)
        ? Math.max(0, Math.min(1, rawProv.temperature))
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.temperature,
    maxTokens:
      typeof rawProv?.maxTokens === 'number' && Number.isFinite(rawProv.maxTokens)
        ? Math.max(256, Math.min(4096, Math.round(rawProv.maxTokens)))
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.maxTokens,
    enableMultiStepPlanning:
      typeof rawProv?.enableMultiStepPlanning === 'boolean'
        ? rawProv.enableMultiStepPlanning
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.enableMultiStepPlanning,
    enableMemoryContext:
      typeof rawProv?.enableMemoryContext === 'boolean'
        ? rawProv.enableMemoryContext
        : DEFAULT_PROVIDER_GOVERNANCE_CONFIG.enableMemoryContext,
  };

  const rawVoice = raw.voiceSettings;
  const voiceSettings = {
    language:
      rawVoice?.language === 'en-IN' || rawVoice?.language === 'hi-IN' || rawVoice?.language === 'hinglish'
        ? rawVoice.language
        : DEFAULT_VOICE_SETTINGS.language,
    ttsEnabled:
      typeof rawVoice?.ttsEnabled === 'boolean' ? rawVoice.ttsEnabled : DEFAULT_VOICE_SETTINGS.ttsEnabled,
    autoSpeakResponses:
      typeof rawVoice?.autoSpeakResponses === 'boolean'
        ? rawVoice.autoSpeakResponses
        : DEFAULT_VOICE_SETTINGS.autoSpeakResponses,
    speechRate:
      typeof rawVoice?.speechRate === 'number' && Number.isFinite(rawVoice.speechRate)
        ? Math.max(0.75, Math.min(1.5, Number(rawVoice.speechRate.toFixed(2))))
        : DEFAULT_VOICE_SETTINGS.speechRate,
    preferredVoiceName:
      typeof rawVoice?.preferredVoiceName === 'string' && rawVoice.preferredVoiceName.trim()
        ? rawVoice.preferredVoiceName.trim().slice(0, 120)
        : DEFAULT_VOICE_SETTINGS.preferredVoiceName,
    sttMode:
      rawVoice?.sttMode === 'browser' || rawVoice?.sttMode === 'groq_whisper' || rawVoice?.sttMode === 'auto'
        ? rawVoice.sttMode
        : DEFAULT_VOICE_SETTINGS.sttMode,
    ttsProvider:
      rawVoice?.ttsProvider === 'auto_groq' ||
      rawVoice?.ttsProvider === 'groq_orpheus' ||
      rawVoice?.ttsProvider === 'browser'
        ? rawVoice.ttsProvider
        : DEFAULT_VOICE_SETTINGS.ttsProvider,
    groqTtsVoice:
      typeof rawVoice?.groqTtsVoice === 'string' && rawVoice.groqTtsVoice.trim()
        ? rawVoice.groqTtsVoice.trim().toLowerCase().slice(0, 32)
        : DEFAULT_VOICE_SETTINGS.groqTtsVoice,
    handsFreeLoopEnabled:
      typeof rawVoice?.handsFreeLoopEnabled === 'boolean'
        ? rawVoice.handsFreeLoopEnabled
        : DEFAULT_VOICE_SETTINGS.handsFreeLoopEnabled,
    silenceTimeoutMs:
      typeof rawVoice?.silenceTimeoutMs === 'number' && Number.isFinite(rawVoice.silenceTimeoutMs)
        ? Math.max(900, Math.min(4000, Math.round(rawVoice.silenceTimeoutMs)))
        : DEFAULT_VOICE_SETTINGS.silenceTimeoutMs,
  };

  const autonomyMode =
    raw.autonomyMode === 'full_auto' ||
    raw.autonomyMode === 'balanced_approval' ||
    raw.autonomyMode === 'strict_review'
      ? raw.autonomyMode
      : 'full_auto';

  const personalityMode =
    raw.personalityMode === 'jarvis_hinglish' ||
    raw.personalityMode === 'executive_english' ||
    raw.personalityMode === 'friendly_hindi'
      ? raw.personalityMode
      : 'jarvis_hinglish';

  return {
    id: 'global',
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    paused: typeof raw.paused === 'boolean' ? raw.paused : base.paused,
    revokedAt: typeof raw.revokedAt === 'string' ? raw.revokedAt.slice(0, 48) : '',
    workingHoursEnabled:
      typeof raw.workingHoursEnabled === 'boolean'
        ? raw.workingHoursEnabled
        : base.workingHoursEnabled,
    workingHoursStartIst:
      typeof raw.workingHoursStartIst === 'string' && /^\d{2}:\d{2}$/.test(raw.workingHoursStartIst)
        ? raw.workingHoursStartIst
        : base.workingHoursStartIst,
    workingHoursEndIst:
      typeof raw.workingHoursEndIst === 'string' && /^\d{2}:\d{2}$/.test(raw.workingHoursEndIst)
        ? raw.workingHoursEndIst
        : base.workingHoursEndIst,
    timezone: 'Asia/Kolkata',
    permissions,
    approvalPolicies,
    autonomyMode,
    personalityMode,
    providerSettings,
    voiceSettings,
    updatedByUid: typeof raw.updatedByUid === 'string' && raw.updatedByUid ? raw.updatedByUid : 'system',
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}

export function getAiAdminConfig(): AiAdminConfig {
  ensureLoaded();
  return normalizeAiAdminConfig(state.config);
}

export async function syncAiAdminStateFromFirestore(
  bearerToken?: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!bearerToken || !getFirebaseConfig()) return;
  ensureLoaded();

  const now = Date.now();
  if (!options?.force && lastSyncedAtMs > 0 && now - lastSyncedAtMs < AI_ADMIN_SYNC_COOLDOWN_MS) {
    recordCacheHit('ai_admin_config', 4);
    return;
  }

  return runSingleFlight('ai_admin_firestore_sync', async () => {
    if (!options?.force && lastSyncedAtMs > 0 && Date.now() - lastSyncedAtMs < AI_ADMIN_SYNC_COOLDOWN_MS) {
      return;
    }

  try {
    const remoteCfg = await firestoreGetDocument<AiAdminConfig>('ai_admin_config', 'global', bearerToken);
    if (remoteCfg) {
      state.config = normalizeAiAdminConfig(remoteCfg);
    }
  } catch {
    // Non-fatal if doc doesn't exist yet
  }

  try {
    const remoteTasks = await firestoreListCollection<AiAdminTask>('ai_admin_tasks', bearerToken, {
      limit: 200,
    });
    if (remoteTasks.length > 0) {
      const merged = new Map<string, AiAdminTask>();
      for (const t of remoteTasks) {
        if (t?.id) merged.set(t.id, t);
      }
      for (const local of state.tasks) {
        if (!merged.has(local.id)) {
          merged.set(local.id, local);
        } else {
          const existingRemote = merged.get(local.id)!;
          if (new Date(local.updatedAt).getTime() > new Date(existingRemote.updatedAt).getTime()) {
            merged.set(local.id, local);
          }
        }
      }
      state.tasks = Array.from(merged.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    }
  } catch {
    // Keep local store on transient read issues
  }

  try {
    const remoteLogs = await firestoreListCollection<AiAdminAuditLogEntry>(
      'ai_admin_audit_logs',
      bearerToken,
      { limit: 200 }
    );
    if (remoteLogs.length > 0) {
      const merged = new Map<string, AiAdminAuditLogEntry>();
      for (const l of remoteLogs) {
        if (l?.id) merged.set(l.id, l);
      }
      for (const local of state.auditLogs) {
        if (!merged.has(local.id)) merged.set(local.id, local);
      }
      state.auditLogs = Array.from(merged.values())
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 400);
    }
  } catch {
    // Ignore transient failure
  }

  try {
    const remoteRevs = await firestoreListCollection<ContentRevisionRecord>(
      'content_revisions',
      bearerToken,
      { limit: 150 }
    );
    if (remoteRevs.length > 0) {
      const merged = new Map<string, ContentRevisionRecord>();
      for (const r of remoteRevs) {
        if (r?.id) merged.set(r.id, r);
      }
      for (const local of state.revisions) {
        if (!merged.has(local.id)) merged.set(local.id, local);
      }
      state.revisions = Array.from(merged.values())
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 250);
    }
  } catch {
    // Ignore transient failure
  }

    flushToDisk();
    lastSyncedAtMs = Date.now();
  });
}

export async function updateAiAdminConfig(
  patch: Partial<AiAdminConfig>,
  adminUid: string,
  bearerToken?: string
): Promise<AiAdminConfig> {
  ensureLoaded();
  const current = getAiAdminConfig();
  const next = normalizeAiAdminConfig({
    ...current,
    ...patch,
    permissions: patch.permissions
      ? { ...current.permissions, ...patch.permissions }
      : current.permissions,
    approvalPolicies: patch.approvalPolicies
      ? { ...current.approvalPolicies, ...patch.approvalPolicies }
      : current.approvalPolicies,
    providerSettings: patch.providerSettings
      ? { ...current.providerSettings, ...patch.providerSettings }
      : current.providerSettings,
    voiceSettings: patch.voiceSettings
      ? { ...current.voiceSettings, ...patch.voiceSettings }
      : current.voiceSettings,
    updatedByUid: adminUid,
    updatedAt: new Date().toISOString(),
  });
  state.config = next;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      const existing = await firestoreGetDocument('ai_admin_config', 'global', bearerToken);
      await firestoreCommitDocument({
        collectionName: 'ai_admin_config',
        docId: 'global',
        data: { ...next },
        isCreate: !existing,
        includeUpdatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Preserve local config if Firestore write fails
    }
  }

  return next;
}

export async function createAiAdminTask(
  input: Omit<AiAdminTask, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  bearerToken?: string
): Promise<AiAdminTask> {
  ensureLoaded();

  // Enforce idempotency key deduplication for active/completed scheduled or pending items
  const existingDup = state.tasks.find(
    (t) =>
      t.idempotencyKey === input.idempotencyKey &&
      t.status !== 'failed' &&
      t.status !== 'cancelled' &&
      t.status !== 'rejected'
  );
  if (existingDup) {
    return existingDup;
  }

  const nowIso = new Date().toISOString();
  const task: AiAdminTask = {
    ...input,
    id: input.id || createSafeId('aitask', input.taskType),
    title: input.title.slice(0, 240),
    description: input.description.slice(0, 1200),
    payloadJson: input.payloadJson.slice(0, 32000),
    resultJson: input.resultJson.slice(0, 16000),
    lastError: input.lastError.slice(0, 1000),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  state.tasks.unshift(task);
  if (state.tasks.length > 500) state.tasks.length = 500;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      await firestoreCommitDocument({
        collectionName: 'ai_admin_tasks',
        docId: task.id,
        data: { ...task },
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Keep local queue resilient
    }
  }

  return task;
}

export async function updateAiAdminTask(
  taskId: string,
  patch: Partial<AiAdminTask>,
  bearerToken?: string
): Promise<AiAdminTask | null> {
  ensureLoaded();
  const idx = state.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) return null;

  const existing = state.tasks[idx];
  const updated: AiAdminTask = {
    ...existing,
    ...patch,
    id: existing.id,
    requestedByUid: existing.requestedByUid,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  state.tasks[idx] = updated;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      const remote = await firestoreGetDocument('ai_admin_tasks', updated.id, bearerToken);
      await firestoreCommitDocument({
        collectionName: 'ai_admin_tasks',
        docId: updated.id,
        data: { ...updated },
        isCreate: !remote,
        includeCreatedAtServerTime: !remote,
        includeUpdatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Preserve updated state in local store
    }
  }

  return updated;
}

export function getAiAdminTask(taskId: string): AiAdminTask | null {
  ensureLoaded();
  return state.tasks.find((t) => t.id === taskId) ?? null;
}

export function findAiAdminTaskByIdempotencyKey(key: string): AiAdminTask | null {
  ensureLoaded();
  return state.tasks.find((t) => t.idempotencyKey === key) ?? null;
}

export function listAiAdminTasks(filterStatus?: AiAdminTaskStatus | 'all' | 'running'): AiAdminTask[] {
  ensureLoaded();
  const list = [...state.tasks].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  if (!filterStatus || filterStatus === 'all') return list;
  if (filterStatus === 'running') {
    return list.filter((t) => t.status === 'processing' || t.status === 'publishing');
  }
  if (filterStatus === 'completed') {
    return list.filter((t) => t.status === 'completed' || t.status === 'published');
  }
  return list.filter((t) => t.status === filterStatus);
}

export async function appendAiAdminAuditLog(
  input: Omit<AiAdminAuditLogEntry, 'id' | 'istTimestamp' | 'createdAt'>,
  bearerToken?: string
): Promise<AiAdminAuditLogEntry> {
  ensureLoaded();
  const now = new Date();
  const entry: AiAdminAuditLogEntry = {
    ...input,
    id: createSafeId('aiaudit', input.toolName),
    summary: input.summary.slice(0, 600),
    reason: (input.reason || '').slice(0, 400),
    resourceId: (input.resourceId || 'global').slice(0, 128),
    istTimestamp: formatIstTimestamp(now),
    createdAt: now.toISOString(),
  };

  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 500) state.auditLogs.length = 500;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      await firestoreCommitDocument({
        collectionName: 'ai_admin_audit_logs',
        docId: entry.id,
        data: { ...entry },
        isCreate: true,
        includeCreatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Non-fatal when called outside interactive request token (e.g., background cron tick)
    }
  }

  return entry;
}

export function listAiAdminAuditLogs(limit = 100): AiAdminAuditLogEntry[] {
  ensureLoaded();
  return [...state.auditLogs]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, Math.max(1, Math.min(300, limit)));
}

export async function saveContentRevision(
  input: Omit<ContentRevisionRecord, 'id' | 'istTimestamp' | 'createdAt'>,
  bearerToken?: string
): Promise<ContentRevisionRecord> {
  ensureLoaded();
  const now = new Date();
  const record: ContentRevisionRecord = {
    ...input,
    id: createSafeId('rev', input.resourceId),
    title: input.title.slice(0, 240),
    changeSummary: input.changeSummary.slice(0, 600),
    beforeSnapshotJson: input.beforeSnapshotJson.slice(0, 60000),
    afterSnapshotJson: input.afterSnapshotJson.slice(0, 60000),
    istTimestamp: formatIstTimestamp(now),
    createdAt: now.toISOString(),
  };

  state.revisions.unshift(record);
  if (state.revisions.length > 250) state.revisions.length = 250;
  flushToDisk();

  if (bearerToken && getFirebaseConfig()) {
    try {
      await firestoreCommitDocument({
        collectionName: 'content_revisions',
        docId: record.id,
        data: { ...record },
        isCreate: true,
        includeCreatedAtServerTime: true,
        bearerToken,
      });
    } catch {
      // Keep local snapshot resilient
    }
  }

  return record;
}

export function listContentRevisions(limit = 80): ContentRevisionRecord[] {
  ensureLoaded();
  return [...state.revisions]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, Math.max(1, Math.min(200, limit)));
}

export function getContentRevision(revisionId: string): ContentRevisionRecord | null {
  ensureLoaded();
  return state.revisions.find((r) => r.id === revisionId) ?? null;
}

function ensureAdminConversations(adminUid: string): AiConversationSession[] {
  ensureLoaded();
  let sessions = state.conversationsByAdminUid[adminUid];
  if (!Array.isArray(sessions)) {
    const legacy = state.chatByAdminUid[adminUid] ?? [];
    if (legacy.length > 0) {
      const firstCreated = legacy[0].createdAt || new Date().toISOString();
      const lastUpdated = legacy[legacy.length - 1].createdAt || firstCreated;
      sessions = [
        {
          id: createSafeId('conv', 'main'),
          title: legacy.find((m) => m.role === 'admin')?.text.slice(0, 60) || 'Command Session',
          createdAt: firstCreated,
          updatedAt: lastUpdated,
          messageCount: legacy.length,
          lastMessagePreview: legacy[legacy.length - 1].text.slice(0, 90),
          messages: legacy,
        },
      ];
    } else {
      sessions = [];
    }
    state.conversationsByAdminUid[adminUid] = sessions;
  }
  return sessions;
}

export function listAiConversationSummaries(
  adminUid: string,
  searchQuery?: string
): Array<Omit<AiConversationSession, 'messages'>> {
  const sessions = ensureAdminConversations(adminUid);
  const q = (searchQuery || '').trim().toLowerCase();
  const filtered = q
    ? sessions.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.messages.some((m) => m.text.toLowerCase().includes(q))
      )
    : sessions;
  return [...filtered]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .map(({ messages: _msgs, ...summary }) => summary);
}

export function getAiConversationSession(
  adminUid: string,
  conversationId?: string
): AiConversationSession | null {
  const sessions = ensureAdminConversations(adminUid);
  if (sessions.length === 0) return null;
  if (conversationId) {
    return sessions.find((s) => s.id === conversationId) ?? null;
  }
  return [...sessions].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  )[0];
}

export function createAiConversationSession(
  adminUid: string,
  title = 'New JARVIS Session'
): AiConversationSession {
  const sessions = ensureAdminConversations(adminUid);
  const now = new Date().toISOString();
  const created: AiConversationSession = {
    id: createSafeId('conv', 'jarvis'),
    title: title.trim().slice(0, 80) || 'New JARVIS Session',
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    lastMessagePreview: '',
    messages: [],
  };
  sessions.unshift(created);
  if (sessions.length > 40) sessions.length = 40;
  state.conversationsByAdminUid[adminUid] = sessions;
  flushToDisk();
  return created;
}

export function appendMessagesToConversation(
  adminUid: string,
  conversationId: string | undefined,
  messagesToAdd: AiAdminChatMessage[]
): AiConversationSession {
  const sessions = ensureAdminConversations(adminUid);
  let target = conversationId ? sessions.find((s) => s.id === conversationId) : undefined;
  if (!target) {
    const firstUserText = messagesToAdd.find((m) => m.role === 'admin')?.text;
    target = createAiConversationSession(
      adminUid,
      firstUserText ? firstUserText.slice(0, 56) : 'JARVIS Command Session'
    );
  }
  const now = new Date().toISOString();
  target.messages = [...target.messages, ...messagesToAdd].slice(-100);
  target.messageCount = target.messages.length;
  target.updatedAt = now;
  const firstUser = target.messages.find((m) => m.role === 'admin');
  if (target.title.startsWith('New JARVIS') && firstUser) {
    target.title = firstUser.text.slice(0, 60);
  }
  const last = target.messages[target.messages.length - 1];
  target.lastMessagePreview = last ? last.text.slice(0, 100) : '';
  state.chatByAdminUid[adminUid] = [...target.messages];
  flushToDisk();
  return target;
}

export function deleteAiConversationSession(adminUid: string, conversationId: string): boolean {
  const sessions = ensureAdminConversations(adminUid);
  const idx = sessions.findIndex((s) => s.id === conversationId);
  if (idx === -1) return false;
  sessions.splice(idx, 1);
  state.conversationsByAdminUid[adminUid] = sessions;
  state.chatByAdminUid[adminUid] = sessions[0]?.messages ? [...sessions[0].messages] : [];
  flushToDisk();
  return true;
}

export function getAiAdminChatHistory(adminUid: string, conversationId?: string): AiAdminChatMessage[] {
  const active = getAiConversationSession(adminUid, conversationId);
  if (active) return [...active.messages];
  ensureLoaded();
  return [...(state.chatByAdminUid[adminUid] ?? [])];
}

export function appendAiAdminChatMessages(
  adminUid: string,
  messages: AiAdminChatMessage[],
  conversationId?: string
): AiAdminChatMessage[] {
  const session = appendMessagesToConversation(adminUid, conversationId, messages);
  return [...session.messages];
}

export function clearAiAdminChatHistory(adminUid: string, conversationId?: string): void {
  ensureLoaded();
  if (conversationId) {
    const sessions = ensureAdminConversations(adminUid);
    const target = sessions.find((s) => s.id === conversationId);
    if (target) {
      target.messages = [];
      target.messageCount = 0;
      target.lastMessagePreview = '';
      target.updatedAt = new Date().toISOString();
    }
  } else {
    state.chatByAdminUid[adminUid] = [];
    state.conversationsByAdminUid[adminUid] = [];
  }
  flushToDisk();
}

export function getAiAdminMemory(adminUid: string): AiAdminMemoryState {
  ensureLoaded();
  const existing = state.memoryByAdminUid[adminUid];
  if (existing) {
    return {
      items: [...existing.items],
      recentCommandCounts: { ...existing.recentCommandCounts },
      lastUpdatedAt: existing.lastUpdatedAt,
    };
  }
  return {
    items: [],
    recentCommandCounts: {},
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function upsertAiAdminMemoryItem(
  adminUid: string,
  input: {
    id?: string;
    category: AiMemoryCategory;
    key: string;
    value: string;
    source?: 'admin' | 'system';
  }
): AiMemoryItem {
  ensureLoaded();
  const current = state.memoryByAdminUid[adminUid] ?? {
    items: [],
    recentCommandCounts: {},
    lastUpdatedAt: new Date().toISOString(),
  };
  const now = new Date().toISOString();
  const cleanKey = input.key.trim().slice(0, 80);
  const cleanValue = input.value.trim().slice(0, 500);
  const existingIdx = current.items.findIndex(
    (m) => (input.id && m.id === input.id) || (m.category === input.category && m.key.toLowerCase() === cleanKey.toLowerCase())
  );

  let saved: AiMemoryItem;
  if (existingIdx !== -1) {
    saved = {
      ...current.items[existingIdx],
      category: input.category,
      key: cleanKey,
      value: cleanValue,
      updatedAt: now,
      source: input.source ?? current.items[existingIdx].source,
    };
    current.items[existingIdx] = saved;
  } else {
    saved = {
      id: createSafeId('aimem', input.category),
      category: input.category,
      key: cleanKey,
      value: cleanValue,
      updatedAt: now,
      source: input.source ?? 'admin',
    };
    current.items.unshift(saved);
  }
  if (current.items.length > 60) current.items.length = 60;
  current.lastUpdatedAt = now;
  state.memoryByAdminUid[adminUid] = current;
  flushToDisk();
  return saved;
}

export function deleteAiAdminMemoryItem(adminUid: string, itemId: string): boolean {
  ensureLoaded();
  const current = state.memoryByAdminUid[adminUid];
  if (!current) return false;
  const next = current.items.filter((i) => i.id !== itemId);
  if (next.length === current.items.length) return false;
  current.items = next;
  current.lastUpdatedAt = new Date().toISOString();
  flushToDisk();
  return true;
}

export function clearAiAdminMemory(adminUid: string): void {
  ensureLoaded();
  state.memoryByAdminUid[adminUid] = {
    items: [],
    recentCommandCounts: {},
    lastUpdatedAt: new Date().toISOString(),
  };
  flushToDisk();
}

export function recordFrequentCommandMemory(
  adminUid: string,
  toolName: string,
  instruction: string
): void {
  ensureLoaded();
  const current = state.memoryByAdminUid[adminUid] ?? {
    items: [],
    recentCommandCounts: {},
    lastUpdatedAt: new Date().toISOString(),
  };
  current.recentCommandCounts[toolName] = (current.recentCommandCounts[toolName] || 0) + 1;
  current.lastUpdatedAt = new Date().toISOString();
  state.memoryByAdminUid[adminUid] = current;
  upsertAiAdminMemoryItem(adminUid, {
    category: 'task_reference',
    key: `last_${toolName}`,
    value: instruction.slice(0, 160),
    source: 'system',
  });
}
