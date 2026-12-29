/**
 * Validated & Fast Asset Delivery Route (/api/files/:assetId)
 * - Public published PDFs/assets stream fast with server LRU buffer caching + HTTP Cache-Control.
 * - Mandatory Sign Up / Sign In when `?download=1` is requested (attachment download of PYQs/PDFs).
 * - Draft/unpublished assets require a verified administrator Bearer token.
 * - Clear, actionable error codes (`DRAFT_OR_RESTRICTED`, `SIGN_UP_REQUIRED`, `CLOUDINARY_PDF_BLOCKED`).
 */

import { Router } from 'express';
import { isValidEntityId } from '../../shared/domain/adminValidation.ts';
import type { UploadedAssetRecord } from '../../shared/types/academic.ts';
import {
  extractBearerToken,
  resolveAdminRole,
  verifyFirebaseIdToken,
} from '../middleware/auth.ts';
import {
  resolveCloudinaryAssetDelivery,
  type CloudinaryDeliveryOutcome,
} from '../services/cloudinaryDelivery.ts';
import {
  firestoreGetDocument,
  firestoreQueryPublished,
  firestoreListCollection,
  getFirebaseConfig,
} from '../services/firestoreRest.ts';
import { getPublishedDocCached } from '../services/publishedContentCache.ts';
import { registerServerCacheClearer } from '../services/quotaTracker.ts';
import { recordPdfErrorAlert } from '../services/pdfErrorStore.ts';
import type { PdfErrorCode, PdfErrorSourceType } from '../../shared/types/pdfErrors.ts';

export const filesRouter = Router();

const ALLOWED_REPORT_CODES = new Set<PdfErrorCode>([
  'ASSET_NOT_FOUND',
  'CHUNKS_MISSING',
  'DRAFT_OR_RESTRICTED',
  'CLOUDINARY_PDF_BLOCKED',
  'UPSTREAM_STORAGE_ERROR',
  'RENDER_OR_CORRUPT_ERROR',
  'NETWORK_ERROR',
  'UNKNOWN_ERROR',
]);

const ALLOWED_SOURCE_TYPES = new Set<PdfErrorSourceType>([
  'question_paper',
  'pdf_document',
  'note',
  'uploaded_asset',
  'unknown',
]);

filesRouter.post('/report-error', (req, res) => {
  const rawAssetId = typeof req.body?.assetId === 'string' ? req.body.assetId.trim() : '';
  if (!rawAssetId || rawAssetId.length > 128) {
    res.status(400).json({ error: 'Valid assetId is required.' });
    return;
  }
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : 'UNKNOWN_ERROR';
  const code: PdfErrorCode = ALLOWED_REPORT_CODES.has(rawCode as PdfErrorCode)
    ? (rawCode as PdfErrorCode)
    : 'UNKNOWN_ERROR';
  const rawSource = typeof req.body?.sourceType === 'string' ? req.body.sourceType.trim() : 'unknown';
  const sourceType: PdfErrorSourceType = ALLOWED_SOURCE_TYPES.has(rawSource as PdfErrorSourceType)
    ? (rawSource as PdfErrorSourceType)
    : 'unknown';
  const message =
    typeof req.body?.message === 'string' && req.body.message.trim()
      ? req.body.message.trim().slice(0, 500)
      : 'Unable to open PDF file.';

  const alert = recordPdfErrorAlert({
    assetId: rawAssetId,
    code,
    message,
    httpStatus: typeof req.body?.httpStatus === 'number' ? req.body.httpStatus : undefined,
    sourceType,
    recordId: typeof req.body?.recordId === 'string' ? req.body.recordId.trim().slice(0, 128) : undefined,
    title: typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 240) : undefined,
    fileName: typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 240) : undefined,
    subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim().slice(0, 128) : undefined,
    reportedBy: 'client',
  });
  res.status(202).json({ ok: true, alertId: alert.id });
});

function safeDispositionFilename(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || fallback).replace(/[\r\n"\\]+/g, '_').trim();
  return cleaned.slice(0, 180) || fallback;
}

// Fast server-side LRU buffer cache for public published assets (reduces latency to <20ms & saves Firestore reads)
const MAX_SERVER_CACHE_ITEMS = 12;
const MAX_SERVER_CACHE_BYTES = 32 * 1024 * 1024;
const SERVER_CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedBinary {
  buffer: Buffer;
  contentType: string;
  fileName: string;
  kind: string;
  accessLevel?: string;
  cachedAt: number;
  lastUsed: number;
}

const assetBinaryCache = new Map<string, CachedBinary>();

registerServerCacheClearer(() => {
  assetBinaryCache.clear();
}, ['media']);

function evictServerCache(incomingBytes: number): void {
  let total = 0;
  for (const entry of assetBinaryCache.values()) total += entry.buffer.byteLength;
  while (
    assetBinaryCache.size > 0 &&
    (assetBinaryCache.size >= MAX_SERVER_CACHE_ITEMS || total + incomingBytes > MAX_SERVER_CACHE_BYTES)
  ) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, v] of assetBinaryCache.entries()) {
      if (v.lastUsed < oldestTs) {
        oldestTs = v.lastUsed;
        oldestKey = k;
      }
    }
    if (!oldestKey) break;
    total -= assetBinaryCache.get(oldestKey)?.buffer.byteLength ?? 0;
    assetBinaryCache.delete(oldestKey);
  }
}

filesRouter.get('/:assetId', async (req, res) => {
  const assetId = req.params.assetId;
  if (!isValidEntityId(assetId)) {
    res.status(400).json({ error: 'Invalid asset identifier.' });
    return;
  }

  const isDownloadRequest = req.query.download === '1' || req.query.download === 'true';

  let verifiedUid: string | undefined;
  let adminBearer: string | undefined;
  const rawToken = extractBearerToken(req.headers.authorization);
  if (rawToken) {
    try {
      const identity = await verifyFirebaseIdToken(rawToken);
      verifiedUid = identity.uid;
      const role = await resolveAdminRole(identity);
      if (role) {
        adminBearer = identity.bearerToken;
      }
    } catch {
      verifiedUid = undefined;
      adminBearer = undefined;
    }
  }

  // Enforce mandatory Sign Up / Sign In for PYQ / PDF downloads
  if (isDownloadRequest && !verifiedUid) {
    res.status(401).json({
      code: 'SIGN_UP_REQUIRED',
      error: 'PYQ ya PDF download karne ke liye free Sign Up / Sign In zaroori hai.',
    });
    return;
  }

  // Fast-path: serve cached public published asset immediately (zero Firestore/Cloudinary round-trip)
  const cached = assetBinaryCache.get(assetId);
  if (
    cached &&
    Date.now() - cached.cachedAt < SERVER_CACHE_TTL_MS &&
    cached.accessLevel !== 'authenticated' &&
    !req.headers.range
  ) {
    cached.lastUsed = Date.now();
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Content-Length', String(cached.buffer.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-VidyaSetu-Cache', 'HIT');
    const cachedSafeName = safeDispositionFilename(cached.fileName, `${assetId}.pdf`);
    res.setHeader(
      'Content-Disposition',
      isDownloadRequest || cached.kind === 'docx'
        ? `attachment; filename="${cachedSafeName}"`
        : `inline; filename="${cachedSafeName}"`
    );
    res.setHeader(
      'Cache-Control',
      isDownloadRequest
        ? 'private, no-store'
        : 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800'
    );
    res.send(cached.buffer);
    return;
  }

  try {
    let asset: UploadedAssetRecord | null = null;
    try {
      asset = adminBearer
        ? await firestoreGetDocument<UploadedAssetRecord>(
            'uploaded_assets',
            assetId,
            adminBearer
          )
        : await getPublishedDocCached<UploadedAssetRecord>('uploaded_assets', assetId);
    } catch (lookupErr: unknown) {
      const msg = lookupErr instanceof Error ? lookupErr.message : '';
      if (msg.includes('(403)') || msg.includes('PERMISSION_DENIED')) {
        const errMsg =
          'Ye PDF abhi Draft state mein hai (publish sync pending). Admin Panel se "Publish All Linked PDFs" dabayein ya file ko Publish karein.';
        recordPdfErrorAlert({
          assetId,
          code: 'DRAFT_OR_RESTRICTED',
          message: errMsg,
          httpStatus: 403,
          reportedBy: 'server',
        });
        res.status(403).json({
          code: 'DRAFT_OR_RESTRICTED',
          error: errMsg,
        });
        return;
      }
      throw lookupErr;
    }

    if (!asset) {
      const errMsg = 'Asset not found. Please verify this PDF is uploaded in File Storage.';
      recordPdfErrorAlert({
        assetId,
        code: 'ASSET_NOT_FOUND',
        message: errMsg,
        httpStatus: 404,
        reportedBy: 'server',
      });
      res.status(404).json({
        code: 'ASSET_NOT_FOUND',
        error: errMsg,
      });
      return;
    }

    if (asset.status === 'archived' && !adminBearer) {
      res.status(403).json({ error: 'Archived assets require administrator authorization.' });
      return;
    }

    if (asset.accessLevel === 'authenticated' && !verifiedUid) {
      res.status(401).json({
        code: 'SIGN_UP_REQUIRED',
        error: 'Sign in is required to open this restricted PDF.',
      });
      return;
    }

    let cloudinaryOutcome: CloudinaryDeliveryOutcome | null = null;
    if (asset.storageProvider === 'cloudinary' && asset.cloudinaryPublicId) {
      cloudinaryOutcome = await resolveCloudinaryAssetDelivery({
        asset,
        rangeHeader: typeof req.headers.range === 'string' ? req.headers.range : undefined,
      });

      if (cloudinaryOutcome.action === 'redirect') {
        res.redirect(302, cloudinaryOutcome.redirectUrl);
        return;
      }

      if (cloudinaryOutcome.action === 'stream') {
        const isPublicPublished =
          asset.accessLevel !== 'authenticated' && asset.status === 'published';
        if (
          isPublicPublished &&
          cloudinaryOutcome.status === 200 &&
          cloudinaryOutcome.buffer.byteLength <= 10 * 1024 * 1024
        ) {
          evictServerCache(cloudinaryOutcome.buffer.byteLength);
          assetBinaryCache.set(assetId, {
            buffer: cloudinaryOutcome.buffer,
            contentType: cloudinaryOutcome.contentType,
            fileName: asset.fileName,
            kind: asset.kind,
            accessLevel: asset.accessLevel,
            cachedAt: Date.now(),
            lastUsed: Date.now(),
          });
        }

        res.status(cloudinaryOutcome.status);
        res.setHeader('Content-Type', cloudinaryOutcome.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const streamSafeName = safeDispositionFilename(asset.fileName, `${assetId}.pdf`);
        res.setHeader(
          'Content-Disposition',
          isDownloadRequest || asset.kind === 'docx'
            ? `attachment; filename="${streamSafeName}"`
            : `inline; filename="${streamSafeName}"`
        );
        if (cloudinaryOutcome.acceptRanges) {
          res.setHeader('Accept-Ranges', cloudinaryOutcome.acceptRanges);
        }
        if (cloudinaryOutcome.contentRange) {
          res.setHeader('Content-Range', cloudinaryOutcome.contentRange);
        }
        if (cloudinaryOutcome.contentLength) {
          res.setHeader('Content-Length', cloudinaryOutcome.contentLength);
        }
        res.setHeader(
          'Cache-Control',
          !isPublicPublished || isDownloadRequest
            ? 'private, no-store'
            : 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800'
        );
        res.send(cloudinaryOutcome.buffer);
        return;
      }
    }

    let binary: Buffer | null = null;
    if (
      (asset.storageProvider === 'firebase_storage' || cloudinaryOutcome?.action === 'unavailable') &&
      asset.storagePath
    ) {
      const cfg = getFirebaseConfig();
      if (cfg?.storageBucket) {
        const mediaUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
          cfg.storageBucket
        )}/o/${encodeURIComponent(asset.storagePath)}?alt=media`;
        const storageRes = await fetch(mediaUrl, {
          headers: adminBearer ? { Authorization: `Firebase ${adminBearer}` } : undefined,
        });
        if (storageRes.ok) {
          binary = Buffer.from(await storageRes.arrayBuffer());
        }
      }
    }

    if (!binary) {
      let assetChunks: Array<{ assetId: string; chunkIndex: number; dataBase64: string }> = [];
      if (typeof asset.chunkCount === 'number' && asset.chunkCount > 0) {
        const fetched: Array<{ assetId: string; chunkIndex: number; dataBase64: string } | null> = [];
        for (let start = 0; start < asset.chunkCount; start += 16) {
          const batchIndices = Array.from(
            { length: Math.min(16, asset.chunkCount - start) },
            (_, offset) => start + offset
          );
          const batchDocs = await Promise.all(
            batchIndices.map((idx) =>
              firestoreGetDocument<{
                assetId: string;
                chunkIndex: number;
                dataBase64: string;
              }>('uploaded_assets_chunks', `${assetId}_c${idx}`, adminBearer)
            )
          );
          fetched.push(...batchDocs);
        }
        assetChunks = fetched
          .filter(
            (c): c is { assetId: string; chunkIndex: number; dataBase64: string } =>
              Boolean(c && c.dataBase64)
          )
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
      }

      if (assetChunks.length === 0 && asset.storageProvider !== 'cloudinary') {
        const chunks = adminBearer
          ? await firestoreListCollection<{
              assetId: string;
              chunkIndex: number;
              dataBase64: string;
            }>('uploaded_assets_chunks', adminBearer, {
              where: { fieldPath: 'assetId', value: assetId },
            })
          : await firestoreQueryPublished<{
              assetId: string;
              chunkIndex: number;
              dataBase64: string;
            }>('uploaded_assets_chunks', {
              extraWhere: { fieldPath: 'assetId', value: assetId },
              limit: 200,
            });

        assetChunks = chunks
          .filter((c) => c.assetId === assetId)
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
      }

      if (assetChunks.length === 0) {
        if (cloudinaryOutcome?.action === 'unavailable') {
          if (cloudinaryOutcome.blockedByAccountSecurity) {
            const errMsg =
              'Cloudinary ne PDF delivery block kar di hai (401). Fix: Cloudinary Console → Settings → Security mein "Allow delivery of PDF and ZIP files" ON karein (10 second ka step), phir Retry dabayein.';
            recordPdfErrorAlert({
              assetId,
              code: 'CLOUDINARY_PDF_BLOCKED',
              message: errMsg,
              httpStatus: 502,
              fileName: asset.fileName,
              title: asset.title || asset.fileName,
              boardId: asset.boardId,
              classLevel: asset.classLevel,
              subjectId: asset.subjectId,
              sourceType: 'uploaded_asset',
              recordId: asset.id,
              reportedBy: 'server',
            });
            res.status(502).json({
              code: 'CLOUDINARY_PDF_BLOCKED',
              error: errMsg,
            });
            return;
          }
          const status = cloudinaryOutcome.lastStatus === 404 ? 404 : 502;
          const errMsg = `Unable to stream asset from media storage (${cloudinaryOutcome.lastStatus || 502}).`;
          recordPdfErrorAlert({
            assetId,
            code: 'UPSTREAM_STORAGE_ERROR',
            message: errMsg,
            httpStatus: status,
            fileName: asset.fileName,
            title: asset.title || asset.fileName,
            boardId: asset.boardId,
            classLevel: asset.classLevel,
            subjectId: asset.subjectId,
            sourceType: 'uploaded_asset',
            recordId: asset.id,
            reportedBy: 'server',
          });
          res.status(status).json({ error: errMsg });
          return;
        }
        const errMsg = 'Asset payload chunks not found.';
        recordPdfErrorAlert({
          assetId,
          code: 'CHUNKS_MISSING',
          message: errMsg,
          httpStatus: 404,
          fileName: asset.fileName,
          title: asset.title || asset.fileName,
          boardId: asset.boardId,
          classLevel: asset.classLevel,
          subjectId: asset.subjectId,
          sourceType: 'uploaded_asset',
          recordId: asset.id,
          reportedBy: 'server',
        });
        res.status(404).json({ code: 'CHUNKS_MISSING', error: errMsg });
        return;
      }

      const fullBase64 = assetChunks.map((c) => c.dataBase64).join('');
      binary = Buffer.from(fullBase64, 'base64');
    }

    const isPublicPublished =
      asset.accessLevel !== 'authenticated' && asset.status === 'published';
    if (isPublicPublished && binary.byteLength <= 10 * 1024 * 1024) {
      evictServerCache(binary.byteLength);
      assetBinaryCache.set(assetId, {
        buffer: binary,
        contentType: asset.mimeType || 'application/octet-stream',
        fileName: asset.fileName,
        kind: asset.kind,
        accessLevel: asset.accessLevel,
        cachedAt: Date.now(),
        lastUsed: Date.now(),
      });
    }

    res.setHeader('Content-Type', asset.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(binary.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const binarySafeName = safeDispositionFilename(asset.fileName, `${assetId}.pdf`);
    res.setHeader(
      'Content-Disposition',
      isDownloadRequest || asset.kind === 'docx'
        ? `attachment; filename="${binarySafeName}"`
        : `inline; filename="${binarySafeName}"`
    );
    res.setHeader(
      'Cache-Control',
      !isPublicPublished || isDownloadRequest
        ? 'private, no-store'
        : 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800'
    );
    res.send(binary);
  } catch (err: unknown) {
    console.error('[files-delivery-error]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({
      error: 'Failed to deliver asset. Please try again shortly.',
    });
  }
});
