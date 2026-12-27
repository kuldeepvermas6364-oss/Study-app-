/**
 * Public Advertising Configuration Route
 * Exposes non-sensitive boolean ad visibility flags (master switch, 10 units, placement slots).
 */

import { Router, type Request, type Response } from 'express';
import { createDefaultAdControlsConfig } from '../../shared/domain/ads.ts';
import { getAdControlsConfigAsync } from '../services/adControlsStore.ts';
import { getCachedContentVersions } from '../services/contentVersionStore.ts';

export const adsRouter = Router();

adsRouter.get('/config', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const config = await getAdControlsConfigAsync({ forceRefresh });
    const versions = getCachedContentVersions();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, config, adControlsVersion: versions.adControlsVersion });
  } catch {
    res.json({
      ok: true,
      config: createDefaultAdControlsConfig(),
      adControlsVersion: getCachedContentVersions().adControlsVersion,
    });
  }
});
