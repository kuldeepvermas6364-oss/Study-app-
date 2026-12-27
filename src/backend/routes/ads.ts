/**
 * Public Advertising Configuration Route
 * Exposes non-sensitive boolean ad visibility flags (master switch, 10 units, placement slots).
 */

import { Router, type Request, type Response } from 'express';
import { createDefaultAdControlsConfig } from '../../shared/domain/ads.ts';
import { getAdControlsConfigAsync } from '../services/adControlsStore.ts';

export const adsRouter = Router();

adsRouter.get('/config', async (_req: Request, res: Response) => {
  try {
    const config = await getAdControlsConfigAsync();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, config });
  } catch {
    res.json({ ok: true, config: createDefaultAdControlsConfig() });
  }
});
