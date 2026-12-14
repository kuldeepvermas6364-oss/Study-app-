/**
 * Validated Asset Delivery Route (/api/files/:assetId)
 * Streams persisted PDFs, audio, videos, DOCX downloads, images, and icons safely.
 * - Draft/unpublished assets require a verified administrator Bearer token.
 * - Authenticated-only assets require a verified student or admin Bearer token.
 * - Supports HTTP Range streaming for Cloudinary audio/video lessons.
 */

import { Router } from 'express';
import { isValidEntityId } from '../../shared/domain/adminValidation.ts';
import type { UploadedAssetRecord } from '../../shared/types/academic.ts';
import {
  extractBearerToken,
  resolveAdminRole,
  verifyFirebaseIdToken,
} from '../middleware/auth.ts';
import { buildCloudinaryDeliveryUrl } from '../services/cloudinaryService.ts';
import {
  firestoreGetDocument,
  firestoreQueryPublished,
  firestoreListCollection,
  getFirebaseConfig,
} from '../services/firestoreRest.ts';

export const filesRouter = Router();

filesRouter.get('/:assetId', async (req, res) => {
  const assetId = req.params.assetId;
  if (!isValidEntityId(assetId)) {
    res.status(400).json({ error: 'Invalid asset identifier.' });
    return;
  }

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
        res.status(404).json({ error: 'Asset not found or access denied.' });
        return;
      }
      throw lookupErr;
    }

    if (!asset) {
      res.status(404).json({ error: 'Asset not found or access denied.' });
      return;
    }

    if (asset.status !== 'published' && !adminBearer) {
      res.status(403).json({ error: 'Unpublished assets require administrator authorization.' });
      return;
    }

    if (asset.accessLevel === 'authenticated' && !verifiedUid && !adminBearer) {
      res.status(401).json({ error: 'Sign in required to access this restricted study resource.' });
      return;
    }

    if (asset.storageProvider === 'cloudinary' && asset.cloudinaryPublicId) {
      const deliveryUrl = buildCloudinaryDeliveryUrl({
        publicId: asset.cloudinaryPublicId,
        resourceType:
          asset.cloudinaryResourceType ??
          (asset.kind === 'audio' || asset.kind === 'video'
            ? 'video'
            : asset.kind === 'image' || asset.kind === 'icon'
            ? 'image'
            : 'raw'),
        format: asset.cloudinaryFormat,
        deliveryType: asset.accessLevel === 'authenticated' ? 'authenticated' : 'upload',
        secureUrl: asset.cloudinarySecureUrl,
      });

      if (!deliveryUrl) {
        res.status(404).json({ error: 'Cloudinary delivery URL unavailable for this asset.' });
        return;
      }

      // Public published Cloudinary assets stream straight from Cloudinary CDN
      // with full byte-range support and zero Vercel 4.5 MB payload overhead.
      if (
        asset.accessLevel !== 'authenticated' &&
        asset.status === 'published' &&
        deliveryUrl.startsWith('https://res.cloudinary.com/')
      ) {
        res.redirect(302, deliveryUrl);
        return;
      }

      const upstreamHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string') {
        upstreamHeaders.Range = req.headers.range;
      }

      const cloudRes = await fetch(deliveryUrl, { headers: upstreamHeaders });
      if (!cloudRes.ok && cloudRes.status !== 206) {
        res.status(cloudRes.status === 404 ? 404 : 502).json({
          error: `Unable to stream asset from media storage (${cloudRes.status}).`,
        });
        return;
      }

      const contentLengthHeader = cloudRes.headers.get('content-length');
      const declaredBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
      if (Number.isFinite(declaredBytes) && declaredBytes > 3_800_000) {
        await cloudRes.body?.cancel().catch(() => {});
        res.redirect(302, deliveryUrl);
        return;
      }

      const contentType =
        asset.mimeType || cloudRes.headers.get('content-type') || 'application/octet-stream';
      res.status(cloudRes.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        asset.kind === 'docx'
          ? `attachment; filename="${asset.fileName}"`
          : `inline; filename="${asset.fileName}"`
      );
      const acceptRanges = cloudRes.headers.get('accept-ranges');
      const contentRange = cloudRes.headers.get('content-range');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLengthHeader) res.setHeader('Content-Length', contentLengthHeader);
      if (asset.accessLevel === 'authenticated' || asset.status !== 'published') {
        res.setHeader('Cache-Control', 'private, no-store');
      }

      const binary = Buffer.from(await cloudRes.arrayBuffer());
      res.send(binary);
      return;
    }

    let binary: Buffer | null = null;
    if (asset.storageProvider === 'firebase_storage' && asset.storagePath) {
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
            (c): c is { assetId: string; chunkIndex: number; dataBase64: string } => Boolean(c && c.dataBase64)
          )
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
      }

      if (assetChunks.length === 0) {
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
        res.status(404).json({ error: 'Asset payload chunks not found.' });
        return;
      }

      const fullBase64 = assetChunks.map((c) => c.dataBase64).join('');
      binary = Buffer.from(fullBase64, 'base64');
    }

    res.setHeader('Content-Type', asset.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      asset.kind === 'docx'
        ? `attachment; filename="${asset.fileName}"`
        : `inline; filename="${asset.fileName}"`
    );
    res.send(binary);
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to deliver asset.',
    });
  }
});
