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
