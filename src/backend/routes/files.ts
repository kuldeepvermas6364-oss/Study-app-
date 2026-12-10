/**
 * Validated Asset Delivery Route (/api/files/:assetId)
 * Streams persisted PDFs, audio files, DOCX downloads, and subject icons safely.
 * Draft/unpublished assets require a verified administrator Bearer token.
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

  let adminBearer: string | undefined;
  const rawToken = extractBearerToken(req.headers.authorization);
  if (rawToken) {
    try {
      const identity = await verifyFirebaseIdToken(rawToken);
      const role = await resolveAdminRole(identity);
      if (role) {
        adminBearer = identity.bearerToken;
      }
    } catch {
      adminBearer = undefined;
    }
  }

  try {
    const asset = await firestoreGetDocument<UploadedAssetRecord>(
      'uploaded_assets',
      assetId,
      adminBearer
    );

    if (!asset) {
      res.status(404).json({ error: 'Asset not found or access denied.' });
      return;
    }

    if (asset.status !== 'published' && !adminBearer) {
      res.status(403).json({ error: 'Unpublished assets require administrator authorization.' });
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
      const chunks = adminBearer
        ? await firestoreListCollection<{
            assetId: string;
            chunkIndex: number;
            dataBase64: string;
          }>('uploaded_assets_chunks', adminBearer)
        : await firestoreQueryPublished<{
            assetId: string;
            chunkIndex: number;
            dataBase64: string;
          }>('uploaded_assets_chunks');

      const assetChunks = chunks
        .filter((c) => c.assetId === assetId)
        .sort((a, b) => a.chunkIndex - b.chunkIndex);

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
