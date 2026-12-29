/**
 * Public Content Sync Version Route & Admin Quota Control Routes
 */

import { Router, type Request, type Response } from 'express';
import { requireAdminAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  getCloudflareCacheStats,
  invalidateCloudflareCacheScopes,
  probeCloudflareWorkerHealth,
} from '../services/cloudflareCache.ts';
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
  const [versions] = await Promise.all([
    getContentVersionsAsync({
      forceRefresh,
      bearerToken: req.adminContext?.bearerToken,
    }),
    probeCloudflareWorkerHealth(forceRefresh).catch(() => null),
  ]);
  res.json({
    ok: true,
    usage: {
      ...getQuotaUsageSnapshot(versions),
      cloudflareCache: getCloudflareCacheStats(),
    },
  });
});

adminQuotaRouter.post('/push-update', async (req: AuthenticatedRequest, res: Response) => {
  const [nextVersions, cfResult] = await Promise.all([
    bumpContentVersionAsync({
      scopes: ['curriculum', 'pyq', 'media', 'adControls'],
      bearerToken: req.adminContext?.bearerToken,
      actorUid: req.adminContext?.uid,
      clearCaches: true,
      persistRemote: true,
    }),
    invalidateCloudflareCacheScopes(['seo', 'sync']).catch(() => ({
      attempted: 0,
      succeeded: 0,
      skipped: 0,
      failed: 0,
    })),
  ]);
  res.json({
    ok: true,
    message:
      cfResult.skipped > 0
        ? 'Live content version bumped & server caches cleared. Cloudflare KV write skipped (ADMIN_CACHE_TOKEN not configured).'
        : 'Live content version bumped, server caches cleared, and Cloudflare KV invalidation triggered.',
    cloudflareInvalidation: cfResult,
    usage: {
      ...getQuotaUsageSnapshot(nextVersions),
      cloudflareCache: getCloudflareCacheStats(),
    },
  });
});
