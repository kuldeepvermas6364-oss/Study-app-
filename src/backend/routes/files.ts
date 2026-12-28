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

export const filesRouter = Router();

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
        : 'public, max-age=86400, stale-while-revalidate=604800'
    );
    res.send(cached.buffer);
    return;
  }

  try {
    let asset: UploadedAssetRecord | null = null;
    try {
      asset = await firestoreGetDocument<UploadedAssetRecord>(
        'uploaded_assets',
        assetId,
        adminBearer
      );
    } catch (lookupErr: unknown) {
      const msg = lookupErr instanceof Error ? lookupErr.message : '';
      if (msg.includes('(403)') || msg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          code: 'DRAFT_OR_RESTRICTED',
          error:
            'Ye PDF abhi Draft state mein hai (publish sync pending). Admin Panel se "Publish All Linked PDFs" dabayein ya file ko Publish karein.',
        });
        return;
      }
      throw lookupErr;
    }

    if (!asset) {
      res.status(404).json({
        code: 'ASSET_NOT_FOUND',
        error: 'Asset not found. Please verify this PDF is uploaded in File Storage.',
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
            : 'public, max-age=86400, stale-while-revalidate=604800'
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
            }>('uploaded_assets_chunks');

        assetChunks = chunks
          .filter((c) => c.assetId === assetId)
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
      }

      if (assetChunks.length === 0) {
        if (cloudinaryOutcome?.action === 'unavailable') {
          if (cloudinaryOutcome.blockedByAccountSecurity) {
            res.status(502).json({
              code: 'CLOUDINARY_PDF_BLOCKED',
              error:
                'Cloudinary ne PDF delivery block kar di hai (401). Fix: Cloudinary Console → Settings → Security mein "Allow delivery of PDF and ZIP files" ON karein (10 second ka step), phir Retry dabayein.',
            });
            return;
          }
          res.status(cloudinaryOutcome.lastStatus === 404 ? 404 : 502).json({
            error: `Unable to stream asset from media storage (${cloudinaryOutcome.lastStatus || 502}).`,
          });
          return;
        }
        res.status(404).json({ error: 'Asset payload chunks not found.' });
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
        : 'public, max-age=86400, stale-while-revalidate=604800'
    );
    res.send(binary);
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to deliver asset.',
    });
  }
});
