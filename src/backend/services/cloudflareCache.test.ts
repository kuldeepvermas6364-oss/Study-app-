import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CF_SCHEMA_VERSION,
  __resetCloudflareCacheForTests,
  __setCloudflareCacheEnabledForTests,
  buildPublicCollectionCacheKey,
  deleteCloudflarePublicCacheKey,
  getCloudflareCacheStats,
  getCloudflarePublicCache,
  getPublicKeysForScopes,
  invalidateCloudflareCacheScopes,
  isValidPublicCacheKey,
  probeCloudflareWorkerHealth,
  putCloudflarePublicCache,
} from './cloudflareCache.ts';
import { getFirestoreBaseUrl } from './firestoreRest.ts';
import {
  __resetSharedCachesForTests,
  getPublishedCollectionCached,
} from './publishedContentCache.ts';
import { __resetQuotaTrackerForTests } from './quotaTracker.ts';

test('strict allowlist blocks private collections and invalid cache keys', () => {
  assert.equal(buildPublicCollectionCacheKey('boards'), 'pub:v1:col:boards:published');
  assert.equal(buildPublicCollectionCacheKey('pyqs', true), 'pub:v1:col:pyqs:verified');
  assert.equal(buildPublicCollectionCacheKey('question_papers', true), 'pub:v1:col:question_papers:verified');

  // Private / user-specific / admin / binary chunk collections MUST be rejected
  assert.equal(buildPublicCollectionCacheKey('students'), null);
  assert.equal(buildPublicCollectionCacheKey('bookmarks'), null);
  assert.equal(buildPublicCollectionCacheKey('student_progress'), null);
  assert.equal(buildPublicCollectionCacheKey('test_attempts'), null);
  assert.equal(buildPublicCollectionCacheKey('admins'), null);
  assert.equal(buildPublicCollectionCacheKey('uploaded_assets_chunks'), null);
  assert.equal(buildPublicCollectionCacheKey('search_analytics'), null);

  assert.equal(isValidPublicCacheKey('pub:v1:col:boards:published'), true);
  assert.equal(isValidPublicCacheKey('private:uid-123:bookmarks'), false);
  assert.equal(isValidPublicCacheKey('pub:v1:../admin/secret'), false);
  assert.equal(isValidPublicCacheKey('pub:v1:bad key with spaces'), false);
});

test('Cloudflare cache handles hit, miss cooldown, expiry, and version mismatch', async () => {
  __resetCloudflareCacheForTests();
  __setCloudflareCacheEnabledForTests(true);
  const originalFetch = globalThis.fetch;
  const origUrl = process.env.CLOUDFLARE_CACHE_URL;
  process.env.CLOUDFLARE_CACHE_URL = 'https://cache.example.test';

  let mode: 'hit' | 'miss' | 'expired' | 'stale_version' = 'hit';
  let cfGetCalls = 0;

  globalThis.fetch = (async () => {
    cfGetCalls += 1;
    if (mode === 'miss') {
      return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    }
    const now = Date.now();
    const expiresAt =
      mode === 'expired'
        ? new Date(now - 60_000).toISOString()
        : new Date(now + 60_000).toISOString();
    return new Response(
      JSON.stringify({
        schemaVersion: CF_SCHEMA_VERSION,
        key: 'pub:v1:col:boards:published',
        scope: 'curriculum',
        cachedAt: new Date(now).toISOString(),
        expiresAt,
        version: mode === 'stale_version' ? 1 : 2,
        data: [{ id: 'board-up', name: 'UP Board' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    // Cache hit with valid envelope & matching version
    const hit = await getCloudflarePublicCache<Array<{ id: string; name: string }>>({
      key: 'pub:v1:col:boards:published',
      scope: 'curriculum',
      expectedVersion: 2,
    });
    assert.ok(hit);
    assert.equal(hit.data[0].id, 'board-up');

    // Expired envelope treated as miss
    mode = 'expired';
    const expired = await getCloudflarePublicCache({
      key: 'pub:v1:col:boards:published',
      scope: 'curriculum',
    });
    assert.equal(expired, null);

    // Version mismatch treated as miss
    mode = 'stale_version';
    const stale = await getCloudflarePublicCache({
      key: 'pub:v1:col:boards:published',
      scope: 'curriculum',
      expectedVersion: 2,
    });
    assert.equal(stale, null);

    // 404 miss triggers cooldown so immediate repeat doesn't hammer Worker
    mode = 'miss';
    const callsBeforeMiss = cfGetCalls;
    assert.equal(
      await getCloudflarePublicCache({ key: 'pub:v1:col:boards:published', scope: 'curriculum' }),
      null
    );
    assert.equal(
      await getCloudflarePublicCache({ key: 'pub:v1:col:boards:published', scope: 'curriculum' }),
      null
    );
    assert.equal(cfGetCalls, callsBeforeMiss + 1);

    const stats = getCloudflareCacheStats();
    assert.equal(stats.hits, 1);
    assert.equal(stats.misses, 4);
  } finally {
    globalThis.fetch = originalFetch;
    __setCloudflareCacheEnabledForTests(null);
    if (origUrl === undefined) delete process.env.CLOUDFLARE_CACHE_URL;
    else process.env.CLOUDFLARE_CACHE_URL = origUrl;
  }
});

test('admin PUT/DELETE require server-side token and handle 401/503 rejection cleanly', async () => {
  __resetCloudflareCacheForTests();
  __setCloudflareCacheEnabledForTests(true);
  const originalFetch = globalThis.fetch;
  const origUrl = process.env.CLOUDFLARE_CACHE_URL;
  const origToken = process.env.ADMIN_CACHE_TOKEN;
  process.env.CLOUDFLARE_CACHE_URL = 'https://cache.example.test';
  delete process.env.ADMIN_CACHE_TOKEN;

  const seenRequests: Array<{ url: string; method: string; auth?: string }> = [];
  let responseStatus = 200;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seenRequests.push({ url, method, auth: headers.Authorization });
    return new Response(JSON.stringify({ ok: responseStatus < 400 }), { status: responseStatus });
  }) as typeof fetch;

  try {
    // Missing token safely skips write & delete with zero outbound requests
    const skipWrite = await putCloudflarePublicCache({
      key: 'pub:v1:col:boards:published',
      scope: 'curriculum',
      data: [],
      ttlSeconds: 300,
    });
    assert.equal(skipWrite.ok, false);
    assert.equal(skipWrite.skipped, true);
    assert.equal(seenRequests.length, 0);

    // Configured token sends Bearer header strictly from server env
    process.env.ADMIN_CACHE_TOKEN = 'test-server-secret-token-12345';
    const okWrite = await putCloudflarePublicCache({
      key: 'pub:v1:col:boards:published',
      scope: 'curriculum',
      data: [{ id: 'board-up' }],
      ttlSeconds: 300,
    });
    assert.equal(okWrite.ok, true);
    assert.equal(seenRequests[0].method, 'PUT');
    assert.equal(seenRequests[0].auth, 'Bearer test-server-secret-token-12345');

    // Unauthorized rejection (401) returns ok:false cleanly & increments failure metric
    responseStatus = 401;
    const unauth = await deleteCloudflarePublicCacheKey('pub:v1:col:boards:published', 'curriculum');
    assert.equal(unauth.ok, false);
    assert.equal(unauth.status, 401);

    // Scope invalidation deletes matching keys including search catalog
    responseStatus = 200;
    const inv = await invalidateCloudflareCacheScopes(['adControls']);
    assert.ok(inv.attempted >= 2);
    assert.equal(inv.succeeded, inv.attempted);
    assert.ok(getPublicKeysForScopes(['pyq']).includes('pub:v1:col:pyqs:verified'));
    assert.ok(getPublicKeysForScopes(['pyq']).includes('pub:v1:catalog:search_index'));

    const stats = getCloudflareCacheStats();
    assert.equal(stats.writeSkipped, 1);
    assert.equal(stats.writeSuccesses, 1);
    assert.equal(stats.deleteFailures, 1);
    assert.equal(stats.deleteSuccesses, inv.attempted);
  } finally {
    globalThis.fetch = originalFetch;
    __setCloudflareCacheEnabledForTests(null);
    if (origUrl === undefined) delete process.env.CLOUDFLARE_CACHE_URL;
    else process.env.CLOUDFLARE_CACHE_URL = origUrl;
    if (origToken === undefined) delete process.env.ADMIN_CACHE_TOKEN;
    else process.env.ADMIN_CACHE_TOKEN = origToken;
  }
});

test('publishedContentCache reads Cloudflare first, coalesces simultaneous misses, and strips authenticated assets before KV write', async () => {
  __resetQuotaTrackerForTests();
  __resetSharedCachesForTests();
  __resetCloudflareCacheForTests();
  __setCloudflareCacheEnabledForTests(true);

  const originalFetch = globalThis.fetch;
  const origUrl = process.env.CLOUDFLARE_CACHE_URL;
  const origToken = process.env.ADMIN_CACHE_TOKEN;
  process.env.CLOUDFLARE_CACHE_URL = 'https://cache.example.test';
  process.env.ADMIN_CACHE_TOKEN = 'test-server-secret-token-12345';

  const baseUrl = getFirestoreBaseUrl();
  let cfGetCount = 0;
  let firestoreCount = 0;
  const putPayloads: Array<{ url: string; body: { data: Array<{ id: string; accessLevel?: string }> } }> = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.startsWith('https://cache.example.test/v1/public/')) {
      cfGetCount += 1;
      await new Promise((r) => setTimeout(r, 10));
      return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    }
    if (url.startsWith('https://cache.example.test/v1/admin/') && method === 'PUT') {
      putPayloads.push({ url, body: JSON.parse(String(init?.body || '{}')) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes(':runQuery')) {
      firestoreCount += 1;
      await new Promise((r) => setTimeout(r, 10));
      return new Response(
        JSON.stringify([
          {
            document: {
              name: `${baseUrl}/uploaded_assets/asset-pub`,
              fields: {
                id: { stringValue: 'asset-pub' },
                accessLevel: { stringValue: 'public' },
                status: { stringValue: 'published' },
              },
            },
          },
          {
            document: {
              name: `${baseUrl}/uploaded_assets/asset-auth`,
              fields: {
                id: { stringValue: 'asset-auth' },
                accessLevel: { stringValue: 'authenticated' },
                status: { stringValue: 'published' },
              },
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    // 4 simultaneous misses share ONE CF read + ONE Firestore query
    await Promise.all([
      getPublishedCollectionCached('uploaded_assets'),
      getPublishedCollectionCached('uploaded_assets'),
      getPublishedCollectionCached('uploaded_assets'),
      getPublishedCollectionCached('uploaded_assets'),
    ]);

    // Allow async fire-and-forget PUT to settle
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(cfGetCount, 1);
    assert.equal(firestoreCount, 1);
    assert.equal(putPayloads.length, 1);
    assert.equal(putPayloads[0].body.data.length, 1);
    assert.equal(putPayloads[0].body.data[0].id, 'asset-pub');
  } finally {
    globalThis.fetch = originalFetch;
    __setCloudflareCacheEnabledForTests(null);
    if (origUrl === undefined) delete process.env.CLOUDFLARE_CACHE_URL;
    else process.env.CLOUDFLARE_CACHE_URL = origUrl;
    if (origToken === undefined) delete process.env.ADMIN_CACHE_TOKEN;
    else process.env.ADMIN_CACHE_TOKEN = origToken;
  }
});

test('probeCloudflareWorkerHealth parses Worker health metadata safely', async () => {
  __resetCloudflareCacheForTests();
  __setCloudflareCacheEnabledForTests(true);
  const originalFetch = globalThis.fetch;
  const origUrl = process.env.CLOUDFLARE_CACHE_URL;
  process.env.CLOUDFLARE_CACHE_URL = 'https://cache.example.test';

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        service: 'vidyasetu-public-cache',
        version: 2,
        edgeCache: true,
        writeConfigured: false,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const health = await probeCloudflareWorkerHealth(true);
    assert.ok(health);
    assert.equal(health.reachable, true);
    assert.equal(health.version, 2);
    assert.equal(health.edgeCache, true);
    assert.equal(health.writeConfigured, false);
  } finally {
    globalThis.fetch = originalFetch;
    __setCloudflareCacheEnabledForTests(null);
    if (origUrl === undefined) delete process.env.CLOUDFLARE_CACHE_URL;
    else process.env.CLOUDFLARE_CACHE_URL = origUrl;
  }
});
