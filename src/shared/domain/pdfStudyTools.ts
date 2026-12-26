/**
 * Pure Domain Helpers & Safe Local Persistence for the PDF Study Workspace:
 * - Per-PDF, per-page personal scratchpad notes
 * - Pomodoro & custom study timer presets, formatting, and Web Audio chime
 * - Viewport-clamped draggable floating mini-timer coordinates
 * - Safe crop rectangle normalization from pointer coordinates
 */

export interface PdfPageNote {
  pageNumber: number;
  text: string;
  updatedAt: string;
}

export type PdfTimerPhase = 'focus' | 'break';

export interface PdfTimerSettings {
  focusMinutes: number;
  breakMinutes: number;
  completedSessions: number;
  soundEnabled: boolean;
}

export interface PdfFloatingPosition {
  x: number;
  y: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_PDF_TIMER_SETTINGS: PdfTimerSettings = {
  focusMinutes: 25,
  breakMinutes: 5,
  completedSessions: 0,
  soundEnabled: true,
};

export const PDF_TIMER_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  focusMinutes: number;
  breakMinutes: number;
}> = [
  { id: 'sprint', label: '15 / 3', focusMinutes: 15, breakMinutes: 3 },
  { id: 'pomodoro', label: '25 / 5', focusMinutes: 25, breakMinutes: 5 },
  { id: 'deep', label: '50 / 10', focusMinutes: 50, breakMinutes: 10 },
];

const NOTES_PREFIX = 'vidyasetu_pdf_notes_v1_';
const TIMER_STORAGE_KEY = 'vidyasetu_pdf_timer_v1';
const PILL_POS_KEY = 'vidyasetu_pdf_pill_pos_v1';

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function loadPdfPageNotes(assetId: string): Record<number, PdfPageNote> {
  if (!assetId || !hasLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(`${NOTES_PREFIX}${assetId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<number, PdfPageNote> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const pageNum = Number(k);
      if (!Number.isInteger(pageNum) || pageNum < 1) continue;
      if (!v || typeof v !== 'object') continue;
      const entry = v as Partial<PdfPageNote>;
      if (typeof entry.text === 'string' && entry.text.trim().length > 0) {
        result[pageNum] = {
          pageNumber: pageNum,
          text: entry.text,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function savePdfPageNote(
  assetId: string,
  pageNumber: number,
  text: string
): Record<number, PdfPageNote> {
  const existing = loadPdfPageNotes(assetId);
  const next = { ...existing };
  if (text.trim().length === 0) {
    delete next[pageNumber];
  } else {
    next[pageNumber] = {
      pageNumber,
      text: text.slice(0, 6000),
      updatedAt: new Date().toISOString(),
    };
  }
  if (assetId && hasLocalStorage()) {
    try {
      window.localStorage.setItem(`${NOTES_PREFIX}${assetId}`, JSON.stringify(next));
    } catch {
      // Quota or privacy mode — ignore gracefully
    }
  }
  return next;
}

export function listAnnotatedPages(notesMap: Record<number, PdfPageNote>): PdfPageNote[] {
  return Object.values(notesMap)
    .filter((n) => n.text.trim().length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber);
}

export function clampTimerMinutes(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(180, Math.round(value)));
}

export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function loadPdfTimerSettings(): PdfTimerSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_PDF_TIMER_SETTINGS };
  try {
    const raw = window.localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PDF_TIMER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PdfTimerSettings>;
    return {
      focusMinutes: clampTimerMinutes(Number(parsed.focusMinutes), 25),
      breakMinutes: clampTimerMinutes(Number(parsed.breakMinutes), 5),
      completedSessions:
        typeof parsed.completedSessions === 'number' && parsed.completedSessions >= 0
          ? Math.floor(parsed.completedSessions)
          : 0,
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return { ...DEFAULT_PDF_TIMER_SETTINGS };
  }
}

export function savePdfTimerSettings(settings: PdfTimerSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function clampFloatingPosition(
  pos: PdfFloatingPosition,
  viewportWidth: number,
  viewportHeight: number,
  pillWidth = 176,
  pillHeight = 48,
  margin = 12
): PdfFloatingPosition {
  const maxX = Math.max(margin, viewportWidth - pillWidth - margin);
  const maxY = Math.max(margin + 52, viewportHeight - pillHeight - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(margin + 52, pos.y))),
  };
}

export function loadFloatingPillPosition(
  viewportWidth: number,
  viewportHeight: number
): PdfFloatingPosition {
  const defaultPos: PdfFloatingPosition = {
    x: viewportWidth - 196,
    y: viewportHeight - 132,
  };
  if (!hasLocalStorage()) {
    return clampFloatingPosition(defaultPos, viewportWidth, viewportHeight);
  }
  try {
    const raw = window.localStorage.getItem(PILL_POS_KEY);
    if (!raw) return clampFloatingPosition(defaultPos, viewportWidth, viewportHeight);
    const parsed = JSON.parse(raw) as Partial<PdfFloatingPosition>;
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') {
      return clampFloatingPosition(defaultPos, viewportWidth, viewportHeight);
    }
    return clampFloatingPosition({ x: parsed.x, y: parsed.y }, viewportWidth, viewportHeight);
  } catch {
    return clampFloatingPosition(defaultPos, viewportWidth, viewportHeight);
  }
}

export function saveFloatingPillPosition(pos: PdfFloatingPosition): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(PILL_POS_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage errors
  }
}

export function normalizeCropRect(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  boundsWidth: number,
  boundsHeight: number
): CropRect {
  const sx = Math.max(0, Math.min(boundsWidth, startX));
  const sy = Math.max(0, Math.min(boundsHeight, startY));
  const ex = Math.max(0, Math.min(boundsWidth, endX));
  const ey = Math.max(0, Math.min(boundsHeight, endY));
  return {
    x: Math.min(sx, ex),
    y: Math.min(sy, ey),
    width: Math.abs(ex - sx),
    height: Math.abs(ey - sy),
  };
}

/**
 * Plays a gentle two-note chime via Web Audio API when a study timer ends.
 * Fails silently on browsers without AudioContext or muted policies.
 */
export function playStudyTimerChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.48);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore autoplay / audio context errors
  }
}
