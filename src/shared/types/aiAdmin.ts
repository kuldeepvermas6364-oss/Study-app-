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
  | 'delete_permanent'
  | 'modify_permissions'
  | 'modify_security_settings'
  | 'export_student_pii';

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
  approvalCard?: AiAdminPendingApprovalPreview;
  structuredData?: Record<string, unknown>;
  missingFieldsPrompt?: string[];
}

export interface AiAdminChatResponse {
  reply: string;
  messages: AiAdminChatMessage[];
  toolExecuted?: string;
  executionMode?: AiAdminExecutionMode;
  approvalCard?: AiAdminPendingApprovalPreview;
  taskCreated?: AiAdminTask;
  structuredData?: Record<string, unknown>;
  missingFieldsPrompt?: string[];
  providerUsed?: 'groq' | 'gemini' | 'deterministic';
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
