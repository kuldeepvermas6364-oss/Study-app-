/**
 * Server-Side Test Session, Duplicate-Submission Protection & Rich Attempt Evaluation Store
 *
 * Designed specifically to work alongside the unmodified frozen Firebase / Firestore schema:
 * - Tracks authoritative startedAt / question & option randomization / saved progress for active tests
 * - Prevents duplicate attempt submission for the same sessionId
 * - Stores rich per-question responses (descriptive text, numericals, MSQ) & manual evaluations
 *   so students and reviewers can review and grade descriptive questions without altering firestore.rules.
 *
 * Uses in-memory Maps backed by a best-effort JSON file in os.tmpdir() for local Node persistence.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ActiveTestSession,
  RichTestAttemptRecord,
  StudentQuestionResponse,
} from '../../shared/types/academic.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  recordCacheHit,
  recordSkippedWrite,
  runSingleFlight,
} from './quotaTracker.ts';

interface PersistedTestStore {
  sessions: Record<string, ActiveTestSession>;
  richAttempts: Record<string, RichTestAttemptRecord>;
  submittedSessionToAttemptId: Record<string, string>;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), 'vidyasetu-test-sessions-v1.json');

const state: PersistedTestStore = {
  sessions: {},
  richAttempts: {},
  submittedSessionToAttemptId: {},
};

let loaded = false;
const TEST_SYNC_TTL_MS = 90 * 1000;
const sessionListSyncedAtByUid = new Map<string, number>();
const richStudentSyncedAtByUid = new Map<string, number>();
const richTestSyncedAtByTestId = new Map<string, number>();
const sessionDocSyncedAtById = new Map<string, number>();

export function __resetTestSessionStoreForTests(): void {
  state.sessions = {};
  state.richAttempts = {};
  state.submittedSessionToAttemptId = {};
  sessionListSyncedAtByUid.clear();
  richStudentSyncedAtByUid.clear();
  richTestSyncedAtByTestId.clear();
  sessionDocSyncedAtById.clear();
  loaded = true;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(STORE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE_PATH, 'utf8')) as Partial<PersistedTestStore>;
      if (parsed.sessions) state.sessions = parsed.sessions;
      if (parsed.richAttempts) state.richAttempts = parsed.richAttempts;
      if (parsed.submittedSessionToAttemptId) {
        state.submittedSessionToAttemptId = parsed.submittedSessionToAttemptId;
      }
    }
  } catch {
    // Ignore corrupted temp store; keep clean memory store
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(state), 'utf8');
  } catch {
    // Read-only serverless filesystems ignore disk flush cleanly
  }
}

export function getActiveSessionForStudentTest(
  studentId: string,
  testId: string
): ActiveTestSession | null {
  ensureLoaded();
  const candidates = Object.values(state.sessions).filter(
    (s) => s.studentId === studentId && s.testId === testId && s.status === 'in_progress'
  );
  candidates.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return candidates[0] ?? null;
}

export function getSessionById(sessionId: string): ActiveTestSession | null {
  ensureLoaded();
  return state.sessions[sessionId] ?? null;
}

export function listIncompleteSessionsForStudent(studentId: string): ActiveTestSession[] {
  ensureLoaded();
  return Object.values(state.sessions)
    .filter((s) => s.studentId === studentId && s.status === 'in_progress')
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export function saveTestSession(session: ActiveTestSession): ActiveTestSession {
  ensureLoaded();
  state.sessions[session.sessionId] = session;
  flushToDisk();
  return session;
}

export function updateSessionProgress(params: {
  sessionId: string;
  studentId: string;
  responses: StudentQuestionResponse[];
  currentQuestionIndex?: number;
  languageSelected?: string;
}): ActiveTestSession | null {
  ensureLoaded();
  const existing = state.sessions[params.sessionId];
  if (!existing || existing.studentId !== params.studentId || existing.status !== 'in_progress') {
    return null;
  }

  const nextResponses = { ...existing.responsesByQuestionId };
  const nowIso = new Date().toISOString();
  for (const r of params.responses) {
    if (!r || typeof r.questionId !== 'string') continue;
    nextResponses[r.questionId] = {
      ...r,
      savedAt: nowIso,
    };
  }

  const updated: ActiveTestSession = {
    ...existing,
    responsesByQuestionId: nextResponses,
    currentQuestionIndex:
      typeof params.currentQuestionIndex === 'number' && params.currentQuestionIndex >= 0
        ? params.currentQuestionIndex
        : existing.currentQuestionIndex,
    languageSelected: params.languageSelected || existing.languageSelected,
    updatedAt: nowIso,
  };
  state.sessions[params.sessionId] = updated;
  flushToDisk();
  return updated;
}

export function getSubmittedAttemptForSession(sessionId: string): RichTestAttemptRecord | null {
  ensureLoaded();
  const attemptId = state.submittedSessionToAttemptId[sessionId];
  if (!attemptId) return null;
  return state.richAttempts[attemptId] ?? null;
}

export function markSessionSubmittedAndSaveRichAttempt(params: {
  sessionId?: string;
  richAttempt: RichTestAttemptRecord;
}): void {
  ensureLoaded();
  state.richAttempts[params.richAttempt.attemptId] = params.richAttempt;
  if (params.sessionId && state.sessions[params.sessionId]) {
    state.sessions[params.sessionId] = {
      ...state.sessions[params.sessionId],
      status: 'submitted',
      submittedAttemptId: params.richAttempt.attemptId,
      updatedAt: new Date().toISOString(),
    };
    state.submittedSessionToAttemptId[params.sessionId] = params.richAttempt.attemptId;
  }
  flushToDisk();
}

export function getRichAttemptById(attemptId: string): RichTestAttemptRecord | null {
  ensureLoaded();
  return state.richAttempts[attemptId] ?? null;
}

export function listRichAttemptsForStudent(studentId: string): RichTestAttemptRecord[] {
  ensureLoaded();
  return Object.values(state.richAttempts)
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
}

export function listRichAttemptsForTest(testId: string): RichTestAttemptRecord[] {
  ensureLoaded();
  return Object.values(state.richAttempts)
    .filter((a) => a.testId === testId)
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
}

export function saveRichAttemptEvaluation(richAttempt: RichTestAttemptRecord): void {
  ensureLoaded();
  state.richAttempts[richAttempt.attemptId] = richAttempt;
  flushToDisk();
}

function canUseFirestoreTests(bearerToken?: string): bearerToken is string {
  return Boolean(bearerToken && getFirebaseConfig());
}

function cleanRecord(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function stripResponseTimestamps(r: StudentQuestionResponse | undefined): Record<string, unknown> | null {
  if (!r) return null;
  const { savedAt: _ignored, ...rest } = r;
  return rest;
}

function hasSessionProgressChanged(
  existing: ActiveTestSession,
  params: Parameters<typeof updateSessionProgress>[0]
): boolean {
  if (
    typeof params.currentQuestionIndex === 'number' &&
    params.currentQuestionIndex >= 0 &&
    params.currentQuestionIndex !== existing.currentQuestionIndex
  ) {
    return true;
  }
  if (params.languageSelected && params.languageSelected !== existing.languageSelected) {
    return true;
  }
  for (const r of params.responses) {
    if (!r || typeof r.questionId !== 'string') continue;
    const prev = existing.responsesByQuestionId[r.questionId];
    if (JSON.stringify(stripResponseTimestamps(prev)) !== JSON.stringify(stripResponseTimestamps(r))) {
      return true;
    }
  }
  return false;
}

export async function getSessionByIdAsync(
  sessionId: string,
  bearerToken?: string
): Promise<ActiveTestSession | null> {
  ensureLoaded();
  if (canUseFirestoreTests(bearerToken)) {
    const syncedAt = sessionDocSyncedAtById.get(sessionId) ?? 0;
    if (syncedAt > 0 && Date.now() - syncedAt < TEST_SYNC_TTL_MS && state.sessions[sessionId]) {
      recordCacheHit('test_sessions', 1);
      return getSessionById(sessionId);
    }
    return runSingleFlight(`tses:doc:${sessionId}`, async () => {
      try {
        const remote = await firestoreGetDocument<ActiveTestSession>(
          'test_sessions',
          sessionId,
          bearerToken
        );
        sessionDocSyncedAtById.set(sessionId, Date.now());
        if (remote) {
          state.sessions[sessionId] = remote;
          if (remote.submittedAttemptId) {
            state.submittedSessionToAttemptId[sessionId] = remote.submittedAttemptId;
          }
          flushToDisk();
          return remote;
        }
      } catch {
        // Fallback to local cache
      }
      return getSessionById(sessionId);
    });
  }
  return getSessionById(sessionId);
}

async function syncStudentSessionsFromFirestore(
  studentId: string,
  bearerToken: string
): Promise<void> {
  const syncedAt = sessionListSyncedAtByUid.get(studentId) ?? 0;
  if (syncedAt > 0 && Date.now() - syncedAt < TEST_SYNC_TTL_MS) {
    recordCacheHit('test_sessions', 1);
    return;
  }
  await runSingleFlight(`tses:list:${studentId}`, async () => {
    try {
      const remoteList = await firestoreListCollection<ActiveTestSession>(
        'test_sessions',
        bearerToken,
        { where: { fieldPath: 'studentId', value: studentId }, limit: 100 }
      );
      const now = Date.now();
      for (const s of remoteList) {
        if (s?.sessionId) {
          state.sessions[s.sessionId] = s;
          sessionDocSyncedAtById.set(s.sessionId, now);
          if (s.submittedAttemptId) {
            state.submittedSessionToAttemptId[s.sessionId] = s.submittedAttemptId;
          }
        }
      }
      sessionListSyncedAtByUid.set(studentId, now);
      flushToDisk();
    } catch {
      // Keep local cache
    }
  });
}

export async function getActiveSessionForStudentTestAsync(
  studentId: string,
  testId: string,
  bearerToken?: string
): Promise<ActiveTestSession | null> {
  ensureLoaded();
  if (canUseFirestoreTests(bearerToken)) {
    await syncStudentSessionsFromFirestore(studentId, bearerToken);
  }
  return getActiveSessionForStudentTest(studentId, testId);
}

export async function listIncompleteSessionsForStudentAsync(
  studentId: string,
  bearerToken?: string
): Promise<ActiveTestSession[]> {
  ensureLoaded();
  if (canUseFirestoreTests(bearerToken)) {
    await syncStudentSessionsFromFirestore(studentId, bearerToken);
  }
  return listIncompleteSessionsForStudent(studentId);
}

export async function saveTestSessionAsync(
  session: ActiveTestSession,
  bearerToken?: string
): Promise<ActiveTestSession> {
  const saved = saveTestSession(session);
  if (canUseFirestoreTests(bearerToken)) {
    await firestoreCommitDocument({
      collectionName: 'test_sessions',
      docId: saved.sessionId,
      isCreate: true,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: cleanRecord(saved as unknown as Record<string, unknown>),
    });
    const now = Date.now();
    sessionDocSyncedAtById.set(saved.sessionId, now);
    sessionListSyncedAtByUid.set(saved.studentId, now);
  }
  return saved;
}

export async function updateSessionProgressAsync(
  params: Parameters<typeof updateSessionProgress>[0],
  bearerToken?: string
): Promise<ActiveTestSession | null> {
  ensureLoaded();
  if (!state.sessions[params.sessionId] && canUseFirestoreTests(bearerToken)) {
    await getSessionByIdAsync(params.sessionId, bearerToken);
  }
  const existing = state.sessions[params.sessionId];
  if (
    existing &&
    existing.studentId === params.studentId &&
    existing.status === 'in_progress' &&
    !hasSessionProgressChanged(existing, params)
  ) {
    recordSkippedWrite('test_sessions', 1);
    return existing;
  }

  const updated = updateSessionProgress(params);
  if (updated && canUseFirestoreTests(bearerToken)) {
    await firestoreCommitDocument({
      collectionName: 'test_sessions',
      docId: updated.sessionId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: cleanRecord(updated as unknown as Record<string, unknown>),
    });
    sessionDocSyncedAtById.set(updated.sessionId, Date.now());
  }
  return updated;
}

export async function getSubmittedAttemptForSessionAsync(
  sessionId: string,
  bearerToken?: string
): Promise<RichTestAttemptRecord | null> {
  const cached = getSubmittedAttemptForSession(sessionId);
  if (cached) return cached;
  if (!canUseFirestoreTests(bearerToken)) return null;

  const session = await getSessionByIdAsync(sessionId, bearerToken);
  if (!session?.submittedAttemptId) return null;
  return getRichAttemptByIdAsync(session.submittedAttemptId, bearerToken);
}

export async function markSessionSubmittedAndSaveRichAttemptAsync(
  params: {
    sessionId?: string;
    richAttempt: RichTestAttemptRecord;
  },
  bearerToken?: string
): Promise<void> {
  markSessionSubmittedAndSaveRichAttempt(params);
  if (!canUseFirestoreTests(bearerToken)) return;

  await firestoreCommitDocument({
    collectionName: 'rich_test_attempts',
    docId: params.richAttempt.attemptId,
    isCreate: true,
    includeSubmittedAtServerTime: true,
    bearerToken,
    data: cleanRecord(params.richAttempt as unknown as Record<string, unknown>),
  });

  if (params.sessionId) {
    const updatedSession = state.sessions[params.sessionId];
    if (updatedSession) {
      await firestoreCommitDocument({
        collectionName: 'test_sessions',
        docId: updatedSession.sessionId,
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken,
        data: cleanRecord(updatedSession as unknown as Record<string, unknown>),
      }).catch(() => undefined);
      sessionDocSyncedAtById.set(updatedSession.sessionId, Date.now());
    }
  }
  richStudentSyncedAtByUid.set(params.richAttempt.studentId, Date.now());
  richTestSyncedAtByTestId.delete(params.richAttempt.testId);
}

export async function getRichAttemptByIdAsync(
  attemptId: string,
  bearerToken?: string
): Promise<RichTestAttemptRecord | null> {
  ensureLoaded();
  const cached = getRichAttemptById(attemptId);
  if (cached) {
    if (canUseFirestoreTests(bearerToken)) {
      recordCacheHit('rich_test_attempts', 1);
    }
    return cached;
  }
  if (canUseFirestoreTests(bearerToken)) {
    return runSingleFlight(`rich:doc:${attemptId}`, async () => {
      try {
        const remote = await firestoreGetDocument<RichTestAttemptRecord>(
          'rich_test_attempts',
          attemptId,
          bearerToken
        );
        if (remote) {
          state.richAttempts[attemptId] = remote;
          flushToDisk();
          return remote;
        }
      } catch {
        // Fallback to cache
      }
      return getRichAttemptById(attemptId);
    });
  }
  return null;
}

export async function listRichAttemptsForStudentAsync(
  studentId: string,
  bearerToken?: string
): Promise<RichTestAttemptRecord[]> {
  ensureLoaded();
  if (canUseFirestoreTests(bearerToken)) {
    const syncedAt = richStudentSyncedAtByUid.get(studentId) ?? 0;
    if (syncedAt > 0 && Date.now() - syncedAt < TEST_SYNC_TTL_MS) {
      const cached = listRichAttemptsForStudent(studentId);
      recordCacheHit('rich_test_attempts', Math.max(1, cached.length));
      return cached;
    }
    await runSingleFlight(`rich:stu:${studentId}`, async () => {
      try {
        const remote = await firestoreListCollection<RichTestAttemptRecord>(
          'rich_test_attempts',
          bearerToken,
          { where: { fieldPath: 'studentId', value: studentId }, limit: 200 }
        );
        for (const att of remote) {
          if (att?.attemptId) {
            state.richAttempts[att.attemptId] = att;
          }
        }
        richStudentSyncedAtByUid.set(studentId, Date.now());
        flushToDisk();
      } catch {
        // Keep local cache
      }
    });
  }
  return listRichAttemptsForStudent(studentId);
}

export async function listRichAttemptsForTestAsync(
  testId: string,
  bearerToken?: string
): Promise<RichTestAttemptRecord[]> {
  ensureLoaded();
  if (canUseFirestoreTests(bearerToken)) {
    const syncedAt = richTestSyncedAtByTestId.get(testId) ?? 0;
    if (syncedAt > 0 && Date.now() - syncedAt < TEST_SYNC_TTL_MS) {
      const cached = listRichAttemptsForTest(testId);
      recordCacheHit('rich_test_attempts', Math.max(1, cached.length));
      return cached;
    }
    await runSingleFlight(`rich:test:${testId}`, async () => {
      try {
        const remote = await firestoreListCollection<RichTestAttemptRecord>(
          'rich_test_attempts',
          bearerToken,
          { where: { fieldPath: 'testId', value: testId }, limit: 300 }
        );
        for (const att of remote) {
          if (att?.attemptId) {
            state.richAttempts[att.attemptId] = att;
          }
        }
        richTestSyncedAtByTestId.set(testId, Date.now());
        flushToDisk();
      } catch {
        // Keep local cache
      }
    });
  }
  return listRichAttemptsForTest(testId);
}

export async function saveRichAttemptEvaluationAsync(
  richAttempt: RichTestAttemptRecord,
  bearerToken?: string
): Promise<void> {
  saveRichAttemptEvaluation(richAttempt);
  if (!canUseFirestoreTests(bearerToken)) return;

  await firestoreCommitDocument({
    collectionName: 'rich_test_attempts',
    docId: richAttempt.attemptId,
    isCreate: false,
    bearerToken,
    data: cleanRecord(richAttempt as unknown as Record<string, unknown>),
  });
  richTestSyncedAtByTestId.delete(richAttempt.testId);
  richStudentSyncedAtByUid.delete(richAttempt.studentId);
}
