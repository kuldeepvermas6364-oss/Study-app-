import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_CATALOG_BY_ID,
  VIDYA_MODULES_LIST,
  buildIntegrationSummary,
  createDefaultIntegrationConfig,
  redactSensitiveText,
  resolveIntegrationStatus,
  sanitizeForAuditLog,
} from './integrations.ts';

test('catalog contains all 18 required AI Studio integrations across 6 categories', () => {
  assert.equal(INTEGRATION_CATALOG.length, 18);
  const ids = new Set(INTEGRATION_CATALOG.map((i) => i.id));
  const expected = [
    'firebase',
    'cloud_sql',
    'oauth',
    'google_drive',
    'google_picker',
    'google_docs',
    'google_sheets',
    'google_slides',
    'google_keep',
    'google_tasks',
    'gmail',
    'google_chat',
    'google_meet',
    'contacts',
    'google_classroom',
    'google_forms',
    'google_calendar',
    'google_maps',
  ];
  for (const id of expected) {
    assert.ok(ids.has(id as never), `Missing integration ${id}`);
  }
  assert.equal(VIDYA_MODULES_LIST.length, 9);
});

test('status resolver never reports Google Drive connected when Workspace token is absent', () => {
  const drive = INTEGRATION_CATALOG_BY_ID.google_drive;
  const cfg = createDefaultIntegrationConfig(drive);
  const status = resolveIntegrationStatus(drive, cfg, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: true,
    oauthBrandConfigured: true,
    workspaceTokenPresent: false,
    grantedWorkspaceScopes: [],
    executionCountTotal: 0,
    executionCountLast7Days: 0,
    errorCountLast7Days: 0,
  });
  assert.equal(status.connectionStatus, 'configured');
  assert.equal(status.healthStatus, 'requires_authorization');
  assert.equal(status.missingScopes.length, 2);
});

test('status resolver promotes Google Drive to authorized and actively_used with real scopes & activity', () => {
  const drive = INTEGRATION_CATALOG_BY_ID.google_drive;
  const cfg = createDefaultIntegrationConfig(drive);

  const authOnly = resolveIntegrationStatus(drive, cfg, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: false,
    oauthBrandConfigured: true,
    workspaceTokenPresent: true,
    grantedWorkspaceScopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    executionCountTotal: 0,
    executionCountLast7Days: 0,
    errorCountLast7Days: 0,
  });
  assert.equal(authOnly.connectionStatus, 'authorized');
  assert.equal(authOnly.missingScopes.length, 0);

  const active = resolveIntegrationStatus(drive, cfg, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: false,
    oauthBrandConfigured: true,
    workspaceTokenPresent: true,
    grantedWorkspaceScopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    executionCountTotal: 4,
    executionCountLast7Days: 4,
    errorCountLast7Days: 0,
  });
  assert.equal(active.connectionStatus, 'actively_used');
  assert.equal(active.healthStatus, 'healthy');
});

test('Cloud SQL remains disabled by default and never claims connected without credentials', () => {
  const sql = INTEGRATION_CATALOG_BY_ID.cloud_sql;
  const cfg = createDefaultIntegrationConfig(sql);
  assert.equal(cfg.enabled, false);

  const disabled = resolveIntegrationStatus(sql, cfg, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: false,
    oauthBrandConfigured: true,
    workspaceTokenPresent: false,
    grantedWorkspaceScopes: [],
    executionCountTotal: 0,
    executionCountLast7Days: 0,
    errorCountLast7Days: 0,
  });
  assert.equal(disabled.connectionStatus, 'disabled');
  assert.equal(disabled.healthStatus, 'disabled');

  const enabledNoEnv = resolveIntegrationStatus(sql, { ...cfg, enabled: true }, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: false,
    oauthBrandConfigured: true,
    workspaceTokenPresent: false,
    grantedWorkspaceScopes: [],
    executionCountTotal: 0,
    executionCountLast7Days: 0,
    errorCountLast7Days: 0,
  });
  assert.equal(enabledNoEnv.connectionStatus, 'available');
  assert.equal(enabledNoEnv.healthStatus, 'requires_authorization');
});

test('Google Keep honestly reports Enterprise Domain-Wide Delegation requirement', () => {
  const keep = INTEGRATION_CATALOG_BY_ID.google_keep;
  const cfg = createDefaultIntegrationConfig(keep);
  const res = resolveIntegrationStatus(keep, cfg, {
    firebaseConfigured: true,
    cloudSqlEnvConfigured: false,
    mapsKeyConfigured: false,
    oauthBrandConfigured: true,
    workspaceTokenPresent: true,
    grantedWorkspaceScopes: ['https://www.googleapis.com/auth/drive.file'],
    executionCountTotal: 0,
    executionCountLast7Days: 0,
    errorCountLast7Days: 0,
  });
  assert.equal(res.connectionStatus, 'available');
  assert.equal(res.healthStatus, 'requires_authorization');
  assert.match(res.healthMessage, /Enterprise Workspace Domain-Wide Delegation/i);
});

test('secret redaction strips Bearer tokens, ya29 OAuth tokens, AIza keys, and object secret keys', () => {
  const raw = 'Failed auth Bearer ya29.a0AfH6SM_secret_token_value with AIzaSyDUMMYKEY123456789012345';
  const clean = redactSensitiveText(raw);
  assert.ok(!clean.includes('ya29.'));
  assert.ok(!clean.includes('AIza'));

  const obj = sanitizeForAuditLog({
    action: 'test',
    accessToken: 'ya29.supersecret',
    clientSecret: 'sec_12345',
    nested: { authorization: 'Bearer abcdefgh' },
  });
  assert.equal(obj.accessToken, '[REDACTED]');
  assert.equal(obj.clientSecret, '[REDACTED]');
  assert.equal(obj.nested.authorization, '[REDACTED]');
});

test('buildIntegrationSummary counts states accurately', () => {
  const summary = buildIntegrationSummary(
    INTEGRATION_CATALOG.map((def) => {
      const cfg = createDefaultIntegrationConfig(def);
      const resolved = resolveIntegrationStatus(def, cfg, {
        firebaseConfigured: true,
        firebaseProjectId: 'p1',
        firebaseDatabaseId: 'db1',
        cloudSqlEnvConfigured: false,
        mapsKeyConfigured: true,
        oauthBrandConfigured: true,
        workspaceTokenPresent: false,
        grantedWorkspaceScopes: [],
        executionCountTotal: def.id === 'firebase' ? 2 : 0,
        executionCountLast7Days: def.id === 'firebase' ? 2 : 0,
        errorCountLast7Days: 0,
      });
      return {
        definition: def,
        config: cfg,
        ...resolved,
        activeModuleCount: Object.values(cfg.allowedModules).filter(Boolean).length,
        executionCountTotal: def.id === 'firebase' ? 2 : 0,
        executionCountLast7Days: def.id === 'firebase' ? 2 : 0,
        errorCountLast7Days: 0,
        nonSecretConfigSummary: [],
      };
    })
  );
  assert.equal(summary.totalIntegrations, 18);
  assert.equal(summary.disabledCount, 1); // cloud_sql
  assert.equal(summary.activelyUsedCount, 1); // firebase
  assert.equal(summary.connectedCount, 1);
});
