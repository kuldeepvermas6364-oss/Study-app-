/**
 * Centralized Integration Service Layer & External API Connectors
 *
 * Enforces:
 * - Global integration enablement check
 * - Module-level authorization check (`assertIntegrationModuleAuthorized`)
 * - Confirmation gate (`confirmed: true`) on mutating/destructive external API calls
 * - Real OAuth tokeninfo verification + real Google Workspace / Firebase / Maps API calls
 * - Automatic redacted activity logging & latency recording
 */

import net from 'net';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_CATALOG_BY_ID,
  redactSensitiveText,
} from '../../shared/domain/integrations.ts';
import type {
  IntegrationHealthStatus,
  IntegrationId,
  VidyaModuleId,
} from '../../shared/types/integrations.ts';
import { firestoreListCollection, getFirebaseConfig } from './firestoreRest.ts';
import {
  appendIntegrationActivityLog,
  getEphemeralWorkspaceSession,
  getIntegrationConfig,
  setEphemeralWorkspaceSession,
  updateIntegrationConfigRecord,
} from './integrationRegistryStore.ts';

export class IntegrationAuthorizationError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 403, code = 'INTEGRATION_MODULE_UNAUTHORIZED') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ConnectorExecutionContext {
  adminUid: string;
  adminEmail: string;
  bearerToken?: string;
  workspaceAccessToken?: string;
  actorType?: 'human_admin' | 'vidya_ai_admin' | 'system';
  fetchImpl?: typeof fetch;
}

export interface ConnectorResult<T = Record<string, unknown>> {
  ok: boolean;
  integrationId: IntegrationId;
  action: string;
  statusCode: number;
  latencyMs: number;
  healthStatus: IntegrationHealthStatus;
  message: string;
  quotaExceeded?: boolean;
  data?: T;
}

const MUTATING_ACTIONS = new Set([
  'create_drive_folder',
  'create_study_doc',
  'export_inventory_sheet',
  'create_lesson_slides',
  'create_admin_task',
  'send_test_email',
  'create_meet_space',
  'create_quiz_form',
  'create_calendar_event',
]);

export function isMutatingIntegrationAction(actionId: string): boolean {
  return MUTATING_ACTIONS.has(actionId);
}

/**
 * Backend Gatekeeper: Blocks access if integration is disabled globally OR if the calling VidyaSetu module lacks permission.
 */
export function assertIntegrationModuleAuthorized(
  integrationId: IntegrationId,
  moduleId: VidyaModuleId
): void {
  const def = INTEGRATION_CATALOG_BY_ID[integrationId];
  if (!def) {
    throw new IntegrationAuthorizationError(`Unknown integration "${integrationId}".`, 404, 'UNKNOWN_INTEGRATION');
  }
  const cfg = getIntegrationConfig(integrationId);
  if (!cfg.enabled) {
    throw new IntegrationAuthorizationError(
      `${def.name} is currently disabled by Admin in the Integration Control Center.`,
      403,
      'INTEGRATION_DISABLED'
    );
  }
  if (!cfg.allowedModules[moduleId]) {
    throw new IntegrationAuthorizationError(
      `Module "${moduleId}" is not authorized to use ${def.name}. Enable permission in Integration Control Center -> Permissions Matrix.`,
      403,
      'INTEGRATION_MODULE_FORBIDDEN'
    );
  }
}

/**
 * Verifies a browser-supplied Google Workspace OAuth access token via Google's tokeninfo endpoint
 * and updates ONLY the in-memory session metadata (never stores the raw token).
 */
export async function verifyAndRegisterWorkspaceToken(params: {
  accessToken: string;
  adminUid: string;
  fallbackEmail: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  valid: boolean;
  email: string;
  grantedScopes: string[];
  expiresInSeconds: number;
  error?: string;
}> {
  const fetchFn = params.fetchImpl ?? fetch;
  const cleanToken = params.accessToken.trim();
  if (!cleanToken) {
    setEphemeralWorkspaceSession(params.adminUid, null);
    return { valid: false, email: '', grantedScopes: [], expiresInSeconds: 0, error: 'Empty OAuth access token.' };
  }

  try {
    const res = await fetchFn(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(cleanToken)}`
    );
    const body = (await res.json()) as {
      scope?: string;
      email?: string;
      expires_in?: string | number;
      error_description?: string;
      error?: string;
    };

    if (!res.ok || body.error) {
      return {
        valid: false,
        email: '',
        grantedScopes: [],
        expiresInSeconds: 0,
        error: body.error_description || body.error || `Token verification failed (${res.status}).`,
      };
    }

    const grantedScopes = typeof body.scope === 'string'
      ? body.scope.split(/\s+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const email = (body.email || params.fallbackEmail || '').trim();
    const expiresInSeconds = Math.max(60, Number(body.expires_in) || 3300);

    setEphemeralWorkspaceSession(params.adminUid, {
      accountEmail: email,
      grantedScopes,
      verifiedAtMs: Date.now(),
      expiresAtMs: Date.now() + expiresInSeconds * 1000,
    });

    return { valid: true, email, grantedScopes, expiresInSeconds };
  } catch (err) {
    return {
      valid: false,
      email: '',
      grantedScopes: [],
      expiresInSeconds: 0,
      error: err instanceof Error ? redactSensitiveText(err.message) : 'Tokeninfo request failed.',
    };
  }
}

async function googleApiJson(params: {
  url: string;
  method?: 'GET' | 'POST';
  accessToken: string;
  body?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; errorMessage?: string }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = await fetchFn(params.url, {
    method: params.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      ...(params.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(params.body ? { body: JSON.stringify(params.body) } : {}),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { raw: text.slice(0, 300) };
  }

  if (!res.ok) {
    const nestedErr = (parsed.error as { message?: string; status?: string } | undefined) ?? {};
    const msg =
      nestedErr.message ||
      (typeof parsed.error_description === 'string' ? parsed.error_description : '') ||
      `Google API returned HTTP ${res.status}.`;
    return { ok: false, status: res.status, data: parsed, errorMessage: redactSensitiveText(msg) };
  }

  return { ok: true, status: res.status, data: parsed };
}

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
}

async function checkTcpReachability(host: string, port: number): Promise<{ reachable: boolean; error?: string }> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (reachable: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // Ignore
      }
      resolve({ reachable, error });
    };
    socket.setTimeout(2500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false, 'TCP connection timed out after 2500ms.'));
    socket.once('error', (err) => done(false, err.message));
    socket.connect(port, host);
  });
}

function buildMissingTokenResult(
  integrationId: IntegrationId,
  action: string,
  startedAt: number
): ConnectorResult {
  const def = INTEGRATION_CATALOG_BY_ID[integrationId];
  return {
    ok: false,
    integrationId,
    action,
    statusCode: 401,
    latencyMs: Date.now() - startedAt,
    healthStatus: 'requires_authorization',
    message: `Google Workspace OAuth authorization is required for ${def.name}. Click "Connect Workspace OAuth" in Integration Center to grant scoped in-memory access.`,
  };
}

/**
 * Executes an allowlisted integration health probe or action, enforcing module authorization,
 * confirmation gates, real API execution, health state update, and redacted audit logging.
 */
export async function executeIntegrationAction(params: {
  integrationId: IntegrationId;
  moduleId: VidyaModuleId;
  actionId: string;
  input?: Record<string, unknown>;
  confirmed?: boolean;
  ctx: ConnectorExecutionContext;
}): Promise<ConnectorResult> {
  const startedAt = Date.now();
  const { integrationId, moduleId, actionId, ctx } = params;
  const def = INTEGRATION_CATALOG_BY_ID[integrationId];

  // 1. Enforce global toggle & VidyaSetu module-level authorization strictly on backend
  try {
    assertIntegrationModuleAuthorized(integrationId, moduleId);
  } catch (err) {
    const authErr = err as IntegrationAuthorizationError;
    await appendIntegrationActivityLog(
      {
        integrationId,
        integrationName: def?.name || integrationId,
        moduleId,
        action: actionId,
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        actorType: ctx.actorType ?? 'human_admin',
        outcome: 'blocked',
        statusCode: authErr.statusCode || 403,
        latencyMs: Date.now() - startedAt,
        summary: `Blocked ${actionId} from module ${moduleId}.`,
        errorMessage: authErr.message,
      },
      ctx.bearerToken
    );
    throw authErr;
  }

  // 2. Enforce explicit human confirmation on mutating / external write actions
  if (isMutatingIntegrationAction(actionId) && params.confirmed !== true) {
    const msg = `Confirmation required before executing external write action "${actionId}" on ${def.name}.`;
    await appendIntegrationActivityLog(
      {
        integrationId,
        integrationName: def.name,
        moduleId,
        action: actionId,
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        actorType: ctx.actorType ?? 'human_admin',
        outcome: 'blocked',
        statusCode: 412,
        latencyMs: Date.now() - startedAt,
        summary: `Blocked unconfirmed external mutation (${actionId}).`,
        errorMessage: msg,
      },
      ctx.bearerToken
    );
    return {
      ok: false,
      integrationId,
      action: actionId,
      statusCode: 412,
      latencyMs: Date.now() - startedAt,
      healthStatus: 'warning',
      message: msg,
    };
  }

  let result: ConnectorResult;
  const fetchImpl = ctx.fetchImpl ?? fetch;
  const workspaceToken = (ctx.workspaceAccessToken || '').trim();

  // If caller provided a fresh workspace token & session isn't cached yet, verify & cache scopes in RAM
  if (workspaceToken && !getEphemeralWorkspaceSession(ctx.adminUid)) {
    await verifyAndRegisterWorkspaceToken({
      accessToken: workspaceToken,
      adminUid: ctx.adminUid,
      fallbackEmail: ctx.adminEmail,
      fetchImpl,
    });
  }

  try {
    result = await dispatchConnectorCall({
      integrationId,
      actionId,
      input: params.input ?? {},
      ctx,
      workspaceToken,
      fetchImpl,
      startedAt,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unexpected connector error.';
    result = {
      ok: false,
      integrationId,
      action: actionId,
      statusCode: 500,
      latencyMs: Date.now() - startedAt,
      healthStatus: 'error',
      message: redactSensitiveText(rawMsg),
    };
  }

  // Persist health telemetry (non-secret)
  const nowIso = new Date().toISOString();
  await updateIntegrationConfigRecord({
    id: integrationId,
    patch: {
      lastHealthStatus: result.healthStatus,
      lastHealthMessage: result.message,
      lastTestedAt: nowIso,
      lastLatencyMs: result.latencyMs,
      ...(result.ok
        ? { lastSuccessAt: nowIso, lastErrorMessage: '' }
        : result.healthStatus === 'error'
        ? { lastErrorAt: nowIso, lastErrorMessage: result.message }
        : {}),
    },
    adminUid: ctx.adminUid,
    bearerToken: ctx.bearerToken,
  });

  await appendIntegrationActivityLog(
    {
      integrationId,
      integrationName: def.name,
      moduleId,
      action: actionId,
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      actorType: ctx.actorType ?? 'human_admin',
      outcome: result.ok ? 'success' : result.statusCode === 401 || result.statusCode === 403 ? 'blocked' : 'error',
      statusCode: result.statusCode,
      latencyMs: result.latencyMs,
      summary: result.ok
        ? `${def.name}: ${actionId} succeeded (${result.latencyMs}ms).`
        : `${def.name}: ${actionId} returned ${result.statusCode}.`,
      errorMessage: result.ok ? undefined : result.message,
    },
    ctx.bearerToken
  );

  return result;
}

async function dispatchConnectorCall(params: {
  integrationId: IntegrationId;
  actionId: string;
  input: Record<string, unknown>;
  ctx: ConnectorExecutionContext;
  workspaceToken: string;
  fetchImpl: typeof fetch;
  startedAt: number;
}): Promise<ConnectorResult> {
  const { integrationId, actionId, input, ctx, workspaceToken, fetchImpl, startedAt } = params;

  switch (integrationId) {
    case 'firebase': {
      const cfg = getFirebaseConfig();
      if (!cfg) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 503,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: 'Firebase configuration missing.',
        };
      }
      const boards = await firestoreListCollection('boards', ctx.bearerToken, { limit: 10 });
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Cloud Firestore responded cleanly (${boards.length} board record(s) sampled from ${cfg.firestoreDatabaseId}).`,
        data: { projectId: cfg.projectId, databaseId: cfg.firestoreDatabaseId, sampledBoards: boards.length },
      };
    }

    case 'cloud_sql': {
      const host = process.env.SQL_HOST?.trim();
      const port = Number(process.env.SQL_PORT) || 5432;
      const user = process.env.SQL_USER?.trim();
      const db = process.env.SQL_DB_NAME?.trim();
      const pass = process.env.SQL_PASSWORD?.trim();
      if (!host || !user || !db || !pass) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 412,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'requires_authorization',
          message:
            'Cloud SQL is not configured (missing SQL_HOST, SQL_USER, SQL_PASSWORD, or SQL_DB_NAME). Existing Firestore data remains untouched.',
        };
      }
      const probe = await checkTcpReachability(host, port);
      if (!probe.reachable) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 502,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: `Cloud SQL TCP probe failed: ${probe.error || 'Unreachable host.'}`,
        };
      }
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `SQL endpoint reachable on port ${port} for database "${db}".`,
        data: { database: db, port },
      };
    }

    case 'oauth': {
      if (!workspaceToken) {
        return buildMissingTokenResult(integrationId, actionId, startedAt);
      }
      const verified = await verifyAndRegisterWorkspaceToken({
        accessToken: workspaceToken,
        adminUid: ctx.adminUid,
        fallbackEmail: ctx.adminEmail,
        fetchImpl,
      });
      if (!verified.valid) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 401,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: verified.error || 'OAuth token invalid or expired.',
        };
      }
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `OAuth token verified for ${verified.email} (${verified.grantedScopes.length} scopes active, expires in ${verified.expiresInSeconds}s).`,
        data: {
          email: verified.email,
          grantedScopes: verified.grantedScopes,
          expiresInSeconds: verified.expiresInSeconds,
        },
      };
    }

    case 'google_keep': {
      return {
        ok: false,
        integrationId,
        action: actionId,
        statusCode: 403,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'requires_authorization',
        message:
          'Google Keep API (keep.readonly) is restricted to Enterprise Google Workspace Domain-Wide Delegation service accounts and is not supported on consumer @gmail.com OAuth brands.',
      };
    }

    case 'google_maps': {
      const apiKey = getMapsApiKey();
      if (!apiKey) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 412,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'requires_authorization',
          message: 'Google Maps API key (VITE_GOOGLE_MAPS_API_KEY) is not configured.',
        };
      }
      const query =
        typeof input.query === 'string' && input.query.trim()
          ? input.query.trim().slice(0, 120)
          : 'CBSE Regional Office New Delhi';
      const res = await fetchImpl('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: query,
          pageSize: 6,
          languageCode: 'en',
          regionCode: 'IN',
        }),
      });
      const data = (await res.json()) as {
        places?: Array<{
          id?: string;
          displayName?: { text?: string };
          formattedAddress?: string;
          location?: { latitude?: number; longitude?: number };
        }>;
        error?: { message?: string; status?: string };
      };
      if (res.status === 429 || data.error?.status === 'RESOURCE_EXHAUSTED') {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 429,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          quotaExceeded: true,
          message: 'Google Maps Places API quota reached (429 / RESOURCE_EXHAUSTED).',
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: res.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: redactSensitiveText(
            data.error?.message || `Places API (New) returned HTTP ${res.status}.`
          ),
        };
      }
      const places = (data.places ?? []).map((p) => ({
        id: p.id || '',
        name: p.displayName?.text || 'Unnamed Place',
        address: p.formattedAddress || '',
        lat: typeof p.location?.latitude === 'number' ? p.location.latitude : null,
        lng: typeof p.location?.longitude === 'number' ? p.location.longitude : null,
      }));
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Places API (New) verified cleanly · ${places.length} location(s) found for "${query}".`,
        data: { query, places },
      };
    }

    case 'google_drive': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_drive_folder') {
        const folderName =
          typeof input.folderName === 'string' && input.folderName.trim()
            ? input.folderName.trim().slice(0, 120)
            : `VidyaSetu Study Archive (${new Date().toISOString().slice(0, 10)})`;
        const resp = await googleApiJson({
          url: 'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
          method: 'POST',
          accessToken: workspaceToken,
          body: {
            name: folderName,
            mimeType: 'application/vnd.google-apps.folder',
          },
          fetchImpl,
        });
        if (!resp.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: resp.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: resp.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Drive folder "${String(resp.data.name || folderName)}".`,
          data: resp.data,
        };
      }
      const listResp = await googleApiJson({
        url: 'https://www.googleapis.com/drive/v3/files?pageSize=10&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime%20desc',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!listResp.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: listResp.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: listResp.errorMessage!,
        };
      }
      const files = Array.isArray(listResp.data.files) ? listResp.data.files : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Drive · ${files.length} recent file(s) listed.`,
        data: { files },
      };
    }

    case 'google_picker': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      const tokenCheck = await verifyAndRegisterWorkspaceToken({
        accessToken: workspaceToken,
        adminUid: ctx.adminUid,
        fallbackEmail: ctx.adminEmail,
        fetchImpl,
      });
      const hasBoth =
        tokenCheck.valid &&
        tokenCheck.grantedScopes.includes('https://www.googleapis.com/auth/drive.file') &&
        tokenCheck.grantedScopes.includes('https://www.googleapis.com/auth/drive.metadata.readonly');
      if (!hasBoth) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: 403,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'requires_authorization',
          message:
            'Google Picker requires BOTH drive.file and drive.metadata.readonly scopes together.',
        };
      }
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: 'Google Picker OAuth scopes (drive.file + drive.metadata.readonly) verified.',
        data: { ready: true, scopes: tokenCheck.grantedScopes },
      };
    }

    case 'google_docs': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_study_doc') {
        const docTitle =
          typeof input.title === 'string' && input.title.trim()
            ? input.title.trim().slice(0, 120)
            : `VidyaSetu Study Revision Doc (${new Date().toISOString().slice(0, 10)})`;
        const createRes = await googleApiJson({
          url: 'https://docs.googleapis.com/v1/documents',
          method: 'POST',
          accessToken: workspaceToken,
          body: { title: docTitle },
          fetchImpl,
        });
        if (!createRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: createRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: createRes.errorMessage!,
          };
        }
        const docId = String(createRes.data.documentId || '');
        const bodyText =
          typeof input.content === 'string' && input.content.trim()
            ? input.content.trim().slice(0, 4000)
            : 'Created from VidyaSetu Integration Control Center (Class 10 & Class 12 Curriculum Workspace).';
        if (docId) {
          await googleApiJson({
            url: `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`,
            method: 'POST',
            accessToken: workspaceToken,
            body: {
              requests: [{ insertText: { location: { index: 1 }, text: `${bodyText}\n` } }],
            },
            fetchImpl,
          }).catch(() => {});
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Doc "${docTitle}" (ID: ${docId}).`,
          data: {
            documentId: docId,
            title: docTitle,
            url: docId ? `https://docs.google.com/document/d/${docId}/edit` : '',
          },
        };
      }
      const docsList = await googleApiJson({
        url: "https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.document'&pageSize=10&fields=files(id,name,modifiedTime,webViewLink)",
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!docsList.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: docsList.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: docsList.errorMessage!,
        };
      }
      const files = Array.isArray(docsList.data.files) ? docsList.data.files : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Docs · ${files.length} accessible Doc(s) found.`,
        data: { files },
      };
    }

    case 'google_sheets': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'export_inventory_sheet') {
        const sheetTitle =
          typeof input.title === 'string' && input.title.trim()
            ? input.title.trim().slice(0, 120)
            : `VidyaSetu Inventory Export (${new Date().toISOString().slice(0, 10)})`;
        const rows = Array.isArray(input.rows)
          ? (input.rows as Array<Array<string | number>>)
          : Array.isArray(input.metrics) && input.metrics.length > 0
          ? [['Metric', 'Count'], ...(input.metrics as Array<Array<string | number>>)]
          : [
              ['Collection', 'Count', 'Synced At (IST)'],
              ['Boards', Number(input.boardsCount ?? 0), new Date().toISOString()],
              ['Subjects', Number(input.subjectsCount ?? 0), new Date().toISOString()],
              ['Notes', Number(input.notesCount ?? 0), new Date().toISOString()],
              ['PYQs', Number(input.pyqsCount ?? 0), new Date().toISOString()],
              ['Tests', Number(input.testsCount ?? 0), new Date().toISOString()],
            ];
        const createRes = await googleApiJson({
          url: 'https://sheets.googleapis.com/v4/spreadsheets',
          method: 'POST',
          accessToken: workspaceToken,
          body: { properties: { title: sheetTitle } },
          fetchImpl,
        });
        if (!createRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: createRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: createRes.errorMessage!,
          };
        }
        const spreadsheetId = String(createRes.data.spreadsheetId || '');
        if (spreadsheetId) {
          await googleApiJson({
            url: `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/A1:append?valueInputOption=USER_ENTERED`,
            method: 'POST',
            accessToken: workspaceToken,
            body: { values: rows },
            fetchImpl,
          }).catch(() => {});
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Exported ${rows.length} rows to Google Sheet "${sheetTitle}".`,
          data: {
            spreadsheetId,
            title: sheetTitle,
            url: String(createRes.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`),
          },
        };
      }
      const sheetsList = await googleApiJson({
        url: "https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.spreadsheet'&pageSize=10&fields=files(id,name,modifiedTime,webViewLink)",
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!sheetsList.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: sheetsList.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: sheetsList.errorMessage!,
        };
      }
      const files = Array.isArray(sheetsList.data.files) ? sheetsList.data.files : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Sheets · ${files.length} accessible spreadsheet(s) found.`,
        data: { files },
      };
    }

    case 'google_slides': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_lesson_slides') {
        const title =
          typeof input.title === 'string' && input.title.trim()
            ? input.title.trim().slice(0, 120)
            : `VidyaSetu Revision Deck (${new Date().toISOString().slice(0, 10)})`;
        const createRes = await googleApiJson({
          url: 'https://slides.googleapis.com/v1/presentations',
          method: 'POST',
          accessToken: workspaceToken,
          body: { title },
          fetchImpl,
        });
        if (!createRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: createRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: createRes.errorMessage!,
          };
        }
        const presentationId = String(createRes.data.presentationId || '');
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Slides presentation "${title}".`,
          data: {
            presentationId,
            url: presentationId ? `https://docs.google.com/presentation/d/${presentationId}/edit` : '',
          },
        };
      }
      const slidesList = await googleApiJson({
        url: "https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.presentation'&pageSize=10&fields=files(id,name,modifiedTime,webViewLink)",
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!slidesList.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: slidesList.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: slidesList.errorMessage!,
        };
      }
      const files = Array.isArray(slidesList.data.files) ? slidesList.data.files : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Slides · ${files.length} presentation(s) found.`,
        data: { files },
      };
    }

    case 'google_tasks': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_admin_task') {
        const title =
          typeof input.title === 'string' && input.title.trim()
            ? input.title.trim().slice(0, 140)
            : 'VidyaSetu Study Content Review';
        const createRes = await googleApiJson({
          url: 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
          method: 'POST',
          accessToken: workspaceToken,
          body: {
            title,
            notes: typeof input.notes === 'string' ? input.notes.slice(0, 500) : 'Created via VidyaSetu Integration Control Center.',
          },
          fetchImpl,
        });
        if (!createRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: createRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: createRes.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Task "${String(createRes.data.title || title)}".`,
          data: createRes.data,
        };
      }
      const listsRes = await googleApiJson({
        url: 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!listsRes.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: listsRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: listsRes.errorMessage!,
        };
      }
      const items = Array.isArray(listsRes.data.items) ? listsRes.data.items : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Tasks · ${items.length} task list(s) found.`,
        data: { taskLists: items },
      };
    }

    case 'gmail': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'send_test_email') {
        const to = typeof input.to === 'string' ? input.to.trim() : '';
        const subject =
          typeof input.subject === 'string' && input.subject.trim()
            ? input.subject.trim().slice(0, 140)
            : 'VidyaSetu Admin Notice';
        const bodyText =
          typeof input.body === 'string' && input.body.trim()
            ? input.body.trim().slice(0, 2000)
            : 'Verified email test sent from VidyaSetu Centralized Integration Control Center.';
        if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: 400,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'warning',
            message: 'Provide a valid recipient email address in "to".',
          };
        }
        const mime = [
          `To: ${to}`,
          `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset="UTF-8"',
          '',
          bodyText,
        ].join('\r\n');
        const raw = Buffer.from(mime)
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');
        const sendRes = await googleApiJson({
          url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
          method: 'POST',
          accessToken: workspaceToken,
          body: { raw },
          fetchImpl,
        });
        if (!sendRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: sendRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: sendRes.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Email sent cleanly via Gmail API to ${to} (Message ID: ${String(sendRes.data.id || 'ok')}).`,
          data: sendRes.data,
        };
      }
      const profileRes = await googleApiJson({
        url: 'https://gmail.googleapis.com/gmail/v1/users/me/profile',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!profileRes.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: profileRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: profileRes.errorMessage!,
        };
      }
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Gmail connected (${String(profileRes.data.emailAddress || 'verified')} · ${Number(profileRes.data.messagesTotal || 0)} total messages).`,
        data: profileRes.data,
      };
    }

    case 'google_chat': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      const chatRes = await googleApiJson({
        url: 'https://chat.googleapis.com/v1/spaces?pageSize=10',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!chatRes.ok) {
        const isNotConfigured = chatRes.status === 404 || chatRes.status === 403;
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: chatRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: isNotConfigured ? 'warning' : 'error',
          message: isNotConfigured
            ? `Google Chat returned ${chatRes.status}: Chat API requires a Business/Enterprise Google Workspace account AND one-time Chat App configuration in Google Cloud Console.`
            : chatRes.errorMessage!,
        };
      }
      const spaces = Array.isArray(chatRes.data.spaces) ? chatRes.data.spaces : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Chat · ${spaces.length} space(s) listed.`,
        data: { spaces },
      };
    }

    case 'google_meet': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_meet_space') {
        const meetRes = await googleApiJson({
          url: 'https://meet.googleapis.com/v2/spaces',
          method: 'POST',
          accessToken: workspaceToken,
          body: {},
          fetchImpl,
        });
        if (!meetRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: meetRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: meetRes.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Meet room: ${String(meetRes.data.meetingUri || meetRes.data.name || 'ready')}.`,
          data: meetRes.data,
        };
      }
      // Safe readiness test checks OAuth scope presence without creating unsolicited spaces
      const tokenCheck = await verifyAndRegisterWorkspaceToken({
        accessToken: workspaceToken,
        adminUid: ctx.adminUid,
        fallbackEmail: ctx.adminEmail,
        fetchImpl,
      });
      const hasScope =
        tokenCheck.valid &&
        tokenCheck.grantedScopes.includes('https://www.googleapis.com/auth/meetings.space.created');
      return hasScope
        ? {
            ok: true,
            integrationId,
            action: actionId,
            statusCode: 200,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'healthy',
            message: 'Google Meet scope (meetings.space.created) verified. Run "Create Live Doubt Session Link" to create a meeting room.',
            data: { ready: true },
          }
        : buildMissingTokenResult(integrationId, actionId, startedAt);
    }

    case 'contacts': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      const peopleRes = await googleApiJson({
        url: 'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=10',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!peopleRes.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: peopleRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: peopleRes.errorMessage!,
        };
      }
      const connections = Array.isArray(peopleRes.data.connections) ? peopleRes.data.connections : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Contacts (People API) · ${connections.length} connection(s) loaded.`,
        data: { connections },
      };
    }

    case 'google_classroom': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      const clsRes = await googleApiJson({
        url: 'https://classroom.googleapis.com/v1/courses?pageSize=10',
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!clsRes.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: clsRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: clsRes.errorMessage!,
        };
      }
      const courses = Array.isArray(clsRes.data.courses) ? clsRes.data.courses : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Classroom · ${courses.length} course(s) found.`,
        data: { courses },
      };
    }

    case 'google_forms': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_quiz_form') {
        const title =
          typeof input.title === 'string' && input.title.trim()
            ? input.title.trim().slice(0, 120)
            : `VidyaSetu Practice Quiz Form (${new Date().toISOString().slice(0, 10)})`;
        const formRes = await googleApiJson({
          url: 'https://forms.googleapis.com/v1/forms',
          method: 'POST',
          accessToken: workspaceToken,
          body: { info: { title, documentTitle: title } },
          fetchImpl,
        });
        if (!formRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: formRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: formRes.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Created Google Form "${title}" (ID: ${String(formRes.data.formId || '')}).`,
          data: {
            formId: formRes.data.formId,
            responderUri: formRes.data.responderUri,
          },
        };
      }
      const formsList = await googleApiJson({
        url: "https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.form'&pageSize=10&fields=files(id,name,modifiedTime,webViewLink)",
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!formsList.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: formsList.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: formsList.errorMessage!,
        };
      }
      const files = Array.isArray(formsList.data.files) ? formsList.data.files : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Forms · ${files.length} accessible Form(s) found.`,
        data: { files },
      };
    }

    case 'google_calendar': {
      if (!workspaceToken) return buildMissingTokenResult(integrationId, actionId, startedAt);
      if (actionId === 'create_calendar_event') {
        const summary =
          typeof input.summary === 'string' && input.summary.trim()
            ? input.summary.trim().slice(0, 140)
            : 'VidyaSetu Study Session (IST)';
        const startIso =
          typeof input.startIso === 'string' && input.startIso.trim()
            ? input.startIso.trim()
            : new Date(Date.now() + 3_600_000).toISOString();
        const endIso =
          typeof input.endIso === 'string' && input.endIso.trim()
            ? input.endIso.trim()
            : new Date(new Date(startIso).getTime() + 3_600_000).toISOString();
        const calRes = await googleApiJson({
          url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
          method: 'POST',
          accessToken: workspaceToken,
          body: {
            summary,
            description:
              typeof input.description === 'string'
                ? input.description.slice(0, 800)
                : 'Synced from VidyaSetu Study Scheduler (Asia/Kolkata IST).',
            start: { dateTime: startIso, timeZone: 'Asia/Kolkata' },
            end: { dateTime: endIso, timeZone: 'Asia/Kolkata' },
          },
          fetchImpl,
        });
        if (!calRes.ok) {
          return {
            ok: false,
            integrationId,
            action: actionId,
            statusCode: calRes.status,
            latencyMs: Date.now() - startedAt,
            healthStatus: 'error',
            message: calRes.errorMessage!,
          };
        }
        return {
          ok: true,
          integrationId,
          action: actionId,
          statusCode: 200,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'healthy',
          message: `Scheduled Google Calendar event "${summary}".`,
          data: { id: calRes.data.id, htmlLink: calRes.data.htmlLink },
        };
      }
      const eventsRes = await googleApiJson({
        url: `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(
          new Date().toISOString()
        )}`,
        accessToken: workspaceToken,
        fetchImpl,
      });
      if (!eventsRes.ok) {
        return {
          ok: false,
          integrationId,
          action: actionId,
          statusCode: eventsRes.status,
          latencyMs: Date.now() - startedAt,
          healthStatus: 'error',
          message: eventsRes.errorMessage!,
        };
      }
      const items = Array.isArray(eventsRes.data.items) ? eventsRes.data.items : [];
      return {
        ok: true,
        integrationId,
        action: actionId,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'healthy',
        message: `Connected to Google Calendar · ${items.length} upcoming event(s) loaded.`,
        data: { events: items },
      };
    }

    default:
      return {
        ok: false,
        integrationId,
        action: actionId,
        statusCode: 400,
        latencyMs: Date.now() - startedAt,
        healthStatus: 'error',
        message: 'Unsupported integration identifier.',
      };
  }
}

export async function testAllIntegrationsHealth(
  ctx: ConnectorExecutionContext
): Promise<ConnectorResult[]> {
  const results: ConnectorResult[] = [];
  for (const def of INTEGRATION_CATALOG) {
    const cfg = getIntegrationConfig(def.id);
    if (!cfg.enabled) continue;
    const defaultAction =
      def.availableActions.find((a) => !a.mutating)?.actionId ||
      def.availableActions[0]?.actionId ||
      'test_connection';
    try {
      const outcome = await executeIntegrationAction({
        integrationId: def.id,
        moduleId: 'admin_panel',
        actionId: defaultAction,
        confirmed: false,
        ctx,
      });
      results.push(outcome);
    } catch (err) {
      results.push({
        ok: false,
        integrationId: def.id,
        action: defaultAction,
        statusCode: 500,
        latencyMs: 0,
        healthStatus: 'error',
        message: err instanceof Error ? err.message : 'Probe error.',
      });
    }
  }
  return results;
}
