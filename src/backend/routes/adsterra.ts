/**
 * Adsterra Analytics & Revenue Backend API Routes
 * Mounted securely inside Admin Panel API routes (/api/admin/adsterra/*).
 * Protected by requireAdminAuth and granular RBAC permissions.
 *
 * Endpoints:
 * - GET    /api/admin/adsterra/overview (filter, KPIs, charts, placements, smartlinks, countries, devices)
 * - GET    /api/admin/adsterra/reports (grouped reports by date, website, placement, smartlink, sub_id, country)
 * - GET    /api/admin/adsterra/export.csv (downloadable CSV formatted report)
 * - POST   /api/admin/adsterra/test-connection (validates API key with Adsterra /domains.json)
 * - POST   /api/admin/adsterra/sync (manual trigger to fetch real stats & update snapshot cache)
 * - POST   /api/admin/adsterra/config (update sealed API key or auto-sync settings)
 * - DELETE /api/admin/adsterra/config (clear sealed API key)
 * - POST   /api/admin/adsterra/scheduler/tick (trigger auto-sync tick)
 */

import { Router, type Response } from 'express';
import {
  AuthenticatedRequest,
  requireAdminAuth,
  requireAdminPermission,
} from '../middleware/auth.ts';
import { canManageAppSettings } from '../../shared/domain/rbac.ts';
import {
  buildAdsterraReportCsv,
  clearAdsterraSealedToken,
  getAdsterraDashboardData,
  getAdsterraSyncStatus,
  saveAdsterraConfig,
  syncAdsterraData,
  testAdsterraConnection,
  tickAdsterraAutoSync,
} from '../services/adsterraService.ts';
import type {
  AdsterraDatePreset,
  AdsterraGroupBy,
} from '../../shared/types/adsterra.ts';

export const adsterraRouter = Router();

adsterraRouter.use(requireAdminAuth);

/**
 * Main Revenue & Analytics Dashboard Overview
 */
adsterraRouter.get('/overview', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const preset = (req.query.preset as AdsterraDatePreset) || 'last_30_days';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const finishDate = typeof req.query.finishDate === 'string' ? req.query.finishDate.trim() : undefined;
    const groupBy = (req.query.groupBy as AdsterraGroupBy) || 'date';

    const data = await getAdsterraDashboardData({
      preset,
      startDate,
      finishDate,
      groupBy,
      autoSyncIfStale: true,
    });

    res.json(data);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to retrieve Adsterra overview.',
    });
  }
});

/**
 * Grouped Reports
 */
adsterraRouter.get('/reports', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const preset = (req.query.preset as AdsterraDatePreset) || 'last_30_days';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const finishDate = typeof req.query.finishDate === 'string' ? req.query.finishDate.trim() : undefined;
    const groupBy = (req.query.groupBy as AdsterraGroupBy) || 'placement';

    const data = await getAdsterraDashboardData({
      preset,
      startDate,
      finishDate,
      groupBy,
      autoSyncIfStale: false,
    });

    res.json({
      ok: true,
      filter: data.filter,
      sync: data.sync,
      groupedReport: data.groupedReport,
      dailySummaries: data.dailySummaries,
      monthlySummaries: data.monthlySummaries,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to retrieve Adsterra reports.',
    });
  }
});

/**
 * CSV Export
 */
adsterraRouter.get('/export.csv', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const preset = (req.query.preset as AdsterraDatePreset) || 'last_30_days';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const finishDate = typeof req.query.finishDate === 'string' ? req.query.finishDate.trim() : undefined;
    const groupBy = (req.query.groupBy as AdsterraGroupBy) || 'placement';

    const { filename, csv } = await buildAdsterraReportCsv({
      preset,
      startDate,
      finishDate,
      groupBy,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate Adsterra CSV report.',
    });
  }
});

/**
 * Test API Connection
 */
adsterraRouter.post('/test-connection', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await testAdsterraConnection();
    res.json(result);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Adsterra API connection test failed.',
    });
  }
});

/**
 * Manual Data Synchronization
 */
adsterraRouter.post('/sync', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await syncAdsterraData();
    res.json(result);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Adsterra synchronization failed.',
    });
  }
});

/**
 * Token & Auto-Sync Configuration (Admin Settings permission required)
 */
adsterraRouter.post(
  '/config',
  requireAdminPermission(canManageAppSettings),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        apiKey?: string;
        autoSyncEnabled?: boolean;
        autoSyncIntervalMinutes?: number;
      };

      const sync = saveAdsterraConfig({
        apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined,
        autoSyncEnabled: typeof body.autoSyncEnabled === 'boolean' ? body.autoSyncEnabled : undefined,
        autoSyncIntervalMinutes:
          typeof body.autoSyncIntervalMinutes === 'number'
            ? body.autoSyncIntervalMinutes
            : undefined,
      });

      res.json({
        ok: true,
        message: 'Adsterra configuration updated securely.',
        sync,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update Adsterra configuration.',
      });
    }
  }
);

adsterraRouter.delete(
  '/config',
  requireAdminPermission(canManageAppSettings),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const sync = clearAdsterraSealedToken();
      res.json({
        ok: true,
        message: 'Sealed Adsterra API token removed from server secret storage.',
        sync,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to clear Adsterra token.',
      });
    }
  }
);

adsterraRouter.post('/scheduler/tick', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await tickAdsterraAutoSync({ force: true });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to execute Adsterra scheduler tick.',
    });
  }
});
