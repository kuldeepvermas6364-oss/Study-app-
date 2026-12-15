/**
 * Vidya AI Admin Knowledge Base, Execution Mode Matrix & IST Scheduling Engine
 *
 * Strictly reflects the actual VidyaSetu Admin Panel modules and RBAC permissions.
 * All scheduling defaults to India Standard Time (Asia/Kolkata, UTC+05:30).
 */

import type {
  AiAdminConfig,
  AiAdminExecutionMode,
  AiAdminModuleInfo,
  AiAdminPermissionKey,
  AiAdminPermissions,
  AiAdminToolName,
  AiAdminWorkflowDefinition,
  AiAdminWorkflowId,
} from '../../shared/types/aiAdmin.ts';

export const IST_TIMEZONE = 'Asia/Kolkata' as const;
const IST_OFFSET_MS = 330 * 60 * 1000;

export const DEFAULT_AI_ADMIN_PERMISSIONS: AiAdminPermissions = {
  readDashboard: true,
  manageMaterials: true,
  organizeCurriculum: true,
  scheduleContent: true,
  publishApprovedContent: true,
  manageNotifications: true,
  editContent: true,
  generateReports: true,
  viewAuditLogs: true,
  manageTasks: true,
};

export function createDefaultAiAdminConfig(updatedByUid = 'system'): AiAdminConfig {
  return {
    id: 'global',
    enabled: true,
    paused: false,
    revokedAt: '',
    workingHoursEnabled: false,
    workingHoursStartIst: '06:00',
    workingHoursEndIst: '22:00',
    timezone: IST_TIMEZONE,
    permissions: { ...DEFAULT_AI_ADMIN_PERMISSIONS },
    approvalPolicies: {
      requireApprovalForPublish: true,
      requireApprovalForNotifications: true,
      requireApprovalForContentEdits: true,
      allowAutoScheduleApproved: true,
      allowAutoDraftOrganize: true,
    },
    updatedByUid,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Discovered real Admin Panel modules inside VidyaSetu (AdminPanel.tsx & backend routes).
 */
export const ADMIN_PANEL_MODULES: readonly AiAdminModuleInfo[] = [
  {
    id: 'overview',
    label: 'Dashboard Overview',
    collectionName: 'boards,subjects,chapters,notes,pyqs,tests',
    purpose: 'Real-time totals for Class 10 & Class 12 curriculum, drafts, and verification backlog.',
    supportedOperations: ['read_metrics', 'daily_summary', 'quality_scan'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'all_admins',
  },
  {
    id: 'boards',
    label: 'Education Boards',
    collectionName: 'boards',
    purpose: 'Manage boards (CBSE, UPMSP, BSEB, etc.) supporting strictly Class 10 and Class 12.',
    supportedOperations: ['list_boards', 'assign_board_to_draft'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'classes',
    label: 'Classes (10 & 12)',
    collectionName: 'classes',
    purpose: 'Activation and configuration strictly for Class 10 and Class 12.',
    supportedOperations: ['read_class_configs'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'streams',
    label: 'Streams',
    collectionName: 'streams',
    purpose: 'Academic streams per board and class (Science, Commerce, Humanities, General).',
    supportedOperations: ['list_streams', 'resolve_stream_context'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'subjects',
    label: 'Subjects',
    collectionName: 'subjects',
    purpose: 'Subject catalog scoped to board, class (10/12), medium, and stream.',
    supportedOperations: ['list_subjects', 'match_subject'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'chapters',
    label: 'Chapters',
    collectionName: 'chapters',
    purpose: 'Ordered curriculum chapters inside each subject.',
    supportedOperations: ['list_chapters', 'match_chapter'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'topics',
    label: 'Topics',
    collectionName: 'topics',
    purpose: 'Fine-grained ordered topics inside chapters.',
    supportedOperations: ['list_topics', 'tag_topic'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'notes',
    label: 'Study Notes',
    collectionName: 'notes',
    purpose: 'Markdown/text/PDF lesson notes linked to chapter and topic.',
    supportedOperations: [
      'search_notes',
      'create_draft',
      'check_duplicates',
      'edit_with_revision',
      'schedule_publication',
      'publish_after_approval',
    ],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'pdf_docs',
    label: 'PDF Library',
    collectionName: 'pdf_documents',
    purpose: 'Uploaded study PDFs with OCR text extraction and verification status.',
    supportedOperations: [
      'search_pdfs',
      'create_draft',
      'check_duplicates',
      'edit_with_revision',
      'schedule_publication',
      'publish_after_approval',
    ],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'pyqs',
    label: 'PYQ Manager',
    collectionName: 'pyqs',
    purpose: 'Previous year questions with year, marks, format, and mandatory verification gate.',
    supportedOperations: ['search_pyqs', 'quality_check', 'edit_draft_with_revision'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager_or_reviewer',
  },
  {
    id: 'papers',
    label: 'Question Papers',
    collectionName: 'question_papers',
    purpose: 'Official previous year question paper PDFs with exam year and marks.',
    supportedOperations: ['search_papers', 'quality_check'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager_or_reviewer',
  },
  {
    id: 'repeated',
    label: 'Repeated Clusters',
    collectionName: 'repeated_questions',
    purpose: 'Clusters grouping recurring board exam concepts and exact repeats.',
    supportedOperations: ['inspect_clusters'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'reviewer',
  },
  {
    id: 'audio',
    label: 'Audio Content',
    collectionName: 'audio_content',
    purpose: 'Accessible audio lessons and transcripts synced across Normal and Audio modes.',
    supportedOperations: ['search_audio', 'quality_check'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'tests',
    label: 'Practice Tests & Quizzes',
    collectionName: 'tests,test_questions',
    purpose: 'Timed chapter/subject tests and MCQ question bank (including Web Search MCQ tools).',
    supportedOperations: ['search_tests', 'generate_mcq_drafts', 'schedule_publication'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'announcements',
    label: 'Notifications & Alerts',
    collectionName: 'notificationsStore',
    purpose: 'Student announcements, exam alerts, target-scoped notices, and scheduled broadcasts.',
    supportedOperations: [
      'draft_notification',
      'preview_notification',
      'schedule_after_approval',
      'send_after_approval',
      'view_delivery_stats',
    ],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'admin',
  },
  {
    id: 'assets',
    label: 'Uploaded Assets',
    collectionName: 'uploaded_assets',
    purpose: 'Cloudinary / chunked Firestore media file registry for PDFs, DOCX, audio, icons.',
    supportedOperations: ['inspect_assets'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'content_manager',
  },
  {
    id: 'publishing',
    label: 'Verification & Publishing',
    collectionName: 'notes,pdf_documents,pyqs,question_papers',
    purpose: 'Approval & verification queue ensuring unverified items never leak to students.',
    supportedOperations: ['list_pending', 'queue_for_approval'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'reviewer_or_admin',
  },
  {
    id: 'personal_ai',
    label: 'Vidya AI Admin Manager',
    collectionName: 'ai_admin_config,ai_admin_tasks,ai_admin_audit_logs,content_revisions',
    purpose: 'Authorized AI command center, IST scheduler, workflows, revisions, and owner controls.',
    supportedOperations: ['chat', 'schedule', 'approve', 'retry', 'audit', 'restore_revision'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'admin',
  },
  {
    id: 'integrations',
    label: 'Integration Control Center',
    collectionName: 'integration_registry,integration_activity_logs',
    purpose: 'Centralized control of all 18 Google AI Studio integrations, module RBAC permissions, health diagnostics, and redacted activity monitoring.',
    supportedOperations: ['query_integrations', 'inspect_module_usage', 'propose_policy_change_with_approval'],
    aiExecutionMode: 'approval_required',
    requiredRbacRole: 'admin',
  },
  {
    id: 'adsterra_revenue',
    label: 'Adsterra Revenue & Publisher Analytics',
    collectionName: 'adsterra_cache',
    purpose: 'Live synchronized publisher revenue, impressions, CTR, CPM, SmartLink and Reward Center analytics from official Adsterra Publisher API.',
    supportedOperations: ['query_adsterra_revenue', 'view_revenue_kpis', 'compare_earnings', 'check_smartlink_performance'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'admin',
  },
  {
    id: 'students',
    label: 'Student Accounts (Restricted PII)',
    collectionName: 'students',
    purpose: 'Aggregate counts only for AI; personal student emails/UIDs/PII export strictly blocked.',
    supportedOperations: ['blocked_pii_access'],
    aiExecutionMode: 'restricted',
    requiredRbacRole: 'super_admin_human_only',
  },
  {
    id: 'team',
    label: 'Admin Team & RBAC (Restricted)',
    collectionName: 'admins',
    purpose: 'Human admin role assignment and suspensions — blocked from autonomous AI mutation.',
    supportedOperations: ['blocked_permission_mutation'],
    aiExecutionMode: 'restricted',
    requiredRbacRole: 'super_admin_human_only',
  },
  {
    id: 'settings',
    label: 'App & Security Settings (Restricted)',
    collectionName: 'app_settings',
    purpose: 'Global platform configuration and security gates — blocked from autonomous AI mutation.',
    supportedOperations: ['blocked_settings_mutation'],
    aiExecutionMode: 'restricted',
    requiredRbacRole: 'admin_human_only',
  },
  {
    id: 'logs',
    label: 'Activity & AI Audit Logs',
    collectionName: 'admin_activity_logs,ai_admin_audit_logs',
    purpose: 'Immutable append-only history of human and AI administrative actions.',
    supportedOperations: ['read_audit_logs'],
    aiExecutionMode: 'automatic',
    requiredRbacRole: 'all_admins',
  },
];

export const AI_ADMIN_WORKFLOWS: readonly AiAdminWorkflowDefinition[] = [
  {
    id: 'new_notes_publication',
    name: 'New Notes & PDF Publication Prep',
    description:
      'Inspects unpublished draft notes and PDFs, detects missing syllabus metadata or duplicates, and prepares them for review or IST scheduling.',
    executionMode: 'automatic',
    requiredPermission: 'manageMaterials',
    steps: [
      'Scan unpublished notes and PDFs across Class 10 & Class 12',
      'Flag missing board, subject, or chapter assignments',
      'Run duplicate title & content similarity checks',
      'Prepare clean publication readiness summary',
    ],
  },
  {
    id: 'scheduled_notifications',
    name: 'Scheduled Notifications & Delivery Audit',
    description:
      'Reviews pending notification drafts, scheduled IST announcements, exam alerts, and anonymous read/dismiss delivery statistics.',
    executionMode: 'automatic',
    requiredPermission: 'manageNotifications',
    steps: [
      'Inspect pending approval notification tasks',
      'Review active scheduled IST announcements & exam alerts',
      'Compute non-PII read/dismiss delivery counts',
    ],
  },
  {
    id: 'daily_admin_report',
    name: 'Daily Admin Intelligence Report',
    description:
      'Compiles today’s IST schedule, pending approvals, failed task diagnostics, draft backlog, and subject distribution.',
    executionMode: 'automatic',
    requiredPermission: 'generateReports',
    steps: [
      'Aggregate real curriculum counts across Class 10 & 12',
      'Collect today’s IST scheduled items and pending approvals',
      'Highlight failed scheduler tasks requiring attention',
    ],
  },
  {
    id: 'content_quality_check',
    name: 'Content Quality & Syllabus Hygiene Check',
    description:
      'Audits notes, PDFs, and PYQs for weak descriptions, unlinked chapters, pending verification items, and potential duplicates.',
    executionMode: 'automatic',
    requiredPermission: 'editContent',
    steps: [
      'Detect notes with short or missing markdown content',
      'Detect PDFs without extracted text or pending verification',
      'Flag duplicate titles and PYQs awaiting human review',
    ],
  },
  {
    id: 'weekly_content_plan',
    name: 'Weekly 7-Day IST Content Plan',
    description:
      'Builds a balanced 7-day 08:00 AM IST publishing schedule suggestion from unpublished drafts across Physics, Chemistry, Maths, and Class 10 subjects.',
    executionMode: 'automatic',
    requiredPermission: 'scheduleContent',
    steps: [
      'Inventory ready draft/verified study materials',
      'Prioritize subjects with lowest published coverage',
      'Generate 7 daily 08:00 AM IST schedule slots',
    ],
  },
];

export interface ToolPolicyEntry {
  toolName: AiAdminToolName;
  defaultMode: AiAdminExecutionMode;
  requiredPermission: AiAdminPermissionKey | null;
  targetModule: string;
  description: string;
}

export const AI_ADMIN_TOOL_POLICIES: Record<AiAdminToolName, ToolPolicyEntry> = {
  get_admin_dashboard: {
    toolName: 'get_admin_dashboard',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'overview',
    description: 'Read live Admin Panel dashboard metrics, queues, and failures.',
  },
  search_study_materials: {
    toolName: 'search_study_materials',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'notes',
    description: 'Search existing notes, PDFs, PYQs, question papers, and tests.',
  },
  get_material_details: {
    toolName: 'get_material_details',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'notes',
    description: 'Inspect full metadata and content preview of a specific resource.',
  },
  check_duplicates: {
    toolName: 'check_duplicates',
    defaultMode: 'automatic',
    requiredPermission: 'manageMaterials',
    targetModule: 'notes',
    description: 'Detect exact or near-duplicate study materials by title/body similarity.',
  },
  create_material_draft: {
    toolName: 'create_material_draft',
    defaultMode: 'automatic',
    requiredPermission: 'manageMaterials',
    targetModule: 'notes',
    description: 'Analyze uploaded/pasted material, infer metadata, flag missing syllabus fields, and save draft.',
  },
  organize_material: {
    toolName: 'organize_material',
    defaultMode: 'automatic',
    requiredPermission: 'organizeCurriculum',
    targetModule: 'chapters',
    description: 'Organize class/subject/chapter tags cleanly on draft material without publishing.',
  },
  update_material_metadata: {
    toolName: 'update_material_metadata',
    defaultMode: 'approval_required',
    requiredPermission: 'editContent',
    targetModule: 'notes',
    description: 'Update metadata or descriptions with pre-edit revision snapshot.',
  },
  edit_content_with_revision: {
    toolName: 'edit_content_with_revision',
    defaultMode: 'approval_required',
    requiredPermission: 'editContent',
    targetModule: 'notes',
    description: 'Edit existing study material formatting/text while saving immutable rollback snapshot.',
  },
  create_content_revision: {
    toolName: 'create_content_revision',
    defaultMode: 'automatic',
    requiredPermission: 'editContent',
    targetModule: 'notes',
    description: 'Create an immutable pre-edit revision snapshot.',
  },
  restore_content_revision: {
    toolName: 'restore_content_revision',
    defaultMode: 'approval_required',
    requiredPermission: 'editContent',
    targetModule: 'notes',
    description: 'Restore a resource back to a prior saved revision snapshot.',
  },
  schedule_publication: {
    toolName: 'schedule_publication',
    defaultMode: 'approval_required',
    requiredPermission: 'scheduleContent',
    targetModule: 'publishing',
    description: 'Queue a study material publication job for a specific IST date & time.',
  },
  bulk_schedule_notes: {
    toolName: 'bulk_schedule_notes',
    defaultMode: 'approval_required',
    requiredPermission: 'scheduleContent',
    targetModule: 'publishing',
    description: 'Schedule multiple notes/PDFs sequentially in IST (e.g. 1 note/day at 8 AM IST).',
  },
  publish_approved_material: {
    toolName: 'publish_approved_material',
    defaultMode: 'approval_required',
    requiredPermission: 'publishApprovedContent',
    targetModule: 'publishing',
    description: 'Publish an approved curriculum item and notify targeted students.',
  },
  create_notification_draft: {
    toolName: 'create_notification_draft',
    defaultMode: 'approval_required',
    requiredPermission: 'manageNotifications',
    targetModule: 'announcements',
    description: 'Create a notification draft with preview & queue explicit admin approval before sending.',
  },
  schedule_notification: {
    toolName: 'schedule_notification',
    defaultMode: 'approval_required',
    requiredPermission: 'manageNotifications',
    targetModule: 'announcements',
    description: 'Schedule an approved notification draft for a future IST timestamp.',
  },
  send_approved_notification: {
    toolName: 'send_approved_notification',
    defaultMode: 'approval_required',
    requiredPermission: 'manageNotifications',
    targetModule: 'announcements',
    description: 'Publish/send an explicitly admin-approved notification.',
  },
  get_publication_history: {
    toolName: 'get_publication_history',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'publishing',
    description: 'View completed & scheduled publication history.',
  },
  get_pending_approvals: {
    toolName: 'get_pending_approvals',
    defaultMode: 'automatic',
    requiredPermission: 'manageTasks',
    targetModule: 'personal_ai',
    description: 'List all tasks currently awaiting human admin approval.',
  },
  get_task_status: {
    toolName: 'get_task_status',
    defaultMode: 'automatic',
    requiredPermission: 'manageTasks',
    targetModule: 'personal_ai',
    description: 'Inspect task queue status, retries, and error diagnostics.',
  },
  retry_task: {
    toolName: 'retry_task',
    defaultMode: 'automatic',
    requiredPermission: 'manageTasks',
    targetModule: 'personal_ai',
    description: 'Re-queue a failed task with safe retry tracking.',
  },
  generate_admin_report: {
    toolName: 'generate_admin_report',
    defaultMode: 'automatic',
    requiredPermission: 'generateReports',
    targetModule: 'overview',
    description: 'Generate an accurate administrative report from live curriculum and task state.',
  },
  search_web_content: {
    toolName: 'search_web_content',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'personal_ai',
    description: 'Search DuckDuckGo and extract full readable web page content for admin research.',
  },
  run_workflow: {
    toolName: 'run_workflow',
    defaultMode: 'automatic',
    requiredPermission: 'manageTasks',
    targetModule: 'personal_ai',
    description: 'Execute a named autonomous administrative workflow.',
  },
  query_integrations: {
    toolName: 'query_integrations',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'integrations',
    description: 'Read live non-secret integration status, health, scopes, module usages, and 7d/30d execution counts.',
  },
  manage_integration_policy: {
    toolName: 'manage_integration_policy',
    defaultMode: 'approval_required',
    requiredPermission: 'manageTasks',
    targetModule: 'integrations',
    description: 'Propose enabling/disabling an integration or toggling a module permission (strictly requires human admin approval).',
  },
  query_adsterra_revenue: {
    toolName: 'query_adsterra_revenue',
    defaultMode: 'automatic',
    requiredPermission: 'readDashboard',
    targetModule: 'adsterra_revenue',
    description: 'Query live synchronized Adsterra publisher revenue, earnings, impressions, CTR, CPM, and placement breakdown.',
  },
  // Mode 3: Strictly Restricted Operations
  delete_permanent: {
    toolName: 'delete_permanent',
    defaultMode: 'restricted',
    requiredPermission: null,
    targetModule: 'settings',
    description: 'RESTRICTED: Permanent deletion is blocked from autonomous AI execution.',
  },
  modify_permissions: {
    toolName: 'modify_permissions',
    defaultMode: 'restricted',
    requiredPermission: null,
    targetModule: 'team',
    description: 'RESTRICTED: Modifying admin roles/RBAC permissions is blocked for AI.',
  },
  modify_security_settings: {
    toolName: 'modify_security_settings',
    defaultMode: 'restricted',
    requiredPermission: null,
    targetModule: 'settings',
    description: 'RESTRICTED: Modifying authentication or security settings is blocked for AI.',
  },
  export_student_pii: {
    toolName: 'export_student_pii',
    defaultMode: 'restricted',
    requiredPermission: null,
    targetModule: 'students',
    description: 'RESTRICTED: Accessing or exporting confidential student PII is blocked for AI.',
  },
};

export function resolveEffectiveToolExecutionMode(
  toolName: AiAdminToolName,
  config: AiAdminConfig
): AiAdminExecutionMode {
  const policy = AI_ADMIN_TOOL_POLICIES[toolName];
  if (!policy) return 'restricted';
  if (policy.defaultMode === 'restricted') return 'restricted';

  if (
    toolName === 'create_notification_draft' ||
    toolName === 'schedule_notification' ||
    toolName === 'send_approved_notification'
  ) {
    return config.approvalPolicies.requireApprovalForNotifications
      ? 'approval_required'
      : 'automatic';
  }

  if (
    toolName === 'publish_approved_material' ||
    toolName === 'schedule_publication' ||
    toolName === 'bulk_schedule_notes'
  ) {
    if (
      (toolName === 'schedule_publication' || toolName === 'bulk_schedule_notes') &&
      config.approvalPolicies.allowAutoScheduleApproved &&
      !config.approvalPolicies.requireApprovalForPublish
    ) {
      return 'automatic';
    }
    return config.approvalPolicies.requireApprovalForPublish ? 'approval_required' : 'automatic';
  }

  if (
    toolName === 'edit_content_with_revision' ||
    toolName === 'update_material_metadata' ||
    toolName === 'restore_content_revision'
  ) {
    return config.approvalPolicies.requireApprovalForContentEdits
      ? 'approval_required'
      : 'automatic';
  }

  if (toolName === 'organize_material') {
    return config.approvalPolicies.allowAutoDraftOrganize ? 'automatic' : 'approval_required';
  }

  if (toolName === 'manage_integration_policy') {
    return 'approval_required';
  }

  return policy.defaultMode;
}

// ---------------------------------------------------------------------------
// India Standard Time (Asia/Kolkata, UTC+05:30) Scheduling Helpers
// ---------------------------------------------------------------------------

export function formatIstTimestamp(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

export function getIstDateKey(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIstTimeHhMm(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Converts a local IST date (`YYYY-MM-DD`) and 24-hour time (`HH:MM`) into UTC ISO string.
 */
export function parseIstDateTimeToUtcIso(dateIst: string, timeIst = '08:00'): string | null {
  const dateMatch = dateIst.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = timeIst.trim().match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  // Construct UTC timestamp for those numbers and subtract IST offset (5h 30m)
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - IST_OFFSET_MS;
  const parsed = new Date(utcMs);
  if (Number.isNaN(parsed.getTime())) return null;

  // Verify calendar rollover didn't happen (e.g., Feb 30)
  if (getIstDateKey(parsed) !== `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`) {
    return null;
  }
  return parsed.toISOString();
}

export function addIstDays(dateIst: string, daysToAdd: number): string {
  const baseIso = parseIstDateTimeToUtcIso(dateIst, '12:00');
  if (!baseIso) return dateIst;
  const next = new Date(new Date(baseIso).getTime() + daysToAdd * 86_400_000);
  return getIstDateKey(next);
}

export function isWithinIstWorkingHours(
  startHhMm: string,
  endHhMm: string,
  now: Date = new Date()
): boolean {
  const toMinutes = (val: string): number | null => {
    const m = val.trim().match(/^(\d{2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const start = toMinutes(startHhMm);
  const end = toMinutes(endHhMm);
  const current = toMinutes(getIstTimeHhMm(now));
  if (start === null || end === null || current === null) return true;
  if (start <= end) {
    return current >= start && current <= end;
  }
  // Overnight window (e.g. 22:00 to 06:00)
  return current >= start || current <= end;
}

export function computeRecurringIstSlots(params: {
  count: number;
  startDateIst: string;
  timeIst?: string;
  intervalDays?: number;
}): Array<{ slotIndex: number; dateIst: string; scheduledForUtc: string; scheduledIstLabel: string }> {
  const count = Math.max(1, Math.min(60, Math.round(params.count)));
  const intervalDays = Math.max(1, Math.min(30, Math.round(params.intervalDays ?? 1)));
  const timeIst = params.timeIst || '08:00';
  const slots: Array<{
    slotIndex: number;
    dateIst: string;
    scheduledForUtc: string;
    scheduledIstLabel: string;
  }> = [];

  for (let i = 0; i < count; i += 1) {
    const dateIst = addIstDays(params.startDateIst, i * intervalDays);
    const utcIso = parseIstDateTimeToUtcIso(dateIst, timeIst);
    if (!utcIso) continue;
    slots.push({
      slotIndex: i,
      dateIst,
      scheduledForUtc: utcIso,
      scheduledIstLabel: formatIstTimestamp(utcIso),
    });
  }
  return slots;
}

export function getWorkflowDefinition(id: string): AiAdminWorkflowDefinition | null {
  return AI_ADMIN_WORKFLOWS.find((w) => w.id === (id as AiAdminWorkflowId)) ?? null;
}
