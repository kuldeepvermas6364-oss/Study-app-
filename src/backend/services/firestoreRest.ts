/**
 * Firestore v1 REST Client for Express Server Routes
 * Calls Firestore using the caller's Firebase ID Token so Firestore Security Rules
 * enforce authorization in depth alongside server-side route checks.
 */

import fs from 'fs';
import path from 'path';
import { isQuotaErrorLike } from '../../shared/domain/quota.ts';
import {
  estimateEnterpriseReadUnits,
  record429Hit,
  recordReadOp,
  recordWriteOp,
} from './quotaTracker.ts';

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

export interface FirestoreWhereFilter {
  fieldPath: string;
  op?: 'EQUAL' | 'NOT_EQUAL' | 'GREATER_THAN' | 'LESS_THAN';
  value: string | number | boolean;
}

export interface FirestoreListOptions {
  where?: FirestoreWhereFilter | FirestoreWhereFilter[];
  limit?: number;
  pageSize?: number;
  maxPages?: number;
  selectFields?: string[];
}

export function buildRunQueryBody(params: {
  collectionName: string;
  where?: FirestoreWhereFilter | FirestoreWhereFilter[];
  limit?: number;
  startAfterDocName?: string;
  selectFields?: string[];
}): Record<string, unknown> {
  const filtersInput = params.where
    ? Array.isArray(params.where)
      ? params.where
      : [params.where]
    : [];

  const fieldFilters = filtersInput.map((f) => ({
    fieldFilter: {
      field: { fieldPath: f.fieldPath },
      op: f.op ?? 'EQUAL',
      value: toFirestoreValue(f.value),
    },
  }));

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: params.collectionName }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: params.limit ?? 100,
  };

  if (params.selectFields && params.selectFields.length > 0) {
    structuredQuery.select = {
      fields: params.selectFields.map((fieldPath) => ({ fieldPath })),
    };
  }

  if (fieldFilters.length === 1) {
    structuredQuery.where = fieldFilters[0];
  } else if (fieldFilters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: fieldFilters,
      },
    };
  }

  if (params.startAfterDocName) {
    structuredQuery.startAt = {
      values: [{ referenceValue: params.startAfterDocName }],
      before: false,
    };
  }

  return { structuredQuery };
}

export async function firestoreListCollection<T = Record<string, unknown>>(
  collectionName: string,
  bearerToken?: string,
  options?: FirestoreListOptions
): Promise<T[]> {
  const baseUrl = getFirestoreBaseUrl();
  const parentUrl = baseUrl.replace(/\/documents$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  const maxTotal = options?.limit;
  const defaultPageSize = Math.max(1, Math.min(250, options?.pageSize ?? 100));
  const maxPages = Math.max(1, Math.min(10, options?.maxPages ?? 2));

  const results: T[] = [];
  let startAfterDocName: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    const remaining = maxTotal !== undefined ? Math.max(0, maxTotal - results.length) : defaultPageSize;
    if (maxTotal !== undefined && remaining <= 0) break;
    const pageLimit = Math.min(defaultPageSize, remaining);

    const body = buildRunQueryBody({
      collectionName,
      where: options?.where,
      limit: pageLimit,
      startAfterDocName,
      selectFields: options?.selectFields,
    });

    const res = await fetch(`${parentUrl}/documents:runQuery`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      if (res.status === 429 || isQuotaErrorLike(text)) {
        record429Hit(collectionName);
      }
      throw new Error(`Firestore list ${collectionName} failed (${res.status}): ${text}`);
    }

    const rawText = await res.text();
    const rows = JSON.parse(rawText) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
    }>;
    const docs = rows
      .filter((r): r is { document: { name?: string; fields?: Record<string, FirestoreRestValue> } } =>
        Boolean(r.document)
      )
      .map((r) => r.document);

    recordReadOp(collectionName, estimateEnterpriseReadUnits(docs.length, rawText.length));

    for (const doc of docs) {
      results.push(fromFirestoreDocument<T>(doc));
    }

    if (docs.length < pageLimit) break;
    const lastName = docs[docs.length - 1]?.name;
    if (!lastName) break;
    startAfterDocName = lastName;
  }
  return results;
}

export async function firestoreQueryPublished<T = Record<string, unknown>>(
  collectionName: string,
  options?: {
    requireVerified?: boolean;
    bearerToken?: string;
    extraWhere?: FirestoreWhereFilter | FirestoreWhereFilter[];
    limit?: number;
    selectFields?: string[];
  }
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
  if (options?.extraWhere) {
    const extras = Array.isArray(options.extraWhere) ? options.extraWhere : [options.extraWhere];
    for (const f of extras) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: f.fieldPath },
          op: f.op ?? 'EQUAL',
          value: toFirestoreValue(f.value),
        },
      });
    }
  }

  const where =
    filters.length === 1
      ? filters[0]
      : { compositeFilter: { op: 'AND', filters } };

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: collectionName }],
    where,
    limit: options?.limit ?? 100,
  };
  if (options?.selectFields && options.selectFields.length > 0) {
    structuredQuery.select = {
      fields: options.selectFields.map((fieldPath) => ({ fieldPath })),
    };
  }

  const res = await fetch(`${parentUrl}/documents:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 429 || isQuotaErrorLike(text)) {
      record429Hit(collectionName);
    }
    throw new Error(`Firestore query ${collectionName} failed (${res.status}): ${text}`);
  }

  const rawText = await res.text();
  const rows = JSON.parse(rawText) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
  }>;
  const matched = rows.filter((r) => Boolean(r.document));
  recordReadOp(collectionName, estimateEnterpriseReadUnits(matched.length, rawText.length));
  return matched.map((r) => fromFirestoreDocument<T>(r.document!));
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
  if (res.status === 404) {
    recordReadOp(collectionName, 1);
    return null;
  }
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 429 || isQuotaErrorLike(text)) {
      record429Hit(collectionName);
    }
    throw new Error(`Firestore get ${collectionName}/${docId} failed (${res.status}): ${text}`);
  }
  const rawText = await res.text();
  recordReadOp(collectionName, estimateEnterpriseReadUnits(1, rawText.length));
  const doc = JSON.parse(rawText) as {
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
    if (res.status === 429 || isQuotaErrorLike(text)) {
      record429Hit(params.collectionName);
    }
    throw new Error(
      `Firestore commit ${params.collectionName}/${params.docId} failed (${res.status}): ${text}`
    );
  }
  recordWriteOp(params.collectionName, 1);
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
    if (res.status === 429 || isQuotaErrorLike(text)) {
      record429Hit(collectionName);
    }
    throw new Error(`Firestore delete ${collectionName}/${docId} failed (${res.status}): ${text}`);
  }
  recordWriteOp(collectionName, 1);
}
