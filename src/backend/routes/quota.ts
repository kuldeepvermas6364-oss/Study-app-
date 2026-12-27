/**
 * Public Content Sync Version Route & Admin Quota Control Routes
 */

import { Router, type Request, type Response } from 'express';
import { requireAdminAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  bumpContentVersionAsync,
  getContentVersionsAsync,
} from '../services/contentVersionStore.ts';
import { getQuotaUsageSnapshot } from '../services/quotaTracker.ts';

export const syncVersionsRouter = Router();
export const adminQuotaRouter = Router();

/**
 * Lightweight version fingerprint so clients check freshness without re-downloading collections.
 */
syncVersionsRouter.get('/versions', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const versions = await getContentVersionsAsync({ forceRefresh });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, versions });
});

adminQuotaRouter.use(requireAdminAuth);

adminQuotaRouter.get('/usage', async (req: AuthenticatedRequest, res: Response) => {
  const forceRefresh = req.query.refresh === '1';
  const versions = await getContentVersionsAsync({
    forceRefresh,
    bearerToken: req.adminContext?.bearerToken,
  });
  res.json({
    ok: true,
    usage: getQuotaUsageSnapshot(versions),
  });
});

adminQuotaRouter.post('/push-update', async (req: AuthenticatedRequest, res: Response) => {
  const nextVersions = await bumpContentVersionAsync({
    scopes: ['curriculum', 'pyq', 'media', 'adControls'],
    bearerToken: req.adminContext?.bearerToken,
    actorUid: req.adminContext?.uid,
    clearCaches: true,
    persistRemote: true,
  });
  res.json({
    ok: true,
    message: 'Live content version bumped and server caches cleared.',
    usage: getQuotaUsageSnapshot(nextVersions),
  });
});
