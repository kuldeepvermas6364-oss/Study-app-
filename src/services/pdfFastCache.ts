/**
 * VidyaSetu Fast PDF Cache & Normalized Annotation Store
 * - In-memory LRU ArrayBuffer cache with in-flight deduplication for 0ms reopen.
 * - Normalized (0..1) per-page annotation storage (pen, highlighter, text marks) in localStorage.
 */

const MAX_CACHED_PDFS = 6;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024; // 40 MB budget

interface PdfCacheEntry {
  bytes: ArrayBuffer;
  contentType: string;
  size: number;
  lastUsed: number;
}

const pdfBytesCache = new Map<string, PdfCacheEntry>();
const inFlightRequests = new Map<string, Promise<{ bytes: ArrayBuffer; contentType: string }>>();

function evictIfNeeded(incomingSize: number): void {
  let total = 0;
  for (const entry of pdfBytesCache.values()) total += entry.size;

  while (
    pdfBytesCache.size > 0 &&
    (pdfBytesCache.size >= MAX_CACHED_PDFS || total + incomingSize > MAX_TOTAL_BYTES)
  ) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of pdfBytesCache.entries()) {
      if (v.lastUsed < oldestTime) {
        oldestTime = v.lastUsed;
        oldestKey = k;
      }
    }
    if (!oldestKey) break;
    total -= pdfBytesCache.get(oldestKey)?.size ?? 0;
    pdfBytesCache.delete(oldestKey);
  }
}

export function getCachedPdfBytes(assetId: string): ArrayBuffer | null {
  const entry = pdfBytesCache.get(assetId);
  if (!entry) return null;
  entry.lastUsed = Date.now();
  return entry.bytes;
}

export function invalidateCachedPdf(assetId: string): void {
  pdfBytesCache.delete(assetId);
}

export async function fetchPdfBytesFast(params: {
  assetId: string;
  token?: string | null;
  getFreshToken?: () => Promise<string | null>;
  forceRefresh?: boolean;
  onProgress?: (pct: number | null) => void;
  signal?: AbortSignal;
}): Promise<{ bytes: ArrayBuffer; contentType: string; fromCache: boolean }> {
  const cacheKey = params.assetId;
  if (!params.forceRefresh) {
    const cached = getCachedPdfBytes(cacheKey);
    if (cached) {
      params.onProgress?.(100);
      return { bytes: cached.slice(0), contentType: 'application/pdf', fromCache: true };
    }
  } else {
    pdfBytesCache.delete(cacheKey);
  }

  const existingPromise = inFlightRequests.get(cacheKey);
  if (existingPromise && !params.forceRefresh) {
    const res = await existingPromise;
    return { bytes: res.bytes.slice(0), contentType: res.contentType, fromCache: true };
  }

  const task = (async () => {
    let resolvedToken = params.token ?? null;
    if (!resolvedToken && params.getFreshToken) {
      resolvedToken = await params.getFreshToken().catch(() => null);
    }

    const headers: Record<string, string> = {};
    if (resolvedToken) {
      headers.Authorization = `Bearer ${resolvedToken}`;
    }

    let response = await fetch(`/api/files/${encodeURIComponent(params.assetId)}`, {
      headers,
      signal: params.signal,
    });

    if (response.status === 401 && params.getFreshToken) {
      const refreshed = await params.getFreshToken().catch(() => null);
      if (refreshed && refreshed !== resolvedToken) {
        response = await fetch(`/api/files/${encodeURIComponent(params.assetId)}`, {
          headers: { Authorization: `Bearer ${refreshed}` },
          signal: params.signal,
        });
      }
    }

    if (!response.ok) {
      const errObj = new Error(`PDF_HTTP_${response.status}`) as Error & { response?: Response };
      errObj.response = response;
      throw errObj;
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    let bytes: ArrayBuffer;

    if (response.body && contentLength > 0 && params.onProgress) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          params.onProgress(Math.min(99, Math.round((received / contentLength) * 100)));
        }
      }
      const merged = new Uint8Array(received);
      let offset = 0;
      for (const ch of chunks) {
        merged.set(ch, offset);
        offset += ch.byteLength;
      }
      bytes = merged.buffer;
      params.onProgress(100);
    } else {
      bytes = await response.arrayBuffer();
      params.onProgress?.(100);
    }

    const contentType = response.headers.get('content-type') || 'application/pdf';
    if (bytes.byteLength > 0 && bytes.byteLength <= MAX_TOTAL_BYTES) {
      evictIfNeeded(bytes.byteLength);
      pdfBytesCache.set(cacheKey, {
        bytes,
        contentType,
        size: bytes.byteLength,
        lastUsed: Date.now(),
      });
    }

    return { bytes, contentType };
  })();

  inFlightRequests.set(cacheKey, task);
  try {
    const out = await task;
    return { bytes: out.bytes.slice(0), contentType: out.contentType, fromCache: false };
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

// ---------------- Normalized Per-Page Annotations ----------------

export type AnnotationTool = 'none' | 'pen' | 'highlighter' | 'note';

export interface NormalizedPoint {
  x: number; // 0..1 relative to page width
  y: number; // 0..1 relative to page height
}

export interface StrokeAnnotation {
  id: string;
  kind: 'pen' | 'highlighter';
  color: string;
  width: number; // normalized stroke width factor
  points: NormalizedPoint[];
}

export interface TextMarkerAnnotation {
  id: string;
  kind: 'note';
  x: number;
  y: number;
  text: string;
  color: string;
}

export type PageAnnotationItem = StrokeAnnotation | TextMarkerAnnotation;
export type PdfAnnotationsMap = Record<number, PageAnnotationItem[]>;

const ANNOTATIONS_PREFIX = 'vidyasetu_pdf_annotations_v1_';

export function loadPdfAnnotations(assetId: string): PdfAnnotationsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${ANNOTATIONS_PREFIX}${assetId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PdfAnnotationsMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePdfAnnotations(assetId: string, map: PdfAnnotationsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ANNOTATIONS_PREFIX}${assetId}`, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota exhaustion gracefully
  }
}
