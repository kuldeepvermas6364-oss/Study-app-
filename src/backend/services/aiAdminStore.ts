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
  AiAdminTask,
  AiAdminTaskStatus,
  ContentRevisionRecord,
} from '../../shared/types/aiAdmin.ts';
import {
  DEFAULT_AI_ADMIN_PERMISSIONS,
  createDefaultAiAdminConfig,
  formatIstTimestamp,
} from './aiAdminKnowledgeBase.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';

interface PersistedAiAdminStore {
  config: AiAdminConfig;
  tasks: AiAdminTask[];
  auditLogs: AiAdminAuditLogEntry[];
  revisions: ContentRevisionRecord[];
  chatByAdminUid: Record<string, AiAdminChatMessage[]>;
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-ai-admin-store-v1.json');
let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;

const state: PersistedAiAdminStore = {
  config: createDefaultAiAdminConfig(),
  tasks: [],
  auditLogs: [],
  revisions: [],
  chatByAdminUid: {},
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
  state.config = createDefaultAiAdminConfig();
  state.tasks = [];
  state.auditLogs = [];
  state.revisions = [];
  state.chatByAdminUid = {};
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
    updatedByUid: typeof raw.updatedByUid === 'string' && raw.updatedByUid ? raw.updatedByUid : 'system',
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}

export function getAiAdminConfig(): AiAdminConfig {
  ensureLoaded();
  return normalizeAiAdminConfig(state.config);
}

export async function syncAiAdminStateFromFirestore(bearerToken?: string): Promise<void> {
  if (!bearerToken || !getFirebaseConfig()) return;
  ensureLoaded();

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

export function getAiAdminChatHistory(adminUid: string): AiAdminChatMessage[] {
  ensureLoaded();
  return [...(state.chatByAdminUid[adminUid] ?? [])];
}

export function appendAiAdminChatMessages(
  adminUid: string,
  messages: AiAdminChatMessage[]
): AiAdminChatMessage[] {
  ensureLoaded();
  const existing = state.chatByAdminUid[adminUid] ?? [];
  const next = [...existing, ...messages].slice(-80);
  state.chatByAdminUid[adminUid] = next;
  flushToDisk();
  return next;
}

export function clearAiAdminChatHistory(adminUid: string): void {
  ensureLoaded();
  state.chatByAdminUid[adminUid] = [];
  flushToDisk();
}
