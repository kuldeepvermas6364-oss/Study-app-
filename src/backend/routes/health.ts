/**
 * Health & Architecture Status Routes
 */

import { Router } from 'express';
import { DATABASE_ARCHITECTURE_BLUEPRINT } from '../../shared/database/schema.ts';
import { ALLOWED_CLASS_LEVELS } from '../../shared/domain/curriculum.ts';
import { requireAdminAuth } from '../middleware/auth.ts';
import { getBackendServiceStatuses } from '../services/registry.ts';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    platform: 'VidyaSetu Accessible Smart Education Platform',
    milestone: '04-real-backend',
    timestamp: new Date().toISOString(),
    allowedClasses: ALLOWED_CLASS_LEVELS,
    services: getBackendServiceStatuses(),
  });
});

healthRouter.get('/architecture/schema', requireAdminAuth, (_req, res) => {
  res.json({
    tableCount: DATABASE_ARCHITECTURE_BLUEPRINT.length,
    tables: DATABASE_ARCHITECTURE_BLUEPRINT,
  });
});

