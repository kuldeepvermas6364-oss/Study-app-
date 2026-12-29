/**
 * Frontend API Service Client
 * Clean service layer shared across Normal Mode, Audio Mode, Admin Portal, and future Android clients.
 */

import type { ServiceStatusDescriptor } from '../backend/services/interfaces.ts';
import type { DatabaseTableSpec } from '../shared/database/schema.ts';
import {
  extractErrorMessageFromBody,
  readSafeJsonResponse,
  safeParseJsonText,
} from '../shared/domain/jsonResponse.ts';
import {
  normalizeIntegrationExecutionEnvelope,
  type NormalizedIntegrationExecutionResult,
} from '../shared/domain/integrations.ts';
import type {
  BoardFiveYearWindow,
  BoardPyqAnalyticsSummary,
  EnrichedRepeatedCluster,
  PyqPracticeEvaluation,
} from '../shared/domain/pyqEngine.ts';
import type { GradedTestSummary } from '../shared/domain/rbac.ts';
import type {
  AiAdminAuditLogEntry,
  AiAdminBulkScheduleItemInput,
  AiAdminBulkSchedulePreviewItem,
  AiAdminChatMessage,
  AiAdminChatResponse,
  AiAdminConfig,
  AiAdminDashboardIntelligence,
  AiAdminModuleInfo,
  AiAdminNotificationDraftInput,
  AiAdminTask,
  AiAdminTaskStatus,
  AiAdminWorkflowDefinition,
  AiAdminWorkflowId,
  ContentRevisionRecord,
} from '../shared/types/aiAdmin.ts';
import type { StudyMaterialSearchHit } from '../shared/domain/studyMaterials.ts';
import type {
  AcademicClass,
  AcademicStream,
  ActiveTestSession,
  AdminActivityLog,
  AdminDashboardStats,
  AdminRole,
  AdminUserProfile,
  AppSettingsRecord,
  AudioContentItem,
  Chapter,
  ClassLevel,
  EducationBoard,
  LearningMode,
  PracticeTest,
  PublishStatus,
  PyqAttemptRecord,
  PyqQuestion,
  PyqRepetitionCategory,
  QuestionPaper,
  RepeatedQuestionCluster,
  RichTestAttemptRecord,
  StudentAccountRecord,
  StudentAccountStatus,
  StudentProgressRecord,
  StudentQuestionResponse,
  StudyNote,
  StudyPlanItem,
  PdfDocument,
  Subject,
  TestAttempt,
  TestQuestion,
  Topic,
  UploadAssetKind,
  UploadedAssetRecord,
  VerificationStatus,
} from '../shared/types/academic.ts';
import type {
  AiAcademicContext,
  AiContentReviewStatus,
  AiConversationRecord,
  AiFeatureConfig,
  AiGeneratedContentReviewItem,
  AiNotesFormat,
  AiPracticeQuestionType,
  AiReportedResponseItem,
  AiTeacherResponsePayload,
  AiToolMode,
  AiUsageStatistics,
} from '../shared/types/ai.ts';
import type {
  SavedScanDocument,
  SavedScanPageRecord,
  ScanCaptureCategory,
  ScannedPageOcrResult,
  ScanVisualSolveResponse,
} from '../shared/types/scanner.ts';
import type {
  AdminAggregateStudentReport,
  BookmarkResourceType,
  ExtendedStudentProfile,
  LearningActivityEvent,
  LearningActivityType,
  PreferredStudyLanguage,
  RichStudentBookmark,
  StudentDashboardPayload,
  StudentPrivacySettings,
} from '../shared/types/student.ts';
import type {
  IntegrationActivityLogEntry,
  IntegrationCenterOverviewResponse,
  IntegrationId,
  IntegrationViewModel,
  VidyaModuleId,
} from '../shared/types/integrations.ts';
import type {
  AdsterraDashboardResponse,
  AdsterraDatePreset,
  AdsterraGroupBy,
  AdsterraSyncStatusInfo,
} from '../shared/types/adsterra.ts';
import type {
  AdControlsConfig,
  AdPlacementAreaKey,
  AdUnitId,
} from '../shared/domain/ads.ts';
import { getWorkspaceAccessToken } from './workspaceAuthBridge.ts';

export interface PlatformHealthResponse {
  status: string;
  platform: string;
  milestone: string;
  timestamp: string;
  allowedClasses: ClassLevel[];
  services: ServiceStatusDescriptor[];
}

export interface PublishedMediaAsset {
  id: string;
  kind: UploadAssetKind;
  title: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  storageProvider?: 'cloudinary' | 'firebase_storage' | 'firestore_chunked';
  accessLevel: 'public' | 'authenticated';
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  studyCategory?: string;
  status: PublishStatus;
  deliveryUrl: string;
  createdAt?: string;
}

export interface CurriculumContentResponse {
  filter: {
    boardId: string;
    classLevel: ClassLevel;
    streamId: string | null;
  };
  databaseConnected: boolean;
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  notes: StudyNote[];
  pdfs: StudyNote[];
  pdfDocuments?: PdfDocument[];
  audioLessons: AudioContentItem[];
  mediaAssets?: PublishedMediaAsset[];
  mockTests: PracticeTest[];
  message: string;
}

export interface PyqRecordsResponse {
  filter: {
    boardId: string;
    classLevel: ClassLevel;
  };
  databaseConnected: boolean;
  verifiedPaperCount: number;
  lookbackYears: number;
  fiveYearWindow?: BoardFiveYearWindow;
  questions: PyqQuestion[];
  papers: QuestionPaper[];
  subjects?: Subject[];
  chapters?: Chapter[];
  topics?: Topic[];
  repeatedClusters: {
    exactRepeat: EnrichedRepeatedCluster[];
    similarWording: EnrichedRepeatedCluster[];
    repeatedConcept: EnrichedRepeatedCluster[];
  };
}

export interface EnrichedTopic extends Topic {
  notesCount?: number;
  pyqCount?: number;
  audioCount?: number;
}

export interface EnrichedStudentRecord extends StudentAccountRecord {
  progressSummary: {
    chaptersTracked: number;
    completedNotesCount: number;
    completedPyqCount: number;
  };
}

export interface UploadAssetResponse {
  assetId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  storageProvider?: 'cloudinary' | 'firebase_storage' | 'firestore_chunked';
  storagePath?: string;
  cloudinaryPublicId?: string;
  cloudinarySecureUrl?: string;
  extractedText: string;
}

const inFlightGetRequests = new Map<string, Promise<unknown>>();
const publicGetMemoryCache = new Map<string, { data: unknown; cachedAt: number }>();
const PUBLIC_GET_CACHE_TTL_MS = 5 * 60_000;
const PUBLIC_GET_CACHE_PREFIXES = [
  '/api/curriculum/boards',
  '/api/curriculum/streams',
  '/api/curriculum/content',
  '/api/curriculum/settings',
  '/api/curriculum/tests',
  '/api/pyq/records',
  '/api/seo/keywords',
];

function isCacheablePublicGet(url: string, authHeaderKey: string): boolean {
  if (authHeaderKey) return false;
  if (url.includes('refresh=1') || url.includes('refresh=true')) return false;
  return PUBLIC_GET_CACHE_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function clearPublicClientApiCache(): void {
  publicGetMemoryCache.clear();
}

function extractAuthHeaderKey(headers?: HeadersInit): string {
  if (!headers) return '';
  if (headers instanceof Headers) {
    return headers.get('Authorization') ?? headers.get('authorization') ?? '';
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    return found ? found[1] : '';
  }
  const rec = headers as Record<string, string>;
  return rec.Authorization ?? rec.authorization ?? '';
}

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const method = (options?.method ?? 'GET').toUpperCase();
  const authHeaderKey = extractAuthHeaderKey(options?.headers);
  const canUsePublicCache = method === 'GET' && isCacheablePublicGet(url, authHeaderKey);

  if (canUsePublicCache) {
    const cached = publicGetMemoryCache.get(url);
    if (cached && Date.now() - cached.cachedAt < PUBLIC_GET_CACHE_TTL_MS) {
      return cached.data as T;
    }
  }

  const dedupeKey = method === 'GET' ? `${url}::${authHeaderKey}` : null;

  if (dedupeKey) {
    const existing = inFlightGetRequests.get(dedupeKey) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
  }

  const requestPromise = (async () => {
    const res = await fetch(url, options);
    const parsed = await readSafeJsonResponse<Record<string, unknown>>(res, `API (${url})`);
    if (!parsed.ok) {
      throw new Error(parsed.errorMessage || `Request failed (${res.status})`);
    }
    const body = parsed.data ?? {};
    if (!res.ok) {
      throw new Error(extractErrorMessageFromBody(body, `Request failed (${res.status})`));
    }
    if (canUsePublicCache) {
      publicGetMemoryCache.set(url, { data: body, cachedAt: Date.now() });
      if (publicGetMemoryCache.size > 60) {
        const oldestKey = publicGetMemoryCache.keys().next().value;
        if (oldestKey) publicGetMemoryCache.delete(oldestKey);
      }
    }
    return body as T;
  })();

  if (dedupeKey) {
    const tracked = requestPromise.finally(() => {
      if (inFlightGetRequests.get(dedupeKey) === tracked) {
        inFlightGetRequests.delete(dedupeKey);
      }
    });
    inFlightGetRequests.set(dedupeKey, tracked);
    return tracked;
  }

  return requestPromise;
}

function authHeaders(token: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

// ---------------------------------------------------------------------------
// Public & Student Curriculum Endpoints
// ---------------------------------------------------------------------------

export async function fetchPlatformHealth(): Promise<PlatformHealthResponse> {
  return apiJson('/api/health');
}

export async function fetchDatabaseSchema(): Promise<{
  tableCount: number;
  tables: DatabaseTableSpec[];
}> {
  return apiJson('/api/architecture/schema');
}

export async function fetchPublicAppSettings(): Promise<{ settings: AppSettingsRecord }> {
  return apiJson('/api/curriculum/settings');
}

export async function fetchBoards(): Promise<{
  boards: EducationBoard[];
  configurableByAdmin: boolean;
  databaseConnected: boolean;
  fromDatabase?: boolean;
}> {
  return apiJson('/api/curriculum/boards');
}

export async function fetchStreams(
  boardId: string,
  classLevel: ClassLevel
): Promise<{
  boardId: string;
  classLevel: ClassLevel;
  streams: AcademicStream[];
  databaseConnected: boolean;
  fromDatabase?: boolean;
}> {
  const params = new URLSearchParams({
    boardId,
    classLevel: String(classLevel),
  });
  return apiJson(`/api/curriculum/streams?${params.toString()}`);
}

export async function fetchCurriculumContent(
  boardId: string,
  classLevel: ClassLevel,
  streamId: string
): Promise<CurriculumContentResponse> {
  const params = new URLSearchParams({
    boardId,
    classLevel: String(classLevel),
    streamId,
  });
  return apiJson(`/api/curriculum/content?${params.toString()}`);
}

export async function fetchPublishedTests(params?: {
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
}): Promise<{ tests: PracticeTest[]; databaseConnected: boolean }> {
  const qs = new URLSearchParams();
  if (params?.boardId) qs.set('boardId', params.boardId);
  if (params?.classLevel) qs.set('classLevel', String(params.classLevel));
  if (params?.streamId) qs.set('streamId', params.streamId);
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  const queryStr = qs.toString();
  return apiJson(`/api/curriculum/tests${queryStr ? `?${queryStr}` : ''}`);
}

export async function fetchPublishedTestQuestions(
  testId: string
): Promise<{ test: PracticeTest; questions: TestQuestion[] }> {
  return apiJson(`/api/curriculum/tests/${encodeURIComponent(testId)}/questions`);
}

export async function fetchPyqRecords(
  boardId: string,
  classLevel: ClassLevel,
  streamId?: string
): Promise<PyqRecordsResponse> {
  const params = new URLSearchParams({
    boardId,
    classLevel: String(classLevel),
  });
  if (streamId) {
    params.set('streamId', streamId);
  }
  return apiJson(`/api/pyq/records?${params.toString()}`);
}

export async function probeAdminAuthGuard(): Promise<{
  status: number;
  message: string;
}> {
  const res = await fetch('/api/admin/overview');
  const parsed = await readSafeJsonResponse<Record<string, unknown>>(res, 'Admin auth probe');
  const body = parsed.data ?? {};
  return {
    status: res.status,
    message: typeof body.message === 'string' ? body.message : 'Authorization enforced.',
  };
}

// ---------------------------------------------------------------------------
// Student Account, Bookmarks, Study Plans, Practice Attempts & Progress
// ---------------------------------------------------------------------------

export async function fetchStudentProfile(
  token: string
): Promise<{ profile: ExtendedStudentProfile }> {
  return apiJson('/api/student/profile', { headers: authHeaders(token) });
}

export async function updateStudentProfile(
  token: string,
  payload: {
    fullName?: string;
    photoUrl?: string | null;
    username?: string | null;
    dateOfBirth?: string | null;
    academicSession?: string | null;
    mediumOfEducation?: 'hindi' | 'english' | null;
    targetExam?: string | null;
    phoneNumber?: string | null;
    preferredMode?: LearningMode;
    boardId?: string;
    classLevel?: ClassLevel;
    streamId?: string;
    selectedSubjectIds?: string[];
    preferredLanguage?: PreferredStudyLanguage;
    privacySettings?: Partial<StudentPrivacySettings>;
    notificationPreferences?: Partial<StudentNotificationPreferences>;
  }
): Promise<{ profile: ExtendedStudentProfile }> {
  return apiJson('/api/student/profile', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deactivateStudentAccount(
  token: string
): Promise<{ success: boolean; message: string }> {
  return apiJson('/api/student/deactivate', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function deleteStudentAccountData(
  token: string
): Promise<{ success: boolean; message: string }> {
  return apiJson('/api/student/account', {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchStudentDashboard(token: string): Promise<StudentDashboardPayload> {
  return apiJson('/api/student/dashboard', { headers: authHeaders(token) });
}

export async function fetchStudentHistory(
  token: string,
  filters?: {
    mode?: 'all' | LearningMode;
    subjectId?: string;
    chapterId?: string;
    dateFrom?: string;
    dateTo?: string;
  }
): Promise<{ events: LearningActivityEvent[] }> {
  const qs = new URLSearchParams();
  if (filters?.mode) qs.set('mode', filters.mode);
  if (filters?.subjectId) qs.set('subjectId', filters.subjectId);
  if (filters?.chapterId) qs.set('chapterId', filters.chapterId);
  if (filters?.dateFrom) qs.set('dateFrom', filters.dateFrom);
  if (filters?.dateTo) qs.set('dateTo', filters.dateTo);
  const query = qs.toString();
  return apiJson(`/api/student/history${query ? `?${query}` : ''}`, {
    headers: authHeaders(token),
  });
}

export async function recordStudentHistoryEvent(
  token: string,
  payload: {
    mode: LearningMode;
    activityType: LearningActivityType;
    resourceId: string;
    title: string;
    subjectId?: string;
    subjectName?: string;
    chapterId?: string;
    chapterTitle?: string;
    durationSeconds?: number | null;
    durationDeltaSeconds?: number | null;
    progressPercent?: number | null;
    audioPositionSeconds?: number;
    pageNumber?: number;
    completed?: boolean;
  }
): Promise<{ event: LearningActivityEvent }> {
  return apiJson('/api/student/history', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function exportStudentData(token: string): Promise<Record<string, unknown>> {
  return apiJson('/api/student/export', { headers: authHeaders(token) });
}

export async function fetchStudentProgress(
  token: string
): Promise<{ progress: StudentProgressRecord[] }> {
  return apiJson('/api/student/progress', { headers: authHeaders(token) });
}

export async function saveStudentProgress(
  token: string,
  payload: {
    subjectId: string;
    chapterId: string;
    lastModeUsed: LearningMode;
    audioPositionSeconds?: number;
    completedNotesCount?: number;
    completedPyqCount?: number;
  }
): Promise<{ ok: boolean; id: string }> {
  return apiJson('/api/student/progress', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchStudentBookmarks(
  token: string,
  filters?: {
    search?: string;
    resourceType?: 'all' | BookmarkResourceType;
    subjectId?: string;
  }
): Promise<{ bookmarks: RichStudentBookmark[] }> {
  const qs = new URLSearchParams();
  if (filters?.search) qs.set('search', filters.search);
  if (filters?.resourceType) qs.set('resourceType', filters.resourceType);
  if (filters?.subjectId) qs.set('subjectId', filters.subjectId);
  const query = qs.toString();
  return apiJson(`/api/student/bookmarks${query ? `?${query}` : ''}`, {
    headers: authHeaders(token),
  });
}

export async function createStudentBookmark(
  token: string,
  payload: {
    resourceType: BookmarkResourceType;
    resourceId: string;
    title: string;
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    pageNumber?: number;
    snippet?: string;
    subjectName?: string;
    chapterTitle?: string;
    referenceUrl?: string;
  }
): Promise<{ bookmark: RichStudentBookmark; duplicatePrevented?: boolean }> {
  return apiJson('/api/student/bookmarks', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteStudentBookmark(token: string, id: string): Promise<void> {
  await apiJson(`/api/student/bookmarks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchStudentStudyPlans(
  token: string
): Promise<{ plans: StudyPlanItem[] }> {
  return apiJson('/api/student/study-plans', { headers: authHeaders(token) });
}

export async function createStudentStudyPlan(
  token: string,
  payload: {
    title: string;
    subjectId?: string;
    targetDate?: string;
    preferredMode?: LearningMode;
  }
): Promise<{ plan: StudyPlanItem }> {
  return apiJson('/api/student/study-plans', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateStudentStudyPlan(
  token: string,
  id: string,
  completed: boolean
): Promise<{ plan: StudyPlanItem }> {
  return apiJson(`/api/student/study-plans/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify({ completed }),
  });
}

export async function deleteStudentStudyPlan(token: string, id: string): Promise<void> {
  await apiJson(`/api/student/study-plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchStudentTestAttempts(
  token: string
): Promise<{ attempts: TestAttempt[] }> {
  return apiJson('/api/student/attempts', { headers: authHeaders(token) });
}

export async function fetchStudentTestSessions(
  token: string
): Promise<{
  sessions: Array<ActiveTestSession & { remainingSeconds: number; isExpired: boolean }>;
}> {
  return apiJson('/api/student/test-sessions', { headers: authHeaders(token) });
}

export async function startStudentTestSession(
  token: string,
  testId: string,
  payload: { modeUsed: LearningMode; languageSelected?: string }
): Promise<{
  session: ActiveTestSession;
  test: PracticeTest;
  questions: TestQuestion[];
  remainingSeconds: number;
  isExpired: boolean;
}> {
  return apiJson(`/api/student/tests/${encodeURIComponent(testId)}/start`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function saveStudentTestProgress(
  token: string,
  testId: string,
  payload: {
    sessionId: string;
    responses: StudentQuestionResponse[];
    currentQuestionIndex?: number;
    languageSelected?: string;
  }
): Promise<{ session: ActiveTestSession; remainingSeconds: number; isExpired: boolean }> {
  return apiJson(`/api/student/tests/${encodeURIComponent(testId)}/progress`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function submitStudentTestAttempt(
  token: string,
  testId: string,
  payload: {
    sessionId?: string;
    answers?: number[];
    responses?: StudentQuestionResponse[];
    modeUsed: LearningMode;
    languageSelected?: string;
    timeTakenSeconds?: number;
  }
): Promise<{
  attempt: TestAttempt;
  grading: GradedTestSummary;
  richAttempt?: RichTestAttemptRecord;
  duplicatePrevented?: boolean;
}> {
  return apiJson(`/api/student/tests/${encodeURIComponent(testId)}/attempt`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchStudentPyqAttempts(
  token: string
): Promise<{ attempts: PyqAttemptRecord[] }> {
  return apiJson('/api/student/pyq-attempts', { headers: authHeaders(token) });
}

export async function submitStudentPyqAttempt(
  token: string,
  payload: {
    pyqId: string;
    selectedOptionIndex?: number;
    descriptiveResponse?: string;
    markedForRevision?: boolean;
    completed?: boolean;
    modeUsed: LearningMode;
  }
): Promise<{ attempt: PyqAttemptRecord; evaluation: PyqPracticeEvaluation }> {
  return apiJson('/api/student/pyq-attempts', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchStudentRewards(
  token: string
): Promise<{ rewards: import('../shared/domain/rewards.ts').StudentRewardsSummary }> {
  return apiJson('/api/student/rewards', { headers: authHeaders(token) });
}

export async function claimStudentDailyCheckin(token: string): Promise<{
  ok: boolean;
  message: string;
  transaction?: import('../shared/domain/rewards.ts').RewardTransactionRecord;
  rewards: import('../shared/domain/rewards.ts').StudentRewardsSummary;
}> {
  return apiJson('/api/student/rewards/daily-checkin', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function verifyStudentRewardedAd(
  token: string,
  payload: { rewardToken: string; signature: string; provider: string }
): Promise<{
  ok: boolean;
  message: string;
  transaction?: import('../shared/domain/rewards.ts').RewardTransactionRecord;
  rewards: import('../shared/domain/rewards.ts').StudentRewardsSummary;
}> {
  return apiJson('/api/student/rewards/ad-verify', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function startStudentClickToEarnAd(token: string): Promise<{
  ok: boolean;
  message: string;
  adSessionToken: string;
  minViewSeconds: number;
  coinsPerAd: number;
  rewards: import('../shared/domain/rewards.ts').StudentRewardsSummary;
}> {
  return apiJson('/api/student/rewards/click-ad/start', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function claimStudentClickToEarnAd(
  token: string,
  adSessionToken: string
): Promise<{
  ok: boolean;
  message: string;
  transaction?: import('../shared/domain/rewards.ts').RewardTransactionRecord;
  rewards: import('../shared/domain/rewards.ts').StudentRewardsSummary;
}> {
  return apiJson('/api/student/rewards/click-ad/claim', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ adSessionToken }),
  });
}

// ---------------------------------------------------------------------------
// Protected Admin API Endpoints
// ---------------------------------------------------------------------------

export async function fetchAdminSession(
  token: string
): Promise<{ authenticated: boolean; admin: AdminUserProfile }> {
  return apiJson('/api/admin/session', { headers: authHeaders(token) });
}

export async function fetchAdminOverview(token: string): Promise<AdminDashboardStats> {
  return apiJson('/api/admin/overview', { headers: authHeaders(token) });
}

export async function initDefaultBoards(
  token: string
): Promise<{ ok: boolean; createdBoards: number; createdStreams: number }> {
  return apiJson('/api/admin/boards/init-defaults', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchAdminBoards(
  token: string
): Promise<{ boards: Array<EducationBoard & { streamCount?: number; subjectCount?: number }> }> {
  return apiJson('/api/admin/boards', { headers: authHeaders(token) });
}

export async function createAdminBoard(
  token: string,
  payload: Record<string, unknown>
): Promise<{ board: EducationBoard }> {
  return apiJson('/api/admin/boards', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminBoard(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ board: EducationBoard }> {
  return apiJson(`/api/admin/boards/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminBoard(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/boards/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminClasses(token: string): Promise<{
  allowedClasses: ClassLevel[];
  classes: Array<AcademicClass & { classLevel: ClassLevel }>;
}> {
  return apiJson('/api/admin/classes', { headers: authHeaders(token) });
}

export async function createAdminClassConfig(
  token: string,
  payload: Record<string, unknown>
): Promise<{ classConfig: AcademicClass }> {
  return apiJson('/api/admin/classes', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminClassConfig(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ classConfig: AcademicClass }> {
  return apiJson(`/api/admin/classes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminStreams(
  token: string
): Promise<{ streams: AcademicStream[] }> {
  return apiJson('/api/admin/streams', { headers: authHeaders(token) });
}

export async function createAdminStream(
  token: string,
  payload: Record<string, unknown>
): Promise<{ stream: AcademicStream }> {
  return apiJson('/api/admin/streams', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminStream(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ stream: AcademicStream }> {
  return apiJson(`/api/admin/streams/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminStream(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/streams/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminSubjects(token: string): Promise<{ subjects: Subject[] }> {
  return apiJson('/api/admin/subjects', { headers: authHeaders(token) });
}

export async function createAdminSubject(
  token: string,
  payload: Record<string, unknown>
): Promise<{ subject: Subject }> {
  return apiJson('/api/admin/subjects', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminSubject(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ subject: Subject }> {
  return apiJson(`/api/admin/subjects/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminSubject(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/subjects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminChapters(token: string): Promise<{ chapters: Chapter[] }> {
  return apiJson('/api/admin/chapters', { headers: authHeaders(token) });
}

export async function createAdminChapter(
  token: string,
  payload: Record<string, unknown>
): Promise<{ chapter: Chapter }> {
  return apiJson('/api/admin/chapters', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminChapter(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ chapter: Chapter }> {
  return apiJson(`/api/admin/chapters/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function reorderAdminChapters(
  token: string,
  orderedIds: string[]
): Promise<{ ok: boolean }> {
  return apiJson('/api/admin/chapters/reorder', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ orderedIds }),
  });
}

export async function deleteAdminChapter(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/chapters/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminTopics(token: string): Promise<{ topics: EnrichedTopic[] }> {
  return apiJson('/api/admin/topics', { headers: authHeaders(token) });
}

export async function createAdminTopic(
  token: string,
  payload: Record<string, unknown>
): Promise<{ topic: Topic }> {
  return apiJson('/api/admin/topics', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTopic(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ topic: Topic }> {
  return apiJson(`/api/admin/topics/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminTopic(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/topics/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminNotes(token: string): Promise<{ notes: StudyNote[] }> {
  return apiJson('/api/admin/notes', { headers: authHeaders(token) });
}

export async function createAdminNote(
  token: string,
  payload: Record<string, unknown>
): Promise<{ note: StudyNote }> {
  return apiJson('/api/admin/notes', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminNote(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ note: StudyNote }> {
  return apiJson(`/api/admin/notes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminNote(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminPyqs(token: string): Promise<{ pyqs: PyqQuestion[] }> {
  return apiJson('/api/admin/pyqs', { headers: authHeaders(token) });
}

export async function createAdminPyq(
  token: string,
  payload: Record<string, unknown>
): Promise<{ pyq: PyqQuestion }> {
  return apiJson('/api/admin/pyqs', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminPyqAnalytics(token: string): Promise<{
  summary: BoardPyqAnalyticsSummary;
  boardWindows: Array<BoardFiveYearWindow & { boardCode: string; boardName: string }>;
}> {
  return apiJson('/api/admin/pyqs/analytics', { headers: authHeaders(token) });
}

export async function extractAdminPyqsFromPaper(
  token: string,
  payload: { paperId: string; rawText: string; defaultChapterId?: string; allowDuplicate?: boolean }
): Promise<{
  extractedCount: number;
  skippedDuplicateCount: number;
  createdIds: string[];
  model: string;
}> {
  return apiJson('/api/admin/pyqs/extract-from-paper', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function importAdminPyqs(
  token: string,
  payload: Record<string, unknown>
): Promise<{ importedCount: number; skippedDuplicateCount?: number; createdIds: string[] }> {
  return apiJson('/api/admin/pyqs/import', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminPyq(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ pyq: PyqQuestion }> {
  return apiJson(`/api/admin/pyqs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminPyq(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/pyqs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminQuestionPapers(
  token: string
): Promise<{ papers: QuestionPaper[] }> {
  return apiJson('/api/admin/question-papers', { headers: authHeaders(token) });
}

export async function createAdminQuestionPaper(
  token: string,
  payload: Record<string, unknown>
): Promise<{ paper: QuestionPaper }> {
  return apiJson('/api/admin/question-papers', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminQuestionPaper(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ paper: QuestionPaper }> {
  return apiJson(`/api/admin/question-papers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminQuestionPaper(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/question-papers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminRepeatedClusters(
  token: string
): Promise<{ clusters: RepeatedQuestionCluster[] }> {
  return apiJson('/api/admin/repeated-questions', { headers: authHeaders(token) });
}

export async function createAdminRepeatedCluster(
  token: string,
  payload: Record<string, unknown>
): Promise<{ cluster: RepeatedQuestionCluster }> {
  return apiJson('/api/admin/repeated-questions', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminRepeatedCluster(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ cluster: RepeatedQuestionCluster }> {
  return apiJson(`/api/admin/repeated-questions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function analyzeAdminRepeatedQuestions(
  token: string,
  subjectId: string
): Promise<{
  subjectId: string;
  suggestions: Array<{
    category: PyqRepetitionCategory;
    canonicalConceptTitle: string;
    linkedPyqIds: string[];
    rationale: string;
  }>;
  model: string;
}> {
  return apiJson('/api/admin/repeated-questions/analyze', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ subjectId }),
  });
}

export async function deleteAdminRepeatedCluster(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/repeated-questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminAudioLessons(
  token: string
): Promise<{ audioLessons: AudioContentItem[] }> {
  return apiJson('/api/admin/audio', { headers: authHeaders(token) });
}

export async function createAdminAudioLesson(
  token: string,
  payload: Record<string, unknown>
): Promise<{ audio: AudioContentItem }> {
  return apiJson('/api/admin/audio', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminAudioLesson(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ audio: AudioContentItem }> {
  return apiJson(`/api/admin/audio/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminAudioLesson(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/audio/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminTests(
  token: string
): Promise<{ tests: Array<PracticeTest & { questionCount?: number }> }> {
  return apiJson('/api/admin/tests', { headers: authHeaders(token) });
}

export async function createAdminTest(
  token: string,
  payload: Record<string, unknown>
): Promise<{ test: PracticeTest }> {
  return apiJson('/api/admin/tests', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTest(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ test: PracticeTest }> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminTest(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/tests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminTestQuestions(
  token: string,
  testId: string
): Promise<{ questions: Array<TestQuestion & { displayExplanation?: string }> }> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(testId)}/questions`, {
    headers: authHeaders(token),
  });
}

export async function createAdminTestQuestion(
  token: string,
  testId: string,
  payload: Record<string, unknown>
): Promise<{ question: TestQuestion }> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(testId)}/questions`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTestQuestion(
  token: string,
  testId: string,
  questionId: string,
  payload: Record<string, unknown>
): Promise<{ question: TestQuestion }> {
  return apiJson(
    `/api/admin/tests/${encodeURIComponent(testId)}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    }
  );
}

export async function importAdminTestQuestions(
  token: string,
  testId: string,
  rawText: string
): Promise<{ importedCount: number; createdIds: string[]; errors: string[] }> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(testId)}/questions/import`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ rawText }),
  });
}

export interface GeneratedAdminMcqDraft {
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  topicName: string;
  difficulty: 'easy' | 'medium' | 'hard';
  marks: number;
}

export interface GenerateAdminTestMcqsResponse {
  mcqs: GeneratedAdminMcqDraft[];
  webSearchUsed: boolean;
  searchQuery: string;
  searchEngine: string;
  sources: Array<{
    title: string;
    url: string;
    snippet: string;
    extractedContent?: string;
    contentFetched?: boolean;
    source: string;
  }>;
  providerUsed: 'groq' | 'gemini';
  modelUsed: string;
}

export async function generateAdminTestMcqs(
  token: string,
  testId: string,
  payload: {
    topic: string;
    count?: number;
    difficulty?: 'easy' | 'medium' | 'hard';
    language?: 'en' | 'hi';
    useWebSearch?: boolean;
  }
): Promise<GenerateAdminTestMcqsResponse> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(testId)}/generate-mcqs`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminTestQuestion(
  token: string,
  testId: string,
  questionId: string
): Promise<void> {
  await apiJson(
    `/api/admin/tests/${encodeURIComponent(testId)}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(token),
    }
  );
}

export async function fetchAdminTestAttempts(
  token: string,
  testId: string
): Promise<{
  attempts: Array<
    TestAttempt & {
      studentName?: string;
      studentEmail?: string;
      richAttempt?: RichTestAttemptRecord;
    }
  >;
}> {
  return apiJson(`/api/admin/tests/${encodeURIComponent(testId)}/attempts`, {
    headers: authHeaders(token),
  });
}

export async function evaluateAdminTestAttempt(
  token: string,
  attemptId: string,
  payload: {
    evaluations: Array<{ questionId: string; marksAwarded: number; reviewerComment?: string }>;
    reviewerSummaryNote?: string;
  }
): Promise<{
  attempt: TestAttempt | null;
  richAttempt: RichTestAttemptRecord | null;
  firestoreSynced: boolean;
}> {
  return apiJson(`/api/admin/test-attempts/${encodeURIComponent(attemptId)}/evaluate`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function transitionAdminPublishingStatus(
  token: string,
  resourceType: string,
  id: string,
  status: PublishStatus,
  verificationStatus?: VerificationStatus
): Promise<{ record: Record<string, unknown> }> {
  return apiJson(
    `/api/admin/publishing/${encodeURIComponent(resourceType)}/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ status, verificationStatus }),
    }
  );
}

export async function fetchAdminStudents(
  token: string
): Promise<{ students: EnrichedStudentRecord[] }> {
  return apiJson('/api/admin/students', { headers: authHeaders(token) });
}

export async function fetchAdminStudentAggregateReport(
  token: string
): Promise<{ report: AdminAggregateStudentReport }> {
  return apiJson('/api/admin/students/aggregate-progress', { headers: authHeaders(token) });
}

export async function updateAdminStudentStatus(
  token: string,
  uid: string,
  accountStatus: StudentAccountStatus
): Promise<{ student: StudentAccountRecord }> {
  return apiJson(`/api/admin/students/${encodeURIComponent(uid)}/status`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify({ accountStatus }),
  });
}

export async function fetchAdminTeam(token: string): Promise<{ admins: AdminUserProfile[] }> {
  return apiJson('/api/admin/team', { headers: authHeaders(token) });
}

export async function authorizeAdminTeamMember(
  token: string,
  payload: { uid: string; email: string; fullName: string; role: AdminRole }
): Promise<{ admin: AdminUserProfile }> {
  return apiJson('/api/admin/team', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminTeamMember(
  token: string,
  uid: string,
  payload: { role?: AdminRole; status?: 'active' | 'suspended' }
): Promise<{ admin: AdminUserProfile }> {
  return apiJson(`/api/admin/team/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function revokeAdminTeamMember(token: string, uid: string): Promise<void> {
  await apiJson(`/api/admin/team/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminSettings(
  token: string
): Promise<{ settings: AppSettingsRecord }> {
  return apiJson('/api/admin/settings', { headers: authHeaders(token) });
}

export async function updateAdminSettings(
  token: string,
  payload: Partial<AppSettingsRecord>
): Promise<{ settings: AppSettingsRecord }> {
  return apiJson('/api/admin/settings', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminActivityLogs(
  token: string
): Promise<{ logs: AdminActivityLog[] }> {
  return apiJson('/api/admin/logs', { headers: authHeaders(token) });
}

export async function fetchAdminAssets(
  token: string
): Promise<{ assets: UploadedAssetRecord[] }> {
  return apiJson('/api/admin/assets', { headers: authHeaders(token) });
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function sendUploadWithProgress<T>(params: {
  url: string;
  method: 'POST' | 'PUT';
  token: string;
  body: string;
  onProgress?: (percent: number) => void;
}): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(params.method, params.url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        const pct = Math.min(95, Math.max(5, Math.round((ev.loaded / ev.total) * 95)));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      const contentType = xhr.getResponseHeader('content-type') || '';
      const safe = safeParseJsonText<Record<string, unknown>>(
        xhr.responseText || '',
        contentType,
        'Server upload'
      );
      if (!safe.ok) {
        reject(new Error(safe.errorMessage || `Upload failed (${xhr.status})`));
        return;
      }
      const parsed = safe.data ?? {};
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve(parsed as T);
      } else {
        const msg =
          xhr.status === 413
            ? 'Upload payload exceeded single-request capacity. Retry using chunked upload or reduce file size.'
            : extractErrorMessageFromBody(parsed, `Upload failed (${xhr.status})`);
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file. Check connection and retry.'));
    };

    params.onProgress?.(5);
    xhr.send(params.body);
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const CLIENT_CHUNK_RAW_BYTES = 450_000; // divisible by 3 -> exact 600,000 base64 chars

async function uploadAdminAssetChunked(
  token: string,
  kind: UploadAssetKind,
  file: File,
  syllabusMeta: {
    title?: string;
    status?: PublishStatus;
    accessLevel: 'public' | 'authenticated';
    boardId?: string;
    classLevel?: ClassLevel;
    streamId?: string;
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    studyCategory?: string;
  },
  onProgress?: (percent: number) => void
): Promise<UploadAssetResponse> {
  const totalChunks = Math.max(1, Math.ceil(file.size / CLIENT_CHUNK_RAW_BYTES));
  const headerSlice = new Uint8Array(await file.slice(0, Math.min(64, file.size)).arrayBuffer());
  const headerBase64 = uint8ArrayToBase64(headerSlice);

  onProgress?.(4);
  const initRes = await apiJson<{
    assetId: string;
    sanitizedFileName: string;
    storagePath: string;
    totalChunks: number;
  }>('/api/admin/uploads/chunked/init', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      kind,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      byteSize: file.size,
      totalChunks,
      headerBase64,
      ...syllabusMeta,
    }),
  });

  let completedChunks = 0;
  const uploadSingleChunk = async (chunkIndex: number) => {
    const start = chunkIndex * CLIENT_CHUNK_RAW_BYTES;
    const end = Math.min(file.size, start + CLIENT_CHUNK_RAW_BYTES);
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
    const dataBase64 = uint8ArrayToBase64(bytes);

    await apiJson<{ ok: boolean }>(`/api/admin/uploads/chunked/${encodeURIComponent(initRes.assetId)}/chunk`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        chunkIndex,
        dataBase64,
        status: syllabusMeta.status,
      }),
    });
    completedChunks += 1;
    const pct = Math.min(95, Math.max(6, Math.round(6 + (completedChunks / totalChunks) * 89)));
    onProgress?.(pct);
  };

  for (let start = 0; start < totalChunks; start += 3) {
    const batch = [];
    for (let i = start; i < Math.min(totalChunks, start + 3); i += 1) {
      batch.push(uploadSingleChunk(i));
    }
    await Promise.all(batch);
  }

  onProgress?.(97);
  const completed = await apiJson<UploadAssetResponse>(
    `/api/admin/uploads/chunked/${encodeURIComponent(initRes.assetId)}/complete`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        status: syllabusMeta.status,
      }),
    }
  );
  onProgress?.(100);
  return completed;
}

export interface UploadAdminAssetOptions {
  onProgress?: (percent: number) => void;
  title?: string;
  status?: PublishStatus;
  accessLevel?: 'public' | 'authenticated';
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  studyCategory?: string;
}

interface SignedCloudinaryPayloadResponse {
  assetId: string;
  sanitizedFileName: string;
  storagePath: string;
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: 'image' | 'video' | 'raw';
  deliveryType: 'upload' | 'authenticated';
}

function uploadFormDataToCloudinaryWithProgress(params: {
  uploadUrl: string;
  signed: SignedCloudinaryPayloadResponse;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<{
  public_id: string;
  resource_type?: string;
  format?: string;
  secure_url: string;
  bytes?: number;
}> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', params.file);
    form.append('api_key', params.signed.apiKey);
    form.append('timestamp', String(params.signed.timestamp));
    form.append('signature', params.signed.signature);
    form.append('folder', params.signed.folder);
    form.append('public_id', params.signed.publicId);
    form.append('type', params.signed.deliveryType);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.uploadUrl, true);
    xhr.timeout = 90_000;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        const pct = Math.min(92, Math.max(8, Math.round((ev.loaded / ev.total) * 90)));
        params.onProgress(pct);
      }
    };
    xhr.onload = () => {
      const contentType = xhr.getResponseHeader('content-type') || '';
      const safe = safeParseJsonText<Record<string, unknown>>(
        xhr.responseText || '',
        contentType,
        'Cloudinary upload'
      );
      if (!safe.ok) {
        reject(new Error(safe.errorMessage || `Cloudinary upload failed (${xhr.status}).`));
        return;
      }
      const parsed = safe.data ?? {};
      if (xhr.status >= 200 && xhr.status < 300 && typeof parsed.secure_url === 'string') {
        resolve(
          parsed as {
            public_id: string;
            resource_type?: string;
            format?: string;
            secure_url: string;
            bytes?: number;
          }
        );
      } else {
        reject(
          new Error(
            extractErrorMessageFromBody(parsed, `Cloudinary upload failed (${xhr.status}).`)
          )
        );
      }
    };
    xhr.onerror = () => {
      reject(new Error('Network error while uploading to Cloudinary.'));
    };
    xhr.ontimeout = () => {
      reject(new Error('Cloudinary upload timed out.'));
    };
    params.onProgress?.(10);
    xhr.send(form);
  });
}

export async function uploadAdminAsset(
  token: string,
  kind: UploadAssetKind,
  file: File,
  options?: UploadAdminAssetOptions
): Promise<UploadAssetResponse> {
  options?.onProgress?.(2);
  const syllabusMeta = {
    title: options?.title,
    status: options?.status,
    accessLevel: options?.accessLevel ?? 'public',
    boardId: options?.boardId,
    classLevel: options?.classLevel,
    streamId: options?.streamId,
    subjectId: options?.subjectId,
    chapterId: options?.chapterId,
    topicId: options?.topicId,
    studyCategory: options?.studyCategory,
  };

  let skipDirectCloudinaryFallback = false;
  if (kind !== 'docx') {
    let shouldTryDirectCloudinary = true;
    let signed: SignedCloudinaryPayloadResponse | null = null;

    try {
      const sigRes = await fetch('/api/admin/cloudinary/signature', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          kind,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          byteSize: file.size,
          accessLevel: syllabusMeta.accessLevel,
        }),
      });

      const sigParsed = await readSafeJsonResponse<
        SignedCloudinaryPayloadResponse & { error?: string; message?: string }
      >(sigRes, 'Upload signature');

      if (!sigParsed.ok) {
        // If a proxy/SPA returned HTML or malformed text for the signature endpoint, fall back to server/chunked upload
        shouldTryDirectCloudinary = false;
      } else if (sigRes.ok && sigParsed.data && typeof sigParsed.data.uploadUrl === 'string') {
        signed = sigParsed.data;
      } else if (sigRes.status === 503) {
        shouldTryDirectCloudinary = false;
      } else {
        // Real validation or authorization JSON error (400/401/403) should surface immediately
        throw new Error(
          extractErrorMessageFromBody(sigParsed.data, `Upload validation failed (${sigRes.status})`)
        );
      }
    } catch (err) {
      if (err instanceof Error && !/Failed to fetch|NetworkError|load failed/i.test(err.message)) {
        throw err;
      }
      shouldTryDirectCloudinary = false;
    }

    if (shouldTryDirectCloudinary && signed) {
      try {
        const cldResult = await uploadFormDataToCloudinaryWithProgress({
          uploadUrl: signed.uploadUrl,
          signed,
          file,
          onProgress: options?.onProgress,
        });
        options?.onProgress?.(96);
        const registered = await apiJson<UploadAssetResponse>('/api/admin/cloudinary/register', {
          method: 'POST',
          headers: authHeaders(token),
          body: JSON.stringify({
            assetId: signed.assetId,
            kind,
            fileName: signed.sanitizedFileName || file.name,
            mimeType: file.type || 'application/octet-stream',
            byteSize: cldResult.bytes ?? file.size,
            cloudinaryPublicId: cldResult.public_id || `${signed.folder}/${signed.publicId}`,
            cloudinaryResourceType:
              (cldResult.resource_type as 'image' | 'video' | 'raw') || signed.resourceType,
            cloudinaryFormat: cldResult.format || '',
            cloudinarySecureUrl: cldResult.secure_url,
            ...syllabusMeta,
          }),
        });
        options?.onProgress?.(100);
        return registered;
      } catch (err) {
        // Direct browser-to-Cloudinary upload can be blocked by mobile ISP/adblocker/CORS/timeout,
        // or Cloudinary may block PDF delivery on the account security settings;
        // automatically fall back to server-proxied /api/admin/uploads or chunked upload below.
        if (
          err instanceof Error &&
          /Cloudinary blocked PDF delivery/i.test(err.message)
        ) {
          skipDirectCloudinaryFallback = true;
        }
        options?.onProgress?.(5);
      }
    }
  }

  // Files larger than 2.5 MB use the chunked upload protocol so multi-MB files upload reliably without single-request body limits
  if (file.size > 2_500_000) {
    return uploadAdminAssetChunked(token, kind, file, syllabusMeta, options?.onProgress);
  }

  const contentBase64 = await readFileAsBase64(file);
  return sendUploadWithProgress<UploadAssetResponse>({
    url: '/api/admin/uploads',
    method: 'POST',
    token,
    onProgress: options?.onProgress,
    body: JSON.stringify({
      kind,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      contentBase64,
      ...(skipDirectCloudinaryFallback ? { preferFallbackStorage: true } : {}),
      ...syllabusMeta,
    }),
  });
}

export async function updateAdminAssetMetadata(
  token: string,
  assetId: string,
  patch: {
    status?: PublishStatus;
    accessLevel?: 'public' | 'authenticated';
    title?: string;
    boardId?: string;
    classLevel?: ClassLevel;
    streamId?: string;
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    studyCategory?: string;
  }
): Promise<{ asset: UploadedAssetRecord }> {
  return apiJson(`/api/admin/assets/${encodeURIComponent(assetId)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function replaceAdminAsset(
  token: string,
  assetId: string,
  kind: UploadAssetKind,
  file: File,
  options?: { onProgress?: (percent: number) => void }
): Promise<{ asset: UploadedAssetRecord }> {
  options?.onProgress?.(2);
  const contentBase64 = await readFileAsBase64(file);
  return sendUploadWithProgress<{ asset: UploadedAssetRecord }>({
    url: `/api/admin/assets/${encodeURIComponent(assetId)}`,
    method: 'PUT',
    token,
    onProgress: options?.onProgress,
    body: JSON.stringify({
      kind,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      contentBase64,
    }),
  });
}

export async function deleteAdminAsset(token: string, assetId: string): Promise<void> {
  await apiJson(`/api/admin/assets/${encodeURIComponent(assetId)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function syncPublishedLinkedAssets(
  token: string
): Promise<{ ok: boolean; checkedCount: number; syncedCount: number }> {
  return apiJson('/api/admin/assets/sync-published-links', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchProtectedAssetObjectUrl(
  assetId: string,
  token?: string | null
): Promise<string> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`/api/files/${encodeURIComponent(assetId)}`, { headers });
  if (!res.ok) {
    const parsed = await readSafeJsonResponse<{ error?: string; message?: string }>(
      res,
      'Asset preview'
    );
    throw new Error(
      extractErrorMessageFromBody(parsed.data, `Unable to preview asset (${res.status}).`)
    );
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchAdminPdfDocuments(
  token: string
): Promise<{ pdfDocuments: PdfDocument[] }> {
  return apiJson('/api/admin/pdf-documents', { headers: authHeaders(token) });
}

export async function createAdminPdfDocument(
  token: string,
  payload: Record<string, unknown>
): Promise<{ pdfDocument: PdfDocument }> {
  return apiJson('/api/admin/pdf-documents', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminPdfDocument(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<{ pdfDocument: PdfDocument }> {
  return apiJson(`/api/admin/pdf-documents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminPdfDocument(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/pdf-documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function runAdminOcr(
  token: string,
  payload: {
    imageBase64: string;
    mimeType: string;
    pageNumber?: number;
    languageHint?: string;
  }
): Promise<{
  readable: boolean;
  detectedLanguage: string;
  extractedMarkdown: string;
  unreadableReason?: string;
  model: string;
}> {
  return apiJson('/api/admin/ocr', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function searchCurriculumContent(
  payload:
    | string
    | {
        q: string;
        boardId?: string;
        classLevel?: ClassLevel;
        streamId?: string;
        language?: 'English' | 'Hindi';
        type?: 'all' | string;
      },
  boardIdParam?: string,
  classLevelParam?: ClassLevel
): Promise<{ results: StudyMaterialSearchHit[] }> {
  const q = typeof payload === 'string' ? payload : payload.q;
  const boardId = typeof payload === 'string' ? boardIdParam : payload.boardId;
  const classLevel = typeof payload === 'string' ? classLevelParam : payload.classLevel;
  const streamId = typeof payload === 'object' ? payload.streamId : undefined;
  const language = typeof payload === 'object' ? payload.language : undefined;
  const type = typeof payload === 'object' ? payload.type : undefined;

  const params = new URLSearchParams({ q });
  if (boardId) params.set('boardId', boardId);
  if (classLevel) params.set('classLevel', String(classLevel));
  if (streamId) params.set('streamId', streamId);
  if (language) params.set('language', language);
  if (type) params.set('type', type);
  return apiJson(`/api/curriculum/search?${params.toString()}`);
}

// ---------------------------------------------------------------------------
// AI Study Assistant & Personalized AI Teacher Endpoints
// ---------------------------------------------------------------------------

export interface AiServiceStatusResponse {
  aiEnabled: boolean;
  configured: boolean;
  provider?: 'groq' | 'gemini' | 'unconfigured';
  activeModel?: string | null;
  visionModel?: string | null;
  supportsMultipleImages?: boolean;
  maxImagesPerMessage?: number;
  enabledTools: Record<AiToolMode, boolean>;
  allowImageDoubts: boolean;
  webSearchEnabled?: boolean;
  dailyStudentLimit: number;
  maxPromptChars: number;
}

export interface AdminServicesStatusResponse {
  cloudinary: {
    configured: boolean;
    cloudName: string | null;
    hasApiKey: boolean;
    hasApiSecret: boolean;
  };
  groq: {
    configured: boolean;
    activeModel: string;
    visionModel: string;
    hasApiKey: boolean;
  };
  duckduckgo?: {
    configured: boolean;
    enabled: boolean;
    engine: string;
    requiresApiKey: boolean;
  };
  aiProvider: 'groq' | 'gemini' | 'unconfigured';
  aiConfigured: boolean;
  geminiFallbackConfigured: boolean;
}

export async function fetchAiServiceStatus(): Promise<AiServiceStatusResponse> {
  return apiJson('/api/ai/status');
}

export async function fetchAdminServicesStatus(
  token: string
): Promise<AdminServicesStatusResponse> {
  return apiJson('/api/admin/services/status', { headers: authHeaders(token) });
}

export async function testAdminCloudinaryConnection(token: string): Promise<{
  ok: boolean;
  message: string;
  cloudName?: string | null;
}> {
  return apiJson('/api/admin/services/test-cloudinary', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function testAdminGroqConnection(token: string): Promise<{
  ok: boolean;
  message: string;
  activeModel: string;
  availableModelCount?: number;
}> {
  return apiJson('/api/admin/services/test-groq', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function testAdminDuckDuckGoConnection(token: string): Promise<{
  ok: boolean;
  latencyMs: number;
  resultCount: number;
  sampleTitle?: string;
  sourceEngine: string;
  message: string;
}> {
  return apiJson('/api/admin/services/test-duckduckgo', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchStudentAiConversations(
  token: string
): Promise<{ conversations: AiConversationRecord[] }> {
  return apiJson('/api/ai/conversations', { headers: authHeaders(token) });
}

export async function createStudentAiConversation(
  token: string,
  payload: { title?: string; context: AiAcademicContext }
): Promise<{ conversation: AiConversationRecord }> {
  return apiJson('/api/ai/conversations', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function renameStudentAiConversation(
  token: string,
  id: string,
  title: string
): Promise<{ conversation: AiConversationRecord }> {
  return apiJson(`/api/ai/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify({ title }),
  });
}

export async function deleteStudentAiConversation(token: string, id: string): Promise<void> {
  await apiJson(`/api/ai/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function clearStudentAiConversations(token: string): Promise<void> {
  await apiJson('/api/ai/conversations', {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function requestAiTeacherAssist(
  token: string,
  payload: {
    toolMode: AiToolMode;
    prompt: string;
    context: AiAcademicContext;
    conversationId?: string;
    notesFormat?: AiNotesFormat;
    practiceType?: AiPracticeQuestionType;
    difficulty?: 'easy' | 'medium' | 'hard';
    selectedQuestion?: Record<string, unknown>;
    selectedMaterialText?: string;
    sourceContext?: 'pdf_study_sheet' | 'study_assistant';
    useWebSearch?: boolean;
    imageBase64?: string;
    imageMimeType?: string;
    images?: Array<{ imageBase64: string; imageMimeType: string }>;
  },
  signal?: AbortSignal
): Promise<{
  response: AiTeacherResponsePayload;
  conversation: AiConversationRecord;
  remainingQuotaToday: number;
}> {
  return apiJson('/api/ai/assist', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
    signal,
  });
}

export async function reportAiResponseIssue(
  token: string,
  payload: {
    conversationId?: string;
    messageId: string;
    reason: string;
    questionExcerpt?: string;
    responseExcerpt?: string;
  }
): Promise<{ report: AiReportedResponseItem }> {
  return apiJson('/api/ai/report', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminAiOverview(token: string): Promise<{
  configured: boolean;
  provider?: 'groq' | 'gemini' | 'unconfigured';
  groq?: {
    configured: boolean;
    activeModel: string;
    visionModel: string;
    hasApiKey?: boolean;
    supportedModels?: ReadonlyArray<{ id: string; label: string; vision: boolean }>;
  };
  duckduckgo?: {
    configured: boolean;
    enabled: boolean;
    engine: string;
    requiresApiKey: boolean;
  };
  config: AiFeatureConfig;
  stats: AiUsageStatistics;
  generatedContent: AiGeneratedContentReviewItem[];
  reports: AiReportedResponseItem[];
}> {
  return apiJson('/api/admin/ai/overview', { headers: authHeaders(token) });
}

export async function updateAdminAiConfig(
  token: string,
  payload: Partial<AiFeatureConfig>
): Promise<{ config: AiFeatureConfig }> {
  return apiJson('/api/admin/ai/config', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function reviewAdminAiGeneratedItem(
  token: string,
  id: string,
  payload: { reviewStatus: AiContentReviewStatus; reviewerNotes?: string }
): Promise<{ item: AiGeneratedContentReviewItem }> {
  return apiJson(`/api/admin/ai/generated/${encodeURIComponent(id)}/review`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function reviewAdminAiReport(
  token: string,
  id: string,
  payload: { status: 'reviewed' | 'resolved' | 'dismissed'; adminNote?: string }
): Promise<{ report: AiReportedResponseItem }> {
  return apiJson(`/api/admin/ai/reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Smart Camera Scanner, Multilingual OCR & Saved Scans Library
// ---------------------------------------------------------------------------

export interface ScannerServiceStatusResponse {
  scannerAiEnabled: boolean;
  configured: boolean;
  maxImageBytes: number;
}

export async function fetchScannerServiceStatus(): Promise<ScannerServiceStatusResponse> {
  return apiJson('/api/scanner/status');
}

export async function runScannerPageOcr(
  token: string,
  payload: {
    imageBase64: string;
    mimeType: string;
    pageNumber: number;
    category: ScanCaptureCategory;
    language: 'en' | 'hinglish' | 'hi';
    boardName?: string;
    classLevel?: ClassLevel;
    subjectName?: string;
    chapterTitle?: string;
  },
  signal?: AbortSignal
): Promise<{ pageResult: ScannedPageOcrResult; remainingQuotaToday: number }> {
  return apiJson('/api/scanner/ocr', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
    signal,
  });
}

export async function solveScannedQuestion(
  token: string,
  payload: {
    images: Array<{ imageBase64: string; mimeType: string; pageNumber: number }>;
    correctedOcrText: string;
    studentQuestion?: string;
    language: 'en' | 'hinglish' | 'hi';
    boardId?: string;
    boardName?: string;
    classLevel: ClassLevel;
    subjectId?: string;
    subjectName?: string;
    chapterId?: string;
    chapterTitle?: string;
  },
  signal?: AbortSignal
): Promise<{ solution: ScanVisualSolveResponse; remainingQuotaToday: number }> {
  return apiJson('/api/scanner/solve', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
    signal,
  });
}

export async function fetchStudentSavedScans(
  token: string
): Promise<{ scans: SavedScanDocument[] }> {
  return apiJson('/api/scanner/scans', { headers: authHeaders(token) });
}

export async function saveStudentScan(
  token: string,
  payload: {
    id?: string;
    title: string;
    boardId: string;
    boardName?: string;
    classLevel: ClassLevel;
    streamId?: string;
    subjectId?: string;
    subjectName?: string;
    chapterId?: string;
    chapterTitle?: string;
    language: 'en' | 'hinglish' | 'hi';
    combinedOriginalText?: string;
    combinedCorrectedText?: string;
    aiExplanationMarkdown?: string;
    aiSpokenSummary?: string;
    inferredSubject?: string;
    inferredChapter?: string;
    pages: SavedScanPageRecord[];
    submitForReview?: boolean;
  }
): Promise<{ scan: SavedScanDocument }> {
  return apiJson('/api/scanner/scans', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateStudentSavedScan(
  token: string,
  id: string,
  payload: {
    title?: string;
    subjectId?: string;
    subjectName?: string;
    chapterId?: string;
    chapterTitle?: string;
    combinedCorrectedText?: string;
    aiExplanationMarkdown?: string;
    aiSpokenSummary?: string;
    reviewStatus?: 'private' | 'submitted_for_review';
  }
): Promise<{ scan: SavedScanDocument }> {
  return apiJson(`/api/scanner/scans/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteStudentSavedScan(token: string, id: string): Promise<void> {
  await apiJson(`/api/scanner/scans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAdminScannerSubmissions(
  token: string
): Promise<{ submissions: SavedScanDocument[] }> {
  return apiJson('/api/admin/scanner/submissions', { headers: authHeaders(token) });
}

export async function reviewAdminScannerSubmission(
  token: string,
  id: string,
  payload: {
    reviewStatus: 'submitted_for_review' | 'verified' | 'rejected' | 'published';
    correctedText?: string;
    title?: string;
    reviewerNotes?: string;
  }
): Promise<{ submission: SavedScanDocument }> {
  return apiJson(`/api/admin/scanner/submissions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Prompt 13: Notifications, Exam Alerts, Smart Study Reminders & Admin CMS
// ---------------------------------------------------------------------------

import type {
  AdminAnnouncementRecord,
  AnnouncementLifecycleStatus,
  ExamAlertView,
  NotificationCategory,
  NotificationPushStatus,
  PushSubscriptionInput,
  SmartStudyReminder,
  StudentNotificationBundleResponse,
  StudentNotificationPreferences,
} from '../shared/types/notifications.ts';

export async function fetchPublicExamAlerts(): Promise<{ alerts: ExamAlertView[] }> {
  return apiJson('/api/notifications/public-alerts');
}

export async function fetchStudentNotificationsBundle(
  token: string,
  filters?: { status?: 'all' | 'unread' | 'read'; category?: NotificationCategory }
): Promise<StudentNotificationBundleResponse & { totalInInbox: number }> {
  const qs = new URLSearchParams();
  if (filters?.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters?.category) qs.set('category', filters.category);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiJson(`/api/notifications${query}`, { headers: authHeaders(token) });
}

export async function markStudentNotificationAsRead(
  token: string,
  id: string
): Promise<{ ok: boolean; id: string; isRead: boolean }> {
  return apiJson(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
    headers: authHeaders(token),
  });
}

export async function markAllStudentNotificationsAsRead(
  token: string
): Promise<{ ok: boolean; markedCount: number }> {
  return apiJson('/api/notifications/read-all', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function deleteStudentNotificationItem(token: string, id: string): Promise<void> {
  await apiJson(`/api/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function clearStudentNotificationsInbox(token: string): Promise<void> {
  await apiJson('/api/notifications?confirm=true', {
    method: 'DELETE',
    headers: authHeaders(token),
    body: JSON.stringify({ confirmed: true }),
  });
}

export async function createStudentStudyReminder(
  token: string,
  payload: Partial<SmartStudyReminder> & {
    title: string;
    scheduledTime: string;
  }
): Promise<{ reminder: SmartStudyReminder }> {
  return apiJson('/api/notifications/reminders', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateStudentStudyReminder(
  token: string,
  id: string,
  payload: Partial<SmartStudyReminder> & { markCompleted?: boolean }
): Promise<{ reminder: SmartStudyReminder }> {
  return apiJson(`/api/notifications/reminders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteStudentStudyReminder(token: string, id: string): Promise<void> {
  await apiJson(`/api/notifications/reminders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchStudentNotificationPreferences(
  token: string
): Promise<{ preferences: StudentNotificationPreferences }> {
  return apiJson('/api/notifications/preferences', { headers: authHeaders(token) });
}

export async function updateStudentNotificationPreferencesApi(
  token: string,
  patch: Partial<StudentNotificationPreferences>
): Promise<{ preferences: StudentNotificationPreferences }> {
  return apiJson('/api/notifications/preferences', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function saveStudentPushSubscriptionApi(
  token: string,
  subscription: PushSubscriptionInput
): Promise<{ pushStatus: NotificationPushStatus }> {
  return apiJson('/api/notifications/push-subscription', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(subscription),
  });
}

export async function deleteStudentPushSubscriptionApi(
  token: string,
  endpoint?: string
): Promise<{ pushStatus: NotificationPushStatus }> {
  return apiJson('/api/notifications/push-subscription', {
    method: 'DELETE',
    headers: authHeaders(token),
    body: JSON.stringify({ endpoint }),
  });
}

export async function fetchAdminAnnouncements(
  token: string
): Promise<{ announcements: AdminAnnouncementRecord[] }> {
  return apiJson('/api/admin/announcements', { headers: authHeaders(token) });
}

export async function createAdminAnnouncement(
  token: string,
  payload: Partial<AdminAnnouncementRecord> & { title: string; message: string }
): Promise<{ announcement: AdminAnnouncementRecord }> {
  return apiJson('/api/admin/announcements', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateAdminAnnouncement(
  token: string,
  id: string,
  payload: Partial<AdminAnnouncementRecord> & { dateChangeReason?: string }
): Promise<{ announcement: AdminAnnouncementRecord }> {
  return apiJson(`/api/admin/announcements/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function transitionAdminAnnouncementStatus(
  token: string,
  id: string,
  status: AnnouncementLifecycleStatus
): Promise<{ announcement: AdminAnnouncementRecord }> {
  return apiJson(`/api/admin/announcements/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify({ status }),
  });
}

export async function deleteAdminAnnouncement(token: string, id: string): Promise<void> {
  await apiJson(`/api/admin/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

// ---------------------------------------------------------------------------
// Vidya AI Admin Manager API Client
// ---------------------------------------------------------------------------

export interface AiAdminOverviewResponse {
  config: AiAdminConfig;
  dashboard: AiAdminDashboardIntelligence | null;
  tasks: AiAdminTask[];
  auditLogs: AiAdminAuditLogEntry[];
  revisions: ContentRevisionRecord[];
  activeConversationId: string | null;
  conversations: Array<Omit<import('../shared/types/aiAdmin.ts').AiConversationSession, 'messages'>>;
  chatMessages: AiAdminChatMessage[];
  memory: import('../shared/types/aiAdmin.ts').AiAdminMemoryState;
  telemetry: import('../shared/types/aiAdmin.ts').AiProviderTelemetrySnapshot;
  supportedModels: Array<{ id: string; label: string; vision: boolean }>;
  supportedWhisperModels: Array<{ id: string; label: string }>;
  supportedTtsVoices?: Array<{ id: string; label: string }>;
  toolCatalog: import('../shared/types/aiAdmin.ts').ToolRegistryCatalogEntry[];
  appScreens: import('../shared/types/aiAdmin.ts').VidyaSetuAppScreenInfo[];
  workflows: AiAdminWorkflowDefinition[];
  knowledgeBaseModules: AiAdminModuleInfo[];
  announcements: Array<{
    id: string;
    title: string;
    status: string;
    category: string;
    priority: string;
    scheduledFor?: string;
    publishedAt?: string;
    readCount: number;
    dismissedCount: number;
  }>;
  canConfigureOwnerControls: boolean;
}

export async function fetchAiAdminOverview(
  token: string,
  conversationId?: string
): Promise<AiAdminOverviewResponse> {
  const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
  return apiJson(`/api/admin/ai-manager/overview${qs}`, { headers: authHeaders(token) });
}

export async function sendAiAdminChatCommand(
  token: string,
  instruction: string,
  conversationId?: string,
  screenContext?: import('../shared/types/aiAdmin.ts').AiScreenContext
): Promise<AiAdminChatResponse> {
  return apiJson('/api/admin/ai-manager/chat', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ instruction, conversationId, screenContext }),
  });
}

export async function clearAiAdminChat(token: string, conversationId?: string): Promise<void> {
  const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
  await apiJson(`/api/admin/ai-manager/chat${qs}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fetchAiConversationsApi(
  token: string,
  query?: string,
  conversationId?: string
): Promise<{
  conversations: Array<Omit<import('../shared/types/aiAdmin.ts').AiConversationSession, 'messages'>>;
  activeConversationId: string | null;
  messages: AiAdminChatMessage[];
}> {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (conversationId) params.set('conversationId', conversationId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiJson(`/api/admin/ai-manager/conversations${qs}`, { headers: authHeaders(token) });
}

export async function createAiConversationApi(
  token: string,
  title?: string
): Promise<{
  session: import('../shared/types/aiAdmin.ts').AiConversationSession;
  conversations: Array<Omit<import('../shared/types/aiAdmin.ts').AiConversationSession, 'messages'>>;
}> {
  return apiJson('/api/admin/ai-manager/conversations', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ title }),
  });
}

export async function deleteAiConversationApi(
  token: string,
  conversationId: string
): Promise<{
  deleted: boolean;
  activeConversationId: string | null;
  conversations: Array<Omit<import('../shared/types/aiAdmin.ts').AiConversationSession, 'messages'>>;
  messages: AiAdminChatMessage[];
}> {
  return apiJson(`/api/admin/ai-manager/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function upsertAiMemoryApi(
  token: string,
  payload: {
    id?: string;
    category: import('../shared/types/aiAdmin.ts').AiMemoryCategory;
    key: string;
    value: string;
  }
): Promise<{
  item: import('../shared/types/aiAdmin.ts').AiMemoryItem;
  memory: import('../shared/types/aiAdmin.ts').AiAdminMemoryState;
}> {
  return apiJson('/api/admin/ai-manager/memory', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function deleteAiMemoryItemApi(
  token: string,
  itemId: string
): Promise<{
  deleted: boolean;
  memory: import('../shared/types/aiAdmin.ts').AiAdminMemoryState;
}> {
  return apiJson(`/api/admin/ai-manager/memory/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function clearAiMemoryApi(token: string): Promise<{
  cleared: boolean;
  memory: import('../shared/types/aiAdmin.ts').AiAdminMemoryState;
}> {
  return apiJson('/api/admin/ai-manager/memory', {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function testAiProviderApi(
  token: string,
  model?: string
): Promise<{
  ok: boolean;
  latencyMs: number;
  activeModel: string;
  availableModelsCount: number;
  availableModels: string[];
  message: string;
  telemetry: import('../shared/types/aiAdmin.ts').AiProviderTelemetrySnapshot;
}> {
  return apiJson('/api/admin/ai-manager/provider/test', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ model }),
  });
}

export async function transcribeVoiceWhisperApi(
  token: string,
  payload: { audioBase64: string; mimeType: string; language?: 'hi' | 'en' | 'hinglish' }
): Promise<{ ok: boolean; text?: string; model?: string; latencyMs?: number; error?: string }> {
  return apiJson('/api/admin/ai-manager/voice/transcribe', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function synthesizeJarvisSpeechApi(
  token: string,
  payload: {
    text: string;
    voice?: string;
    language?: 'hi-IN' | 'en-IN' | 'hinglish';
    direction?: 'calm' | 'cheerful' | 'excited' | 'professional';
  }
): Promise<
  | { ok: true; audioBlob: Blob; provider: string; voice: string; latencyMs: number }
  | { ok: false; fallback: 'browser'; reason: string; code?: string; circuitOpen?: boolean }
> {
  const res = await fetch('/api/admin/ai-manager/voice/speak', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  const contentType = res.headers.get('content-type') || '';
  if (res.ok && (contentType.includes('audio/') || contentType.includes('octet-stream'))) {
    const audioBlob = await res.blob();
    return {
      ok: true,
      audioBlob,
      provider: res.headers.get('x-tts-provider') || 'groq_orpheus',
      voice: res.headers.get('x-tts-voice') || 'troy',
      latencyMs: Number(res.headers.get('x-tts-latency-ms') || 0) || 0,
    };
  }
  const errBody = (await res.json().catch(() => ({}))) as {
    reason?: string;
    code?: string;
    circuitOpen?: boolean;
  };
  return {
    ok: false,
    fallback: 'browser',
    reason: errBody.reason || `TTS returned HTTP ${res.status}`,
    code: errBody.code,
    circuitOpen: Boolean(errBody.circuitOpen),
  };
}

export async function fetchAiDiagnosticsApi(
  token: string,
  probe = true
): Promise<{
  ok: boolean;
  message: string;
  data?: Record<string, unknown>;
}> {
  return apiJson(`/api/admin/ai-manager/diagnostics?probe=${probe ? 'true' : 'false'}`, {
    headers: authHeaders(token),
  });
}

export async function updateAiAdminConfigApi(
  token: string,
  patch: Partial<AiAdminConfig>
): Promise<{ config: AiAdminConfig }> {
  return apiJson('/api/admin/ai-manager/config', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function controlAiAdminStateApi(
  token: string,
  action: 'pause' | 'resume' | 'revoke' | 'restore'
): Promise<{ config: AiAdminConfig }> {
  return apiJson(`/api/admin/ai-manager/control/${action}`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function fetchAiAdminTasks(
  token: string,
  status: AiAdminTaskStatus | 'all' | 'running' = 'all'
): Promise<{ tasks: AiAdminTask[] }> {
  return apiJson(`/api/admin/ai-manager/tasks?status=${encodeURIComponent(status)}`, {
    headers: authHeaders(token),
  });
}

export async function approveAiAdminTask(
  token: string,
  taskId: string,
  companionTaskIds?: string[]
): Promise<{ ok: boolean; task: AiAdminTask | null; message: string }> {
  return apiJson(`/api/admin/ai-manager/tasks/${encodeURIComponent(taskId)}/approve`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ companionTaskIds }),
  });
}

export async function rejectAiAdminTask(
  token: string,
  taskId: string,
  reason?: string
): Promise<{ ok: boolean; task: AiAdminTask | null }> {
  return apiJson(`/api/admin/ai-manager/tasks/${encodeURIComponent(taskId)}/reject`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ reason }),
  });
}

export async function retryAiAdminTask(
  token: string,
  taskId: string
): Promise<{ ok: boolean; task?: AiAdminTask; message: string }> {
  return apiJson(`/api/admin/ai-manager/tasks/${encodeURIComponent(taskId)}/retry`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function cancelAiAdminTask(
  token: string,
  taskId: string
): Promise<{ ok: boolean; task: AiAdminTask | null }> {
  return apiJson(`/api/admin/ai-manager/tasks/${encodeURIComponent(taskId)}/cancel`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function tickAiAdminSchedulerApi(token: string): Promise<{
  ok: boolean;
  summary: {
    checkedAtIso: string;
    dueCount: number;
    executedCount: number;
    failedCount: number;
    skippedReason?: string;
  };
}> {
  return apiJson('/api/admin/ai-manager/scheduler/tick', {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function bulkScheduleNotesApi(
  token: string,
  payload: {
    items: AiAdminBulkScheduleItemInput[];
    startDateIst?: string;
    timeIst?: string;
    intervalDays?: number;
    previewOnly?: boolean;
  }
): Promise<{
  ok: boolean;
  message: string;
  requiresApproval?: boolean;
  data?: {
    schedulePreview: AiAdminBulkSchedulePreviewItem[];
    createdTasks: AiAdminTask[];
  };
}> {
  return apiJson('/api/admin/ai-manager/scheduler/bulk-notes', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function createAiMaterialDraftApi(
  token: string,
  payload: {
    title?: string;
    contentText?: string;
    fileName?: string;
    contentType?: 'note' | 'pdf_note' | 'pyq' | 'practice_test';
    classLevel?: number;
    subjectName?: string;
    chapterTitle?: string;
    language?: 'en' | 'hi';
  }
): Promise<{
  ok: boolean;
  message: string;
  missingFields?: string[];
  task?: AiAdminTask;
  data?: {
    savedNoteId: string | null;
    inferredTags: string[];
    duplicateCount: number;
    duplicates: Array<{ resourceType: string; id: string; title: string; similarity: number }>;
  };
}> {
  return apiJson('/api/admin/ai-manager/materials/draft', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function createAiNotificationDraftApi(
  token: string,
  payload: AiAdminNotificationDraftInput
): Promise<{
  ok: boolean;
  message: string;
  requiresApproval?: boolean;
  task?: AiAdminTask;
  data?: { announcementId: string; preview: Record<string, unknown> };
}> {
  return apiJson('/api/admin/ai-manager/notifications/draft', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function runAiAdminWorkflowApi(
  token: string,
  workflowId: AiAdminWorkflowId
): Promise<{
  ok: boolean;
  message: string;
  data?: { workflowId: string; workflowName: string; summary: string; findings: Record<string, unknown> };
}> {
  return apiJson(`/api/admin/ai-manager/workflows/${encodeURIComponent(workflowId)}/run`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function restoreContentRevisionApi(
  token: string,
  revisionId: string
): Promise<{ ok: boolean; message: string }> {
  return apiJson(`/api/admin/ai-manager/revisions/${encodeURIComponent(revisionId)}/restore`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

export async function runAiAdminWebSearchApi(
  token: string,
  query: string
): Promise<{
  ok: boolean;
  message: string;
  data?: {
    query: string;
    effectiveQuery: string;
    sourceEngine: string;
    extractedCount: number;
    results: Array<{
      title: string;
      url: string;
      snippet: string;
      extractedContent?: string;
      contentFetched?: boolean;
      source: string;
    }>;
  };
}> {
  return apiJson('/api/admin/ai-manager/web-search', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ query }),
  });
}

// ---------------------------------------------------------------------------
// Centralized Admin Integration Control Center APIs
// ---------------------------------------------------------------------------

function integrationHeaders(token: string): Record<string, string> {
  const base = authHeaders(token);
  const wsToken = getWorkspaceAccessToken();
  if (wsToken) {
    base['X-Workspace-Access-Token'] = wsToken;
  }
  return base;
}

export async function fetchIntegrationCenterOverview(
  token: string
): Promise<IntegrationCenterOverviewResponse> {
  return apiJson('/api/admin/integrations/overview', {
    headers: integrationHeaders(token),
  });
}

export async function fetchIntegrationActivity(
  token: string,
  params?: {
    integrationId?: IntegrationId;
    moduleId?: VidyaModuleId;
    outcome?: 'all' | 'success' | 'blocked' | 'error';
    dateFilter?: 'today' | '7d' | '30d' | 'custom' | 'all';
    fromDateIst?: string;
    toDateIst?: string;
    limit?: number;
  }
): Promise<{ logs: IntegrationActivityLogEntry[]; totalCount: number }> {
  const qs = new URLSearchParams();
  if (params?.integrationId) qs.set('integrationId', params.integrationId);
  if (params?.moduleId) qs.set('moduleId', params.moduleId);
  if (params?.outcome) qs.set('outcome', params.outcome);
  if (params?.dateFilter) qs.set('dateFilter', params.dateFilter);
  if (params?.fromDateIst) qs.set('fromDateIst', params.fromDateIst);
  if (params?.toDateIst) qs.set('toDateIst', params.toDateIst);
  if (params?.limit) qs.set('limit', String(params.limit));
  return apiJson(`/api/admin/integrations/activity?${qs.toString()}`, {
    headers: integrationHeaders(token),
  });
}

export async function verifyWorkspaceTokenApi(
  token: string,
  workspaceAccessToken: string
): Promise<{
  ok: boolean;
  valid: boolean;
  email?: string;
  grantedScopes: string[];
  message: string;
  overview?: IntegrationCenterOverviewResponse;
}> {
  const raw = await apiJson<{
    ok?: boolean;
    valid?: boolean;
    email?: string;
    grantedScopes?: string[];
    message?: string;
    session?: {
      valid?: boolean;
      email?: string;
      grantedScopes?: string[];
      expiresInSeconds?: number;
      error?: string;
    };
    overview?: IntegrationCenterOverviewResponse;
  }>('/api/admin/integrations/workspace/verify', {
    method: 'POST',
    headers: {
      ...authHeaders(token),
      'X-Workspace-Access-Token': workspaceAccessToken,
    },
    body: JSON.stringify({}),
  });
  const email = raw.session?.email ?? raw.email;
  const grantedScopes = raw.session?.grantedScopes ?? raw.grantedScopes ?? [];
  const valid = Boolean(raw.session?.valid ?? raw.valid ?? raw.ok);
  return {
    ok: Boolean(raw.ok),
    valid,
    email,
    grantedScopes,
    message:
      raw.message ||
      (email
        ? `Workspace OAuth connected (${email}, ${grantedScopes.length} scope(s)).`
        : 'Workspace OAuth verified.'),
    overview: raw.overview,
  };
}

export async function disconnectWorkspaceSessionApi(
  token: string
): Promise<{ ok: boolean; message: string; overview?: IntegrationCenterOverviewResponse }> {
  const raw = await apiJson<{
    ok?: boolean;
    message?: string;
    overview?: IntegrationCenterOverviewResponse;
  }>('/api/admin/integrations/workspace/disconnect', {
    method: 'POST',
    headers: authHeaders(token),
  });
  return {
    ok: Boolean(raw.ok),
    message: raw.message || 'Disconnected Google Workspace OAuth session.',
    overview: raw.overview,
  };
}

export async function refreshIntegrationHealthApi(
  token: string
): Promise<{ ok: boolean; overview: IntegrationCenterOverviewResponse }> {
  return apiJson('/api/admin/integrations/health/refresh', {
    method: 'POST',
    headers: integrationHeaders(token),
  });
}

export async function fetchIntegrationDetail(
  token: string,
  integrationId: IntegrationId
): Promise<{ integration: IntegrationViewModel; logs: IntegrationActivityLogEntry[] }> {
  const raw = await apiJson<{
    integration: IntegrationViewModel;
    logs?: IntegrationActivityLogEntry[];
    recentActivity?: IntegrationActivityLogEntry[];
  }>(`/api/admin/integrations/${encodeURIComponent(integrationId)}`, {
    headers: integrationHeaders(token),
  });
  return {
    integration: raw.integration,
    logs: raw.logs ?? raw.recentActivity ?? [],
  };
}

export async function updateIntegrationConfigApi(
  token: string,
  integrationId: IntegrationId,
  payload: {
    enabled?: boolean;
    customSettings?: Record<string, string>;
    secretFields?: Record<string, string>;
  }
): Promise<{ ok: boolean; integration: IntegrationViewModel }> {
  return apiJson(`/api/admin/integrations/${encodeURIComponent(integrationId)}/config`, {
    method: 'PUT',
    headers: integrationHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function updateIntegrationPermissionsApi(
  token: string,
  integrationId: IntegrationId,
  allowedModules: Partial<Record<VidyaModuleId, boolean>>
): Promise<{ ok: boolean; integration: IntegrationViewModel }> {
  return apiJson(`/api/admin/integrations/${encodeURIComponent(integrationId)}/permissions`, {
    method: 'PUT',
    headers: integrationHeaders(token),
    body: JSON.stringify({ allowedModules }),
  });
}

export type IntegrationExecutionResponse = NormalizedIntegrationExecutionResult;

export async function testIntegrationConnectionApi(
  token: string,
  integrationId: IntegrationId
): Promise<IntegrationExecutionResponse> {
  const res = await fetch(`/api/admin/integrations/${encodeURIComponent(integrationId)}/test`, {
    method: 'POST',
    headers: integrationHeaders(token),
    body: JSON.stringify({}),
  });
  const parsed = await readSafeJsonResponse<Record<string, unknown>>(
    res,
    `Test integration (${integrationId})`
  );
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || `Test failed (${res.status})`);
  }
  if (!res.ok) {
    throw new Error(
      extractErrorMessageFromBody(parsed.data, `Test integration failed (${res.status})`)
    );
  }
  const normalized = normalizeIntegrationExecutionEnvelope(
    parsed.data,
    integrationId,
    'test_connection',
    res.status
  );
  if (normalized.quotaExceeded && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return normalized;
}

export async function executeIntegrationActionApi(
  token: string,
  integrationId: IntegrationId,
  payload: {
    moduleId: VidyaModuleId;
    actionId: string;
    confirmed?: boolean;
    input?: Record<string, unknown>;
  }
): Promise<IntegrationExecutionResponse> {
  const res = await fetch(`/api/admin/integrations/${encodeURIComponent(integrationId)}/execute`, {
    method: 'POST',
    headers: integrationHeaders(token),
    body: JSON.stringify(payload),
  });
  const parsed = await readSafeJsonResponse<Record<string, unknown>>(
    res,
    `Execute integration (${integrationId})`
  );
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || `Execution failed (${res.status})`);
  }
  if (!res.ok && res.status !== 412 && !('result' in parsed.data)) {
    throw new Error(
      extractErrorMessageFromBody(parsed.data, `Execution failed (${res.status})`)
    );
  }
  const normalized = normalizeIntegrationExecutionEnvelope(
    parsed.data,
    integrationId,
    payload.actionId,
    res.status
  );
  if (normalized.quotaExceeded && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return normalized;
}

export async function disconnectIntegrationApi(
  token: string,
  integrationId: IntegrationId
): Promise<{ ok: boolean; integration: IntegrationViewModel; message: string }> {
  const raw = await apiJson<{
    ok?: boolean;
    integration: IntegrationViewModel;
    message?: string;
  }>(`/api/admin/integrations/${encodeURIComponent(integrationId)}/disconnect`, {
    method: 'POST',
    headers: integrationHeaders(token),
  });
  return {
    ok: Boolean(raw.ok),
    integration: raw.integration,
    message: raw.message || 'Disconnected and cleared stored integration credentials.',
  };
}







export async function fetchAdsterraAnalyticsOverview(
  token: string,
  filter?: {
    preset?: AdsterraDatePreset;
    startDate?: string;
    finishDate?: string;
    groupBy?: AdsterraGroupBy;
  }
): Promise<AdsterraDashboardResponse> {
  const query = new URLSearchParams();
  if (filter?.preset) query.set('preset', filter.preset);
  if (filter?.startDate) query.set('startDate', filter.startDate);
  if (filter?.finishDate) query.set('finishDate', filter.finishDate);
  if (filter?.groupBy) query.set('groupBy', filter.groupBy);

  const qs = query.toString();
  return apiJson(`/api/admin/adsterra/overview${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function fetchAdsterraReports(
  token: string,
  filter?: {
    preset?: AdsterraDatePreset;
    startDate?: string;
    finishDate?: string;
    groupBy?: AdsterraGroupBy;
  }
): Promise<{
  ok: boolean;
  filter: AdsterraDashboardResponse['filter'];
  sync: AdsterraSyncStatusInfo;
  groupedReport: AdsterraDashboardResponse['groupedReport'];
  dailySummaries: AdsterraDashboardResponse['dailySummaries'];
  monthlySummaries: AdsterraDashboardResponse['monthlySummaries'];
}> {
  const query = new URLSearchParams();
  if (filter?.preset) query.set('preset', filter.preset);
  if (filter?.startDate) query.set('startDate', filter.startDate);
  if (filter?.finishDate) query.set('finishDate', filter.finishDate);
  if (filter?.groupBy) query.set('groupBy', filter.groupBy);

  const qs = query.toString();
  return apiJson(`/api/admin/adsterra/reports${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function testAdsterraConnectionApi(token: string): Promise<{
  ok: boolean;
  status: string;
  tokenSource: string;
  domainsCount: number;
  placementsCount: number;
  message: string;
  testedAt: string;
}> {
  return apiJson('/api/admin/adsterra/test-connection', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function syncAdsterraAnalyticsApi(token: string): Promise<{
  ok: boolean;
  message: string;
  sync: AdsterraSyncStatusInfo;
  domainsCount: number;
  placementsCount: number;
  dailyRowsCount: number;
}> {
  return apiJson('/api/admin/adsterra/sync', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function saveAdsterraApiKeyApi(
  token: string,
  payload: {
    apiKey?: string;
    autoSyncEnabled?: boolean;
    autoSyncIntervalMinutes?: number;
  }
): Promise<{ ok: boolean; message: string; sync: AdsterraSyncStatusInfo }> {
  return apiJson('/api/admin/adsterra/config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
}

export async function clearAdsterraTokenApi(token: string): Promise<{
  ok: boolean;
  message: string;
  sync: AdsterraSyncStatusInfo;
}> {
  return apiJson('/api/admin/adsterra/config', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function downloadAdsterraCsvReport(
  token: string,
  filter?: {
    preset?: AdsterraDatePreset;
    startDate?: string;
    finishDate?: string;
    groupBy?: AdsterraGroupBy;
  }
): Promise<void> {
  const query = new URLSearchParams();
  if (filter?.preset) query.set('preset', filter.preset);
  if (filter?.startDate) query.set('startDate', filter.startDate);
  if (filter?.finishDate) query.set('finishDate', filter.finishDate);
  if (filter?.groupBy) query.set('groupBy', filter.groupBy);

  const qs = query.toString();
  const res = await fetch(`/api/admin/adsterra/export.csv${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const text = await res.text();
    let err = 'CSV export failed.';
    try {
      const parsed = JSON.parse(text);
      if (parsed.error) err = parsed.error;
    } catch {
      // ignore
    }
    throw new Error(err);
  }

  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const filename =
    res.headers.get('Content-Disposition')?.match(/filename="?([^"]+)"?/)?.[1] ||
    `vidyasetu_adsterra_report_${new Date().toISOString().slice(0, 10)}.csv`;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

export async function fetchPublicAdControls(): Promise<AdControlsConfig> {
  const res = await apiJson<{ ok: boolean; config: AdControlsConfig }>('/api/ads/config');
  return res.config;
}

export async function fetchAdminAdControls(token: string): Promise<AdControlsConfig> {
  const res = await apiJson<{ ok: boolean; config: AdControlsConfig }>('/api/admin/adsterra/ad-controls', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.config;
}

export async function updateAdminAdControls(
  token: string,
  payload: {
    masterEnabled?: boolean;
    units?: Partial<Record<AdUnitId, boolean>>;
    placements?: Partial<Record<AdPlacementAreaKey, boolean>>;
  }
): Promise<{ ok: boolean; message: string; config: AdControlsConfig }> {
  return apiJson('/api/admin/adsterra/ad-controls', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// PDF Error Alerts & Admin Repair Notifications
// ---------------------------------------------------------------------------

import type {
  PdfDoctorBotActionItem,
  PdfDoctorBotRunReport,
  PdfDoctorBotRunSummary,
  PdfDoctorBotSettings,
  PdfErrorAlert,
  PdfErrorCode,
  PdfErrorSourceType,
  PdfErrorSummary,
} from '../shared/types/pdfErrors.ts';

export type {
  PdfDoctorBotActionItem,
  PdfDoctorBotRunReport,
  PdfDoctorBotRunSummary,
  PdfDoctorBotSettings,
  PdfErrorAlert,
  PdfErrorCode,
  PdfErrorSourceType,
  PdfErrorSummary,
};

export async function reportPdfOpenError(payload: {
  assetId: string;
  code: PdfErrorCode;
  message: string;
  httpStatus?: number;
  sourceType?: PdfErrorSourceType;
  recordId?: string;
  title?: string;
  fileName?: string;
  subjectId?: string;
}): Promise<void> {
  try {
    await fetch('/api/files/report-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Non-blocking error telemetry; never disrupt viewer UI
  }
}

export async function fetchAdminPdfErrorAlerts(
  token: string,
  options?: { status?: 'all' | 'open' | 'resolved'; scan?: boolean }
): Promise<{
  alerts: PdfErrorAlert[];
  summary: PdfErrorSummary;
  scan?: { scannedCount: number; issuesFound: number };
}> {
  const qs = new URLSearchParams();
  if (options?.status) qs.set('status', options.status);
  if (options?.scan) qs.set('scan', '1');
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiJson(`/api/admin/pdf-errors${query}`, {
    headers: authHeaders(token),
  });
}

export async function resolveAdminPdfErrorAlert(
  token: string,
  id: string,
  note?: string
): Promise<{ alert: PdfErrorAlert }> {
  return apiJson(`/api/admin/pdf-errors/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ note }),
  });
}

export async function deleteAdminPdfErrorAlert(
  token: string,
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return apiJson(`/api/admin/pdf-errors/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function fixAdminPdfErrorAlert(
  token: string,
  id: string,
  payload:
    | { action: 'publish_sync' }
    | { action: 'replace_asset'; newAssetId: string; newFileName?: string }
    | { action: 'delete_record' }
): Promise<{
  ok: boolean;
  message: string;
  updatedCount?: number;
  deletedCount?: number;
}> {
  return apiJson(`/api/admin/pdf-errors/${encodeURIComponent(id)}/fix`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminPdfBotStatus(token: string): Promise<{
  settings: PdfDoctorBotSettings;
  lastRun: PdfDoctorBotRunReport | null;
  canDelete: boolean;
}> {
  return apiJson('/api/admin/pdf-bot/status', {
    headers: authHeaders(token),
  });
}

export async function updateAdminPdfBotSettings(
  token: string,
  patch: Partial<Pick<PdfDoctorBotSettings, 'autoRunOnUpload' | 'autoDeleteUnsolvable' | 'autoClassifyModelPapers'>>
): Promise<{
  settings: PdfDoctorBotSettings;
  canDelete: boolean;
}> {
  return apiJson('/api/admin/pdf-bot/settings', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(patch),
  });
}

export async function runAdminPdfBot(
  token: string,
  options?: {
    dryRun?: boolean;
    autoDeleteUnsolvable?: boolean;
    autoClassify?: boolean;
  }
): Promise<{
  report: PdfDoctorBotRunReport;
  alertsSummary: PdfErrorSummary;
}> {
  return apiJson('/api/admin/pdf-bot/run', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(options ?? {}),
  });
}


