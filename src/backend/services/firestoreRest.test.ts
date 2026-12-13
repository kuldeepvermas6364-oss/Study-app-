import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRunQueryBody,
  firestoreListCollection,
  getFirestoreBaseUrl,
} from './firestoreRest.ts';

test('buildRunQueryBody creates unfiltered structuredQuery with __name__ ordering', () => {
  const body = buildRunQueryBody({ collectionName: 'boards', limit: 250 });
  assert.deepEqual(body, {
    structuredQuery: {
      from: [{ collectionId: 'boards' }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: 250,
    },
  });
});

test('buildRunQueryBody supports single fieldFilter, compositeFilter, and startAfter cursor', () => {
  const single = buildRunQueryBody({
    collectionName: 'student_progress',
    where: { fieldPath: 'studentId', value: 'uid-123' },
  });
  assert.deepEqual((single.structuredQuery as Record<string, unknown>).where, {
    fieldFilter: {
      field: { fieldPath: 'studentId' },
      op: 'EQUAL',
      value: { stringValue: 'uid-123' },
    },
  });

  const composite = buildRunQueryBody({
    collectionName: 'notes',
    where: [
      { fieldPath: 'boardId', value: 'board-cbse' },
      { fieldPath: 'classLevel', value: 12 },
    ],
    startAfterDocName:
      'projects/demo/databases/(default)/documents/notes/note-10',
  });

  assert.deepEqual((composite.structuredQuery as Record<string, unknown>).where, {
    compositeFilter: {
      op: 'AND',
      filters: [
        {
          fieldFilter: {
            field: { fieldPath: 'boardId' },
            op: 'EQUAL',
            value: { stringValue: 'board-cbse' },
          },
        },
        {
          fieldFilter: {
            field: { fieldPath: 'classLevel' },
            op: 'EQUAL',
            value: { integerValue: '12' },
          },
        },
      ],
    },
  });

  assert.deepEqual((composite.structuredQuery as Record<string, unknown>).startAt, {
    values: [
      {
        referenceValue:
          'projects/demo/databases/(default)/documents/notes/note-10',
      },
    ],
    before: false,
  });
});

test('firestoreListCollection calls POST :runQuery and handles empty readTime rows and pagination', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method?: string; auth?: string; body: Record<string, unknown> }> = [];
  const baseUrl = getFirestoreBaseUrl();
  const expectedUrl = `${baseUrl.replace(/\/documents$/, '')}/documents:runQuery`;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method,
      auth: headers.Authorization,
      body,
    });

    if (calls.length === 1) {
      return new Response(
        JSON.stringify([
          {
            document: {
              name: `${baseUrl}/boards/board-bihar`,
              fields: {
                id: { stringValue: 'board-bihar' },
                code: { stringValue: 'BIHAR' },
              },
            },
          },
          {
            document: {
              name: `${baseUrl}/boards/board-cbse`,
              fields: {
                id: { stringValue: 'board-cbse' },
                code: { stringValue: 'CBSE' },
              },
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify([
        {
          readTime: '2026-12-13T13:50:00Z',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const items = await firestoreListCollection<{ id: string; code: string }>(
      'boards',
      'test-token-123',
      { pageSize: 2, maxPages: 5 }
    );

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, expectedUrl);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].auth, 'Bearer test-token-123');
    assert.deepEqual(
      (calls[1].body.structuredQuery as Record<string, unknown>).startAt,
      {
        values: [{ referenceValue: `${baseUrl}/boards/board-cbse` }],
        before: false,
      }
    );
    assert.deepEqual(items, [
      { id: 'board-bihar', code: 'BIHAR' },
      { id: 'board-cbse', code: 'CBSE' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('firestoreListCollection propagates non-OK HTTP status clearly', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('{"error":{"code":403,"status":"PERMISSION_DENIED"}}', {
      status: 403,
    })) as typeof fetch;

  try {
    await assert.rejects(
      () => firestoreListCollection('notes', 'bad-token'),
      /Firestore list notes failed \(403\)/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
