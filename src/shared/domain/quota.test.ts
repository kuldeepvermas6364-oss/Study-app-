import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampListPageLimit,
  computeQuotaStatus,
  createDefaultContentVersions,
  getPacificDateKey,
  isQuotaErrorLike,
  normalizeContentVersions,
} from './quota.ts';
import {
  __resetQuotaTrackerForTests,
  getQuotaUsageSnapshot,
  record429Hit,
  recordCacheHit,
  recordReadOp,
  recordSkippedWrite,
  recordWriteOp,
  runSingleFlight,
} from '../../backend/services/quotaTracker.ts';
import {
  __resetWriteBatcherForTests,
  enqueueCoalescedWrite,
  flushAllPendingWrites,
  getPendingWriteCount,
} from '../../services/writeBatcher.ts';

test('quota domain helpers classify status, Pacific date, 429 errors, and page limits accurately', () => {
  assert.match(getPacificDateKey(new Date('2026-12-27T07:30:00Z')), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(computeQuotaStatus({ readOps: 1000, writeOps: 500, quota429Hits: 0 }), 'nominal');
  assert.equal(computeQuotaStatus({ readOps: 38000, writeOps: 500, quota429Hits: 0 }), 'approaching');
  assert.equal(computeQuotaStatus({ readOps: 50000, writeOps: 0, quota429Hits: 0 }), 'reached');
  assert.equal(computeQuotaStatus({ readOps: 10, writeOps: 10, quota429Hits: 1 }), 'reached');

  assert.equal(isQuotaErrorLike(new Error('HTTP 429 Quota exceeded')), true);
  assert.equal(isQuotaErrorLike('RESOURCE_EXHAUSTED'), true);
  assert.equal(isQuotaErrorLike(new Error('Network offline')), false);

  assert.equal(clampListPageLimit(undefined, 20), 20);
  assert.equal(clampListPageLimit(500, 20), 50);
  assert.equal(clampListPageLimit(12, 20), 12);
  assert.equal(clampListPageLimit(-5, 20), 20);

  const normalized = normalizeContentVersions({ curriculumVersion: 4, adControlsVersion: 2 });
  assert.equal(normalized.curriculumVersion, 4);
  assert.equal(normalized.pyqVersion, 1);
  assert.equal(normalized.adControlsVersion, 2);
});

test('quotaTracker counts daily ops, cache hits, skipped writes, 429 hits, and coalesces single-flight calls', async () => {
  __resetQuotaTrackerForTests();
  recordReadOp('curriculum', 9);
  recordWriteOp('ad_controls', 1);
  recordCacheHit('curriculum', 9);
  recordSkippedWrite('history', 3);
  record429Hit('pyq');

  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return 'shared-result';
  };
  const [a, b, c] = await Promise.all([
    runSingleFlight('key-1', loader),
    runSingleFlight('key-1', loader),
    runSingleFlight('key-1', loader),
  ]);
  assert.equal(calls, 1);
  assert.equal(a, 'shared-result');
  assert.equal(b, 'shared-result');
  assert.equal(c, 'shared-result');

  const snap = getQuotaUsageSnapshot(createDefaultContentVersions());
  assert.equal(snap.readOps, 9);
  assert.equal(snap.writeOps, 1);
  assert.equal(snap.cacheHits, 3); // 1 explicit + 2 single-flight coalesced
  assert.equal(snap.estimatedReadsSaved, 11); // 9 + 2
  assert.equal(snap.skippedWrites, 3);
  assert.equal(snap.quota429Hits, 1);
  assert.equal(snap.status, 'reached');
});

test('writeBatcher coalesces rapid updates and skips unchanged payloads', async () => {
  __resetWriteBatcherForTests();
  let executedCount = 0;
  let lastSavedPage = 0;

  assert.equal(
    enqueueCoalescedWrite({
      key: 'pdf:doc-1',
      payload: { page: 1 },
      debounceMs: 60_000,
      execute: async () => {
        executedCount += 1;
        lastSavedPage = 1;
      },
    }),
    'queued'
  );
  // Duplicate payload should be skipped
  assert.equal(
    enqueueCoalescedWrite({
      key: 'pdf:doc-1',
      payload: { page: 1 },
      debounceMs: 60_000,
      execute: async () => {
        executedCount += 1;
      },
    }),
    'skipped'
  );
  // Newer payload replaces pending entry (still 1 pending write)
  assert.equal(
    enqueueCoalescedWrite({
      key: 'pdf:doc-1',
      payload: { page: 4 },
      debounceMs: 60_000,
      execute: async () => {
        executedCount += 1;
        lastSavedPage = 4;
      },
    }),
    'queued'
  );
  assert.equal(getPendingWriteCount(), 1);

  const flushed = await flushAllPendingWrites();
  assert.equal(flushed, 1);
  assert.equal(executedCount, 1);
  assert.equal(lastSavedPage, 4);

  // Re-submitting identical already-persisted payload must be skipped
  assert.equal(
    enqueueCoalescedWrite({
      key: 'pdf:doc-1',
      payload: { page: 4 },
      debounceMs: 60_000,
      execute: async () => {
        executedCount += 1;
      },
    }),
    'skipped'
  );
  assert.equal(getPendingWriteCount(), 0);
});
