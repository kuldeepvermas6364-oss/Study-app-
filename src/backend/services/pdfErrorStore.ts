/**
 * Persistent Deduplicated PDF Error Alert Store
 * Captures real PDF open failures (server delivery + client PDF.js + live Firestore health scan)
 * without burning Firestore write quota on public student traffic.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  describePdfErrorFixHint,
  type PdfDoctorBotRunReport,
  type PdfDoctorBotSettings,
  type PdfErrorAlert,
  type PdfErrorCode,
  type PdfErrorSourceType,
  type PdfErrorSummary,
} from '../../shared/types/pdfErrors.ts';

const MAX_ALERTS = 200;
const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-pdf-error-alerts-v1.json');

const DEFAULT_BOT_SETTINGS: PdfDoctorBotSettings = {
  autoRunOnUpload: true,
  autoDeleteUnsolvable: true,
  autoClassifyModelPapers: true,
  updatedAt: new Date(0).toISOString(),
};

interface StoreState {
  alerts: PdfErrorAlert[];
  lastScanAt: string | null;
  botSettings: PdfDoctorBotSettings;
  lastBotRun: PdfDoctorBotRunReport | null;
}

let customStorePath: string | null = null;
let memoryState: StoreState | null = null;

function getStorePath(): string {
  return customStorePath ?? DEFAULT_STORE_PATH;
}

export function __setPdfErrorStorePathForTests(filePath: string | null): void {
  customStorePath = filePath;
  memoryState = null;
}

function readState(): StoreState {
  if (memoryState) return memoryState;
  try {
    const file = getStorePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreState>;
      memoryState = {
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
        lastScanAt: typeof parsed.lastScanAt === 'string' ? parsed.lastScanAt : null,
        botSettings: parsed.botSettings
          ? {
              autoRunOnUpload: Boolean(parsed.botSettings.autoRunOnUpload),
              autoDeleteUnsolvable: Boolean(parsed.botSettings.autoDeleteUnsolvable),
              autoClassifyModelPapers: Boolean(parsed.botSettings.autoClassifyModelPapers),
              updatedAt:
                typeof parsed.botSettings.updatedAt === 'string'
                  ? parsed.botSettings.updatedAt
                  : DEFAULT_BOT_SETTINGS.updatedAt,
            }
          : { ...DEFAULT_BOT_SETTINGS },
        lastBotRun: parsed.lastBotRun ?? null,
      };
      return memoryState;
    }
  } catch {
    // Ignore corrupt cache file and start clean
  }
  memoryState = {
    alerts: [],
    lastScanAt: null,
    botSettings: { ...DEFAULT_BOT_SETTINGS },
    lastBotRun: null,
  };
  return memoryState;
}

function persistState(state: StoreState): void {
  // Trim oldest resolved entries if exceeding MAX_ALERTS
  if (state.alerts.length > MAX_ALERTS) {
    state.alerts.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return b.lastSeenAt.localeCompare(a.lastSeenAt);
    });
    state.alerts = state.alerts.slice(0, MAX_ALERTS);
  }
  memoryState = state;
  try {
    fs.writeFileSync(getStorePath(), JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only tmp filesystem errors gracefully
  }
}

function makeAlertId(assetId: string, code: PdfErrorCode): string {
  const safeAsset = assetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `pdferr_${safeAsset}_${code.toLowerCase()}`;
}

export interface RecordPdfErrorInput {
  assetId: string;
  code: PdfErrorCode;
  message: string;
  httpStatus?: number;
  sourceType?: PdfErrorSourceType;
  recordId?: string;
  title?: string;
  fileName?: string;
  boardId?: string;
  classLevel?: number;
  subjectId?: string;
  reportedBy: 'server' | 'client' | 'health_scan';
}

export function recordPdfErrorAlert(input: RecordPdfErrorInput): PdfErrorAlert {
  const cleanAssetId = (input.assetId || '').trim().slice(0, 128);
  const now = new Date().toISOString();
  const state = readState();
  const id = makeAlertId(cleanAssetId || input.recordId || 'unknown', input.code);
  const existing = state.alerts.find((a) => a.id === id);

  if (existing) {
    existing.hitCount += 1;
    existing.lastSeenAt = now;
    existing.status = 'open';
    existing.resolvedAt = undefined;
    existing.resolutionNote = undefined;
    if (input.message) existing.message = input.message.slice(0, 500);
    if (input.httpStatus) existing.httpStatus = input.httpStatus;
    if (input.title && !existing.title) existing.title = input.title.slice(0, 240);
    if (input.fileName && !existing.fileName) existing.fileName = input.fileName.slice(0, 240);
    if (input.recordId && !existing.recordId) existing.recordId = input.recordId.slice(0, 128);
    if (input.sourceType && (existing.sourceType === 'unknown' || !existing.sourceType)) {
      existing.sourceType = input.sourceType;
    }
    if (input.boardId && !existing.boardId) existing.boardId = input.boardId;
    if (input.classLevel && !existing.classLevel) existing.classLevel = input.classLevel;
    if (input.subjectId && !existing.subjectId) existing.subjectId = input.subjectId;
    existing.fixHint = describePdfErrorFixHint(input.code);
    persistState(state);
    return existing;
  }

  const created: PdfErrorAlert = {
    id,
    assetId: cleanAssetId || 'unknown',
    code: input.code,
    message: (input.message || 'PDF failed to load.').slice(0, 500),
    fixHint: describePdfErrorFixHint(input.code),
    status: 'open',
    hitCount: 1,
    sourceType: input.sourceType ?? 'unknown',
    recordId: input.recordId?.slice(0, 128),
    title: input.title?.slice(0, 240),
    fileName: input.fileName?.slice(0, 240),
    boardId: input.boardId,
    classLevel: input.classLevel,
    subjectId: input.subjectId,
    httpStatus: input.httpStatus,
    reportedBy: input.reportedBy,
    firstSeenAt: now,
    lastSeenAt: now,
  };
  state.alerts.unshift(created);
  persistState(state);
  return created;
}

export function listPdfErrorAlerts(filter?: 'all' | 'open' | 'resolved'): {
  alerts: PdfErrorAlert[];
  summary: PdfErrorSummary;
} {
  const state = readState();
  const sorted = [...state.alerts].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    return b.lastSeenAt.localeCompare(a.lastSeenAt);
  });
  const openCount = sorted.filter((a) => a.status === 'open').length;
  const resolvedCount = sorted.length - openCount;
  const totalHits = sorted.reduce((sum, a) => sum + (a.status === 'open' ? a.hitCount : 0), 0);

  const alerts =
    filter === 'open'
      ? sorted.filter((a) => a.status === 'open')
      : filter === 'resolved'
      ? sorted.filter((a) => a.status === 'resolved')
      : sorted;

  return {
    alerts,
    summary: {
      openCount,
      resolvedCount,
      totalHits,
      lastScanAt: state.lastScanAt,
    },
  };
}

export function getPdfErrorAlertById(id: string): PdfErrorAlert | null {
  const state = readState();
  return state.alerts.find((a) => a.id === id) ?? null;
}

export function resolvePdfErrorAlert(
  id: string,
  resolvedByUid?: string,
  note?: string
): PdfErrorAlert | null {
  const state = readState();
  const alert = state.alerts.find((a) => a.id === id);
  if (!alert) return null;
  alert.status = 'resolved';
  alert.resolvedAt = new Date().toISOString();
  alert.resolvedByUid = resolvedByUid;
  alert.resolutionNote = note?.slice(0, 300);
  persistState(state);
  return alert;
}

export function resolveAlertsForAsset(
  assetId: string,
  resolvedByUid?: string,
  note?: string
): number {
  const state = readState();
  let count = 0;
  const now = new Date().toISOString();
  for (const alert of state.alerts) {
    if (alert.assetId === assetId && alert.status === 'open') {
      alert.status = 'resolved';
      alert.resolvedAt = now;
      alert.resolvedByUid = resolvedByUid;
      alert.resolutionNote = note?.slice(0, 300);
      count += 1;
    }
  }
  if (count > 0) persistState(state);
  return count;
}

export function deletePdfErrorAlert(id: string): boolean {
  const state = readState();
  const idx = state.alerts.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  state.alerts.splice(idx, 1);
  persistState(state);
  return true;
}

export function enrichPdfErrorMetadata(
  assetId: string,
  meta: {
    sourceType?: PdfErrorSourceType;
    recordId?: string;
    title?: string;
    fileName?: string;
    boardId?: string;
    classLevel?: number;
    subjectId?: string;
  }
): void {
  const state = readState();
  let changed = false;
  for (const alert of state.alerts) {
    if (alert.assetId !== assetId) continue;
    if (meta.sourceType && (alert.sourceType === 'unknown' || !alert.sourceType)) {
      alert.sourceType = meta.sourceType;
      changed = true;
    }
    if (meta.recordId && !alert.recordId) {
      alert.recordId = meta.recordId;
      changed = true;
    }
    if (meta.title && !alert.title) {
      alert.title = meta.title.slice(0, 240);
      changed = true;
    }
    if (meta.fileName && !alert.fileName) {
      alert.fileName = meta.fileName.slice(0, 240);
      changed = true;
    }
    if (meta.boardId && !alert.boardId) {
      alert.boardId = meta.boardId;
      changed = true;
    }
    if (meta.classLevel && !alert.classLevel) {
      alert.classLevel = meta.classLevel;
      changed = true;
    }
    if (meta.subjectId && !alert.subjectId) {
      alert.subjectId = meta.subjectId;
      changed = true;
    }
  }
  if (changed) persistState(state);
}

export function markPdfHealthScanCompleted(): void {
  const state = readState();
  state.lastScanAt = new Date().toISOString();
  persistState(state);
}

export function getPdfDoctorBotState(): {
  settings: PdfDoctorBotSettings;
  lastRun: PdfDoctorBotRunReport | null;
} {
  const state = readState();
  return {
    settings: { ...state.botSettings },
    lastRun: state.lastBotRun,
  };
}

export function updatePdfDoctorBotSettings(
  patch: Partial<Pick<PdfDoctorBotSettings, 'autoRunOnUpload' | 'autoDeleteUnsolvable' | 'autoClassifyModelPapers'>>
): PdfDoctorBotSettings {
  const state = readState();
  state.botSettings = {
    autoRunOnUpload:
      typeof patch.autoRunOnUpload === 'boolean'
        ? patch.autoRunOnUpload
        : state.botSettings.autoRunOnUpload,
    autoDeleteUnsolvable:
      typeof patch.autoDeleteUnsolvable === 'boolean'
        ? patch.autoDeleteUnsolvable
        : state.botSettings.autoDeleteUnsolvable,
    autoClassifyModelPapers:
      typeof patch.autoClassifyModelPapers === 'boolean'
        ? patch.autoClassifyModelPapers
        : state.botSettings.autoClassifyModelPapers,
    updatedAt: new Date().toISOString(),
  };
  persistState(state);
  return { ...state.botSettings };
}

export function savePdfDoctorBotRunReport(report: PdfDoctorBotRunReport): PdfDoctorBotRunReport {
  const state = readState();
  state.lastBotRun = {
    ...report,
    actions: report.actions.slice(0, 150),
  };
  state.lastScanAt = report.ranAt;
  persistState(state);
  return state.lastBotRun;
}

