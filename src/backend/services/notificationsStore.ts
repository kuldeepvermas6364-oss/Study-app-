/**
 * Server-Side Notification Center, Exam Alerts, Smart Study Reminders,
 * Preferences, and Push Subscription Store (Prompt 13)
 *
 * Strictly preserves existing Firebase/Firestore schema & rules without modification.
 * Zero fabricated alerts, dates, or recipient counts.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  ALL_NOTIFICATION_CATEGORIES,
  buildReminderDedupeKey,
  computeDaysRemaining,
  createDefaultNotificationPreferences,
  getLocalDateTimeParts,
  isReminderDueAt,
  isValidDateIso,
  isValidTime24h,
  matchesStudentNotificationPreferences,
  matchesTargetScope,
  sanitizeNotificationDestinationUrl,
  sanitizeTimezone,
  type StudentScopeProfile,
} from '../../shared/domain/notifications.ts';
import type {
  AdminAnnouncementRecord,
  AnnouncementLifecycleStatus,
  ExamAlertType,
  ExamAlertView,
  ExamVerificationStatus,
  NotificationActionTarget,
  NotificationCategory,
  NotificationDeliveryFrequency,
  NotificationPriority,
  NotificationPushStatus,
  PushSubscriptionInput,
  PushSubscriptionSummary,
  ReminderCategory,
  ReminderExecutionHistoryItem,
  ReminderFrequency,
  SmartStudyReminder,
  StudentNotificationBundleResponse,
  StudentNotificationPreferences,
  StudentNotificationRecord,
  TargetAudienceScope,
} from '../../shared/types/notifications.ts';

export interface CurriculumPublishNotificationEvent {
  id: string;
  resourceType: 'notes' | 'pdf_documents' | 'question_papers' | 'pyqs' | 'audio_content' | 'tests';
  resourceId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  targetScope: TargetAudienceScope;
  actionTarget: NotificationActionTarget;
  publishedByUid: string;
  publishedAt: string;
}

interface StoredPushSubscription {
  id: string;
  endpoint: string;
  endpointHost: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
}

interface StudentInboxState {
  readIds: Record<string, string>; // notificationId -> readAt ISO
  deletedIds: string[];
  clearedAtIso?: string;
}

interface PersistedNotificationsStore {
  announcements: AdminAnnouncementRecord[];
  curriculumEvents: CurriculumPublishNotificationEvent[];
  inboxStateByUid: Record<string, StudentInboxState>;
  remindersByUid: Record<string, SmartStudyReminder[]>;
  reminderHistoryByUid: Record<string, ReminderExecutionHistoryItem[]>;
  reminderAlertsByUid: Record<string, StudentNotificationRecord[]>;
  preferencesByUid: Record<string, StudentNotificationPreferences>;
  pushSubscriptionsByUid: Record<string, StoredPushSubscription[]>;
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-notifications-store-v1.json');

let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;

const state: PersistedNotificationsStore = {
  announcements: [],
  curriculumEvents: [],
  inboxStateByUid: {},
  remindersByUid: {},
  reminderHistoryByUid: {},
  reminderAlertsByUid: {},
  preferencesByUid: {},
  pushSubscriptionsByUid: {},
};

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(activeStorePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(activeStorePath, 'utf8')
      ) as Partial<PersistedNotificationsStore>;
      if (Array.isArray(parsed.announcements)) state.announcements = parsed.announcements;
      if (Array.isArray(parsed.curriculumEvents)) state.curriculumEvents = parsed.curriculumEvents;
      if (parsed.inboxStateByUid && typeof parsed.inboxStateByUid === 'object') {
        state.inboxStateByUid = parsed.inboxStateByUid;
      }
      if (parsed.remindersByUid && typeof parsed.remindersByUid === 'object') {
        state.remindersByUid = parsed.remindersByUid;
      }
      if (parsed.reminderHistoryByUid && typeof parsed.reminderHistoryByUid === 'object') {
        state.reminderHistoryByUid = parsed.reminderHistoryByUid;
      }
      if (parsed.reminderAlertsByUid && typeof parsed.reminderAlertsByUid === 'object') {
        state.reminderAlertsByUid = parsed.reminderAlertsByUid;
      }
      if (parsed.preferencesByUid && typeof parsed.preferencesByUid === 'object') {
        state.preferencesByUid = parsed.preferencesByUid;
      }
      if (parsed.pushSubscriptionsByUid && typeof parsed.pushSubscriptionsByUid === 'object') {
        state.pushSubscriptionsByUid = parsed.pushSubscriptionsByUid;
      }
    }
  } catch {
    // Keep clean in-memory state if temp store cannot be read
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(activeStorePath, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only environments
  }
}

export function __resetNotificationsStoreForTests(customPath?: string) {
  activeStorePath =
    customPath ?? path.join(os.tmpdir(), `vidyasetu-notifications-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  loaded = true;
  state.announcements = [];
  state.curriculumEvents = [];
  state.inboxStateByUid = {};
  state.remindersByUid = {};
  state.reminderHistoryByUid = {};
  state.reminderAlertsByUid = {};
  state.preferencesByUid = {};
  state.pushSubscriptionsByUid = {};
}

function normalizeScope(raw: unknown): TargetAudienceScope {
  if (!raw || typeof raw !== 'object') return { allStudents: true };
  const s = raw as Record<string, unknown>;
  const boardIds = Array.isArray(s.boardIds)
    ? s.boardIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
    : [];
  const classLevels = Array.isArray(s.classLevels)
    ? s.classLevels
        .map((n) => Number(n))
        .filter((n): n is 10 | 12 => n === 10 || n === 12)
    : [];
  const streamIds = Array.isArray(s.streamIds)
    ? s.streamIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
    : [];
  const subjectIds = Array.isArray(s.subjectIds)
    ? s.subjectIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
    : [];

  const allStudents =
    s.allStudents === true ||
    (boardIds.length === 0 && classLevels.length === 0 && streamIds.length === 0 && subjectIds.length === 0);

  return {
    allStudents,
    boardIds,
    classLevels,
    streamIds,
    subjectIds,
  };
}

function sanitizeActionTarget(raw: unknown): NotificationActionTarget | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const type = typeof r.type === 'string' ? r.type : 'open_section';
  const validTypes = new Set([
    'open_section',
    'open_note',
    'open_pdf',
    'open_pyq',
    'open_test',
    'open_planner',
    'open_exam_alert',
    'open_settings',
    'external_url',
  ]);
  if (!validTypes.has(type)) return undefined;

  const target: NotificationActionTarget = {
    type: type as NotificationActionTarget['type'],
    section: typeof r.section === 'string' ? (r.section as NotificationActionTarget['section']) : undefined,
    audioTab: typeof r.audioTab === 'string' ? (r.audioTab as NotificationActionTarget['audioTab']) : undefined,
    resourceId: typeof r.resourceId === 'string' ? r.resourceId.trim().slice(0, 128) : undefined,
    boardId: typeof r.boardId === 'string' ? r.boardId.trim().slice(0, 64) : undefined,
    classLevel: Number(r.classLevel) === 10 || Number(r.classLevel) === 12 ? (Number(r.classLevel) as 10 | 12) : undefined,
    subjectId: typeof r.subjectId === 'string' ? r.subjectId.trim().slice(0, 128) : undefined,
    chapterId: typeof r.chapterId === 'string' ? r.chapterId.trim().slice(0, 128) : undefined,
    label: typeof r.label === 'string' ? r.label.trim().slice(0, 100) : undefined,
    url: sanitizeNotificationDestinationUrl(typeof r.url === 'string' ? r.url : undefined) ?? undefined,
  };
  return target;
}

/**
 * Promotes scheduled announcements whose `scheduledFor` timestamp has arrived.
 */
function promoteDueScheduledAnnouncements(now: Date = new Date()): boolean {
  let changed = false;
  const nowMs = now.getTime();
  for (const item of state.announcements) {
    if (item.status === 'scheduled' && item.scheduledFor) {
      const schedMs = new Date(item.scheduledFor).getTime();
      if (!Number.isNaN(schedMs) && schedMs <= nowMs) {
        item.status = 'published';
        item.publishedAt = item.publishedAt || now.toISOString();
        item.updatedAt = now.toISOString();
        changed = true;
      }
    }
  }
  if (changed) flushToDisk();
  return changed;
}

export function listAllAnnouncementsForAdmin(now: Date = new Date()): AdminAnnouncementRecord[] {
  ensureLoaded();
  promoteDueScheduledAnnouncements(now);
  return [...state.announcements].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export interface AnnouncementCreateOrUpdateInput {
  title: string;
  titleHi?: string;
  message: string;
  messageHi?: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  status: AnnouncementLifecycleStatus;
  targetScope?: TargetAudienceScope;
  actionTarget?: NotificationActionTarget;
  scheduledFor?: string;
  expiresAt?: string;
  isExamAlert?: boolean;
  examType?: ExamAlertType;
  examDate?: string;
  examTime?: string;
  verificationStatus?: ExamVerificationStatus;
  officialSourceName?: string;
  officialSourceUrl?: string;
  dateChangeReason?: string;
}

const VALID_PRIORITIES = new Set<NotificationPriority>([
  'essential_account',
  'urgent',
  'important',
  'standard',
]);

const VALID_EXAM_TYPES = new Set<ExamAlertType>([
  'board_exam',
  'practical_exam',
  'internal_assessment',
  'school_test',
  'mock_exam',
  'application_deadline',
  'admit_card_release',
  'result_declaration',
]);

const VALID_STATUSES = new Set<AnnouncementLifecycleStatus>([
  'draft',
  'scheduled',
  'published',
  'archived',
]);

export function validateAnnouncementInput(raw: Record<string, unknown>): {
  ok: boolean;
  errors: string[];
  value?: AnnouncementCreateOrUpdateInput;
} {
  const errors: string[] = [];
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const titleHi = typeof raw.titleHi === 'string' ? raw.titleHi.trim() : '';
  const message = typeof raw.message === 'string' ? raw.message.trim() : '';
  const messageHi = typeof raw.messageHi === 'string' ? raw.messageHi.trim() : '';
  const category = ALL_NOTIFICATION_CATEGORIES.includes(raw.category as NotificationCategory)
    ? (raw.category as NotificationCategory)
    : 'admin_announcement';
  const priority = VALID_PRIORITIES.has(raw.priority as NotificationPriority)
    ? (raw.priority as NotificationPriority)
    : 'standard';
  const status = VALID_STATUSES.has(raw.status as AnnouncementLifecycleStatus)
    ? (raw.status as AnnouncementLifecycleStatus)
    : 'draft';

  if (title.length < 3) errors.push('Title must be at least 3 characters.');
  if (message.length < 5) errors.push('Message must be at least 5 characters.');

  const isExamAlert =
    raw.isExamAlert === true ||
    category === 'exam_announcement' ||
    category === 'exam_date_change' ||
    category === 'board_update';

  const examDate = typeof raw.examDate === 'string' ? raw.examDate.trim() : '';
  const examTime = typeof raw.examTime === 'string' ? raw.examTime.trim() : '';

  if (isExamAlert && examDate && !isValidDateIso(examDate)) {
    errors.push('Exam date must be a valid calendar date in YYYY-MM-DD format.');
  }
  if (isExamAlert && examTime && !isValidTime24h(examTime)) {
    errors.push('Exam time must be a valid 24-hour HH:MM time.');
  }
  if (status === 'scheduled') {
    const sched = typeof raw.scheduledFor === 'string' ? raw.scheduledFor.trim() : '';
    const schedMs = sched ? new Date(sched).getTime() : NaN;
    if (!sched || Number.isNaN(schedMs)) {
      errors.push('Scheduled announcements require a valid scheduledFor date/time.');
    }
  }

  const officialSourceUrl = sanitizeNotificationDestinationUrl(
    typeof raw.officialSourceUrl === 'string' ? raw.officialSourceUrl : undefined
  );
  if (
    typeof raw.officialSourceUrl === 'string' &&
    raw.officialSourceUrl.trim().length > 0 &&
    !officialSourceUrl
  ) {
    errors.push('Official source URL must be a valid http(s) URL.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const verificationStatus: ExamVerificationStatus =
    raw.verificationStatus === 'verified' ? 'verified' : 'tentative';

  return {
    ok: true,
    errors: [],
    value: {
      title: title.slice(0, 200),
      titleHi: titleHi ? titleHi.slice(0, 200) : undefined,
      message: message.slice(0, 2000),
      messageHi: messageHi ? messageHi.slice(0, 2000) : undefined,
      category,
      priority,
      status,
      targetScope: normalizeScope(raw.targetScope),
      actionTarget: sanitizeActionTarget(raw.actionTarget),
      scheduledFor:
        typeof raw.scheduledFor === 'string' && raw.scheduledFor.trim()
          ? new Date(raw.scheduledFor.trim()).toISOString()
          : undefined,
      expiresAt:
        typeof raw.expiresAt === 'string' && raw.expiresAt.trim()
          ? new Date(raw.expiresAt.trim()).toISOString()
          : undefined,
      isExamAlert,
      examType: VALID_EXAM_TYPES.has(raw.examType as ExamAlertType)
        ? (raw.examType as ExamAlertType)
        : isExamAlert
        ? 'board_exam'
        : undefined,
      examDate: examDate || undefined,
      examTime: examTime || undefined,
      verificationStatus: isExamAlert ? verificationStatus : undefined,
      officialSourceName:
        typeof raw.officialSourceName === 'string' && raw.officialSourceName.trim()
          ? raw.officialSourceName.trim().slice(0, 140)
          : undefined,
      officialSourceUrl: officialSourceUrl ?? undefined,
      dateChangeReason:
        typeof raw.dateChangeReason === 'string' && raw.dateChangeReason.trim()
          ? raw.dateChangeReason.trim().slice(0, 280)
          : undefined,
    },
  };
}

export function createAnnouncementAsAdmin(params: {
  input: AnnouncementCreateOrUpdateInput;
  adminUid: string;
  adminEmail: string;
  now?: Date;
}): AdminAnnouncementRecord {
  ensureLoaded();
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const id = createSafeId('ann', params.input.title);

  const record: AdminAnnouncementRecord = {
    id,
    title: params.input.title,
    titleHi: params.input.titleHi,
    message: params.input.message,
    messageHi: params.input.messageHi,
    category: params.input.category,
    priority: params.input.priority,
    status: params.input.status,
    targetScope: params.input.targetScope ?? { allStudents: true },
    actionTarget: params.input.actionTarget,
    scheduledFor: params.input.scheduledFor,
    publishedAt: params.input.status === 'published' ? nowIso : undefined,
    expiresAt: params.input.expiresAt,
    createdBy: params.adminUid,
    createdByEmail: params.adminEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
    isExamAlert: Boolean(params.input.isExamAlert),
    examType: params.input.examType,
    examDate: params.input.examDate,
    examTime: params.input.examTime,
    verificationStatus: params.input.verificationStatus,
    officialSourceName: params.input.officialSourceName,
    officialSourceUrl: params.input.officialSourceUrl,
    dateChangeHistory: [],
    deliveryStats: {
      readByUids: [],
      dismissedByUids: [],
    },
  };

  state.announcements.unshift(record);
  flushToDisk();
  return record;
}

export function updateAnnouncementAsAdmin(params: {
  id: string;
  input: AnnouncementCreateOrUpdateInput;
  adminUid: string;
  adminEmail: string;
  now?: Date;
}): AdminAnnouncementRecord | null {
  ensureLoaded();
  const idx = state.announcements.findIndex((a) => a.id === params.id);
  if (idx === -1) return null;

  const existing = state.announcements[idx];
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const history = [...existing.dateChangeHistory];
  if (
    existing.examDate &&
    params.input.examDate &&
    existing.examDate !== params.input.examDate
  ) {
    history.unshift({
      id: createSafeId('chg', existing.id),
      previousDate: existing.examDate,
      newDate: params.input.examDate,
      reason: params.input.dateChangeReason || 'Updated by curriculum administration',
      changedBy: params.adminEmail || params.adminUid,
      changedAt: nowIso,
    });
  }

  const updated: AdminAnnouncementRecord = {
    ...existing,
    title: params.input.title,
    titleHi: params.input.titleHi,
    message: params.input.message,
    messageHi: params.input.messageHi,
    category: params.input.category,
    priority: params.input.priority,
    status: params.input.status,
    targetScope: params.input.targetScope ?? existing.targetScope,
    actionTarget: params.input.actionTarget,
    scheduledFor: params.input.scheduledFor,
    publishedAt:
      params.input.status === 'published'
        ? existing.publishedAt || nowIso
        : existing.publishedAt,
    expiresAt: params.input.expiresAt,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
    isExamAlert: Boolean(params.input.isExamAlert),
    examType: params.input.examType,
    examDate: params.input.examDate,
    examTime: params.input.examTime,
    verificationStatus: params.input.verificationStatus,
    officialSourceName: params.input.officialSourceName,
    officialSourceUrl: params.input.officialSourceUrl,
    dateChangeHistory: history,
  };

  state.announcements[idx] = updated;
  flushToDisk();
  return updated;
}

export function transitionAnnouncementStatusAsAdmin(params: {
  id: string;
  status: AnnouncementLifecycleStatus;
  adminUid: string;
  now?: Date;
}): AdminAnnouncementRecord | null {
  ensureLoaded();
  const idx = state.announcements.findIndex((a) => a.id === params.id);
  if (idx === -1) return null;
  const nowIso = (params.now ?? new Date()).toISOString();
  const existing = state.announcements[idx];
  const updated: AdminAnnouncementRecord = {
    ...existing,
    status: params.status,
    publishedAt: params.status === 'published' ? existing.publishedAt || nowIso : existing.publishedAt,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  };
  state.announcements[idx] = updated;
  flushToDisk();
  return updated;
}

export function deleteAnnouncementAsAdmin(id: string): boolean {
  ensureLoaded();
  const prevLen = state.announcements.length;
  state.announcements = state.announcements.filter((a) => a.id !== id);
  if (state.announcements.length !== prevLen) {
    flushToDisk();
    return true;
  }
  return false;
}

/**
 * Emits a real notification event when an Admin publishes curriculum content
 * (Notes, PDF Documents, Question Papers, PYQs, Audio Lessons, Practice Tests).
 */
export function emitCurriculumPublicationNotification(params: {
  resourceType: CurriculumPublishNotificationEvent['resourceType'];
  resourceId: string;
  title: string;
  boardId?: string;
  classLevel?: number;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  publishedByUid: string;
  now?: Date;
}): CurriculumPublishNotificationEvent {
  ensureLoaded();
  const nowIso = (params.now ?? new Date()).toISOString();

  // Prevent emitting duplicate publish alerts for identical resourceId within 5 minutes
  const recentDuplicate = state.curriculumEvents.find(
    (e) =>
      e.resourceType === params.resourceType &&
      e.resourceId === params.resourceId &&
      Math.abs(new Date(nowIso).getTime() - new Date(e.publishedAt).getTime()) < 5 * 60 * 1000
  );
  if (recentDuplicate) return recentDuplicate;

  const categoryMap: Record<CurriculumPublishNotificationEvent['resourceType'], NotificationCategory> = {
    notes: 'new_study_material',
    pdf_documents: 'new_study_material',
    audio_content: 'new_study_material',
    question_papers: 'new_question_paper',
    pyqs: 'new_pyq_collection',
    tests: 'test_announcement',
  };

  const actionMap: Record<CurriculumPublishNotificationEvent['resourceType'], NotificationActionTarget> = {
    notes: {
      type: 'open_note',
      section: 'notes',
      audioTab: 'notes',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      label: 'Open Note',
    },
    pdf_documents: {
      type: 'open_pdf',
      section: 'notes',
      audioTab: 'pdfs',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      label: 'Open PDF',
    },
    audio_content: {
      type: 'open_section',
      section: 'subjects',
      audioTab: 'audio_lessons',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      label: 'Open Audio Lesson',
    },
    question_papers: {
      type: 'open_pyq',
      section: 'pyq',
      audioTab: 'pyq',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      label: 'Open Question Paper',
    },
    pyqs: {
      type: 'open_pyq',
      section: 'pyq',
      audioTab: 'pyq',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      label: 'Practice PYQ',
    },
    tests: {
      type: 'open_test',
      section: 'practice',
      audioTab: 'tests',
      resourceId: params.resourceId,
      subjectId: params.subjectId,
      label: 'Open Test',
    },
  };

  const labelByType: Record<CurriculumPublishNotificationEvent['resourceType'], string> = {
    notes: 'New Chapter Notes Published',
    pdf_documents: 'New Study PDF Published',
    audio_content: 'New Audio Lesson Published',
    question_papers: 'New Board Question Paper Added',
    pyqs: 'New Verified PYQ Added',
    tests: 'New Practice Mock Test Published',
  };

  const event: CurriculumPublishNotificationEvent = {
    id: createSafeId('curpub', params.resourceId),
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    category: categoryMap[params.resourceType],
    title: labelByType[params.resourceType],
    message: params.title,
    targetScope: normalizeScope({
      allStudents: !params.boardId && !params.classLevel && !params.subjectId,
      boardIds: params.boardId ? [params.boardId] : [],
      classLevels: params.classLevel === 10 || params.classLevel === 12 ? [params.classLevel] : [],
      streamIds: params.streamId ? [params.streamId] : [],
      subjectIds: params.subjectId ? [params.subjectId] : [],
    }),
    actionTarget: actionMap[params.resourceType],
    publishedByUid: params.publishedByUid,
    publishedAt: nowIso,
  };

  state.curriculumEvents.unshift(event);
  if (state.curriculumEvents.length > 250) {
    state.curriculumEvents.length = 250;
  }
  flushToDisk();
  return event;
}

export function listPublicPublishedExamAlerts(now: Date = new Date()): ExamAlertView[] {
  ensureLoaded();
  promoteDueScheduledAnnouncements(now);
  const nowMs = now.getTime();
  return state.announcements
    .filter((a) => {
      if (a.status !== 'published') return false;
      if (a.expiresAt && new Date(a.expiresAt).getTime() < nowMs) return false;
      return a.isExamAlert || a.priority === 'urgent';
    })
    .map((a) => {
      const daysRemaining = computeDaysRemaining(a.examDate, now, 'Asia/Kolkata');
      return {
        ...a,
        daysRemaining,
        isPastDue: typeof daysRemaining === 'number' && daysRemaining < 0,
      };
    })
    .sort((a, b) => {
      if (a.examDate && b.examDate) return a.examDate.localeCompare(b.examDate);
      if (a.examDate) return -1;
      if (b.examDate) return 1;
      return new Date(b.publishedAt || b.updatedAt).getTime() - new Date(a.publishedAt || a.updatedAt).getTime();
    });
}

function getStudentInboxState(uid: string): StudentInboxState {
  if (!state.inboxStateByUid[uid]) {
    state.inboxStateByUid[uid] = { readIds: {}, deletedIds: [] };
  }
  return state.inboxStateByUid[uid];
}

export function getStudentNotificationPreferences(uid: string): StudentNotificationPreferences {
  ensureLoaded();
  const existing = state.preferencesByUid[uid];
  if (!existing) return createDefaultNotificationPreferences();
  return {
    ...createDefaultNotificationPreferences(existing.timezone),
    ...existing,
    quietHours: {
      enabled: Boolean(existing.quietHours?.enabled),
      startTime: isValidTime24h(existing.quietHours?.startTime || '')
        ? existing.quietHours.startTime
        : '22:00',
      endTime: isValidTime24h(existing.quietHours?.endTime || '')
        ? existing.quietHours.endTime
        : '07:00',
    },
    timezone: sanitizeTimezone(existing.timezone),
    essentialSecurityAlwaysEnabled: true,
  };
}

export function updateStudentNotificationPreferences(
  uid: string,
  patch: Partial<StudentNotificationPreferences>,
  now: Date = new Date()
): StudentNotificationPreferences {
  ensureLoaded();
  const current = getStudentNotificationPreferences(uid);
  const nextFrequency: NotificationDeliveryFrequency =
    patch.frequency === 'daily_digest' || patch.frequency === 'important_only' || patch.frequency === 'instant'
      ? patch.frequency
      : current.frequency;

  const nextQuiet = patch.quietHours
    ? {
        enabled: Boolean(patch.quietHours.enabled),
        startTime: isValidTime24h(patch.quietHours.startTime || '')
          ? patch.quietHours.startTime
          : current.quietHours.startTime,
        endTime: isValidTime24h(patch.quietHours.endTime || '')
          ? patch.quietHours.endTime
          : current.quietHours.endTime,
      }
    : current.quietHours;

  const updated: StudentNotificationPreferences = {
    examAlertsEnabled:
      typeof patch.examAlertsEnabled === 'boolean' ? patch.examAlertsEnabled : current.examAlertsEnabled,
    studyRemindersEnabled:
      typeof patch.studyRemindersEnabled === 'boolean'
        ? patch.studyRemindersEnabled
        : current.studyRemindersEnabled,
    adminAnnouncementsEnabled:
      typeof patch.adminAnnouncementsEnabled === 'boolean'
        ? patch.adminAnnouncementsEnabled
        : current.adminAnnouncementsEnabled,
    newStudyMaterialEnabled:
      typeof patch.newStudyMaterialEnabled === 'boolean'
        ? patch.newStudyMaterialEnabled
        : current.newStudyMaterialEnabled,
    testAnnouncementsEnabled:
      typeof patch.testAnnouncementsEnabled === 'boolean'
        ? patch.testAnnouncementsEnabled
        : current.testAnnouncementsEnabled,
    soundEnabled: typeof patch.soundEnabled === 'boolean' ? patch.soundEnabled : current.soundEnabled,
    vibrationEnabled:
      typeof patch.vibrationEnabled === 'boolean' ? patch.vibrationEnabled : current.vibrationEnabled,
    quietHours: nextQuiet,
    frequency: nextFrequency,
    timezone: sanitizeTimezone(patch.timezone ?? current.timezone),
    essentialSecurityAlwaysEnabled: true,
    updatedAt: now.toISOString(),
  };

  state.preferencesByUid[uid] = updated;
  flushToDisk();
  return updated;
}

/**
 * Evaluates due Smart Study Reminders for this student cleanly with duplicate-occurrence protection.
 */
function materializeDueRemindersForStudent(uid: string, now: Date = new Date()) {
  const reminders = state.remindersByUid[uid] || [];
  if (reminders.length === 0) return;

  const history = state.reminderHistoryByUid[uid] || [];
  const alerts = state.reminderAlertsByUid[uid] || [];
  let changed = false;

  for (const r of reminders) {
    if (!isReminderDueAt(r, now)) continue;
    const local = getLocalDateTimeParts(now, r.timezone || 'Asia/Kolkata');
    const occurrenceKey = `${local.dateIso}@${r.scheduledTime}`;
    const alertId = `remalert_${r.id}_${local.dateIso}`;

    // Strict dedupe check against existing alert IDs and occurrence key
    r.lastTriggeredDateKey = occurrenceKey;
    r.updatedAt = now.toISOString();
    if (r.frequency === 'once') {
      r.enabled = false;
    }

    if (!alerts.some((a) => a.id === alertId)) {
      alerts.unshift({
        id: alertId,
        sourceId: r.id,
        sourceKind: 'reminder',
        category: r.studyPlanId ? 'planner_reminder' : 'study_reminder',
        priority: r.category === 'exam_milestone' || r.category === 'mock_test' ? 'important' : 'standard',
        title: r.title,
        message:
          r.notes ||
          `Scheduled ${r.frequency} study reminder (${r.scheduledTime})`,
        createdAt: now.toISOString(),
        isRead: false,
        actionTarget: {
          type: 'open_planner',
          section: 'notifications',
          audioTab: 'planner',
          resourceId: r.studyPlanId || r.id,
          subjectId: r.subjectId,
          label: 'Open Reminder / Planner',
        },
      });
    }

    history.unshift({
      id: createSafeId('remhist', r.id),
      reminderId: r.id,
      title: r.title,
      category: r.category,
      triggeredAt: now.toISOString(),
      action: 'notified',
    });

    changed = true;
  }

  if (changed) {
    state.reminderAlertsByUid[uid] = alerts.slice(0, 150);
    state.reminderHistoryByUid[uid] = history.slice(0, 200);
    flushToDisk();
  }
}

export function listStudentReminders(uid: string): {
  reminders: SmartStudyReminder[];
  history: ReminderExecutionHistoryItem[];
} {
  ensureLoaded();
  return {
    reminders: [...(state.remindersByUid[uid] || [])].sort((a, b) =>
      `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`)
    ),
    history: [...(state.reminderHistoryByUid[uid] || [])],
  };
}

const VALID_REMINDER_CATEGORIES = new Set<ReminderCategory>([
  'daily_study',
  'chapter_completion',
  'pyq_practice',
  'revision',
  'mock_test',
  'important_topic',
  'pending_task',
  'exam_milestone',
]);

const VALID_REMINDER_FREQUENCIES = new Set<ReminderFrequency>(['once', 'daily', 'weekly']);

export function createStudentReminder(params: {
  uid: string;
  raw: Record<string, unknown>;
  now?: Date;
}): { ok: boolean; error?: string; statusCode?: number; reminder?: SmartStudyReminder } {
  ensureLoaded();
  const title = typeof params.raw.title === 'string' ? params.raw.title.trim() : '';
  const notes = typeof params.raw.notes === 'string' ? params.raw.notes.trim() : '';
  const category = VALID_REMINDER_CATEGORIES.has(params.raw.category as ReminderCategory)
    ? (params.raw.category as ReminderCategory)
    : 'daily_study';
  const frequency = VALID_REMINDER_FREQUENCIES.has(params.raw.frequency as ReminderFrequency)
    ? (params.raw.frequency as ReminderFrequency)
    : 'daily';
  const prefs = getStudentNotificationPreferences(params.uid);
  const timezone = sanitizeTimezone(
    typeof params.raw.timezone === 'string' ? params.raw.timezone : prefs.timezone
  );
  const scheduledDate =
    typeof params.raw.scheduledDate === 'string' && params.raw.scheduledDate.trim()
      ? params.raw.scheduledDate.trim()
      : getLocalDateTimeParts(params.now ?? new Date(), timezone).dateIso;
  const scheduledTime =
    typeof params.raw.scheduledTime === 'string' ? params.raw.scheduledTime.trim() : '';
  const studyPlanId =
    typeof params.raw.studyPlanId === 'string' && params.raw.studyPlanId.trim()
      ? params.raw.studyPlanId.trim().slice(0, 128)
      : undefined;

  if (title.length < 2) {
    return { ok: false, statusCode: 400, error: 'Reminder title must be at least 2 characters.' };
  }
  if (!isValidDateIso(scheduledDate)) {
    return { ok: false, statusCode: 400, error: 'Scheduled date must be a valid YYYY-MM-DD date.' };
  }
  if (!isValidTime24h(scheduledTime)) {
    return { ok: false, statusCode: 400, error: 'Scheduled time must be in 24-hour HH:MM format.' };
  }

  const dedupeKey = buildReminderDedupeKey({
    title,
    category,
    frequency,
    scheduledDate,
    scheduledTime,
    studyPlanId,
  });

  const existingList = state.remindersByUid[params.uid] || [];
  if (existingList.some((r) => r.dedupeKey === dedupeKey && r.enabled)) {
    return {
      ok: false,
      statusCode: 409,
      error: 'An identical active study reminder already exists for this time slot.',
    };
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const reminder: SmartStudyReminder = {
    id: createSafeId('rem', title),
    uid: params.uid,
    title: title.slice(0, 200),
    notes: notes ? notes.slice(0, 600) : undefined,
    category,
    frequency,
    scheduledDate,
    scheduledTime,
    timezone,
    enabled: params.raw.enabled !== false,
    completedCount: 0,
    lastCompletedAt: null,
    lastTriggeredDateKey: null,
    subjectId:
      typeof params.raw.subjectId === 'string' && params.raw.subjectId.trim()
        ? params.raw.subjectId.trim().slice(0, 128)
        : undefined,
    subjectName:
      typeof params.raw.subjectName === 'string' && params.raw.subjectName.trim()
        ? params.raw.subjectName.trim().slice(0, 120)
        : undefined,
    chapterId:
      typeof params.raw.chapterId === 'string' && params.raw.chapterId.trim()
        ? params.raw.chapterId.trim().slice(0, 128)
        : undefined,
    chapterName:
      typeof params.raw.chapterName === 'string' && params.raw.chapterName.trim()
        ? params.raw.chapterName.trim().slice(0, 120)
        : undefined,
    studyPlanId,
    dedupeKey,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  existingList.unshift(reminder);
  state.remindersByUid[params.uid] = existingList;
  flushToDisk();
  return { ok: true, reminder };
}

export function updateStudentReminder(params: {
  uid: string;
  reminderId: string;
  raw: Record<string, unknown>;
  now?: Date;
}): { ok: boolean; error?: string; statusCode?: number; reminder?: SmartStudyReminder } {
  ensureLoaded();
  const list = state.remindersByUid[params.uid] || [];
  const idx = list.findIndex((r) => r.id === params.reminderId);
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: 'Study reminder not found.' };
  }

  const existing = list[idx];
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const nextTitle =
    typeof params.raw.title === 'string' ? params.raw.title.trim() : existing.title;
  const nextCategory = VALID_REMINDER_CATEGORIES.has(params.raw.category as ReminderCategory)
    ? (params.raw.category as ReminderCategory)
    : existing.category;
  const nextFrequency = VALID_REMINDER_FREQUENCIES.has(params.raw.frequency as ReminderFrequency)
    ? (params.raw.frequency as ReminderFrequency)
    : existing.frequency;
  const nextDate =
    typeof params.raw.scheduledDate === 'string' ? params.raw.scheduledDate.trim() : existing.scheduledDate;
  const nextTime =
    typeof params.raw.scheduledTime === 'string' ? params.raw.scheduledTime.trim() : existing.scheduledTime;

  if (nextTitle.length < 2) {
    return { ok: false, statusCode: 400, error: 'Reminder title must be at least 2 characters.' };
  }
  if (!isValidDateIso(nextDate) || !isValidTime24h(nextTime)) {
    return { ok: false, statusCode: 400, error: 'Invalid reminder date or 24-hour time.' };
  }

  const markCompleted = params.raw.markCompleted === true;
  const updated: SmartStudyReminder = {
    ...existing,
    title: nextTitle.slice(0, 200),
    notes:
      typeof params.raw.notes === 'string'
        ? params.raw.notes.trim().slice(0, 600) || undefined
        : existing.notes,
    category: nextCategory,
    frequency: nextFrequency,
    scheduledDate: nextDate,
    scheduledTime: nextTime,
    timezone: sanitizeTimezone(
      typeof params.raw.timezone === 'string' ? params.raw.timezone : existing.timezone
    ),
    enabled:
      typeof params.raw.enabled === 'boolean'
        ? params.raw.enabled
        : markCompleted && nextFrequency === 'once'
        ? false
        : existing.enabled,
    completedCount: markCompleted ? existing.completedCount + 1 : existing.completedCount,
    lastCompletedAt: markCompleted ? nowIso : existing.lastCompletedAt,
    dedupeKey: buildReminderDedupeKey({
      title: nextTitle,
      category: nextCategory,
      frequency: nextFrequency,
      scheduledDate: nextDate,
      scheduledTime: nextTime,
      studyPlanId: existing.studyPlanId,
    }),
    updatedAt: nowIso,
  };

  list[idx] = updated;
  if (markCompleted) {
    const history = state.reminderHistoryByUid[params.uid] || [];
    history.unshift({
      id: createSafeId('remdone', updated.id),
      reminderId: updated.id,
      title: updated.title,
      category: updated.category,
      triggeredAt: nowIso,
      action: 'completed',
    });
    state.reminderHistoryByUid[params.uid] = history.slice(0, 200);
  }

  flushToDisk();
  return { ok: true, reminder: updated };
}

export function deleteStudentReminder(uid: string, reminderId: string): boolean {
  ensureLoaded();
  const list = state.remindersByUid[uid] || [];
  const next = list.filter((r) => r.id !== reminderId);
  if (next.length === list.length) return false;
  state.remindersByUid[uid] = next;
  flushToDisk();
  return true;
}

export function getStudentPushStatus(uid: string): NotificationPushStatus {
  ensureLoaded();
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || null;
  const subs = state.pushSubscriptionsByUid[uid] || [];
  const summaries: PushSubscriptionSummary[] = subs.map((s) => ({
    id: s.id,
    endpointHost: s.endpointHost,
    createdAt: s.createdAt,
    userAgent: s.userAgent,
  }));

  return {
    webPushConfigured: Boolean(vapidPublicKey && vapidPrivateKey),
    vapidPublicKey,
    subscribedCount: summaries.length,
    subscriptions: summaries,
  };
}

export function saveStudentPushSubscription(
  uid: string,
  input: PushSubscriptionInput,
  now: Date = new Date()
): { ok: boolean; error?: string; status?: NotificationPushStatus } {
  ensureLoaded();
  const rawEndpoint = typeof input.endpoint === 'string' ? input.endpoint.trim() : '';
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawEndpoint);
    if (parsedUrl.protocol !== 'https:') {
      return { ok: false, error: 'Push subscription endpoint must use HTTPS.' };
    }
  } catch {
    return { ok: false, error: 'Invalid Web Push endpoint URL.' };
  }

  const list = state.pushSubscriptionsByUid[uid] || [];
  const existingIdx = list.findIndex((s) => s.endpoint === rawEndpoint);
  const entry: StoredPushSubscription = {
    id: existingIdx >= 0 ? list[existingIdx].id : createSafeId('push', uid.slice(0, 8)),
    endpoint: rawEndpoint,
    endpointHost: parsedUrl.host,
    keys: {
      p256dh: typeof input.keys?.p256dh === 'string' ? input.keys.p256dh.slice(0, 512) : '',
      auth: typeof input.keys?.auth === 'string' ? input.keys.auth.slice(0, 256) : '',
    },
    userAgent: typeof input.userAgent === 'string' ? input.userAgent.slice(0, 180) : undefined,
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : now.toISOString(),
  };

  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.unshift(entry);
  }
  state.pushSubscriptionsByUid[uid] = list.slice(0, 10);
  flushToDisk();
  return { ok: true, status: getStudentPushStatus(uid) };
}

export function removeStudentPushSubscription(
  uid: string,
  endpoint?: string
): NotificationPushStatus {
  ensureLoaded();
  const list = state.pushSubscriptionsByUid[uid] || [];
  state.pushSubscriptionsByUid[uid] = endpoint
    ? list.filter((s) => s.endpoint !== endpoint && s.id !== endpoint)
    : [];
  flushToDisk();
  return getStudentPushStatus(uid);
}

export function getStudentNotificationBundle(params: {
  uid: string;
  studentScope: StudentScopeProfile;
  now?: Date;
}): StudentNotificationBundleResponse {
  ensureLoaded();
  const now = params.now ?? new Date();
  promoteDueScheduledAnnouncements(now);
  materializeDueRemindersForStudent(params.uid, now);

  const prefs = getStudentNotificationPreferences(params.uid);
  const inboxState = getStudentInboxState(params.uid);
  const deletedSet = new Set(inboxState.deletedIds);
  const clearedBeforeMs = inboxState.clearedAtIso
    ? new Date(inboxState.clearedAtIso).getTime()
    : 0;
  const nowMs = now.getTime();

  const items: StudentNotificationRecord[] = [];
  const examAlerts: ExamAlertView[] = [];

  for (const ann of state.announcements) {
    if (ann.status !== 'published') continue;
    if (ann.expiresAt && new Date(ann.expiresAt).getTime() < nowMs) continue;
    if (!matchesTargetScope(ann.targetScope, params.studentScope)) continue;

    if (ann.isExamAlert || ann.category === 'exam_announcement' || ann.category === 'exam_date_change' || ann.category === 'board_update') {
      const daysRemaining = computeDaysRemaining(ann.examDate, now, prefs.timezone);
      examAlerts.push({
        ...ann,
        daysRemaining,
        isPastDue: typeof daysRemaining === 'number' && daysRemaining < 0,
      });
    }

    const notifId = `ann_${ann.id}`;
    const createdIso = ann.publishedAt || ann.updatedAt;
    const isEssential = ann.priority === 'essential_account';
    if (deletedSet.has(notifId)) continue;
    if (!isEssential && clearedBeforeMs && new Date(createdIso).getTime() <= clearedBeforeMs) {
      continue;
    }
    if (!matchesStudentNotificationPreferences(prefs, ann.category, ann.priority, isEssential)) {
      continue;
    }

    const readAt = inboxState.readIds[notifId] || null;
    items.push({
      id: notifId,
      sourceId: ann.id,
      sourceKind: isEssential ? 'system_security' : 'announcement',
      category: ann.category,
      priority: ann.priority,
      title: ann.title,
      titleHi: ann.titleHi,
      message: ann.message,
      messageHi: ann.messageHi,
      createdAt: createdIso,
      readAt,
      isRead: Boolean(readAt),
      isEssentialSecurity: isEssential,
      examDate: ann.examDate,
      verificationStatus: ann.verificationStatus,
      officialSourceName: ann.officialSourceName,
      officialSourceUrl: ann.officialSourceUrl,
      actionTarget: ann.actionTarget ?? (ann.isExamAlert ? { type: 'open_exam_alert', section: 'notifications', audioTab: 'notifications' } : undefined),
    });
  }

  for (const ev of state.curriculumEvents) {
    if (!matchesTargetScope(ev.targetScope, params.studentScope)) continue;
    const notifId = `cur_${ev.id}`;
    if (deletedSet.has(notifId)) continue;
    if (clearedBeforeMs && new Date(ev.publishedAt).getTime() <= clearedBeforeMs) continue;
    if (!matchesStudentNotificationPreferences(prefs, ev.category, 'standard', false)) continue;

    const readAt = inboxState.readIds[notifId] || null;
    items.push({
      id: notifId,
      sourceId: ev.resourceId,
      sourceKind: 'curriculum_event',
      category: ev.category,
      priority: 'standard',
      title: ev.title,
      message: ev.message,
      createdAt: ev.publishedAt,
      readAt,
      isRead: Boolean(readAt),
      actionTarget: ev.actionTarget,
    });
  }

  for (const remAlert of state.reminderAlertsByUid[params.uid] || []) {
    if (deletedSet.has(remAlert.id)) continue;
    if (clearedBeforeMs && new Date(remAlert.createdAt).getTime() <= clearedBeforeMs) continue;
    if (!matchesStudentNotificationPreferences(prefs, remAlert.category, remAlert.priority, false)) {
      continue;
    }
    const readAt = inboxState.readIds[remAlert.id] || remAlert.readAt || null;
    items.push({
      ...remAlert,
      readAt,
      isRead: Boolean(readAt),
    });
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  examAlerts.sort((a, b) => {
    if (a.examDate && b.examDate) return a.examDate.localeCompare(b.examDate);
    if (a.examDate) return -1;
    if (b.examDate) return 1;
    return new Date(b.publishedAt || b.updatedAt).getTime() - new Date(a.publishedAt || a.updatedAt).getTime();
  });

  const { reminders, history } = listStudentReminders(params.uid);
  const unreadCount = items.filter((n) => !n.isRead).length;

  return {
    notifications: items,
    unreadCount,
    examAlerts,
    reminders,
    reminderHistory: history,
    preferences: prefs,
    pushStatus: getStudentPushStatus(params.uid),
  };
}

export function markStudentNotificationRead(
  uid: string,
  notificationId: string,
  now: Date = new Date()
): boolean {
  ensureLoaded();
  const inboxState = getStudentInboxState(uid);
  const nowIso = now.toISOString();
  inboxState.readIds[notificationId] = inboxState.readIds[notificationId] || nowIso;

  // Record accurate per-student read receipt on announcement deliveryStats
  if (notificationId.startsWith('ann_')) {
    const annId = notificationId.slice(4);
    const ann = state.announcements.find((a) => a.id === annId);
    if (ann && !ann.deliveryStats.readByUids.includes(uid)) {
      ann.deliveryStats.readByUids.push(uid);
    }
  }

  flushToDisk();
  return true;
}

export function markAllStudentNotificationsRead(
  uid: string,
  notificationIds: string[],
  now: Date = new Date()
): number {
  ensureLoaded();
  let count = 0;
  for (const id of notificationIds) {
    const inboxState = getStudentInboxState(uid);
    if (!inboxState.readIds[id]) {
      markStudentNotificationRead(uid, id, now);
      count += 1;
    }
  }
  return count;
}

export function deleteStudentNotification(uid: string, notificationId: string): boolean {
  ensureLoaded();
  const inboxState = getStudentInboxState(uid);
  if (!inboxState.deletedIds.includes(notificationId)) {
    inboxState.deletedIds.push(notificationId);
  }
  if (notificationId.startsWith('ann_')) {
    const annId = notificationId.slice(4);
    const ann = state.announcements.find((a) => a.id === annId);
    if (ann && !ann.deliveryStats.dismissedByUids.includes(uid)) {
      ann.deliveryStats.dismissedByUids.push(uid);
    }
  }
  flushToDisk();
  return true;
}

export function clearStudentNotificationInbox(uid: string, now: Date = new Date()): boolean {
  ensureLoaded();
  const inboxState = getStudentInboxState(uid);
  inboxState.clearedAtIso = now.toISOString();
  flushToDisk();
  return true;
}
