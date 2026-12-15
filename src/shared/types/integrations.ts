/**
 * Shared Contracts for VidyaSetu Centralized Integration Control Center
 * Covers all 18 Google AI Studio Integrations across 6 categories,
 * strict lifecycle status differentiation, module-level RBAC permissions,
 * redacted activity logs, and health diagnostics.
 */

export type IntegrationCategoryId =
  | 'database_auth'
  | 'cloud_storage'
  | 'productivity'
  | 'communication'
  | 'education'
  | 'calendar_location';

export type IntegrationId =
  | 'firebase'
  | 'cloud_sql'
  | 'oauth'
  | 'google_drive'
  | 'google_picker'
  | 'google_docs'
  | 'google_sheets'
  | 'google_slides'
  | 'google_keep'
  | 'google_tasks'
  | 'gmail'
  | 'google_chat'
  | 'google_meet'
  | 'contacts'
  | 'google_classroom'
  | 'google_forms'
  | 'google_calendar'
  | 'google_maps';

export type VidyaModuleId =
  | 'study_material'
  | 'notes'
  | 'pdf_reader'
  | 'admin_panel'
  | 'study_planner'
  | 'practice_mcq'
  | 'online_tests'
  | 'student_profile'
  | 'vidya_ai';

export type IntegrationConnectionStatus =
  | 'available'
  | 'configured'
  | 'connected'
  | 'authorized'
  | 'actively_used'
  | 'error'
  | 'disabled';

export type IntegrationHealthStatus =
  | 'healthy'
  | 'connected'
  | 'requires_authorization'
  | 'warning'
  | 'error'
  | 'disabled';

export type IntegrationAuthType =
  | 'firebase_project'
  | 'oauth_workspace'
  | 'oauth_enterprise_dwd'
  | 'api_key'
  | 'sql_credentials'
  | 'oauth_client';

export interface IntegrationModuleUsageMapping {
  moduleId: VidyaModuleId;
  moduleLabel: string;
  purpose: string;
  readOrWrite: 'read' | 'write' | 'read_write';
}

export interface IntegrationCatalogDefinition {
  id: IntegrationId;
  name: string;
  shortName: string;
  categoryId: IntegrationCategoryId;
  categoryLabel: string;
  description: string;
  authType: IntegrationAuthType;
  apiEndpointHost: string;
  requiredScopes: string[];
  defaultAllowedModules: VidyaModuleId[];
  moduleUsages: IntegrationModuleUsageMapping[];
  deploymentNotes: string;
  setupInstructions: string[];
  supportsLiveExecution: boolean;
  availableActions: Array<{
    actionId: string;
    label: string;
    description: string;
    mutating: boolean;
  }>;
}

export interface IntegrationPersistedConfig {
  id: IntegrationId;
  enabled: boolean;
  allowedModules: Record<VidyaModuleId, boolean>;
  customSettings: Record<string, string>; // Non-secret settings only (folderId, sheetId, calendarId, sqlHostLabel)
  hasEncryptedSecretConfig?: boolean;
  secretHint?: string; // Masked suffix only (e.g. "••••ab12")
  lastHealthStatus?: IntegrationHealthStatus;
  lastHealthMessage?: string;
  lastTestedAt?: string;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastErrorMessage?: string;
  lastLatencyMs?: number;
  updatedAt: string;
  updatedByUid: string;
}

export interface IntegrationRuntimeSignals {
  firebaseConfigured: boolean;
  firebaseProjectId?: string;
  firebaseDatabaseId?: string;
  cloudSqlEnvConfigured: boolean;
  cloudSqlHostLabel?: string;
  mapsKeyConfigured: boolean;
  oauthBrandConfigured: boolean;
  oauthProjectId?: string;
  oauthClientId?: string;
  workspaceTokenPresent: boolean;
  workspaceTokenEmail?: string;
  grantedWorkspaceScopes: string[];
  executionCountTotal: number;
  executionCountLast7Days: number;
  errorCountLast7Days: number;
}

export interface IntegrationViewModel {
  definition: IntegrationCatalogDefinition;
  config: IntegrationPersistedConfig;
  connectionStatus: IntegrationConnectionStatus;
  healthStatus: IntegrationHealthStatus;
  healthMessage: string;
  authorizedScopes: string[];
  missingScopes: string[];
  activeModuleCount: number;
  executionCountTotal: number;
  executionCountLast7Days: number;
  errorCountLast7Days: number;
  nonSecretConfigSummary: Array<{ label: string; value: string }>;
}

export interface IntegrationActivityLogEntry {
  id: string;
  integrationId: IntegrationId;
  integrationName: string;
  moduleId: VidyaModuleId;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorType: 'human_admin' | 'vidya_ai_admin' | 'system';
  outcome: 'success' | 'blocked' | 'error';
  statusCode: number;
  latencyMs: number;
  summary: string;
  errorMessage?: string;
  istTimestamp: string;
  createdAt: string;
}

export interface IntegrationCenterSummary {
  totalIntegrations: number;
  connectedCount: number;
  authorizedCount: number;
  configuredCount: number;
  availableCount: number;
  disabledCount: number;
  requiresAuthCount: number;
  errorCount: number;
  activelyUsedCount: number;
}

export interface IntegrationCenterOverviewResponse {
  summary: IntegrationCenterSummary;
  integrations: IntegrationViewModel[];
  recentActivity: IntegrationActivityLogEntry[];
  workspaceSession: {
    connected: boolean;
    accountEmail?: string;
    grantedScopes: string[];
    oauthProjectId: string;
    oauthClientId: string;
  };
  generatedAtIst: string;
}
