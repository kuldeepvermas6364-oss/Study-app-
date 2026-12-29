import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRunQueryBody,
  firestoreQueryPublished,
  getFirestoreBaseUrl,
} from './firestoreRest.ts';
import {
  __setCloudflareCacheEnabledForTests,
} from './cloudflareCache.ts';
import {
  __resetSharedCachesForTests,
  getGlobalSettingsCached,
  getPublishedCollectionCached,
  getPublishedDocCached,
  getStudentProfileDocCached,
  listStudentBookmarksCached,
  setStudentProfileDocCached,
} from './publishedContentCache.ts';
import {
  __resetQuotaTrackerForTests,
  clearAllServerCaches,
  clearServerCachesForScopes,
  estimateEnterpriseReadUnits,
  getQuotaUsageSnapshot,
  registerServerCacheClearer,
} from './quotaTracker.ts';
import {
  __resetStudentProfileStoreForTests,
  updateStudentExtensionAsync,
} from './studentProfileStore.ts';
import {
  __resetTestSessionStoreForTests,
  saveTestSessionAsync,
  updateSessionProgressAsync,
} from './testSessionStore.ts';
import { getCachedContentVersions } from './contentVersionStore.ts';

test('publishedContentCache coalesces concurrent requests, serves warm doc reads at zero cost, and invalidates on clearAllServerCaches', async () => {
  __resetQuotaTrackerForTests();
  __resetSharedCachesForTests();
  __setCloudflareCacheEnabledForTests(false);

  const originalFetch = globalThis.fetch;
  const baseUrl = getFirestoreBaseUrl();
  let fetchCount = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    fetchCount += 1;
    const url = typeof input === 'string' ? input : input.toString();
    await new Promise((r) => setTimeout(r, 15));

    if (url.includes(':runQuery')) {
      return new Response(
        JSON.stringify([
          {
            document: {
              name: `${baseUrl}/boards/board-up`,
              fields: {
                id: { stringValue: 'board-up' },
                name: { stringValue: 'UP Board' },
                status: { stringValue: 'published' },
              },
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        name: `${baseUrl}/app_settings/global`,
        fields: {
          siteName: { stringValue: 'VidyaSetu' },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    // 5 concurrent callers trigger only 1 Firestore runQuery via single-flight
    const results = await Promise.all([
      getPublishedCollectionCached<{ id: string; name: string }>('boards'),
      getPublishedCollectionCached<{ id: string; name: string }>('boards'),
      getPublishedCollectionCached<{ id: string; name: string }>('boards'),
      getPublishedCollectionCached<{ id: string; name: string }>('boards'),
      getPublishedCollectionCached<{ id: string; name: string }>('boards'),
    ]);

    assert.equal(fetchCount, 1);
    for (const r of results) {
      assert.equal(r.length, 1);
      assert.equal(r[0].id, 'board-up');
    }

    // Subsequent doc read resolves from warm collection cache (0 additional fetches)
    const docHit = await getPublishedDocCached<{ id: string; name: string }>('boards', 'board-up');
    assert.equal(docHit?.name, 'UP Board');
    assert.equal(fetchCount, 1);

    // Global settings read once then cached
    const s1 = await getGlobalSettingsCached();
    const s2 = await getGlobalSettingsCached();
    assert.equal(fetchCount, 2);
    assert.equal((s1 as unknown as { siteName?: string })?.siteName, 'VidyaSetu');
    assert.equal((s2 as unknown as { siteName?: string })?.siteName, 'VidyaSetu');

    const snap = getQuotaUsageSnapshot(getCachedContentVersions());
    assert.ok(snap.cacheHits >= 2, 'Expected single-flight & warm cache hits recorded');

    // Clearing server caches forces a fresh fetch next time
    clearAllServerCaches();
    await getPublishedCollectionCached('boards');
    assert.equal(fetchCount, 3);
  } finally {
    globalThis.fetch = originalFetch;
    __setCloudflareCacheEnabledForTests(null);
  }
});

test('firestoreQueryPublished supports extraWhere composite filters and limit for chunk queries', async () => {
  const originalFetch = globalThis.fetch;
  const capturedBodies: Record<string, unknown>[] = [];
  const baseUrl = getFirestoreBaseUrl();

  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    capturedBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
    return new Response(
      JSON.stringify([
        {
          document: {
            name: `${baseUrl}/uploaded_assets_chunks/chunk-0`,
            fields: {
              assetId: { stringValue: 'asset-42' },
              chunkIndex: { integerValue: '0' },
              status: { stringValue: 'published' },
            },
          },
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const chunks = await firestoreQueryPublished<{ assetId: string; chunkIndex: number }>(
      'uploaded_assets_chunks',
      {
        extraWhere: { fieldPath: 'assetId', value: 'asset-42' },
        limit: 200,
      }
    );

    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].assetId, 'asset-42');
    assert.equal(capturedBodies.length, 1);

    const sq = capturedBodies[0].structuredQuery as Record<string, unknown>;
    assert.equal(sq.limit, 200);
    assert.deepEqual(sq.where, {
      compositeFilter: {
        op: 'AND',
        filters: [
          {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          {
            fieldFilter: {
              field: { fieldPath: 'assetId' },
              op: 'EQUAL',
              value: { stringValue: 'asset-42' },
            },
          },
        ],
      },
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('per-UID student caches prevent duplicate reads and write-skip avoids no-op commits', async () => {
  __resetQuotaTrackerForTests();
  __resetSharedCachesForTests();
  __resetStudentProfileStoreForTests();
  __resetTestSessionStoreForTests();

  const originalFetch = globalThis.fetch;
  const baseUrl = getFirestoreBaseUrl();
  let getCalls = 0;
  let commitCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes(':commit')) {
      commitCalls += 1;
      return new Response(JSON.stringify({ writeResults: [{}] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes(':runQuery')) {
      getCalls += 1;
      return new Response(
        JSON.stringify([
          {
            document: {
              name: `${baseUrl}/bookmarks/bmk-1`,
              fields: {
                id: { stringValue: 'bmk-1' },
                studentId: { stringValue: 'uid-stu-1' },
                title: { stringValue: 'Physics Ch 1' },
              },
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    getCalls += 1;
    if (url.includes('/student_extensions/')) {
      return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        name: `${baseUrl}/students/uid-stu-1`,
        fields: {
          uid: { stringValue: 'uid-stu-1' },
          fullName: { stringValue: 'Aarav' },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    // Student profile & bookmarks hit cache on repeat calls
    const p1 = await getStudentProfileDocCached('uid-stu-1', 'tok-1');
    const p2 = await getStudentProfileDocCached('uid-stu-1', 'tok-1');
    assert.equal(p1?.fullName, 'Aarav');
    assert.equal(p2?.fullName, 'Aarav');

    await listStudentBookmarksCached('uid-stu-1', 'tok-1');
    await listStudentBookmarksCached('uid-stu-1', 'tok-1');
    assert.equal(getCalls, 2);

    setStudentProfileDocCached('uid-stu-1', {
      uid: 'uid-stu-1',
      fullName: 'Aarav Updated',
      email: 'a@example.com',
      preferredMode: 'normal',
      boardId: 'board-up',
      classLevel: 12,
      streamId: '',
      accountStatus: 'active',
      createdAt: '',
      updatedAt: '',
    });
    const p3 = await getStudentProfileDocCached('uid-stu-1', 'tok-1');
    assert.equal(p3?.fullName, 'Aarav Updated');

    // Extension write + identical repeat write should skip second commit
    await updateStudentExtensionAsync('uid-stu-1', { username: 'aarav_up' }, 'tok-1');
    const commitsAfterFirst = commitCalls;
    await updateStudentExtensionAsync('uid-stu-1', { username: 'aarav_up' }, 'tok-1');
    assert.equal(commitCalls, commitsAfterFirst);

    // Test session progress no-op tick skips Firestore commit
    await saveTestSessionAsync(
      {
        sessionId: 'tses-1',
        testId: 'test-1',
        testTitle: 'Mock 1',
        studentId: 'uid-stu-1',
        modeUsed: 'normal',
        languageSelected: 'English',
        startedAt: new Date().toISOString(),
        durationMinutes: 20,
        expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
        questionIdsOrder: ['q1'],
        optionOrdersByQuestionId: {},
        responsesByQuestionId: {},
        currentQuestionIndex: 0,
        status: 'in_progress',
        updatedAt: new Date().toISOString(),
      },
      'tok-1'
    );
    const commitsBeforeProgress = commitCalls;
    await updateSessionProgressAsync(
      {
        sessionId: 'tses-1',
        studentId: 'uid-stu-1',
        responses: [{ questionId: 'q1', selectedOptionIndex: 2 }],
        currentQuestionIndex: 0,
      },
      'tok-1'
    );
    assert.equal(commitCalls, commitsBeforeProgress + 1);

    // Repeating exact same response & index skips commit
    await updateSessionProgressAsync(
      {
        sessionId: 'tses-1',
        studentId: 'uid-stu-1',
        responses: [{ questionId: 'q1', selectedOptionIndex: 2 }],
        currentQuestionIndex: 0,
      },
      'tok-1'
    );
    assert.equal(commitCalls, commitsBeforeProgress + 1);

    const finalSnap = getQuotaUsageSnapshot(getCachedContentVersions());
    assert.ok(finalSnap.skippedWrites >= 2, 'Expected skipped writes tracked for no-op updates');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('scoped cache invalidation leaves unrelated caches warm', () => {
  let authClears = 0;
  let mediaClears = 0;
  let adClears = 0;
  registerServerCacheClearer(() => {
    authClears += 1;
  }, ['auth']);
  registerServerCacheClearer(() => {
    mediaClears += 1;
  }, ['media']);
  registerServerCacheClearer(() => {
    adClears += 1;
  }, ['adControls']);

  clearServerCachesForScopes(['adControls']);
  assert.equal(adClears, 1);
  assert.equal(mediaClears, 0);
  assert.equal(authClears, 0);

  clearServerCachesForScopes(['media']);
  assert.equal(mediaClears, 1);
  assert.equal(authClears, 0);
});

test('buildRunQueryBody supports selectFields projection and Enterprise 4 KiB read estimation', () => {
  const body = buildRunQueryBody({
    collectionName: 'uploaded_assets_chunks',
    where: { fieldPath: 'assetId', value: 'asset-99' },
    selectFields: ['id', 'assetId'],
    limit: 50,
  });
  const sq = body.structuredQuery as Record<string, unknown>;
  assert.deepEqual(sq.select, {
    fields: [{ fieldPath: 'id' }, { fieldPath: 'assetId' }],
  });

  assert.equal(estimateEnterpriseReadUnits(1, 512), 1);
  assert.equal(estimateEnterpriseReadUnits(1, 8192), 2);
  assert.equal(estimateEnterpriseReadUnits(1, 650_000), 159);
  assert.equal(estimateEnterpriseReadUnits(10, 4096), 10);
});

