import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  fetchPdfBytesFast,
  getCachedPdfBytes,
  invalidateCachedPdf,
  loadPdfAnnotations,
  savePdfAnnotations,
} from '../../services/pdfFastCache.ts';
import { filesRouter } from './files.ts';

function startTestApp() {
  const app = express();
  app.use('/api/files', filesRouter);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}

test('filesRouter blocks unauthenticated PYQ/PDF downloads with 401 SIGN_UP_REQUIRED', async () => {
  const { server, baseUrl } = await startTestApp();
  try {
    const res1 = await fetch(`${baseUrl}/api/files/ast-pdf-i56spf?download=1`);
    assert.equal(res1.status, 401);
    const body1 = (await res1.json()) as { code?: string; error?: string };
    assert.equal(body1.code, 'SIGN_UP_REQUIRED');
    assert.ok(body1.error && body1.error.length > 0);

    const res2 = await fetch(`${baseUrl}/api/files/ast-pdf-i56spf?download=true`);
    assert.equal(res2.status, 401);
    const body2 = (await res2.json()) as { code?: string };
    assert.equal(body2.code, 'SIGN_UP_REQUIRED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('filesRouter rejects malformed asset ids with 400', async () => {
  const { server, baseUrl } = await startTestApp();
  try {
    const res = await fetch(`${baseUrl}/api/files/..bad!id`);
    assert.equal(res.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('pdfFastCache deduplicates in-flight fetches, hits LRU cache, and invalidates', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const payload = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF

  globalThis.fetch = (async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(payload, {
      status: 200,
      headers: { 'content-type': 'application/pdf', 'content-length': String(payload.byteLength) },
    });
  }) as typeof fetch;

  try {
    invalidateCachedPdf('ast-test-cache-1');
    const [a, b] = await Promise.all([
      fetchPdfBytesFast({ assetId: 'ast-test-cache-1' }),
      fetchPdfBytesFast({ assetId: 'ast-test-cache-1' }),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.bytes.byteLength, 4);
    assert.equal(b.bytes.byteLength, 4);

    // Second call must hit in-memory LRU cache without calling fetch
    const c = await fetchPdfBytesFast({ assetId: 'ast-test-cache-1' });
    assert.equal(c.fromCache, true);
    assert.equal(calls, 1);
    assert.ok(getCachedPdfBytes('ast-test-cache-1'));

    invalidateCachedPdf('ast-test-cache-1');
    assert.equal(getCachedPdfBytes('ast-test-cache-1'), null);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateCachedPdf('ast-test-cache-1');
  }
});

test('pdfFastCache annotation helpers safely handle SSR/missing window', () => {
  // In Node without window, load/save must be safe no-ops
  savePdfAnnotations('ast-ssr-test', {
    1: [{ id: 'n1', kind: 'note', x: 0.2, y: 0.3, text: 'Important', color: '#f59e0b' }],
  });
  const loaded = loadPdfAnnotations('ast-ssr-test');
  assert.deepEqual(loaded, {});
});
