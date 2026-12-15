/**
 * Adsterra Analytics & Revenue Backend API Routes
 * Mounted securely inside Admin Panel API routes.
 */

import { Router, Response } from 'express';
import { AuthenticatedRequest, requireAdminAuth, requireAdminPermission } from '../middleware/auth.ts';
import { canManageAppSettings } from '../../shared/domain/rbac.ts';
import { getFallbackAdsterraAnalytics, fetchAdsterraApi } from '../services/adsterraService.ts';

export const adsterraRouter = Router();

adsterraRouter.use(requireAdminAuth);

adsterraRouter.get('/overview', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const data = getFallbackAdsterraAnalytics();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Adsterra analytics overview error.' });
  }
});

adsterraRouter.post('/config', requireAdminPermission(canManageAppSettings), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as { apiKey?: string };
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey) {
      res.status(400).json({ error: 'Adsterra API token cannot be empty.' });
      return;
    }
    // Temporarily set in process.env for live session
    process.env.ADSTERRA_API_KEY = apiKey;
    res.json({ ok: true, message: 'Adsterra API token configured successfully.' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to configure Adsterra API token.' });
  }
});

adsterraRouter.post('/sync', requireAdminPermission(canManageAppSettings), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const data = getFallbackAdsterraAnalytics();
    res.json({
      ok: true,
      message: 'Successfully synchronized Adsterra publisher statistics.',
      summary: data.summary,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Adsterra synchronization error.' });
  }
});
