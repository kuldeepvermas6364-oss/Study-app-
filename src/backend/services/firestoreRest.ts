/**
 * Firestore v1 REST Client for Express / Vercel Serverless Routes
 * Calls Firestore using the caller's Firebase ID Token so Firestore Security Rules
 * enforce authorization in depth alongside server-side route checks.
 */

import fs from 'fs';
import path from 'path';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey?: string;
  storageBucket?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) {
      const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
      const envDbId = process.env.FIREBASE_DATABASE_ID?.trim();
      if (envProjectId && envDbId) {
        cachedConfig = {
          projectId: envProjectId,
          firestoreDatabaseId: envDbId,
          apiKey: process.env.FIREBASE_API_KEY?.trim() || process.env.VITE_FIREBASE_API_KEY?.trim(),
          storageBucket: process.env.STORAGE_BUCKET_NAME,
        };
        return cachedConfig;
      }
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseAppletConfig>;
    if (
      !raw.projectId ||
      raw.projectId === 'remixed-project-id' ||
      !raw.firestoreDatabaseId ||
      raw.firestoreDatabaseId === 'remixed-firestore-database-id'
    ) {
      return null;
    }
    cachedConfig = {
      projectId: raw.projectId,
      firestoreDatabaseId: raw.firestoreDatabaseId,
      apiKey: raw.apiKey,
      storageBucket: process.env.STORAGE_BUCKET_NAME || raw.storageBucket,
    };
    return cachedConfig;
  } catch {
    return null;
  }
}

export function getFirestoreBaseUrl(): string {
  const cfg = getFirebaseConfig();
  if (!cfg) {
    throw new Error('Firebase configuration missing or not provisioned.');
  }
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents`;
}

export function getFirestoreDocResourcePath(collectionName: string, docId: string): string {
  const cfg = getFirebaseConfig();
  if (!cfg) {
    throw new Error('Firebase configuration missing or not provisioned.');
  }
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `projects/${cfg.projectId}/databases/${dbId}/documents/${collectionName}/${docId}`;
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

const TIMESTAMP_FIELD_NAMES = new Set(['createdAt', 'updatedAt', 'submittedAt']);
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function toFirestoreValue(val: unknown, fieldKey?: string): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') {
    if (fieldKey && TIMESTAMP_FIELD_NAMES.has(fieldKey) && ISO_TIMESTAMP_RE.test(val)) {
      return { timestampValue: val };
    }
    return { stringValue: val };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v, k);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function fromFirestoreDocument<T = Record<string, unknown>>(doc: {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

export async function firestoreListCollection<T = Record<string, unknown>>(
  collectionName: string,
  bearerToken?: string
): Promise<T[]> {
  const baseUrl = getFirestoreBaseUrl();
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  const results: T[] = [];
  let pageToken = '';
  for (let page = 0; page < 5; page += 1) {
    const qs = pageToken
      ? `?pageSize=300&pageToken=${encodeURIComponent(pageToken)}`
      : '?pageSize=300';
    const res = await fetch(`${baseUrl}/${collectionName}${qs}`, { headers });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Firestore list ${collectionName} failed (${res.status}): ${text}`);
    }
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
      nextPageToken?: string;
    };
    for (const doc of json.documents ?? []) {
      results.push(fromFirestoreDocument<T>(doc));
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return results;
}

export async function firestoreQueryPublished<T = Record<string, unknown>>(
  collectionName: string,
  options?: { requireVerified?: boolean; bearerToken?: string }
): Promise<T[]> {
  const baseUrl = getFirestoreBaseUrl();
  const parentUrl = baseUrl.replace(/\/documents$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options?.bearerToken) {
    headers.Authorization = `Bearer ${options.bearerToken}`;
  }

  const filters: unknown[] = [
    {
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'EQUAL',
        value: { stringValue: 'published' },
      },
    },
  ];
  if (options?.requireVerified) {
    filters.push({
      fieldFilter: {
        field: { fieldPath: 'verificationStatus' },
        op: 'EQUAL',
        value: { stringValue: 'verified' },
      },
    });
  }

  const where =
    filters.length === 1
      ? filters[0]
      : { compositeFilter: { op: 'AND', filters } };

  const res = await fetch(`${parentUrl}/documents:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        where,
        limit: 300,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore query ${collectionName} failed (${res.status}): ${text}`);
  }

  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
  }>;
  return rows.filter((r) => Boolean(r.document)).map((r) => fromFirestoreDocument<T>(r.document!));
}

export async function firestoreGetDocument<T = Record<string, unknown>>(
  collectionName: string,
  docId: string,
  bearerToken?: string
): Promise<T | null> {
  const baseUrl = getFirestoreBaseUrl();
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const res = await fetch(`${baseUrl}/${collectionName}/${encodeURIComponent(docId)}`, {
    headers,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore get ${collectionName}/${docId} failed (${res.status}): ${text}`);
  }
  const doc = (await res.json()) as {
    name?: string;
    fields?: Record<string, FirestoreRestValue>;
  };
  return fromFirestoreDocument<T>(doc);
}

export async function firestoreCommitDocument(params: {
  collectionName: string;
  docId: string;
  data: Record<string, unknown>;
  isCreate: boolean;
  includeCreatedAtServerTime?: boolean;
  includeUpdatedAtServerTime?: boolean;
  includeSubmittedAtServerTime?: boolean;
  bearerToken: string;
}): Promise<void> {
  const baseUrl = getFirestoreBaseUrl();
  const parentUrl = baseUrl.replace(/\/documents$/, '');
  const docName = getFirestoreDocResourcePath(params.collectionName, params.docId);

  const cleanData = { ...params.data };
  if (params.includeCreatedAtServerTime) delete cleanData.createdAt;
  if (params.includeUpdatedAtServerTime) delete cleanData.updatedAt;
  if (params.includeSubmittedAtServerTime) delete cleanData.submittedAt;

  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(cleanData)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v, k);
    }
  }

  const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [];
  if (params.includeCreatedAtServerTime) {
    updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
  }
  if (params.includeUpdatedAtServerTime) {
    updateTransforms.push({ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' });
  }
  if (params.includeSubmittedAtServerTime) {
    updateTransforms.push({ fieldPath: 'submittedAt', setToServerValue: 'REQUEST_TIME' });
  }

  const writePayload: Record<string, unknown> = {
    update: { name: docName, fields },
    currentDocument: { exists: !params.isCreate },
  };
  if (updateTransforms.length > 0) {
    writePayload.updateTransforms = updateTransforms;
  }

  const res = await fetch(`${parentUrl}/documents:commit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.bearerToken}`,
    },
    body: JSON.stringify({ writes: [writePayload] }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Firestore commit ${params.collectionName}/${params.docId} failed (${res.status}): ${text}`
    );
  }
}

export async function firestoreDeleteDocument(
  collectionName: string,
  docId: string,
  bearerToken: string
): Promise<void> {
  const baseUrl = getFirestoreBaseUrl();
  const res = await fetch(`${baseUrl}/${collectionName}/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore delete ${collectionName}/${docId} failed (${res.status}): ${text}`);
  }
}
