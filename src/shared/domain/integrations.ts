/**
 * Centralized Catalog, Honest Lifecycle Resolver & Secret Redaction Rules
 * Covers all 18 Google AI Studio integrations for VidyaSetu.
 */

import type {
  IntegrationCatalogDefinition,
  IntegrationCategoryId,
  IntegrationCenterSummary,
  IntegrationConnectionStatus,
  IntegrationHealthStatus,
  IntegrationId,
  IntegrationPersistedConfig,
  IntegrationRuntimeSignals,
  IntegrationViewModel,
  VidyaModuleId,
} from '../types/integrations.ts';

export const VIDYA_MODULES_LIST: ReadonlyArray<{ id: VidyaModuleId; label: string }> = [
  { id: 'study_material', label: 'Study Material' },
  { id: 'notes', label: 'Notes' },
  { id: 'pdf_reader', label: 'PDF Reader' },
  { id: 'admin_panel', label: 'Admin Panel' },
  { id: 'study_planner', label: 'Study Planner' },
  { id: 'practice_mcq', label: 'Practice & MCQ' },
  { id: 'online_tests', label: 'Online Tests' },
  { id: 'student_profile', label: 'Student Profile' },
  { id: 'vidya_ai', label: 'Vidya AI' },
];

export const INTEGRATION_CATEGORIES: ReadonlyArray<{
  id: IntegrationCategoryId;
  code: string;
  label: string;
  description: string;
}> = [
  {
    id: 'database_auth',
    code: 'A',
    label: 'Database & Authentication',
    description: 'Primary Firestore database, optional Cloud SQL relational analytics, and centralized OAuth access control.',
  },
  {
    id: 'cloud_storage',
    code: 'B',
    label: 'Cloud Storage & Files',
    description: 'Google Drive study document sync and interactive Google Picker selection.',
  },
  {
    id: 'productivity',
    code: 'C',
    label: 'Productivity & Documents',
    description: 'Google Docs, Sheets analytics exports, Slides decks, Keep notes, and Tasks.',
  },
  {
    id: 'communication',
    code: 'D',
    label: 'Communication',
    description: 'Gmail admin notifications, Google Chat spaces, Google Meet doubt sessions, and Contacts.',
  },
  {
    id: 'education',
    code: 'E',
    label: 'Education',
    description: 'Google Classroom course sync and Google Forms quiz/feedback builders.',
  },
  {
    id: 'calendar_location',
    code: 'F',
    label: 'Calendar & Location',
    description: 'Google Calendar IST study/exam scheduling and Google Maps Platform center locator.',
  },
];

export const INTEGRATION_CATALOG: readonly IntegrationCatalogDefinition[] = [
  // Category A: Database & Authentication
  {
    id: 'firebase',
    name: 'Firebase Firestore & Auth',
    shortName: 'Firebase',
    categoryId: 'database_auth',
    categoryLabel: 'Database & Authentication',
    description:
      'Primary Cloud Firestore database and Firebase Authentication powering curriculum, PYQs, tests, student profiles, and 4-role admin RBAC.',
    authType: 'firebase_project',
    apiEndpointHost: 'firestore.googleapis.com',
    requiredScopes: [],
    defaultAllowedModules: [
      'study_material',
      'notes',
      'pdf_reader',
      'admin_panel',
      'study_planner',
      'practice_mcq',
      'online_tests',
      'student_profile',
      'vidya_ai',
    ],
    moduleUsages: [
      { moduleId: 'study_material', moduleLabel: 'Study Material', purpose: 'Stores & serves published notes, PDFs, audio lessons, and media assets', readOrWrite: 'read_write' },
      { moduleId: 'online_tests', moduleLabel: 'Online Tests', purpose: 'Stores timed test definitions, questions, attempts, and graded scorecards', readOrWrite: 'read_write' },
      { moduleId: 'student_profile', moduleLabel: 'Student Profile', purpose: 'Persists student progress, bookmarks, preferences, and verified accounts', readOrWrite: 'read_write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Enforces 4-role RBAC, audit logs, AI task state, and curriculum CRUD', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Provisioned & active on Firestore DB ai-studio-vidyasetu-377116e8-2477-4d0f-bc41-da1e23a4a319.',
    setupInstructions: [
      'Project configuration is loaded from firebase-applet-config.json.',
      'Security rules are enforced server-side via Firestore REST + client SDK.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'ping_firestore', label: 'Verify Firestore Connection', description: 'Run live read check against Firestore REST endpoint.', mutating: false },
    ],
  },
  {
    id: 'cloud_sql',
    name: 'Cloud SQL',
    shortName: 'Cloud SQL',
    categoryId: 'database_auth',
    categoryLabel: 'Database & Authentication',
    description:
      'Optional PostgreSQL/relational database connector for dedicated reporting or relational archiving. Existing Firebase data is preserved untouched.',
    authType: 'sql_credentials',
    apiEndpointHost: 'sqladmin.googleapis.com',
    requiredScopes: [],
    defaultAllowedModules: ['admin_panel'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Optional relational analytics warehouse & bulk archival exports', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Disabled/Not Configured until SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME are provisioned.',
    setupInstructions: [
      'Provision a Cloud SQL PostgreSQL instance only if your deployment requires relational SQL workloads.',
      'Configure SQL_HOST, SQL_PORT, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME in server environment variables.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'check_sql_connector', label: 'Check SQL Connector Readiness', description: 'Verify whether server SQL environment variables and TCP host are configured.', mutating: false },
    ],
  },
  {
    id: 'oauth',
    name: 'OAuth / Manual OAuth Configuration',
    shortName: 'OAuth 2.0',
    categoryId: 'database_auth',
    categoryLabel: 'Database & Authentication',
    description:
      'Centralized OAuth 2.0 client configuration, authorized Google Workspace token verification, scope audit, and encrypted optional credential management.',
    authType: 'oauth_client',
    apiEndpointHost: 'oauth2.googleapis.com',
    requiredScopes: [],
    defaultAllowedModules: ['admin_panel', 'student_profile', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Authorizes Google Workspace connectors on behalf of authenticated admins', readOrWrite: 'read_write' },
      { moduleId: 'student_profile', moduleLabel: 'Student Profile', purpose: 'Supports Google Sign-In authentication for Class 10 & 12 students', readOrWrite: 'read' },
    ],
    deploymentNotes: 'OAuth brand provisioned on project gen-lang-client-0136602547; access tokens stay strictly in browser memory.',
    setupInstructions: [
      'Click "Connect Workspace OAuth" in Integration Center to grant scoped in-memory access.',
      'Optional custom OAuth Client ID/Secret metadata can be stored encrypted server-side without ever exposing secrets to the UI.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'inspect_token_scopes', label: 'Verify Active Token & Scopes', description: 'Validate active Google Workspace access token against oauth2.googleapis.com/tokeninfo.', mutating: false },
    ],
  },

  // Category B: Cloud Storage & Files
  {
    id: 'google_drive',
    name: 'Google Drive',
    shortName: 'Drive',
    categoryId: 'cloud_storage',
    categoryLabel: 'Cloud Storage & Files',
    description:
      'List, search, and import study PDFs/documents from Google Drive and save admin study material backups using scoped drive.file access.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'www.googleapis.com/drive/v3',
    requiredScopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    defaultAllowedModules: ['study_material', 'notes', 'pdf_reader', 'admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'pdf_reader', moduleLabel: 'PDF Reader', purpose: 'Browse & import verified study PDF metadata from Google Drive', readOrWrite: 'read' },
      { moduleId: 'study_material', moduleLabel: 'Study Material', purpose: 'Sync curriculum study handouts and chapter archives', readOrWrite: 'read_write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Manage curriculum backups and import files into PDF Library', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires live Google Workspace authorization with drive.file + drive.metadata.readonly.',
    setupInstructions: [
      'Connect Google Workspace OAuth with Drive scopes.',
      'Use Test Connection or Browse Drive Files inside PDF Library or Integration Detail.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_drive_files', label: 'List Recent Drive Files', description: 'Fetch up to 10 Drive files visible to this app.', mutating: false },
      { actionId: 'create_drive_folder', label: 'Create VidyaSetu Backup Folder', description: 'Create a dedicated VidyaSetu folder in your Google Drive.', mutating: true },
    ],
  },
  {
    id: 'google_picker',
    name: 'Google Picker',
    shortName: 'Picker',
    categoryId: 'cloud_storage',
    categoryLabel: 'Cloud Storage & Files',
    description:
      'Client-side Google Drive file selection widget allowing admins to attach specific Drive PDFs/Docs safely using drive.file + drive.metadata.readonly.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'picker.googleapis.com',
    requiredScopes: [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    defaultAllowedModules: ['admin_panel', 'pdf_reader', 'study_material'],
    moduleUsages: [
      { moduleId: 'pdf_reader', moduleLabel: 'PDF Reader', purpose: 'Open Google Picker modal in PDF Library Manager to select files', readOrWrite: 'read' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Interactive file selection for study material linking', readOrWrite: 'read' },
    ],
    deploymentNotes: 'Client-side Google Picker API; uses window.location.ancestorOrigins without a developer key.',
    setupInstructions: [
      'Grant drive.file and drive.metadata.readonly via Workspace OAuth.',
      'Launch the Picker widget directly from PDF Library Manager or Integration Detail.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'verify_picker_readiness', label: 'Verify Picker Token & Drive Access', description: 'Verify active OAuth scopes required by Google Picker.', mutating: false },
    ],
  },

  // Category C: Productivity & Documents
  {
    id: 'google_docs',
    name: 'Google Docs',
    shortName: 'Docs',
    categoryId: 'productivity',
    categoryLabel: 'Productivity & Documents',
    description:
      'Create formatted study notes, chapter summaries, and revision guides directly in Google Docs from VidyaSetu notes and AI drafts.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'docs.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/documents'],
    defaultAllowedModules: ['notes', 'study_material', 'admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'notes', moduleLabel: 'Notes', purpose: 'Export Class 10/12 study notes as formatted Google Docs', readOrWrite: 'write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Create editorial review drafts in Google Docs', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires Google Docs API scope (documents) via Workspace OAuth.',
    setupInstructions: [
      'Authorize Google Docs scope via Workspace OAuth.',
      'Create or inspect Docs directly from Integration Detail or Study Notes.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_docs_files', label: 'List App Google Docs', description: 'List Google Docs accessible via Drive metadata.', mutating: false },
      { actionId: 'create_study_doc', label: 'Create Sample Study Note Doc', description: 'Create a new Google Doc in your Drive for Class 10/12 revision notes.', mutating: true },
    ],
  },
  {
    id: 'google_sheets',
    name: 'Google Sheets',
    shortName: 'Sheets',
    categoryId: 'productivity',
    categoryLabel: 'Productivity & Documents',
    description:
      'Export live platform curriculum inventory, practice test analytics, and PYQ coverage metrics straight into Google Sheets.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'sheets.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/spreadsheets'],
    defaultAllowedModules: ['admin_panel', 'online_tests', 'practice_mcq', 'student_profile', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'One-click Export Platform Inventory & Analytics to Google Sheets', readOrWrite: 'write' },
      { moduleId: 'online_tests', moduleLabel: 'Online Tests', purpose: 'Export aggregated Class 10/12 test performance summaries', readOrWrite: 'write' },
    ],
    deploymentNotes: 'Requires Google Sheets scope (spreadsheets) via Workspace OAuth.',
    setupInstructions: [
      'Authorize Google Sheets scope via Workspace OAuth.',
      'Click "Export Inventory to Google Sheets" in Admin Dashboard or Integration Detail.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_sheets_files', label: 'List App Spreadsheets', description: 'List Google Sheets created or accessible to VidyaSetu.', mutating: false },
      { actionId: 'export_inventory_sheet', label: 'Export VidyaSetu Analytics Sheet', description: 'Create a new Google Sheet populated with real Firestore platform metrics.', mutating: true },
    ],
  },
  {
    id: 'google_slides',
    name: 'Google Slides',
    shortName: 'Slides',
    categoryId: 'productivity',
    categoryLabel: 'Productivity & Documents',
    description:
      'Generate structured Class 10 & Class 12 chapter revision slide decks in Google Slides for teachers and visual study hubs.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'slides.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/presentations'],
    defaultAllowedModules: ['study_material', 'admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'study_material', moduleLabel: 'Study Material', purpose: 'Create visual revision slide decks for board chapters', readOrWrite: 'write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Manage curriculum presentation decks', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires Google Slides scope (presentations) via Workspace OAuth.',
    setupInstructions: ['Authorize Google Slides scope via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_slides_files', label: 'List App Presentations', description: 'List Google Slides decks accessible to VidyaSetu.', mutating: false },
      { actionId: 'create_lesson_slides', label: 'Create Chapter Revision Deck', description: 'Create a new Google Slides presentation with a structured title slide.', mutating: true },
    ],
  },
  {
    id: 'google_keep',
    name: 'Google Keep',
    shortName: 'Keep',
    categoryId: 'productivity',
    categoryLabel: 'Productivity & Documents',
    description:
      'Enterprise Google Workspace Keep API for syncing quick teacher/admin checklists. Requires Domain-Wide Delegation (not available on consumer @gmail.com OAuth).',
    authType: 'oauth_enterprise_dwd',
    apiEndpointHost: 'keep.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/keep.readonly'],
    defaultAllowedModules: ['notes', 'admin_panel'],
    moduleUsages: [
      { moduleId: 'notes', moduleLabel: 'Notes', purpose: 'Enterprise-only quick note synchronization', readOrWrite: 'read' },
    ],
    deploymentNotes:
      'Blocked on standard consumer OAuth brands (Google OAuth Brand Update rejects keep.readonly for consumer @gmail.com). Requires Enterprise Workspace Service Account with Domain-Wide Delegation.',
    setupInstructions: [
      'Requires Google Workspace Enterprise account + Service Account with Domain-Wide Delegation enabled in Google Workspace Admin Console.',
      'Standard @gmail.com accounts cannot authorize Keep scopes via browser OAuth popup.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'check_keep_eligibility', label: 'Verify Enterprise DWD Status', description: 'Check if Enterprise Keep API credentials or DWD token are present.', mutating: false },
    ],
  },
  {
    id: 'google_tasks',
    name: 'Google Tasks',
    shortName: 'Tasks',
    categoryId: 'productivity',
    categoryLabel: 'Productivity & Documents',
    description:
      'Sync study targets, admin publishing checklists, and content review tasks with Google Tasks.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'tasks.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/tasks'],
    defaultAllowedModules: ['study_planner', 'admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'study_planner', moduleLabel: 'Study Planner', purpose: 'Sync daily study checklist tasks to Google Tasks', readOrWrite: 'read_write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Create editorial & content review action items in Google Tasks', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires Google Tasks scope (tasks) via Workspace OAuth.',
    setupInstructions: ['Authorize Google Tasks scope via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_task_lists', label: 'List Google Task Lists', description: 'Fetch your Google Tasks task lists.', mutating: false },
      { actionId: 'create_admin_task', label: 'Create VidyaSetu Review Task', description: 'Add a study content verification task in your default Google Tasks list.', mutating: true },
    ],
  },

  // Category D: Communication
  {
    id: 'gmail',
    name: 'Gmail',
    shortName: 'Gmail',
    categoryId: 'communication',
    categoryLabel: 'Communication',
    description:
      'Send verified admin alerts or exam update emails and inspect authorized mailbox health cleanly with explicit owner confirmation.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'gmail.googleapis.com',
    requiredScopes: [
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/gmail.readonly',
    ],
    defaultAllowedModules: ['admin_panel', 'student_profile', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Send confirmation-gated administrative & teacher notices via Gmail', readOrWrite: 'read_write' },
      { moduleId: 'vidya_ai', moduleLabel: 'Vidya AI', purpose: 'Report mailbox health status and draft confirmation-gated admin emails', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Email sends ALWAYS require explicit human confirmation before execution.',
    setupInstructions: ['Authorize Gmail scopes (gmail.readonly, gmail.send) via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'get_gmail_profile', label: 'Read Gmail Mailbox Profile', description: 'Verify connected Gmail address and message count.', mutating: false },
      { actionId: 'send_test_email', label: 'Send Admin Notice Email', description: 'Send an email via Gmail API (requires explicit confirmation dialog).', mutating: true },
    ],
  },
  {
    id: 'google_chat',
    name: 'Google Chat',
    shortName: 'Chat',
    categoryId: 'communication',
    categoryLabel: 'Communication',
    description:
      'List Google Chat spaces and post editorial team alerts (requires Business/Enterprise Google Workspace account + Chat App setup in Cloud Console).',
    authType: 'oauth_workspace',
    apiEndpointHost: 'chat.googleapis.com',
    requiredScopes: [
      'https://www.googleapis.com/auth/chat.spaces.readonly',
      'https://www.googleapis.com/auth/chat.messages.create',
    ],
    defaultAllowedModules: ['admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Notify admin team spaces about new content reviews', readOrWrite: 'read_write' },
    ],
    deploymentNotes:
      'Requires a Business/Enterprise Workspace account AND one-time Chat App configuration in Google Cloud Console (gen-lang-client-0136602547).',
    setupInstructions: [
      'Configure the Chat App in Google Cloud Console -> Google Chat API -> Configuration for project gen-lang-client-0136602547.',
      'Requires a Google Workspace Business/Enterprise account (consumer @gmail.com returns 404/403).',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_chat_spaces', label: 'List Google Chat Spaces', description: 'Fetch accessible Google Chat spaces (requires configured Chat App).', mutating: false },
    ],
  },
  {
    id: 'google_meet',
    name: 'Google Meet',
    shortName: 'Meet',
    categoryId: 'communication',
    categoryLabel: 'Communication',
    description:
      'Create instant Google Meet virtual doubt-clearing rooms and live Class 10/12 revision session links.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'meet.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/meetings.space.created'],
    defaultAllowedModules: ['admin_panel', 'study_planner', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Generate live teacher/student doubt-clearing Meet links', readOrWrite: 'write' },
      { moduleId: 'study_planner', moduleLabel: 'Study Planner', purpose: 'Attach live session URLs to scheduled exam prep events', readOrWrite: 'write' },
    ],
    deploymentNotes: 'Creates Meet spaces with explicit confirmation.',
    setupInstructions: ['Authorize meetings.space.created scope via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'create_meet_space', label: 'Create Live Doubt Session Link', description: 'Create a new Google Meet conference space and return its join URL.', mutating: true },
    ],
  },
  {
    id: 'contacts',
    name: 'Contacts',
    shortName: 'Contacts',
    categoryId: 'communication',
    categoryLabel: 'Communication',
    description:
      'Read authorized Google Contacts via Google People API to quickly look up faculty, reviewer, or institutional coordinator contacts.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'people.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/contacts.readonly'],
    defaultAllowedModules: ['admin_panel', 'student_profile'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Look up authorized faculty/reviewer contacts cleanly', readOrWrite: 'read' },
    ],
    deploymentNotes: 'Read-only access (contacts.readonly); never exposes private contacts to students.',
    setupInstructions: ['Authorize contacts.readonly scope via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_contacts', label: 'List Recent Contacts', description: 'Fetch up to 10 contacts from People API.', mutating: false },
    ],
  },

  // Category E: Education
  {
    id: 'google_classroom',
    name: 'Google Classroom',
    shortName: 'Classroom',
    categoryId: 'education',
    categoryLabel: 'Education',
    description:
      'Connect Google Classroom courses to list active classes and publish curated VidyaSetu study materials directly into Classroom coursework.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'classroom.googleapis.com',
    requiredScopes: [
      'https://www.googleapis.com/auth/classroom.courses',
      'https://www.googleapis.com/auth/classroom.courseworkmaterials',
    ],
    defaultAllowedModules: ['study_material', 'admin_panel', 'online_tests', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'study_material', moduleLabel: 'Study Material', purpose: 'Share verified chapter notes & PDFs to Classroom courses', readOrWrite: 'read_write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Inspect synced Classroom courses and course materials', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires Google Classroom scopes via Workspace OAuth.',
    setupInstructions: ['Authorize Classroom scopes via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_classroom_courses', label: 'List Classroom Courses', description: 'Fetch active courses from classroom.googleapis.com.', mutating: false },
    ],
  },
  {
    id: 'google_forms',
    name: 'Google Forms',
    shortName: 'Forms',
    categoryId: 'education',
    categoryLabel: 'Education',
    description:
      'Create Google Forms quizzes, student feedback surveys, and diagnostic assessments and read submission responses.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'forms.googleapis.com',
    requiredScopes: [
      'https://www.googleapis.com/auth/forms.body',
      'https://www.googleapis.com/auth/forms.responses.readonly',
    ],
    defaultAllowedModules: ['practice_mcq', 'online_tests', 'admin_panel', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'practice_mcq', moduleLabel: 'Practice & MCQ', purpose: 'Create external diagnostic Google Forms quizzes', readOrWrite: 'write' },
      { moduleId: 'online_tests', moduleLabel: 'Online Tests', purpose: 'Create assessment feedback forms & collect responses', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'Requires Google Forms scopes (forms.body, forms.responses.readonly) via Workspace OAuth.',
    setupInstructions: ['Authorize Forms scopes via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'create_quiz_form', label: 'Create Diagnostic Quiz Form', description: 'Create a new Google Form for Class 10/12 feedback or quiz.', mutating: true },
    ],
  },

  // Category F: Calendar & Location
  {
    id: 'google_calendar',
    name: 'Google Calendar',
    shortName: 'Calendar',
    categoryId: 'calendar_location',
    categoryLabel: 'Calendar & Location',
    description:
      'Schedule board exam countdowns, Class 10/12 study timetables, and IST note publication events in Google Calendar.',
    authType: 'oauth_workspace',
    apiEndpointHost: 'calendar.googleapis.com',
    requiredScopes: ['https://www.googleapis.com/auth/calendar.events'],
    defaultAllowedModules: ['study_planner', 'admin_panel', 'online_tests', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'study_planner', moduleLabel: 'Study Planner', purpose: 'Sync IST study plans & scheduled content releases to Google Calendar', readOrWrite: 'read_write' },
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'View upcoming board publication milestones on Calendar', readOrWrite: 'read_write' },
    ],
    deploymentNotes: 'All dates align with Asia/Kolkata (IST, UTC+05:30).',
    setupInstructions: ['Authorize calendar.events scope via Workspace OAuth.'],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'list_calendar_events', label: 'List Upcoming Calendar Events', description: 'Fetch next 10 events from your primary Google Calendar.', mutating: false },
      { actionId: 'create_calendar_event', label: 'Schedule VidyaSetu Study Session', description: 'Add a scheduled IST study/publication event in Google Calendar.', mutating: true },
    ],
  },
  {
    id: 'google_maps',
    name: 'Google Maps Platform',
    shortName: 'Maps',
    categoryId: 'calendar_location',
    categoryLabel: 'Calendar & Location',
    description:
      'Interactive exam center, library, and board regional office locator using Maps JavaScript API (@vis.gl/react-google-maps) & Places API (New).',
    authType: 'api_key',
    apiEndpointHost: 'places.googleapis.com',
    requiredScopes: [],
    defaultAllowedModules: ['admin_panel', 'student_profile', 'vidya_ai'],
    moduleUsages: [
      { moduleId: 'admin_panel', moduleLabel: 'Admin Panel', purpose: 'Exam Center & Regional Board Office interactive map lookup', readOrWrite: 'read' },
      { moduleId: 'student_profile', moduleLabel: 'Student Profile', purpose: 'Find nearby public libraries or board exam centers', readOrWrite: 'read' },
    ],
    deploymentNotes: 'Uses provisioned VITE_GOOGLE_MAPS_API_KEY via @vis.gl/react-google-maps & server Places API (New).',
    setupInstructions: [
      'Provisioned via AI Studio Google Maps setup (VITE_GOOGLE_MAPS_API_KEY).',
      'Always restrict production API keys to HTTP referrers and required APIs in Google Cloud Console.',
    ],
    supportsLiveExecution: true,
    availableActions: [
      { actionId: 'search_places_maps', label: 'Search Exam/Board Centers (Places API)', description: 'Verify live Google Maps Places API (New) lookup from server.', mutating: false },
    ],
  },
];

export const INTEGRATION_CATALOG_BY_ID: Record<IntegrationId, IntegrationCatalogDefinition> =
  Object.fromEntries(INTEGRATION_CATALOG.map((item) => [item.id, item])) as Record<
    IntegrationId,
    IntegrationCatalogDefinition
  >;

export function createDefaultModulePermissionMap(
  defaultAllowed: VidyaModuleId[]
): Record<VidyaModuleId, boolean> {
  const allowSet = new Set(defaultAllowed);
  const out = {} as Record<VidyaModuleId, boolean>;
  for (const mod of VIDYA_MODULES_LIST) {
    out[mod.id] = allowSet.has(mod.id);
  }
  return out;
}

export function createDefaultIntegrationConfig(
  def: IntegrationCatalogDefinition
): IntegrationPersistedConfig {
  return {
    id: def.id,
    // Cloud SQL stays disabled unless explicitly enabled/configured
    enabled: def.id !== 'cloud_sql',
    allowedModules: createDefaultModulePermissionMap(def.defaultAllowedModules),
    customSettings: {},
    updatedAt: new Date().toISOString(),
    updatedByUid: 'system',
  };
}

/**
 * Computes honest connection & health status strictly from real runtime signals.
 * NEVER marks an integration connected/authorized unless verified credentials/tokens exist.
 */
export function resolveIntegrationStatus(
  def: IntegrationCatalogDefinition,
  config: IntegrationPersistedConfig,
  signals: IntegrationRuntimeSignals
): {
  connectionStatus: IntegrationConnectionStatus;
  healthStatus: IntegrationHealthStatus;
  healthMessage: string;
  authorizedScopes: string[];
  missingScopes: string[];
} {
  const grantedSet = new Set(signals.grantedWorkspaceScopes);
  const authorizedScopes = def.requiredScopes.filter((s) => grantedSet.has(s));
  const missingScopes = def.requiredScopes.filter((s) => !grantedSet.has(s));

  if (!config.enabled) {
    return {
      connectionStatus: 'disabled',
      healthStatus: 'disabled',
      healthMessage:
        def.id === 'cloud_sql'
          ? 'Disabled by default. Cloud SQL is optional; VidyaSetu uses Cloud Firestore without data migration.'
          : 'Disabled centrally by Admin in Integration Control Center.',
      authorizedScopes,
      missingScopes,
    };
  }

  // Recent hard error state
  if (config.lastHealthStatus === 'error' && config.lastErrorMessage) {
    return {
      connectionStatus: 'error',
      healthStatus: 'error',
      healthMessage: config.lastErrorMessage,
      authorizedScopes,
      missingScopes,
    };
  }

  const hasActivity = signals.executionCountTotal > 0;

  if (def.id === 'firebase') {
    if (!signals.firebaseConfigured) {
      return {
        connectionStatus: 'available',
        healthStatus: 'warning',
        healthMessage: 'Firebase project configuration missing.',
        authorizedScopes,
        missingScopes,
      };
    }
    return {
      connectionStatus: hasActivity ? 'actively_used' : 'connected',
      healthStatus: 'healthy',
      healthMessage:
        config.lastHealthMessage ||
        `Connected to project ${signals.firebaseProjectId || 'configured'} (DB: ${signals.firebaseDatabaseId || 'default'}).`,
      authorizedScopes,
      missingScopes,
    };
  }

  if (def.id === 'cloud_sql') {
    if (!signals.cloudSqlEnvConfigured) {
      return {
        connectionStatus: 'available',
        healthStatus: 'requires_authorization',
        healthMessage:
          'Not configured on server. Add SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME to connect an optional relational SQL database.',
        authorizedScopes,
        missingScopes,
      };
    }
    const verified = config.lastHealthStatus === 'healthy' || config.lastHealthStatus === 'connected';
    return {
      connectionStatus: hasActivity ? 'actively_used' : verified ? 'connected' : 'configured',
      healthStatus: verified ? 'healthy' : 'warning',
      healthMessage:
        config.lastHealthMessage ||
        `SQL host ${signals.cloudSqlHostLabel || 'configured'} set; run Test Connection to verify TCP connectivity.`,
      authorizedScopes,
      missingScopes,
    };
  }

  if (def.id === 'oauth') {
    if (!signals.oauthBrandConfigured) {
      return {
        connectionStatus: 'available',
        healthStatus: 'requires_authorization',
        healthMessage: 'OAuth client is not configured yet.',
        authorizedScopes,
        missingScopes,
      };
    }
    if (signals.workspaceTokenPresent) {
      return {
        connectionStatus: hasActivity ? 'actively_used' : 'authorized',
        healthStatus: 'connected',
        healthMessage: `Active Google Workspace session (${signals.workspaceTokenEmail || 'verified admin'}) · ${signals.grantedWorkspaceScopes.length} scope(s) granted in memory.`,
        authorizedScopes: signals.grantedWorkspaceScopes,
        missingScopes: [],
      };
    }
    return {
      connectionStatus: 'configured',
      healthStatus: 'requires_authorization',
      healthMessage:
        'OAuth Client & Brand configured. Connect Workspace OAuth in Integration Center to grant in-memory API access.',
      authorizedScopes: [],
      missingScopes: [],
    };
  }

  if (def.id === 'google_maps') {
    if (!signals.mapsKeyConfigured) {
      return {
        connectionStatus: 'available',
        healthStatus: 'requires_authorization',
        healthMessage: 'Google Maps API key (VITE_GOOGLE_MAPS_API_KEY) is not configured yet.',
        authorizedScopes,
        missingScopes,
      };
    }
    if (hasActivity) {
      return {
        connectionStatus: 'actively_used',
        healthStatus: 'healthy',
        healthMessage: config.lastHealthMessage || 'Google Maps API key provisioned and actively tested.',
        authorizedScopes,
        missingScopes,
      };
    }
    if (config.lastHealthStatus === 'healthy' || config.lastHealthStatus === 'connected') {
      return {
        connectionStatus: 'connected',
        healthStatus: 'healthy',
        healthMessage: config.lastHealthMessage || 'Google Maps Platform verified and ready.',
        authorizedScopes,
        missingScopes,
      };
    }
    return {
      connectionStatus: 'configured',
      healthStatus: 'connected',
      healthMessage: 'Maps API Key provisioned via AI Studio. Run Test Connection or open Locator Map to verify live quota.',
      authorizedScopes,
      missingScopes,
    };
  }

  if (def.id === 'google_keep') {
    if (config.hasEncryptedSecretConfig && config.lastHealthStatus === 'healthy') {
      return {
        connectionStatus: hasActivity ? 'actively_used' : 'connected',
        healthStatus: 'healthy',
        healthMessage: config.lastHealthMessage || 'Enterprise Keep connector active.',
        authorizedScopes,
        missingScopes,
      };
    }
    return {
      connectionStatus: 'available',
      healthStatus: 'requires_authorization',
      healthMessage:
        'Enterprise Workspace Domain-Wide Delegation required. Standard @gmail.com OAuth brands cannot authorize keep.readonly.',
      authorizedScopes: [],
      missingScopes: [...def.requiredScopes],
    };
  }

  // Standard Google Workspace OAuth integrations
  if (!signals.oauthBrandConfigured) {
    return {
      connectionStatus: 'available',
      healthStatus: 'requires_authorization',
      healthMessage: 'OAuth brand is not configured yet.',
      authorizedScopes,
      missingScopes,
    };
  }

  if (!signals.workspaceTokenPresent) {
    return {
      connectionStatus: 'configured',
      healthStatus: 'requires_authorization',
      healthMessage:
        'OAuth API enabled in Google Cloud project. Click "Connect Workspace OAuth" to authorize access for this session.',
      authorizedScopes: [],
      missingScopes: [...def.requiredScopes],
    };
  }

  if (missingScopes.length > 0) {
    return {
      connectionStatus: 'configured',
      healthStatus: 'requires_authorization',
      healthMessage: `Workspace connected, but missing required scope(s): ${missingScopes.map((s) => s.split('/').pop()).join(', ')}.`,
      authorizedScopes,
      missingScopes,
    };
  }

  if (def.id === 'google_chat' && config.lastHealthStatus === 'warning') {
    return {
      connectionStatus: 'authorized',
      healthStatus: 'warning',
      healthMessage:
        config.lastHealthMessage ||
        'Chat App configuration in GCP Console + Workspace Business account required before posting messages.',
      authorizedScopes,
      missingScopes,
    };
  }

  if (hasActivity) {
    return {
      connectionStatus: 'actively_used',
      healthStatus: 'healthy',
      healthMessage:
        config.lastHealthMessage ||
        `Authorized (${authorizedScopes.length} scope${authorizedScopes.length === 1 ? '' : 's'}) and actively executed in VidyaSetu.`,
      authorizedScopes,
      missingScopes,
    };
  }

  if (config.lastHealthStatus === 'healthy' || config.lastHealthStatus === 'connected') {
    return {
      connectionStatus: 'connected',
      healthStatus: 'healthy',
      healthMessage: config.lastHealthMessage || 'Connected & verified via live API health probe.',
      authorizedScopes,
      missingScopes,
    };
  }

  return {
    connectionStatus: 'authorized',
    healthStatus: 'connected',
    healthMessage: `Authorized via Google Workspace OAuth (${authorizedScopes.length} required scope${authorizedScopes.length === 1 ? '' : 's'} granted).`,
    authorizedScopes,
    missingScopes,
  };
}

export function buildIntegrationSummary(
  items: IntegrationViewModel[]
): IntegrationCenterSummary {
  let connectedCount = 0;
  let authorizedCount = 0;
  let configuredCount = 0;
  let availableCount = 0;
  let disabledCount = 0;
  let requiresAuthCount = 0;
  let errorCount = 0;
  let activelyUsedCount = 0;

  for (const item of items) {
    if (item.connectionStatus === 'actively_used') {
      activelyUsedCount += 1;
      connectedCount += 1;
    } else if (item.connectionStatus === 'connected') {
      connectedCount += 1;
    } else if (item.connectionStatus === 'authorized') {
      authorizedCount += 1;
    } else if (item.connectionStatus === 'configured') {
      configuredCount += 1;
    } else if (item.connectionStatus === 'available') {
      availableCount += 1;
    } else if (item.connectionStatus === 'disabled') {
      disabledCount += 1;
    } else if (item.connectionStatus === 'error') {
      errorCount += 1;
    }

    if (item.healthStatus === 'requires_authorization') {
      requiresAuthCount += 1;
    }
  }

  return {
    totalIntegrations: items.length,
    connectedCount,
    authorizedCount,
    configuredCount,
    availableCount,
    disabledCount,
    requiresAuthCount,
    errorCount,
    activelyUsedCount,
  };
}

/**
 * Redacts sensitive tokens, keys, passwords, and bearer strings before logs or responses.
 */
const SECRET_KEY_RE = /(token|secret|password|apikey|api_key|privatekey|private_key|authorization|refresh)/i;

export function maskSecretString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `••••${trimmed.slice(-4)}`;
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/\bya29\.[A-Za-z0-9\-._~+/=]+/g, '[REDACTED_OAUTH_TOKEN]')
    .replace(/\bAIza[A-Za-z0-9\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/\bgsk_[A-Za-z0-9\-_]{16,}/g, '[REDACTED_GROQ_KEY]');
}

export function sanitizeForAuditLog<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') return redactSensitiveText(input) as T;
  if (Array.isArray(input)) return input.map((v) => sanitizeForAuditLog(v)) as T;
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && typeof v === 'string') {
        out[k] = v ? '[REDACTED]' : '';
      } else {
        out[k] = sanitizeForAuditLog(v);
      }
    }
    return out as T;
  }
  return input;
}

export interface NormalizedIntegrationExecutionResult {
  ok: boolean;
  integrationId: IntegrationId;
  action: string;
  statusCode: number;
  healthStatus: string;
  message: string;
  latencyMs: number;
  quotaExceeded: boolean;
  data?: unknown;
}

/**
 * Normalizes backend responses from `/api/admin/integrations/:id/test` and `/execute`,
 * which wrap the connector outcome inside `{ result, integration }`.
 */
export function normalizeIntegrationExecutionEnvelope(
  rawData: unknown,
  integrationId: IntegrationId,
  fallbackAction: string,
  statusCode: number
): NormalizedIntegrationExecutionResult {
  const rec = (rawData && typeof rawData === 'object' ? rawData : {}) as Record<string, unknown>;
  const nested =
    rec.result && typeof rec.result === 'object'
      ? (rec.result as Record<string, unknown>)
      : rec;

  const ok = Boolean(nested.ok);
  const rawMessage =
    typeof nested.message === 'string' && nested.message.trim()
      ? nested.message.trim()
      : typeof rec.error === 'string' && rec.error.trim()
      ? rec.error.trim()
      : typeof rec.message === 'string' && rec.message.trim()
      ? rec.message.trim()
      : ok
      ? 'Integration action completed.'
      : `Integration request failed (${statusCode}).`;

  return {
    ok,
    integrationId: (nested.integrationId as IntegrationId) || integrationId,
    action: typeof nested.action === 'string' && nested.action ? nested.action : fallbackAction,
    statusCode: typeof nested.statusCode === 'number' ? nested.statusCode : statusCode,
    healthStatus:
      typeof nested.healthStatus === 'string' && nested.healthStatus
        ? nested.healthStatus
        : ok
        ? 'healthy'
        : 'error',
    message: rawMessage,
    latencyMs: typeof nested.latencyMs === 'number' ? nested.latencyMs : 0,
    quotaExceeded: Boolean(nested.quotaExceeded),
    data: nested.data,
  };
}
