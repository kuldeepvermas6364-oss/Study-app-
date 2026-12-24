/**
 * Shared Contracts for Vidya AI — Fully Integrated AI Admin Manager
 * Covers Personal Admin Access, Granular Permissions, 3-Mode Execution Policies,
 * IST Content Scheduling, Notifications, Revisions, Audit Logs, Workflows, and Chat.
 */

import type {
  NotificationCategory,
  NotificationPriority,
  TargetAudienceScope,
} from './notifications.ts';

export type AiAdminPermissionKey =
  | 'readDashboard'
  | 'manageMaterials'
  | 'organizeCurriculum'
  | 'scheduleContent'
  | 'publishApprovedContent'
  | 'manageNotifications'
  | 'editContent'
  | 'generateReports'
  | 'viewAuditLogs'
  | 'manageTasks';

export type AiAdminPermissions = Record<AiAdminPermissionKey, boolean>;

export interface AiAdminApprovalPolicies {
  requireApprovalForPublish: boolean;
  requireApprovalForNotifications: boolean;
  requireApprovalForContentEdits: boolean;
  allowAutoScheduleApproved: boolean;
  allowAutoDraftOrganize: boolean;
}

export type AiJarvisState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'PLANNING'
  | 'EXECUTING'
  | 'WAITING_FOR_APPROVAL'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'COMPLETED'
  | 'ERROR';

export type AiAutonomyMode = 'full_auto' | 'balanced_approval' | 'strict_review';

export type AiPersonalityMode = 'jarvis_hinglish' | 'executive_english' | 'friendly_hindi';

export type AiTtsProviderMode = 'auto_groq' | 'groq_orpheus' | 'browser';

export type AiVoiceLanguageMode = 'en-IN' | 'hi-IN' | 'hinglish';

export interface AiVoiceSettings {
  language: AiVoiceLanguageMode;
  ttsEnabled: boolean;
  autoSpeakResponses: boolean;
  speechRate: number;
  preferredVoiceName: string;
  sttMode: 'auto' | 'browser' | 'groq_whisper';
  ttsProvider?: AiTtsProviderMode;
  groqTtsVoice?: string;
  handsFreeLoopEnabled?: boolean;
  silenceTimeoutMs?: number;
}

export interface AiProviderGovernanceConfig {
  preferredModel: string;
  fallbackModel: string;
  temperature: number;
  maxTokens: number;
  enableMultiStepPlanning: boolean;
  enableMemoryContext: boolean;
}

export interface AiErrorLogEntry {
  id: string;
  timestamp: string;
  istTimestamp: string;
  source: 'groq' | 'gemini' | 'sarvam' | 'whisper' | 'tool' | 'scheduler' | 'system';
  code: string;
  message: string;
  model?: string;
}

export interface AiProviderTelemetrySnapshot {
  configured: boolean;
  activeModel: string;
  fallbackModel: string;
  lastCheckedAt?: string;
  lastKnownAvailableModels: string[];
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitCount: number;
  avgLatencyMs: number;
  lastLatencyMs: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  voiceTranscriptionsCount: number;
  ttsSynthesesCount?: number;
  ttsFallbackCount?: number;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastErrorMessage?: string;
  recentErrors: AiErrorLogEntry[];
}

export interface AiAdminConfig {
  id: string;
  enabled: boolean;
  paused: boolean;
  revokedAt: string;
  workingHoursEnabled: boolean;
  workingHoursStartIst: string; // HH:MM
  workingHoursEndIst: string; // HH:MM
  timezone: 'Asia/Kolkata';
  permissions: AiAdminPermissions;
  approvalPolicies: AiAdminApprovalPolicies;
  autonomyMode?: AiAutonomyMode;
  personalityMode?: AiPersonalityMode;
  providerSettings?: AiProviderGovernanceConfig;
  voiceSettings?: AiVoiceSettings;
  updatedByUid: string;
  updatedAt: string;
}

export type AiAdminExecutionMode = 'automatic' | 'approval_required' | 'restricted';

export type AiAdminTaskStatus =
  | 'uploaded'
  | 'processing'
  | 'draft'
  | 'pending_approval'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'completed'
  | 'failed'
  | 'archived'
  | 'rejected'
  | 'cancelled';

export type AiAdminApprovalStatus = 'not_required' | 'pending' | 'approved' | 'rejected';

export type AiAdminTaskType =
  | 'publish_material'
  | 'schedule_note'
  | 'send_notification'
  | 'organize_material'
  | 'edit_content'
  | 'manage_test'
  | 'generate_report'
  | 'workflow_run'
  | 'duplicate_check'
  | 'quality_check'
  | 'web_research'
  | 'manage_integration_policy';

export interface AiAdminTask {
  id: string;
  taskType: AiAdminTaskType | string;
  title: string;
  description: string;
  executionMode: AiAdminExecutionMode;
  status: AiAdminTaskStatus;
  approvalStatus: AiAdminApprovalStatus;
  targetModule: string;
  targetResourceType: string;
  targetResourceId: string;
  payloadJson: string;
  resultJson: string;
  scheduledFor: string; // UTC ISO or ""
  scheduledIstLabel: string;
  idempotencyKey: string;
  retryCount: number;
  maxRetries: number;
  lastError: string;
  workflowId: string;
  requestedByUid: string;
  approvedByUid: string;
  approvedAt: string;
  executedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiAdminAuditLogEntry {
  id: string;
  actorType: 'vidya_ai_admin' | 'human_admin' | 'scheduler';
  actorUid: string;
  actorEmail: string;
  action: string;
  toolName: string;
  executionMode: AiAdminExecutionMode;
  resourceType: string;
  resourceId: string;
  summary: string;
  reason: string;
  approvalStatus: AiAdminApprovalStatus | 'blocked';
  outcome: 'success' | 'queued' | 'blocked' | 'failed';
  istTimestamp: string;
  createdAt: string;
}

export type ContentRevisionResourceType =
  | 'note'
  | 'pdf_document'
  | 'pyq'
  | 'test'
  | 'announcement';

export interface ContentRevisionRecord {
  id: string;
  resourceType: ContentRevisionResourceType;
  resourceId: string;
  title: string;
  changeSummary: string;
  editedByActor: 'vidya_ai_admin' | 'human_admin';
  actorUid: string;
  beforeSnapshotJson: string;
  afterSnapshotJson: string;
  istTimestamp: string;
  createdAt: string;
}

export type AiAdminWorkflowId =
  | 'new_notes_publication'
  | 'scheduled_notifications'
  | 'daily_admin_report'
  | 'content_quality_check'
  | 'weekly_content_plan';

export interface AiAdminWorkflowDefinition {
  id: AiAdminWorkflowId;
  name: string;
  description: string;
  executionMode: AiAdminExecutionMode;
  requiredPermission: AiAdminPermissionKey;
  steps: string[];
}

export interface AiAdminModuleInfo {
  id: string;
  label: string;
  collectionName: string;
  purpose: string;
  supportedOperations: string[];
  aiExecutionMode: AiAdminExecutionMode;
  requiredRbacRole: string;
}

export interface VidyaSetuAppScreenInfo {
  id: string;
  area: 'student' | 'admin' | 'public';
  routePath: string;
  label: string;
  purpose: string;
  available: boolean;
  unavailableReason?: string;
  requiredRole: 'public' | 'student' | 'admin';
  navTarget: {
    targetArea: 'admin_module' | 'student_view' | 'student_section';
    moduleId?: string;
    studentView?: 'landing' | 'normal' | 'audio';
    studentSection?: string;
  };
}

export type AiAdminToolName =
  | 'get_admin_dashboard'
  | 'search_study_materials'
  | 'get_material_details'
  | 'create_material_draft'
  | 'update_material_metadata'
  | 'organize_material'
  | 'check_duplicates'
  | 'schedule_publication'
  | 'bulk_schedule_notes'
  | 'publish_approved_material'
  | 'create_notification_draft'
  | 'schedule_notification'
  | 'send_approved_notification'
  | 'get_publication_history'
  | 'get_pending_approvals'
  | 'get_task_status'
  | 'retry_task'
  | 'generate_admin_report'
  | 'create_content_revision'
  | 'edit_content_with_revision'
  | 'restore_content_revision'
  | 'search_web_content'
  | 'run_workflow'
  | 'query_integrations'
  | 'manage_integration_policy'
  | 'query_adsterra_revenue'
  | 'navigate_app'
  | 'control_screen'
  | 'manage_tests'
  | 'inspect_students_summary'
  | 'check_system_health'
  | 'manage_memory'
  | 'execute_voice_approval'
  | 'manage_videos'
  | 'manage_content_lifecycle'
  | 'manage_curriculum'
  | 'manage_audio_lessons'
  | 'manage_app_settings'
  | 'manage_students_safe'
  | 'manage_team_safe'
  | 'undo_last_action'
  | 'delete_permanent'
  | 'modify_permissions'
  | 'modify_security_settings'
  | 'export_student_pii';

export interface ToolRegistryCatalogEntry {
  toolName: AiAdminToolName;
  category: 'navigation' | 'content' | 'tests' | 'notifications' | 'analytics' | 'diagnostics' | 'integrations' | 'memory' | 'restricted';
  defaultMode: AiAdminExecutionMode;
  requiredPermission: AiAdminPermissionKey | null;
  targetModule: string;
  description: string;
  parametersSchema: string;
}

export interface AiExecutionStep {
  id: string;
  stepNumber: number;
  title: string;
  toolName?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'waiting_approval' | 'failed';
  detail: string;
  durationMs?: number;
}

export interface AiNavigationIntent {
  targetArea: 'admin_module' | 'student_view' | 'student_section';
  moduleId?: string;
  studentView?: 'landing' | 'normal' | 'audio';
  studentSection?: string;
  filterClassLevel?: 10 | 12;
  filterSubject?: string;
  filterSearchQuery?: string;
  label: string;
}

export interface AiScreenContext {
  activeModule?: string;
  activeModuleLabel?: string;
  currentView?: 'landing' | 'normal' | 'audio' | 'admin' | 'admin-login';
  theme?: 'light' | 'dark';
  textScale?: 'standard' | 'large' | 'xlarge';
  highContrast?: boolean;
  visibleControls?: string[];
  visibleInputs?: string[];
}

export type AiScreenActionType =
  | 'set_theme'
  | 'set_text_scale'
  | 'toggle_high_contrast'
  | 'scroll'
  | 'refresh_data'
  | 'switch_ai_tab'
  | 'apply_filter'
  | 'fill_field'
  | 'click_control';

export interface AiScreenAction {
  id: string;
  type: AiScreenActionType;
  label: string;
  value?: string | number | boolean;
  target?: string;
  direction?: 'up' | 'down' | 'top' | 'bottom';
  delayMs?: number;
}

export interface AiAdminDashboardIntelligence {
  generatedAtIst: string;
  aiStatus: {
    enabled: boolean;
    paused: boolean;
    revoked: boolean;
    withinWorkingHoursIst: boolean;
  };
  taskMetrics: {
    totalTasks: number;
    scheduledTodayIst: number;
    scheduledUpcoming: number;
    pendingApproval: number;
    completedCount: number;
    failedCount: number;
    runningCount: number;
  };
  contentMetrics: {
    totalNotes: number;
    draftNotes: number;
    totalPdfs: number;
    draftPdfs: number;
    totalPyqs: number;
    pendingPyqs: number;
    totalTests: number;
    totalAnnouncements: number;
    scheduledAnnouncements: number;
  };
  recentFailures: AiAdminTask[];
  pendingApprovals: AiAdminTask[];
  scheduledQueue: AiAdminTask[];
  recentActivity: AiAdminAuditLogEntry[];
}

export interface AiAdminPendingApprovalPreview {
  taskId: string;
  title: string;
  summary: string;
  targetModule: string;
  executionMode: 'approval_required';
  scheduledIstLabel?: string;
  previewData?: Record<string, unknown>;
}

export interface AiAdminChatMessage {
  id: string;
  role: 'admin' | 'assistant';
  text: string;
  createdAt: string;
  istTimestamp: string;
  toolExecuted?: string;
  executionMode?: AiAdminExecutionMode;
  jarvisState?: AiJarvisState;
  executionSteps?: AiExecutionStep[];
  navigationIntent?: AiNavigationIntent;
  uiActions?: AiScreenAction[];
  refreshRequired?: boolean;
  approvalCard?: AiAdminPendingApprovalPreview;
  structuredData?: Record<string, unknown>;
  missingFieldsPrompt?: string[];
  spokenText?: string;
  revisionId?: string;
  providerUsed?: 'groq' | 'gemini' | 'deterministic';
  modelUsed?: string;
  latencyMs?: number;
  tokenUsage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  providerError?: string;
}

export interface AiConversationSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessagePreview: string;
  messages: AiAdminChatMessage[];
}

export type AiMemoryCategory =
  | 'user_preference'
  | 'communication_preference'
  | 'application_instruction'
  | 'project_info'
  | 'important_decision'
  | 'repeated_instruction'
  | 'workflow_preference'
  | 'saved_fact'
  | 'custom_reminder'
  | 'preference'
  | 'task_reference'
  | 'frequent_command'
  | 'operational_note';

export interface AiMemoryItem {
  id: string;
  userId?: string;
  category: AiMemoryCategory;
  key: string;
  value: string;
  createdAt?: string;
  updatedAt: string;
  sourceReference?: string;
  source: 'admin' | 'system';
  active?: boolean;
}

export interface AiAdminMemoryState {
  items: AiMemoryItem[];
  recentCommandCounts: Record<string, number>;
  lastUpdatedAt: string;
}

export interface AiAdminChatResponse {
  reply: string;
  conversationId: string;
  conversations: Array<Omit<AiConversationSession, 'messages'>>;
  messages: AiAdminChatMessage[];
  jarvisState: AiJarvisState;
  executionSteps?: AiExecutionStep[];
  navigationIntent?: AiNavigationIntent;
  uiActions?: AiScreenAction[];
  refreshRequired?: boolean;
  toolExecuted?: string;
  executionMode?: AiAdminExecutionMode;
  approvalCard?: AiAdminPendingApprovalPreview;
  taskCreated?: AiAdminTask;
  structuredData?: Record<string, unknown>;
  missingFieldsPrompt?: string[];
  spokenText?: string;
  revisionId?: string;
  providerUsed?: 'groq' | 'gemini' | 'deterministic';
  modelUsed?: string;
  latencyMs?: number;
  tokenUsage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  providerError?: string;
}

export interface AiAdminNotificationDraftInput {
  title: string;
  titleHi?: string;
  message: string;
  messageHi?: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  targetScope?: TargetAudienceScope;
  scheduledForIst?: string; // e.g. "2026-12-16 08:00"
  actionSection?: string;
}

export interface AiAdminBulkScheduleItemInput {
  resourceType: 'note' | 'pdf_document' | 'test';
  resourceId: string;
  title: string;
  classLevel?: 10 | 12;
  subjectName?: string;
  chapterTitle?: string;
}

export interface AiAdminBulkSchedulePreviewItem {
  index: number;
  resourceId: string;
  resourceType: 'note' | 'pdf_document' | 'test';
  title: string;
  scheduledForUtc: string;
  scheduledIstLabel: string;
  idempotencyKey: string;
}
