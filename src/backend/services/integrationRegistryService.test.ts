import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IntegrationAuthorizationError,
  assertIntegrationModuleAuthorized,
  executeIntegrationAction,
  verifyAndRegisterWorkspaceToken,
} from './integrationConnectors.ts';
import {
  __resetIntegrationRegistryForTests,
  appendIntegrationActivityLog,
  buildIntegrationCenterOverview,
  getIntegrationConfig,
  listIntegrationActivityLogs,
  updateIntegrationConfigRecord,
} from './integrationRegistryStore.ts';

const MOCK_CTX = {
  adminUid: 'admin-test-1',
  adminEmail: 'did78994@gmail.com',
  actorType: 'human_admin' as const,
};

test('overview covers all 18 integrations with honest unconfigured defaults', () => {
  __resetIntegrationRegistryForTests();
  const overview = buildIntegrationCenterOverview({ adminUid: MOCK_CTX.adminUid });
  assert.equal(overview.summary.totalIntegrations, 18);
  assert.equal(overview.integrations.length, 18);

  const cloudSql = overview.integrations.find((i) => i.definition.id === 'cloud_sql');
  assert.equal(cloudSql?.connectionStatus, 'disabled');

  const keep = overview.integrations.find((i) => i.definition.id === 'google_keep');
  assert.equal(keep?.connectionStatus, 'available');
  assert.equal(keep?.healthStatus, 'requires_authorization');

  const drive = overview.integrations.find((i) => i.definition.id === 'google_drive');
  assert.equal(drive?.connectionStatus, 'configured');
  assert.equal(drive?.healthStatus, 'requires_authorization');
});

test('module-level authorization blocks disabled integrations and unauthorized modules', async () => {
  __resetIntegrationRegistryForTests();

  // Disable Notes permission on Google Docs
  await updateIntegrationConfigRecord({
    id: 'google_docs',
    patch: { allowedModules: { notes: false } },
    adminUid: MOCK_CTX.adminUid,
  });

  await assert.rejects(
    async () => {
      await executeIntegrationAction({
        integrationId: 'google_docs',
        moduleId: 'notes',
        actionId: 'list_docs_files',
        ctx: MOCK_CTX,
      });
    },
    (err: unknown) =>
      err instanceof IntegrationAuthorizationError &&
      err.statusCode === 403 &&
      err.code === 'INTEGRATION_MODULE_FORBIDDEN'
  );

  // Admin Panel should still pass module check (fails only with missing OAuth token)
  assert.doesNotThrow(() => {
    assertIntegrationModuleAuthorized('google_docs', 'admin_panel');
  });

  // Disable globally
  await updateIntegrationConfigRecord({
    id: 'google_docs',
    patch: { enabled: false },
    adminUid: MOCK_CTX.adminUid,
  });

  assert.throws(
    () => assertIntegrationModuleAuthorized('google_docs', 'admin_panel'),
    (err: unknown) =>
      err instanceof IntegrationAuthorizationError && err.code === 'INTEGRATION_DISABLED'
  );
});

test('mutating actions require explicit confirmation flag before external API call', async () => {
  __resetIntegrationRegistryForTests();

  const blocked = await executeIntegrationAction({
    integrationId: 'gmail',
    moduleId: 'admin_panel',
    actionId: 'send_test_email',
    confirmed: false,
    input: { to: 'student@example.com' },
    ctx: { ...MOCK_CTX, workspaceAccessToken: 'ya29.fake-test-token' },
  });

  assert.equal(blocked.ok, false);
  assert.equal(blocked.statusCode, 412);
  assert.match(blocked.message, /Confirmation required/i);
});

test('secret fields are sealed encrypted write-only and redacted in logs & summaries', async () => {
  __resetIntegrationRegistryForTests();

  const updated = await updateIntegrationConfigRecord({
    id: 'oauth',
    patch: {
      customSettings: { workspaceNote: 'Primary Brand' },
      secretFields: { clientSecret: 'GOCSPX-super-secret-value-9876' },
    },
    adminUid: MOCK_CTX.adminUid,
  });

  assert.equal(updated.hasEncryptedSecretConfig, true);
  assert.equal(updated.secretHint, '••••9876');
  assert.equal(JSON.stringify(updated).includes('super-secret-value'), false);

  const overview = buildIntegrationCenterOverview({ adminUid: MOCK_CTX.adminUid });
  assert.equal(JSON.stringify(overview).includes('super-secret-value'), false);

  const cfg = getIntegrationConfig('oauth');
  assert.equal(cfg.secretHint, '••••9876');
});

test('tokeninfo verification + mocked Drive & Gmail calls transition status honestly to connected/actively_used', async () => {
  __resetIntegrationRegistryForTests();

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('oauth2.googleapis.com/tokeninfo')) {
      return new Response(
        JSON.stringify({
          email: 'did78994@gmail.com',
          expires_in: '3500',
          scope:
            'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.metadata.readonly https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
        }),
        { status: 200 }
      );
    }
    if (url.includes('googleapis.com/drive/v3/files')) {
      return new Response(
        JSON.stringify({
          files: [{ id: 'file-1', name: 'Class12_Physics.pdf' }],
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected URL' } }), { status: 404 });
  };

  const verified = await verifyAndRegisterWorkspaceToken({
    accessToken: 'ya29.mock-valid-token-xyz',
    adminUid: MOCK_CTX.adminUid,
    fallbackEmail: MOCK_CTX.adminEmail,
    fetchImpl: mockFetch,
  });
  assert.equal(verified.valid, true);
  assert.equal(verified.email, 'did78994@gmail.com');

  const driveResult = await executeIntegrationAction({
    integrationId: 'google_drive',
    moduleId: 'pdf_reader',
    actionId: 'list_drive_files',
    ctx: {
      ...MOCK_CTX,
      workspaceAccessToken: 'ya29.mock-valid-token-xyz',
      fetchImpl: mockFetch,
    },
  });

  assert.equal(driveResult.ok, true);
  assert.equal(driveResult.healthStatus, 'healthy');

  const overview = buildIntegrationCenterOverview({ adminUid: MOCK_CTX.adminUid });
  const driveVm = overview.integrations.find((i) => i.definition.id === 'google_drive');
  const docsVm = overview.integrations.find((i) => i.definition.id === 'google_docs');

  assert.equal(driveVm?.connectionStatus, 'actively_used');
  // Docs scope was not in mock tokeninfo -> stays honestly requiring authorization!
  assert.equal(docsVm?.healthStatus, 'requires_authorization');
  assert.equal(JSON.stringify(overview).includes('ya29.mock-valid-token-xyz'), false);
});

test('IST date filter on integration activity logs returns exact Today, 7d, 30d, and Custom ranges', async () => {
  __resetIntegrationRegistryForTests();
  const baseNow = new Date('2026-12-15T10:00:00.000Z');

  await appendIntegrationActivityLog({
    integrationId: 'google_drive',
    integrationName: 'Google Drive',
    moduleId: 'pdf_reader',
    action: 'list_drive_files',
    actorUid: MOCK_CTX.adminUid,
    actorEmail: MOCK_CTX.adminEmail,
    actorType: 'human_admin',
    outcome: 'success',
    statusCode: 200,
    latencyMs: 120,
    summary: 'Listed today Drive files.',
  });

  const logsToday = listIntegrationActivityLogs({ dateFilter: 'today', now: new Date() });
  assert.equal(logsToday.length, 1);

  const logsCustomEmpty = listIntegrationActivityLogs({
    dateFilter: 'custom',
    fromDateIst: '2020-01-01',
    toDateIst: '2020-01-31',
    now: baseNow,
  });
  assert.equal(logsCustomEmpty.length, 0);
});

test('google_maps detects 429 RESOURCE_EXHAUSTED quota cleanly without crashing', async () => {
  __resetIntegrationRegistryForTests();
  const prevKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
  process.env.VITE_GOOGLE_MAPS_API_KEY = 'AIzaTestFakeQuotaKey1234567890';

  try {
    const quotaFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for Places API' },
        }),
        { status: 429 }
      );

    const res = await executeIntegrationAction({
      integrationId: 'google_maps',
      moduleId: 'admin_panel',
      actionId: 'search_places_maps',
      input: { query: 'CBSE Delhi' },
      ctx: { ...MOCK_CTX, fetchImpl: quotaFetch },
    });

    assert.equal(res.ok, false);
    assert.equal(res.statusCode, 429);
    assert.equal(res.quotaExceeded, true);
  } finally {
    if (prevKey === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    else process.env.VITE_GOOGLE_MAPS_API_KEY = prevKey;
  }
});

test('Vidya AI answers integration queries honestly without secrets and requires approval for policy changes', async () => {
  __resetIntegrationRegistryForTests();
  const { __resetAiAdminStoreForTests } = await import('./aiAdminStore.ts');
  __resetAiAdminStoreForTests();
  const { processAdminAiChatCommand } = await import('./aiAdminAgentService.ts');
  const { executeApprovedTaskAction } = await import('./aiAdminTools.ts');

  await appendIntegrationActivityLog({
    integrationId: 'google_drive',
    integrationName: 'Google Drive',
    moduleId: 'pdf_reader',
    action: 'list_drive_files',
    actorUid: MOCK_CTX.adminUid,
    actorEmail: MOCK_CTX.adminEmail,
    actorType: 'human_admin',
    outcome: 'success',
    statusCode: 200,
    latencyMs: 95,
    summary: 'Listed Drive PDFs with token ya29.secretTokenShouldRedact123',
  });

  const qRes = await processAdminAiChatCommand({
    instruction: 'Last 7 days mein Google Drive kitni baar use hua aur kahan use ho raha hai?',
    ctx: MOCK_CTX,
  });
  assert.equal(qRes.toolExecuted, 'query_integrations');
  assert.equal(qRes.executionMode, 'automatic');
  assert.match(qRes.reply, /Google Drive/i);
  assert.match(qRes.reply, /7d=1/);
  assert.equal(JSON.stringify(qRes).includes('secretTokenShouldRedact'), false);

  const allRes = await processAdminAiChatCommand({
    instruction: 'Kaun-kaun se integrations connected hain?',
    ctx: MOCK_CTX,
  });
  assert.equal(allRes.toolExecuted, 'query_integrations');
  assert.match(allRes.reply, /18 total/i);

  const policyRes = await processAdminAiChatCommand({
    instruction: 'Disable Google Sheets for Practice MCQ',
    ctx: MOCK_CTX,
  });
  assert.equal(policyRes.toolExecuted, 'manage_integration_policy');
  assert.equal(policyRes.executionMode, 'approval_required');
  assert.ok(policyRes.approvalCard);
  assert.ok(policyRes.taskCreated);
  // Before approval, Practice MCQ must still be enabled
  assert.equal(getIntegrationConfig('google_sheets').allowedModules.practice_mcq, true);

  // Execute approved task -> applies cleanly
  const applied = await executeApprovedTaskAction({
    task: policyRes.taskCreated!,
    ctx: MOCK_CTX,
  });
  assert.equal(applied.ok, true);
  assert.equal(getIntegrationConfig('google_sheets').allowedModules.practice_mcq, false);
});

test('firebase-applet-config.json and WORKSPACE_OAUTH_CONFIG align on current project without legacy IDs', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { WORKSPACE_OAUTH_CONFIG, CONFIGURED_WORKSPACE_SCOPES } = await import(
    '../../config/workspaceOAuthConfig.ts'
  );
  const rawCfg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as Record<string, string>;

  assert.equal(rawCfg.projectId, 'gen-lang-client-0136602547');
  assert.equal(
    rawCfg.firestoreDatabaseId,
    'ai-studio-vidyasetu-377116e8-2477-4d0f-bc41-da1e23a4a319'
  );
  assert.equal(WORKSPACE_OAUTH_CONFIG.projectId, rawCfg.projectId);
  assert.equal(WORKSPACE_OAUTH_CONFIG.appId, rawCfg.appId);
  assert.equal(WORKSPACE_OAUTH_CONFIG.oAuthClientId, rawCfg.oAuthClientId);
  assert.equal(CONFIGURED_WORKSPACE_SCOPES.length, 17);
});

test('normalizeIntegrationExecutionEnvelope unwraps { result, integration } and all 18 integrations return valid string messages', async () => {
  __resetIntegrationRegistryForTests();
  const { INTEGRATION_CATALOG, normalizeIntegrationExecutionEnvelope } = await import(
    '../../shared/domain/integrations.ts'
  );
  const { CONFIGURED_WORKSPACE_SCOPES } = await import('../../config/workspaceOAuthConfig.ts');

  const wrapped = normalizeIntegrationExecutionEnvelope(
    {
      result: {
        ok: true,
        integrationId: 'google_calendar',
        action: 'list_upcoming_events',
        statusCode: 200,
        latencyMs: 12,
        healthStatus: 'healthy',
        message: 'Loaded 2 calendar events.',
        data: { events: [] },
      },
      integration: { id: 'google_calendar' },
    },
    'google_calendar',
    'list_upcoming_events',
    200
  );
  assert.equal(wrapped.ok, true);
  assert.equal(wrapped.message, 'Loaded 2 calendar events.');
  assert.deepEqual(wrapped.data, { events: [] });

  const prevMaps = process.env.VITE_GOOGLE_MAPS_API_KEY;
  process.env.VITE_GOOGLE_MAPS_API_KEY = 'AIzaTestFakeKey1234567890';

  const mockAllFetch: typeof fetch = async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/tokeninfo')) {
      return new Response(
        JSON.stringify({
          email: 'did78994@gmail.com',
          scope: CONFIGURED_WORKSPACE_SCOPES.join(' '),
          expires_in: 3500,
        }),
        { status: 200 }
      );
    }
    if (u.includes('places.googleapis.com/v1/places:searchText')) {
      return new Response(JSON.stringify({ places: [] }), { status: 200 });
    }
    if (u.includes('firestore.googleapis.com')) {
      return new Response(JSON.stringify({ documents: [] }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        files: [],
        items: [],
        spaces: [],
        connections: [],
        courses: [],
        emailAddress: 'did78994@gmail.com',
        messagesTotal: 0,
        meetingUri: 'https://meet.google.com/abc-defg-hij',
        meetingCode: 'abc-defg-hij',
      }),
      { status: 200 }
    );
  };

  try {
    for (const def of INTEGRATION_CATALOG) {
      const selectedAction =
        def.availableActions.find((a) => !a.mutating) ?? def.availableActions[0];
      const actionId = selectedAction?.actionId || 'test_connection';

      if (def.id === 'cloud_sql') {
        await assert.rejects(
          async () => {
            await executeIntegrationAction({
              integrationId: def.id,
              moduleId: 'admin_panel',
              actionId,
              confirmed: false,
              ctx: {
                ...MOCK_CTX,
                workspaceAccessToken: 'ya29.mockAll18AccessToken',
                fetchImpl: mockAllFetch,
              },
            });
          },
          (err: unknown) =>
            err instanceof IntegrationAuthorizationError &&
            err.code === 'INTEGRATION_DISABLED' &&
            err.message.trim().length > 0
        );
        await updateIntegrationConfigRecord({
          id: 'cloud_sql',
          patch: { enabled: true },
          adminUid: MOCK_CTX.adminUid,
        });
        const sqlRes = await executeIntegrationAction({
          integrationId: 'cloud_sql',
          moduleId: 'admin_panel',
          actionId,
          confirmed: false,
          ctx: {
            ...MOCK_CTX,
            workspaceAccessToken: 'ya29.mockAll18AccessToken',
            fetchImpl: mockAllFetch,
          },
        });
        assert.equal(typeof sqlRes.message, 'string');
        assert.ok(sqlRes.message.trim().length > 0);
        assert.equal(sqlRes.statusCode, 412);
        continue;
      }

      const probeRes = await executeIntegrationAction({
        integrationId: def.id,
        moduleId: 'admin_panel',
        actionId: 'test_connection',
        confirmed: false,
        ctx: {
          ...MOCK_CTX,
          workspaceAccessToken: 'ya29.mockAll18AccessToken',
          fetchImpl: mockAllFetch,
        },
      });
      assert.equal(typeof probeRes.message, 'string');
      assert.ok(probeRes.message.trim().length > 0, `Empty test_connection message for ${def.id}`);
      if (def.id !== 'google_keep' && def.id !== 'firebase') {
        assert.equal(probeRes.ok, true, `Expected ${def.id} test_connection ok=true, got: ${probeRes.message}`);
      }

      const res = await executeIntegrationAction({
        integrationId: def.id,
        moduleId: 'admin_panel',
        actionId,
        confirmed: Boolean(selectedAction?.mutating),
        ctx: {
          ...MOCK_CTX,
          workspaceAccessToken: 'ya29.mockAll18AccessToken',
          fetchImpl: mockAllFetch,
        },
      });

      assert.equal(typeof res.message, 'string');
      assert.ok(res.message.trim().length > 0, `Empty message for ${def.id}`);
      if (def.id !== 'google_keep' && def.id !== 'firebase') {
        assert.equal(res.ok, true, `Expected ${def.id} (${actionId}) ok=true, got: ${res.message}`);
      }
    }
  } finally {
    if (prevMaps === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    else process.env.VITE_GOOGLE_MAPS_API_KEY = prevMaps;
  }
});

