/**
 * Centralized Integration Control Center API Routes
 * Mounted at `/api/admin/integrations` and strictly protected by `requireAdminAuth`.
 * Tokens & secrets are never returned to clients or persisted to logs/DB.
 */

import { Router, type Response } from 'express';
import {
  INTEGRATION_CATALOG_BY_ID,
  VIDYA_MODULES_LIST,
} from '../../shared/domain/integrations.ts';
import { canManageAppSettings } from '../../shared/domain/rbac.ts';
import type { IntegrationId, VidyaModuleId } from '../../shared/types/integrations.ts';
import {
  requireAdminAuth,
  requireAdminPermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  IntegrationAuthorizationError,
  executeIntegrationAction,
  testAllIntegrationsHealth,
  verifyAndRegisterWorkspaceToken,
} from '../services/integrationConnectors.ts';
import {
  appendIntegrationActivityLog,
  buildIntegrationCenterOverview,
  buildIntegrationViewModel,
  clearIntegrationSecretAndHealth,
  getEphemeralWorkspaceSession,
  listIntegrationActivityLogs,
  setEphemeralWorkspaceSession,
  syncIntegrationRegistryFromFirestore,
  updateIntegrationConfigRecord,
} from '../services/integrationRegistryStore.ts';

export const integrationsRouter = Router();

integrationsRouter.use(requireAdminAuth);

function parseIntegrationId(raw: string): IntegrationId | null {
  return raw && raw in INTEGRATION_CATALOG_BY_ID ? (raw as IntegrationId) : null;
}

const VALID_MODULES = new Set<string>(VIDYA_MODULES_LIST.map((m) => m.id));

function parseModuleId(raw: unknown): VidyaModuleId {
  return typeof raw === 'string' && VALID_MODULES.has(raw)
    ? (raw as VidyaModuleId)
    : 'admin_panel';
}

function getWorkspaceHeaderToken(req: AuthenticatedRequest): string {
  const headerVal = req.headers['x-workspace-access-token'];
  if (typeof headerVal === 'string') return headerVal.trim();
  if (Array.isArray(headerVal) && typeof headerVal[0] === 'string') return headerVal[0].trim();
  return '';
}

async function restoreWorkspaceSessionIfHeaderPresent(
  req: AuthenticatedRequest
): Promise<string> {
  const admin = req.adminContext!;
  const headerToken = getWorkspaceHeaderToken(req);
  if (headerToken && !getEphemeralWorkspaceSession(admin.uid)) {
    await verifyAndRegisterWorkspaceToken({
      accessToken: headerToken,
      adminUid: admin.uid,
      fallbackEmail: admin.email,
    }).catch(() => null);
  }
  return headerToken;
}

function handleRouteError(res: Response, err: unknown) {
  if (err instanceof IntegrationAuthorizationError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Integration Center request failed.';
  res.status(500).json({ error: msg });
}

integrationsRouter.get('/overview', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = req.adminContext!;
    await Promise.all([
      syncIntegrationRegistryFromFirestore(admin.bearerToken),
      restoreWorkspaceSessionIfHeaderPresent(req),
    ]);
    const overview = buildIntegrationCenterOverview({ adminUid: admin.uid });
    res.json(overview);
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.get('/activity', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = req.adminContext!;
    await syncIntegrationRegistryFromFirestore(admin.bearerToken);
    const integrationId =
      typeof req.query.integrationId === 'string' && req.query.integrationId !== 'all'
        ? parseIntegrationId(req.query.integrationId) ?? undefined
        : undefined;
    const moduleId =
      typeof req.query.moduleId === 'string' &&
      req.query.moduleId !== 'all' &&
      VALID_MODULES.has(req.query.moduleId)
        ? (req.query.moduleId as VidyaModuleId)
        : undefined;
    const outcome =
      req.query.outcome === 'success' ||
      req.query.outcome === 'blocked' ||
      req.query.outcome === 'error'
        ? req.query.outcome
        : 'all';
    const dateFilter =
      req.query.dateFilter === 'today' ||
      req.query.dateFilter === '7d' ||
      req.query.dateFilter === '30d' ||
      req.query.dateFilter === 'custom'
        ? req.query.dateFilter
        : 'all';
    const fromDateIst = typeof req.query.fromDateIst === 'string' ? req.query.fromDateIst : undefined;
    const toDateIst = typeof req.query.toDateIst === 'string' ? req.query.toDateIst : undefined;
    const limit = Number(req.query.limit) || 100;

    const logs = listIntegrationActivityLogs({
      integrationId,
      moduleId,
      outcome,
      dateFilter,
      fromDateIst,
      toDateIst,
      limit,
    });
    res.json({ logs });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.post('/workspace/verify', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = req.adminContext!;
    const bodyToken =
      typeof (req.body as { accessToken?: unknown })?.accessToken === 'string'
        ? (req.body as { accessToken: string }).accessToken.trim()
        : '';
    const accessToken = getWorkspaceHeaderToken(req) || bodyToken;

    const result = await verifyAndRegisterWorkspaceToken({
      accessToken,
      adminUid: admin.uid,
      fallbackEmail: admin.email,
    });

    await appendIntegrationActivityLog(
      {
        integrationId: 'oauth',
        integrationName: 'OAuth / Manual OAuth Configuration',
        moduleId: 'admin_panel',
        action: 'verify_workspace_oauth',
        actorUid: admin.uid,
        actorEmail: admin.email,
        actorType: 'human_admin',
        outcome: result.valid ? 'success' : 'error',
        statusCode: result.valid ? 200 : 401,
        latencyMs: 0,
        summary: result.valid
          ? `Authorized Google Workspace OAuth session (${result.email}) with ${result.grantedScopes.length} scope(s).`
          : 'Failed to verify Google Workspace OAuth token.',
        errorMessage: result.valid ? undefined : result.error,
      },
      admin.bearerToken
    );

    if (!result.valid) {
      res.status(401).json({ error: result.error || 'Invalid Google Workspace OAuth token.', ...result });
      return;
    }

    const overview = buildIntegrationCenterOverview({ adminUid: admin.uid });
    res.json({
      ok: true,
      session: result,
      message: `Authorized Google Workspace OAuth session (${result.email}) with ${result.grantedScopes.length} scope(s).`,
      overview,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.post('/workspace/disconnect', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = req.adminContext!;
    setEphemeralWorkspaceSession(admin.uid, null);
    await appendIntegrationActivityLog(
      {
        integrationId: 'oauth',
        integrationName: 'OAuth / Manual OAuth Configuration',
        moduleId: 'admin_panel',
        action: 'disconnect_workspace_oauth',
        actorUid: admin.uid,
        actorEmail: admin.email,
        actorType: 'human_admin',
        outcome: 'success',
        statusCode: 200,
        latencyMs: 0,
        summary: 'Disconnected active Google Workspace OAuth in-memory session.',
      },
      admin.bearerToken
    );
    const overview = buildIntegrationCenterOverview({ adminUid: admin.uid });
    res.json({ ok: true, overview });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.post(
  '/health/refresh',
  requireAdminPermission(canManageAppSettings),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const admin = req.adminContext!;
      const workspaceAccessToken = await restoreWorkspaceSessionIfHeaderPresent(req);
      const results = await testAllIntegrationsHealth({
        adminUid: admin.uid,
        adminEmail: admin.email,
        bearerToken: admin.bearerToken,
        workspaceAccessToken,
        actorType: 'human_admin',
      });
      const overview = buildIntegrationCenterOverview({ adminUid: admin.uid });
      res.json({ ok: true, results, overview });
    } catch (err) {
      handleRouteError(res, err);
    }
  }
);

integrationsRouter.get('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseIntegrationId(String(req.params.id));
    if (!id) {
      res.status(404).json({ error: 'Integration not found.' });
      return;
    }
    const admin = req.adminContext!;
    await Promise.all([
      syncIntegrationRegistryFromFirestore(admin.bearerToken),
      restoreWorkspaceSessionIfHeaderPresent(req),
    ]);
    const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
    const recentActivity = listIntegrationActivityLogs({ integrationId: id, limit: 30 });
    res.json({ integration, recentActivity });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.put(
  '/:id/config',
  requireAdminPermission(
    canManageAppSettings,
    'Only Super Admin or Admin can modify centralized integration configuration.'
  ),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = parseIntegrationId(String(req.params.id));
      if (!id) {
        res.status(404).json({ error: 'Integration not found.' });
        return;
      }
      const admin = req.adminContext!;
      const body = (req.body ?? {}) as {
        enabled?: boolean;
        customSettings?: Record<string, string>;
        secretFields?: Record<string, string>;
      };

      await updateIntegrationConfigRecord({
        id,
        patch: {
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          customSettings: body.customSettings,
          secretFields: body.secretFields,
        },
        adminUid: admin.uid,
        bearerToken: admin.bearerToken,
      });

      await appendIntegrationActivityLog(
        {
          integrationId: id,
          integrationName: INTEGRATION_CATALOG_BY_ID[id].name,
          moduleId: 'admin_panel',
          action: 'update_integration_config',
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorType: 'human_admin',
          outcome: 'success',
          statusCode: 200,
          latencyMs: 0,
          summary: `Updated configuration${typeof body.enabled === 'boolean' ? ` (enabled=${body.enabled})` : ''}${body.secretFields ? ' + sealed credential stored' : ''}.`,
        },
        admin.bearerToken
      );

      const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
      res.json({ ok: true, integration });
    } catch (err) {
      handleRouteError(res, err);
    }
  }
);

integrationsRouter.put(
  '/:id/permissions',
  requireAdminPermission(
    canManageAppSettings,
    'Only Super Admin or Admin can modify integration module permissions.'
  ),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = parseIntegrationId(String(req.params.id));
      if (!id) {
        res.status(404).json({ error: 'Integration not found.' });
        return;
      }
      const admin = req.adminContext!;
      const body = (req.body ?? {}) as {
        enabled?: boolean;
        allowedModules?: Partial<Record<VidyaModuleId, boolean>>;
      };

      await updateIntegrationConfigRecord({
        id,
        patch: {
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          allowedModules: body.allowedModules,
        },
        adminUid: admin.uid,
        bearerToken: admin.bearerToken,
      });

      await appendIntegrationActivityLog(
        {
          integrationId: id,
          integrationName: INTEGRATION_CATALOG_BY_ID[id].name,
          moduleId: 'admin_panel',
          action: 'update_module_permissions',
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorType: 'human_admin',
          outcome: 'success',
          statusCode: 200,
          latencyMs: 0,
          summary: `Updated module permission matrix for ${INTEGRATION_CATALOG_BY_ID[id].name}.`,
        },
        admin.bearerToken
      );

      const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
      res.json({ ok: true, integration });
    } catch (err) {
      handleRouteError(res, err);
    }
  }
);

integrationsRouter.post('/:id/test', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseIntegrationId(String(req.params.id));
    if (!id) {
      res.status(404).json({ error: 'Integration not found.' });
      return;
    }
    const admin = req.adminContext!;
    const def = INTEGRATION_CATALOG_BY_ID[id];
    const requestedAction =
      typeof (req.body as { actionId?: unknown })?.actionId === 'string'
        ? (req.body as { actionId: string }).actionId
        : def.availableActions.find((a) => !a.mutating)?.actionId ||
          def.availableActions[0]?.actionId ||
          'test_connection';

    const result = await executeIntegrationAction({
      integrationId: id,
      moduleId: 'admin_panel',
      actionId: requestedAction,
      input: (req.body as { input?: Record<string, unknown> })?.input,
      confirmed: false,
      ctx: {
        adminUid: admin.uid,
        adminEmail: admin.email,
        bearerToken: admin.bearerToken,
        workspaceAccessToken: getWorkspaceHeaderToken(req),
        actorType: 'human_admin',
      },
    });
    const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
    res.json({ result, integration });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.post('/:id/execute', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseIntegrationId(String(req.params.id));
    if (!id) {
      res.status(404).json({ error: 'Integration not found.' });
      return;
    }
    const admin = req.adminContext!;
    const body = (req.body ?? {}) as {
      actionId?: string;
      moduleId?: string;
      input?: Record<string, unknown>;
      confirmed?: boolean;
    };
    const actionId = typeof body.actionId === 'string' && body.actionId.trim()
      ? body.actionId.trim()
      : '';
    if (!actionId) {
      res.status(400).json({ error: 'actionId is required.' });
      return;
    }

    const moduleId = parseModuleId(body.moduleId);
    const result = await executeIntegrationAction({
      integrationId: id,
      moduleId,
      actionId,
      input: body.input,
      confirmed: Boolean(body.confirmed),
      ctx: {
        adminUid: admin.uid,
        adminEmail: admin.email,
        bearerToken: admin.bearerToken,
        workspaceAccessToken: getWorkspaceHeaderToken(req),
        actorType: 'human_admin',
      },
    });
    const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
    res.status(result.ok ? 200 : result.statusCode === 412 ? 412 : 200).json({
      result,
      integration,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

integrationsRouter.post(
  '/:id/disconnect',
  requireAdminPermission(canManageAppSettings),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = parseIntegrationId(String(req.params.id));
      if (!id) {
        res.status(404).json({ error: 'Integration not found.' });
        return;
      }
      const admin = req.adminContext!;
      if (id === 'oauth') {
        setEphemeralWorkspaceSession(admin.uid, null);
      }
      await clearIntegrationSecretAndHealth(id, admin.uid, admin.bearerToken);
      await appendIntegrationActivityLog(
        {
          integrationId: id,
          integrationName: INTEGRATION_CATALOG_BY_ID[id].name,
          moduleId: 'admin_panel',
          action: 'disconnect_integration',
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorType: 'human_admin',
          outcome: 'success',
          statusCode: 200,
          latencyMs: 0,
          summary: `Cleared stored configuration & health state for ${INTEGRATION_CATALOG_BY_ID[id].name}.`,
        },
        admin.bearerToken
      );
      const integration = buildIntegrationViewModel({ integrationId: id, adminUid: admin.uid });
      res.json({
        ok: true,
        integration,
        message: `Cleared stored configuration & health state for ${INTEGRATION_CATALOG_BY_ID[id].name}.`,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  }
);
