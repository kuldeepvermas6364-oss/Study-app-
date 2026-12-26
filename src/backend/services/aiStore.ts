/**
 * Server-Side AI Conversation, Generated Content Review, Reporting & Usage Store
 *
 * Works alongside the unmodified frozen Firebase / Firestore configuration:
 * - Isolates student conversations strictly by verified Firebase Auth UID.
 * - Tracks AI-generated notes/practice items through Admin review states
 *   ('ai_generated' | 'pending_review' | 'verified' | 'published' | 'rejected').
 * - Stores reported inaccurate responses and aggregated usage metrics for Admin AI controls.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import { DEFAULT_AI_FEATURE_CONFIG } from '../../shared/domain/aiTeacher.ts';
import { isDeprecatedGroqModel } from './groqAiService.ts';
import type {
  AiAcademicContext,
  AiChatMessage,
  AiContentReviewStatus,
  AiConversationRecord,
  AiFeatureConfig,
  AiGeneratedContentReviewItem,
  AiLanguage,
  AiReportedResponseItem,
  AiToolMode,
  AiUsageStatistics,
} from '../../shared/types/ai.ts';
import type {
  SavedScanDocument,
  SavedScanPageRecord,
  ScanReviewWorkflowStatus,
} from '../../shared/types/scanner.ts';

interface UsageEventRecord {
  dateKey: string;
  studentId: string;
  toolMode: AiToolMode;
  language: AiLanguage;
  isOutOfSyllabus: boolean;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

interface PersistedAiStore {
  config: AiFeatureConfig;
  conversations: Record<string, AiConversationRecord>;
  generatedContent: Record<string, AiGeneratedContentReviewItem>;
  reports: Record<string, AiReportedResponseItem>;
  usageEvents: UsageEventRecord[];
  savedScans: Record<string, SavedScanDocument>;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), 'vidyasetu-ai-store-v1.json');

const state: PersistedAiStore = {
  config: { ...DEFAULT_AI_FEATURE_CONFIG },
  conversations: {},
  generatedContent: {},
  reports: {},
  usageEvents: [],
  savedScans: {},
};

let loaded = false;

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(STORE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE_PATH, 'utf8')) as Partial<PersistedAiStore>;
      if (parsed.config) {
        const loadedModel =
          typeof parsed.config.selectedModel === 'string' &&
          !isDeprecatedGroqModel(parsed.config.selectedModel)
            ? parsed.config.selectedModel
            : undefined;
        state.config = {
          ...DEFAULT_AI_FEATURE_CONFIG,
          ...parsed.config,
          selectedModel: loadedModel,
          enabledTools: {
            ...DEFAULT_AI_FEATURE_CONFIG.enabledTools,
            ...(parsed.config.enabledTools ?? {}),
          },
        };
      }
      if (parsed.conversations) state.conversations = parsed.conversations;
      if (parsed.generatedContent) state.generatedContent = parsed.generatedContent;
      if (parsed.reports) state.reports = parsed.reports;
      if (Array.isArray(parsed.usageEvents)) state.usageEvents = parsed.usageEvents;
      if (parsed.savedScans) state.savedScans = parsed.savedScans;
    }
  } catch {
    // Keep clean in-memory state if temp file is unreadable
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only serverless disk errors
  }
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getAiFeatureConfig(): AiFeatureConfig {
  ensureLoaded();
  const safeSelectedModel =
    state.config.selectedModel && !isDeprecatedGroqModel(state.config.selectedModel)
      ? state.config.selectedModel
      : undefined;
  return {
    ...state.config,
    selectedModel: safeSelectedModel,
    enabledTools: { ...state.config.enabledTools },
  };
}

export function updateAiFeatureConfig(
  patch: Partial<AiFeatureConfig>,
  updatedByUid: string
): AiFeatureConfig {
  ensureLoaded();
  let nextSelectedModel =
    state.config.selectedModel && !isDeprecatedGroqModel(state.config.selectedModel)
      ? state.config.selectedModel
      : undefined;
  if ('selectedModel' in patch) {
    const rawModel = typeof patch.selectedModel === 'string' ? patch.selectedModel.trim() : '';
    nextSelectedModel =
      rawModel && !isDeprecatedGroqModel(rawModel) ? rawModel.slice(0, 120) : undefined;
  }

  const next: AiFeatureConfig = {
    aiEnabled:
      typeof patch.aiEnabled === 'boolean' ? patch.aiEnabled : state.config.aiEnabled,
    enabledTools: {
      ...state.config.enabledTools,
      ...(patch.enabledTools ?? {}),
    },
    allowImageDoubts:
      typeof patch.allowImageDoubts === 'boolean'
        ? patch.allowImageDoubts
        : state.config.allowImageDoubts,
    webSearchEnabled:
      typeof patch.webSearchEnabled === 'boolean'
        ? patch.webSearchEnabled
        : state.config.webSearchEnabled ?? true,
    dailyStudentLimit:
      typeof patch.dailyStudentLimit === 'number' && Number.isFinite(patch.dailyStudentLimit)
        ? Math.max(1, Math.min(500, Math.round(patch.dailyStudentLimit)))
        : state.config.dailyStudentLimit,
    maxPromptChars:
      typeof patch.maxPromptChars === 'number' && Number.isFinite(patch.maxPromptChars)
        ? Math.max(200, Math.min(8000, Math.round(patch.maxPromptChars)))
        : state.config.maxPromptChars,
    selectedModel: nextSelectedModel,
    updatedByUid,
    updatedAt: new Date().toISOString(),
  };
  state.config = next;
  flushToDisk();
  return getAiFeatureConfig();
}

export function countStudentRequestsToday(studentId: string): number {
  ensureLoaded();
  const today = todayKey();
  return state.usageEvents.filter((e) => e.dateKey === today && e.studentId === studentId).length;
}

export function recordAiUsageEvent(params: {
  studentId: string;
  toolMode: AiToolMode;
  language: AiLanguage;
  isOutOfSyllabus: boolean;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}): void {
  ensureLoaded();
  state.usageEvents.push({
    dateKey: todayKey(),
    studentId: params.studentId,
    toolMode: params.toolMode,
    language: params.language,
    isOutOfSyllabus: params.isOutOfSyllabus,
    promptTokens: params.promptTokens ?? 0,
    completionTokens: params.completionTokens ?? 0,
    totalTokens: params.totalTokens ?? 0,
  });
  if (state.usageEvents.length > 5000) {
    state.usageEvents = state.usageEvents.slice(-5000);
  }
  flushToDisk();
}

export function listStudentConversations(studentId: string): AiConversationRecord[] {
  ensureLoaded();
  return Object.values(state.conversations)
    .filter((c) => c.studentId === studentId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getStudentConversation(
  studentId: string,
  conversationId: string
): AiConversationRecord | null {
  ensureLoaded();
  const conv = state.conversations[conversationId];
  if (!conv || conv.studentId !== studentId) return null;
  return conv;
}

export function createOrAppendConversation(params: {
  studentId: string;
  conversationId?: string;
  title?: string;
  context: AiAcademicContext;
  messagesToAdd?: AiChatMessage[];
}): AiConversationRecord {
  ensureLoaded();
  const nowIso = new Date().toISOString();
  const existing =
    params.conversationId && state.conversations[params.conversationId]?.studentId === params.studentId
      ? state.conversations[params.conversationId]
      : null;

  if (existing) {
    const updated: AiConversationRecord = {
      ...existing,
      context: params.context,
      messages: [...existing.messages, ...(params.messagesToAdd ?? [])].slice(-40),
      updatedAt: nowIso,
    };
    state.conversations[existing.id] = updated;
    flushToDisk();
    return updated;
  }

  const newId = createSafeId('aiconv', params.studentId.slice(0, 8));
  const conv: AiConversationRecord = {
    id: newId,
    studentId: params.studentId,
    title:
      (params.title?.trim() ||
        `${params.context.subjectName || 'Study'} · Class ${params.context.classLevel}`).slice(
        0,
        120
      ),
    context: params.context,
    messages: (params.messagesToAdd ?? []).slice(-40),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.conversations[newId] = conv;
  flushToDisk();
  return conv;
}

export function renameStudentConversation(
  studentId: string,
  conversationId: string,
  newTitle: string
): AiConversationRecord | null {
  ensureLoaded();
  const existing = state.conversations[conversationId];
  if (!existing || existing.studentId !== studentId) return null;
  const cleaned = newTitle.trim().slice(0, 120);
  if (!cleaned) return null;
  const updated: AiConversationRecord = {
    ...existing,
    title: cleaned,
    updatedAt: new Date().toISOString(),
  };
  state.conversations[conversationId] = updated;
  flushToDisk();
  return updated;
}

export function deleteStudentConversation(studentId: string, conversationId: string): boolean {
  ensureLoaded();
  const conv = state.conversations[conversationId];
  if (!conv || conv.studentId !== studentId) return false;
  delete state.conversations[conversationId];
  flushToDisk();
  return true;
}

export function clearStudentConversations(studentId: string): number {
  ensureLoaded();
  let deleted = 0;
  for (const [id, conv] of Object.entries(state.conversations)) {
    if (conv.studentId === studentId) {
      delete state.conversations[id];
      deleted += 1;
    }
  }
  if (deleted > 0) flushToDisk();
  return deleted;
}

export function saveGeneratedAiContentForReview(
  item: Omit<AiGeneratedContentReviewItem, 'id' | 'createdAt' | 'reviewStatus'> & {
    reviewStatus?: AiContentReviewStatus;
  }
): AiGeneratedContentReviewItem {
  ensureLoaded();
  const id = createSafeId('aigen', item.studentId.slice(0, 8));
  const record: AiGeneratedContentReviewItem = {
    ...item,
    id,
    reviewStatus: item.reviewStatus ?? 'ai_generated',
    createdAt: new Date().toISOString(),
  };
  state.generatedContent[id] = record;
  flushToDisk();
  return record;
}

export function listGeneratedAiContentForAdmin(): AiGeneratedContentReviewItem[] {
  ensureLoaded();
  return Object.values(state.generatedContent).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function updateGeneratedAiContentReview(params: {
  id: string;
  reviewStatus: AiContentReviewStatus;
  reviewerNotes?: string;
  reviewedByUid: string;
}): AiGeneratedContentReviewItem | null {
  ensureLoaded();
  const existing = state.generatedContent[params.id];
  if (!existing) return null;
  const updated: AiGeneratedContentReviewItem = {
    ...existing,
    reviewStatus: params.reviewStatus,
    reviewerNotes: params.reviewerNotes?.slice(0, 500) ?? existing.reviewerNotes,
    reviewedByUid: params.reviewedByUid,
    reviewedAt: new Date().toISOString(),
  };
  state.generatedContent[params.id] = updated;
  flushToDisk();
  return updated;
}

export function submitAiResponseReport(
  input: Omit<AiReportedResponseItem, 'id' | 'status' | 'createdAt'>
): AiReportedResponseItem {
  ensureLoaded();
  const id = createSafeId('airep', input.studentId.slice(0, 8));
  const record: AiReportedResponseItem = {
    ...input,
    id,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  state.reports[id] = record;
  flushToDisk();
  return record;
}

export function listAiReportsForAdmin(): AiReportedResponseItem[] {
  ensureLoaded();
  return Object.values(state.reports).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function updateAiReportReview(params: {
  id: string;
  status: 'reviewed' | 'resolved' | 'dismissed';
  adminNote?: string;
  reviewedByUid: string;
}): AiReportedResponseItem | null {
  ensureLoaded();
  const existing = state.reports[params.id];
  if (!existing) return null;
  const updated: AiReportedResponseItem = {
    ...existing,
    status: params.status,
    adminNote: params.adminNote?.slice(0, 500) ?? existing.adminNote,
    reviewedByUid: params.reviewedByUid,
    reviewedAt: new Date().toISOString(),
  };
  state.reports[params.id] = updated;
  flushToDisk();
  return updated;
}

export function getAggregatedAiUsageStats(): AiUsageStatistics {
  ensureLoaded();
  const today = todayKey();
  const byTool: Record<AiToolMode, number> = {
    chat: 0,
    concept_explainer: 0,
    notes_generator: 0,
    question_explainer: 0,
    doubt_solver: 0,
    practice_generator: 0,
  };
  const byLanguage: Record<AiLanguage, number> = { en: 0, hinglish: 0, hi: 0 };
  let requestsToday = 0;
  let outOfSyllabusCount = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalTokens = 0;

  for (const ev of state.usageEvents) {
    if (ev.dateKey === today) requestsToday += 1;
    byTool[ev.toolMode] = (byTool[ev.toolMode] ?? 0) + 1;
    byLanguage[ev.language] = (byLanguage[ev.language] ?? 0) + 1;
    if (ev.isOutOfSyllabus) outOfSyllabusCount += 1;
    totalPromptTokens += ev.promptTokens ?? 0;
    totalCompletionTokens += ev.completionTokens ?? 0;
    totalTokens += ev.totalTokens ?? 0;
  }

  const openReportsCount = Object.values(state.reports).filter((r) => r.status === 'open').length;
  const pendingReviewGeneratedCount = Object.values(state.generatedContent).filter(
    (g) => g.reviewStatus === 'ai_generated' || g.reviewStatus === 'pending_review'
  ).length;

  return {
    totalRequests: state.usageEvents.length,
    requestsToday,
    byTool,
    byLanguage,
    outOfSyllabusCount,
    openReportsCount,
    pendingReviewGeneratedCount,
    totalPromptTokens,
    totalCompletionTokens,
    totalTokens,
  };
}

// ---------------------------------------------------------------------------
// Saved Scans Library (Strict UID Isolation + Explicit Admin Review Queue)
// ---------------------------------------------------------------------------

export function listStudentSavedScans(studentId: string): SavedScanDocument[] {
  ensureLoaded();
  return Object.values(state.savedScans)
    .filter((s) => s.studentId === studentId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getStudentSavedScan(studentId: string, scanId: string): SavedScanDocument | null {
  ensureLoaded();
  const scan = state.savedScans[scanId];
  if (!scan || scan.studentId !== studentId) return null;
  return scan;
}

export function saveOrUpdateStudentScan(
  input: Omit<SavedScanDocument, 'id' | 'createdAt' | 'updatedAt' | 'reviewStatus'> & {
    id?: string;
    reviewStatus?: ScanReviewWorkflowStatus;
  }
): SavedScanDocument {
  ensureLoaded();
  const nowIso = new Date().toISOString();
  const existing =
    input.id && state.savedScans[input.id]?.studentId === input.studentId
      ? state.savedScans[input.id]
      : null;

  const id = existing ? existing.id : createSafeId('scan', input.studentId.slice(0, 8));
  const pages: SavedScanPageRecord[] = input.pages.map((p, idx) => ({
    ...p,
    pageNumber: idx + 1,
  }));

  // Students can only keep a scan private or submit it for admin review (never self-verify/publish)
  const studentSafeStatus: ScanReviewWorkflowStatus =
    input.reviewStatus === 'submitted_for_review'
      ? 'submitted_for_review'
      : existing &&
        (existing.reviewStatus === 'submitted_for_review' ||
          existing.reviewStatus === 'verified' ||
          existing.reviewStatus === 'published') &&
        input.reviewStatus === undefined
      ? existing.reviewStatus
      : 'private';

  const record: SavedScanDocument = {
    ...input,
    id,
    title: input.title.trim().slice(0, 160) || 'Scanned Study Notes',
    pages,
    reviewStatus: studentSafeStatus,
    reviewerNotes: existing?.reviewerNotes,
    reviewedByUid: existing?.reviewedByUid,
    reviewedAt: existing?.reviewedAt,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  state.savedScans[id] = record;
  flushToDisk();
  return record;
}

export function deleteStudentScan(studentId: string, scanId: string): boolean {
  ensureLoaded();
  const existing = state.savedScans[scanId];
  if (!existing || existing.studentId !== studentId) return false;
  delete state.savedScans[scanId];
  flushToDisk();
  return true;
}

export function listSubmittedScansForAdmin(): SavedScanDocument[] {
  ensureLoaded();
  // Strictly expose ONLY scans where students opted into submission for admin verification
  return Object.values(state.savedScans)
    .filter((s) => s.reviewStatus !== 'private')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function reviewStudentScanAsAdmin(params: {
  id: string;
  reviewStatus: 'submitted_for_review' | 'verified' | 'rejected' | 'published';
  correctedText?: string;
  title?: string;
  reviewerNotes?: string;
  reviewedByUid: string;
}): SavedScanDocument | null {
  ensureLoaded();
  const existing = state.savedScans[params.id];
  if (!existing || existing.reviewStatus === 'private') return null;

  const updated: SavedScanDocument = {
    ...existing,
    title:
      typeof params.title === 'string' && params.title.trim()
        ? params.title.trim().slice(0, 160)
        : existing.title,
    combinedCorrectedText:
      typeof params.correctedText === 'string'
        ? params.correctedText.slice(0, 40000)
        : existing.combinedCorrectedText,
    reviewStatus: params.reviewStatus,
    reviewerNotes:
      typeof params.reviewerNotes === 'string'
        ? params.reviewerNotes.slice(0, 600)
        : existing.reviewerNotes,
    reviewedByUid: params.reviewedByUid,
    reviewedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.savedScans[params.id] = updated;
  flushToDisk();
  return updated;
}

