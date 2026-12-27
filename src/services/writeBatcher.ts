/**
 * Client-Side Write Batcher & Dirty-Check Queue
 * Coalesces rapid student writes (progress, history, video/PDF checkpoints),
 * skips unchanged no-op payloads, and flushes safely on debounce, tab hide, or exit.
 */

interface PendingWriteEntry {
  key: string;
  fingerprint: string;
  execute: () => Promise<void>;
  timerId: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_DEBOUNCE_MS = 10_000;

const lastPersistedFingerprints = new Map<string, string>();
const pendingWrites = new Map<string, PendingWriteEntry>();
let lifecycleListenersAttached = false;

function stableFingerprint(payload: unknown): string {
  try {
    if (payload === null || typeof payload !== 'object') return String(payload);
    const sorted = Object.keys(payload as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = (payload as Record<string, unknown>)[key];
        return acc;
      }, {});
    return JSON.stringify(sorted);
  } catch {
    return String(Date.now());
  }
}

function attachLifecycleFlushListeners(): void {
  if (lifecycleListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  lifecycleListenersAttached = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushAllPendingWrites();
    }
  });
  window.addEventListener('pagehide', () => {
    void flushAllPendingWrites();
  });
}

/**
 * Schedules a debounced, dirty-checked write.
 * Returns 'skipped' if identical to the last persisted/queued payload, otherwise 'queued'.
 */
export function enqueueCoalescedWrite(params: {
  key: string;
  payload: unknown;
  execute: () => Promise<void>;
  debounceMs?: number;
}): 'skipped' | 'queued' {
  attachLifecycleFlushListeners();

  const fingerprint = stableFingerprint(params.payload);
  const lastSaved = lastPersistedFingerprints.get(params.key);
  const existing = pendingWrites.get(params.key);

  if (lastSaved === fingerprint && !existing) {
    return 'skipped';
  }
  if (existing && existing.fingerprint === fingerprint) {
    return 'skipped';
  }

  if (existing?.timerId) {
    clearTimeout(existing.timerId);
  }

  const delay = Math.max(1_000, params.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  const timerId = setTimeout(() => {
    void flushPendingWrite(params.key);
  }, delay);

  pendingWrites.set(params.key, {
    key: params.key,
    fingerprint,
    execute: params.execute,
    timerId,
  });

  return 'queued';
}

export async function flushPendingWrite(key: string): Promise<boolean> {
  const entry = pendingWrites.get(key);
  if (!entry) return false;
  if (entry.timerId) {
    clearTimeout(entry.timerId);
  }
  pendingWrites.delete(key);

  try {
    await entry.execute();
    lastPersistedFingerprints.set(key, entry.fingerprint);
    return true;
  } catch {
    return false;
  }
}

export async function flushAllPendingWrites(): Promise<number> {
  const keys = Array.from(pendingWrites.keys());
  let flushed = 0;
  await Promise.all(
    keys.map(async (k) => {
      const ok = await flushPendingWrite(k);
      if (ok) flushed += 1;
    })
  );
  return flushed;
}

export function getPendingWriteCount(): number {
  return pendingWrites.size;
}

export function __resetWriteBatcherForTests(): void {
  for (const entry of pendingWrites.values()) {
    if (entry.timerId) clearTimeout(entry.timerId);
  }
  pendingWrites.clear();
  lastPersistedFingerprints.clear();
}
