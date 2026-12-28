/**
 * Server-Side Extended Student Profile, Unified History, Rich Bookmarks & Privacy Store
 *
 * Strictly complements the unmodified frozen Firebase / Firestore schema:
 * - Isolates all student records strictly by verified Firebase Auth UID.
 * - Stores extended preferences (selected subjects, preferred language, privacy controls),
 *   Normal + Audio unified learning history events, and extended bookmark types
 *   ('pdf', 'pdf_page', 'chapter', 'topic', 'explanation', 'ai_explanation')
 *   that cannot fit in Firestore's frozen whitelisted fields.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  ALLOWED_BOOKMARK_TYPES,
  filterAndDeduplicateBookmarks,
  makeBookmarkDedupeKey,
} from '../../shared/domain/studentAnalytics.ts';
import type { LearningMode, StudentAccountRecord } from '../../shared/types/academic.ts';
import {
  DEFAULT_STUDENT_PRIVACY_SETTINGS,
  type BookmarkResourceType,
  type ExtendedStudentProfile,
  type LearningActivityEvent,
  type LearningActivityType,
  type PreferredStudyLanguage,
  type RichStudentBookmark,
  type StudentPrivacySettings,
} from '../../shared/types/student.ts';
import type { StudentNotificationPreferences } from '../../shared/types/notifications.ts';
import { createDefaultNotificationPreferences } from '../../shared/domain/notifications.ts';

import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  recordCacheHit,
  recordSkippedWrite,
  runSingleFlight,
} from './quotaTracker.ts';

export interface StudentProfileExtensionRecord {
  uid: string;
  photoUrl?: string | null;
  photoRemoved?: boolean;
  username?: string | null;
  dateOfBirth?: string | null;
  academicSession?: string | null;
  mediumOfEducation?: 'hindi' | 'english' | null;
  targetExam?: string | null;
  phoneNumber?: string | null;
  selectedSubjectIds: string[];
  preferredLanguage: PreferredStudyLanguage;
  privacySettings: StudentPrivacySettings;
  notificationPreferences: StudentNotificationPreferences;
  updatedAt: string;
}

type PersistedLearningEvent = LearningActivityEvent & { createdAt?: string };

interface PersistedStudentProfileStore {
  extensionsByUid: Record<string, StudentProfileExtensionRecord>;
  historyByUid: Record<string, LearningActivityEvent[]>;
  extendedBookmarksByUid: Record<string, RichStudentBookmark[]>;
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-student-profile-store-v1.json');

let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;

const state: PersistedStudentProfileStore = {
  extensionsByUid: {},
  historyByUid: {},
  extendedBookmarksByUid: {},
};

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(activeStorePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(activeStorePath, 'utf8')
      ) as Partial<PersistedStudentProfileStore>;
      if (parsed.extensionsByUid && typeof parsed.extensionsByUid === 'object') {
        state.extensionsByUid = parsed.extensionsByUid;
      }
      if (parsed.historyByUid && typeof parsed.historyByUid === 'object') {
        state.historyByUid = parsed.historyByUid;
      }
      if (parsed.extendedBookmarksByUid && typeof parsed.extendedBookmarksByUid === 'object') {
        state.extendedBookmarksByUid = parsed.extendedBookmarksByUid;
      }
    }
  } catch {
    // Keep clean in-memory state if temp file is unreadable
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(activeStorePath, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only serverless environments
  }
}

const STUDENT_SYNC_TTL_MS = 2 * 60 * 1000;
const extSyncedAtByUid = new Map<string, number>();
const extExistsRemoteByUid = new Map<string, boolean>();
const historySyncedAtByUid = new Map<string, number>();

export function __resetStudentProfileStoreForTests(customPath?: string) {
  activeStorePath = customPath ?? path.join(os.tmpdir(), `vidyasetu-student-test-${Date.now()}.json`);
  loaded = true;
  state.extensionsByUid = {};
  state.historyByUid = {};
  state.extendedBookmarksByUid = {};
  extSyncedAtByUid.clear();
  extExistsRemoteByUid.clear();
  historySyncedAtByUid.clear();
}

function normalizeExtensionRecord(
  uid: string,
  existing?: Partial<StudentProfileExtensionRecord> | null
): StudentProfileExtensionRecord {
  if (!existing) {
    return {
      uid,
      photoUrl: null,
      photoRemoved: false,
      username: null,
      dateOfBirth: null,
      academicSession: null,
      mediumOfEducation: null,
      targetExam: null,
      phoneNumber: null,
      selectedSubjectIds: [],
      preferredLanguage: 'en',
      privacySettings: { ...DEFAULT_STUDENT_PRIVACY_SETTINGS },
      notificationPreferences: createDefaultNotificationPreferences(),
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    uid,
    photoUrl: existing.photoUrl ?? null,
    photoRemoved: Boolean(existing.photoRemoved),
    username: existing.username ?? null,
    dateOfBirth: existing.dateOfBirth ?? null,
    academicSession: existing.academicSession ?? null,
    mediumOfEducation:
      existing.mediumOfEducation === 'hindi' || existing.mediumOfEducation === 'english'
        ? existing.mediumOfEducation
        : null,
    targetExam: existing.targetExam ?? null,
    phoneNumber: existing.phoneNumber ?? null,
    selectedSubjectIds: Array.isArray(existing.selectedSubjectIds)
      ? [...existing.selectedSubjectIds]
      : [],
    preferredLanguage: existing.preferredLanguage === 'hi' ? 'hi' : 'en',
    privacySettings: {
      profileVisibility:
        existing.privacySettings?.profileVisibility === 'admins_only' ? 'admins_only' : 'private',
      learningActivityVisibility:
        existing.privacySettings?.learningActivityVisibility === 'private'
          ? 'private'
          : 'admins_only',
      achievementVisibility:
        existing.privacySettings?.achievementVisibility === 'admins_only'
          ? 'admins_only'
          : 'private',
    },
    notificationPreferences:
      existing.notificationPreferences ?? createDefaultNotificationPreferences(),
    updatedAt: existing.updatedAt || new Date().toISOString(),
  };
}

export function getStudentExtension(uid: string): StudentProfileExtensionRecord {
  ensureLoaded();
  return normalizeExtensionRecord(uid, state.extensionsByUid[uid]);
}

export function updateStudentExtension(
  uid: string,
  patch: {
    photoUrl?: string | null;
    username?: string | null;
    dateOfBirth?: string | null;
    academicSession?: string | null;
    mediumOfEducation?: 'hindi' | 'english' | null;
    targetExam?: string | null;
    phoneNumber?: string | null;
    selectedSubjectIds?: string[];
    preferredLanguage?: PreferredStudyLanguage;
    privacySettings?: Partial<StudentPrivacySettings>;
    notificationPreferences?: Partial<StudentNotificationPreferences>;
  }
): StudentProfileExtensionRecord {
  ensureLoaded();
  const current = getStudentExtension(uid);

  const nextSelectedSubjects = Array.isArray(patch.selectedSubjectIds)
    ? Array.from(
        new Set(
          patch.selectedSubjectIds
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim().slice(0, 128))
        )
      ).slice(0, 40)
    : current.selectedSubjectIds;

  const nextLang: PreferredStudyLanguage =
    patch.preferredLanguage === 'hi' || patch.preferredLanguage === 'en'
      ? patch.preferredLanguage
      : current.preferredLanguage;

  const nextPrivacy: StudentPrivacySettings = {
    profileVisibility:
      patch.privacySettings?.profileVisibility === 'admins_only' ||
      patch.privacySettings?.profileVisibility === 'private'
        ? patch.privacySettings.profileVisibility
        : current.privacySettings.profileVisibility,
    learningActivityVisibility:
      patch.privacySettings?.learningActivityVisibility === 'private' ||
      patch.privacySettings?.learningActivityVisibility === 'admins_only'
        ? patch.privacySettings.learningActivityVisibility
        : current.privacySettings.learningActivityVisibility,
    achievementVisibility:
      patch.privacySettings?.achievementVisibility === 'admins_only' ||
      patch.privacySettings?.achievementVisibility === 'private'
        ? patch.privacySettings.achievementVisibility
        : current.privacySettings.achievementVisibility,
  };

  const nextNotif: StudentNotificationPreferences = patch.notificationPreferences
    ? {
        ...current.notificationPreferences,
        ...patch.notificationPreferences,
        updatedAt: new Date().toISOString(),
      }
    : current.notificationPreferences;

  const isExplicitPhotoClear = patch.photoUrl === null;
  const validPhotoString =
    typeof patch.photoUrl === 'string' &&
    (/^https?:\/\//i.test(patch.photoUrl) || /^data:image\/(jpeg|png|webp|gif);base64,/i.test(patch.photoUrl))
      ? patch.photoUrl.slice(0, 150_000)
      : null;

  const nextPhotoUrl =
    patch.photoUrl !== undefined
      ? validPhotoString
      : current.photoUrl ?? null;

  const nextPhotoRemoved =
    isExplicitPhotoClear
      ? true
      : validPhotoString
        ? false
        : Boolean(current.photoRemoved);

  const nextUsername =
    patch.username !== undefined
      ? typeof patch.username === 'string' && patch.username.trim()
        ? patch.username.trim().replace(/^@/, '').slice(0, 50)
        : null
      : current.username;

  const nextDob =
    patch.dateOfBirth !== undefined
      ? typeof patch.dateOfBirth === 'string'
        ? patch.dateOfBirth.trim().slice(0, 30)
        : null
      : current.dateOfBirth;

  const nextSession =
    patch.academicSession !== undefined
      ? typeof patch.academicSession === 'string'
        ? patch.academicSession.trim().slice(0, 30)
        : null
      : current.academicSession;

  const nextMedium =
    patch.mediumOfEducation !== undefined
      ? patch.mediumOfEducation === 'hindi' || patch.mediumOfEducation === 'english'
        ? patch.mediumOfEducation
        : null
      : current.mediumOfEducation;

  const nextTargetExam =
    patch.targetExam !== undefined
      ? typeof patch.targetExam === 'string'
        ? patch.targetExam.trim().slice(0, 100)
        : null
      : current.targetExam;

  const nextPhone =
    patch.phoneNumber !== undefined
      ? typeof patch.phoneNumber === 'string'
        ? patch.phoneNumber.trim().slice(0, 30)
        : null
      : current.phoneNumber;

  const updated: StudentProfileExtensionRecord = {
    uid,
    photoUrl: nextPhotoUrl,
    photoRemoved: nextPhotoRemoved,
    username: nextUsername,
    dateOfBirth: nextDob,
    academicSession: nextSession,
    mediumOfEducation: nextMedium,
    targetExam: nextTargetExam,
    phoneNumber: nextPhone,
    selectedSubjectIds: nextSelectedSubjects,
    preferredLanguage: nextLang,
    privacySettings: nextPrivacy,
    notificationPreferences: nextNotif,
    updatedAt: new Date().toISOString(),
  };

  state.extensionsByUid[uid] = updated;
  flushToDisk();
  return updated;
}

export function mergeStudentProfileWithExtension(
  base: StudentAccountRecord,
  tokenPhotoUrl?: string | null
): ExtendedStudentProfile {
  const ext = getStudentExtension(base.uid);
  const resolvedPhotoUrl = ext.photoRemoved && !ext.photoUrl ? null : ext.photoUrl || tokenPhotoUrl || null;
  return {
    ...base,
    photoUrl: resolvedPhotoUrl,
    username: ext.username,
    dateOfBirth: ext.dateOfBirth,
    academicSession: ext.academicSession,
    mediumOfEducation: ext.mediumOfEducation,
    targetExam: ext.targetExam,
    phoneNumber: ext.phoneNumber,
    selectedSubjectIds: ext.selectedSubjectIds,
    preferredLanguage: ext.preferredLanguage,
    privacySettings: ext.privacySettings,
    notificationPreferences: ext.notificationPreferences,
  };
}

export function listStudentHistoryEvents(uid: string): LearningActivityEvent[] {
  ensureLoaded();
  const list = state.historyByUid[uid] ?? [];
  return [...list].sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

export function recordStudentHistoryEvent(
  uid: string,
  input: {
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
    timestamp?: string;
  }
): LearningActivityEvent {
  ensureLoaded();
  const currentList = state.historyByUid[uid] ?? [];
  const nowIso = input.timestamp && !Number.isNaN(Date.parse(input.timestamp))
    ? input.timestamp
    : new Date().toISOString();

  const normalizedResourceId = input.resourceId.trim().slice(0, 160);
  const normalizedTitle = input.title.trim().slice(0, 240);
  const clampedDuration =
    typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds)
      ? Math.max(0, Math.min(36000, Math.round(input.durationSeconds)))
      : null;
  const clampedDelta =
    typeof input.durationDeltaSeconds === 'number' && Number.isFinite(input.durationDeltaSeconds)
      ? Math.max(0, Math.min(36000, Math.round(input.durationDeltaSeconds)))
      : null;
  const clampedProgress =
    typeof input.progressPercent === 'number' && Number.isFinite(input.progressPercent)
      ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
      : null;

  // Update most recent matching in-progress session on same resource/type/mode within 10 minutes
  const matchIdx = currentList.findIndex(
    (item) =>
      item.resourceId === normalizedResourceId &&
      item.activityType === input.activityType &&
      item.mode === input.mode &&
      Math.abs(Date.parse(nowIso) - Date.parse(item.timestamp)) < 10 * 60 * 1000
  );

  if (matchIdx >= 0) {
    const latestSame = currentList[matchIdx];
    const nextDuration =
      clampedDelta !== null
        ? Math.min(36000, (latestSame.durationSeconds ?? 0) + clampedDelta)
        : clampedDuration !== null
          ? Math.max(latestSame.durationSeconds ?? 0, clampedDuration)
          : latestSame.durationSeconds;
    const updatedEvent: PersistedLearningEvent = {
      ...latestSame,
      title: normalizedTitle || latestSame.title,
      subjectId: (input.subjectId ?? latestSame.subjectId).slice(0, 128),
      subjectName: input.subjectName?.slice(0, 128) ?? latestSame.subjectName,
      chapterId: (input.chapterId ?? latestSame.chapterId).slice(0, 128),
      chapterTitle: input.chapterTitle?.slice(0, 160) ?? latestSame.chapterTitle,
      durationSeconds: nextDuration,
      progressPercent:
        clampedProgress !== null ? clampedProgress : latestSame.progressPercent,
      audioPositionSeconds:
        typeof input.audioPositionSeconds === 'number'
          ? Math.max(0, Math.round(input.audioPositionSeconds))
          : latestSame.audioPositionSeconds,
      pageNumber:
        typeof input.pageNumber === 'number'
          ? Math.max(1, Math.round(input.pageNumber))
          : latestSame.pageNumber,
      completed: Boolean(input.completed || latestSame.completed),
      timestamp: nowIso,
    };
    const nextList = [
      updatedEvent,
      ...currentList.slice(0, matchIdx),
      ...currentList.slice(matchIdx + 1),
    ];
    state.historyByUid[uid] = nextList;
    flushToDisk();
    return updatedEvent;
  }

  const created: PersistedLearningEvent = {
    id: createSafeId('act', uid.slice(0, 10)),
    studentId: uid,
    mode: input.mode === 'audio' ? 'audio' : 'normal',
    activityType: input.activityType,
    resourceId: normalizedResourceId,
    title: normalizedTitle,
    subjectId: (input.subjectId ?? '').slice(0, 128),
    subjectName: input.subjectName?.slice(0, 128),
    chapterId: (input.chapterId ?? '').slice(0, 128),
    chapterTitle: input.chapterTitle?.slice(0, 160),
    durationSeconds: clampedDelta !== null ? clampedDelta : clampedDuration,
    progressPercent: clampedProgress,
    audioPositionSeconds:
      typeof input.audioPositionSeconds === 'number'
        ? Math.max(0, Math.round(input.audioPositionSeconds))
        : undefined,
    pageNumber:
      typeof input.pageNumber === 'number'
        ? Math.max(1, Math.round(input.pageNumber))
        : undefined,
    completed: Boolean(input.completed),
    timestamp: nowIso,
  };

  state.historyByUid[uid] = [created, ...currentList].slice(0, 300);
  flushToDisk();
  return created;
}

export function listExtendedBookmarks(uid: string): RichStudentBookmark[] {
  ensureLoaded();
  return filterAndDeduplicateBookmarks(state.extendedBookmarksByUid[uid] ?? []);
}

export function upsertExtendedBookmark(
  uid: string,
  input: {
    id?: string;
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
): { bookmark: RichStudentBookmark; duplicatePrevented: boolean } {
  ensureLoaded();
  const list = state.extendedBookmarksByUid[uid] ?? [];
  const type = ALLOWED_BOOKMARK_TYPES.includes(input.resourceType)
    ? input.resourceType
    : 'note';
  const pageNumber =
    typeof input.pageNumber === 'number' && Number.isFinite(input.pageNumber)
      ? Math.max(1, Math.round(input.pageNumber))
      : undefined;

  const targetKey = makeBookmarkDedupeKey({
    resourceType: type,
    resourceId: input.resourceId,
    pageNumber,
  });

  const existing = list.find(
    (b) =>
      makeBookmarkDedupeKey({
        resourceType: b.resourceType,
        resourceId: b.resourceId,
        pageNumber: b.pageNumber,
      }) === targetKey
  );

  if (existing) {
    return { bookmark: existing, duplicatePrevented: true };
  }

  const id =
    input.id ||
    createSafeId(
      'bmk',
      `${uid.slice(0, 10)}-${type}-${input.resourceId.slice(0, 20)}${
        pageNumber ? `-p${pageNumber}` : ''
      }`
    );

  const created: RichStudentBookmark = {
    id,
    studentId: uid,
    resourceType: type,
    resourceId: input.resourceId.trim().slice(0, 160),
    title: input.title.trim().slice(0, 240),
    subjectId: (input.subjectId ?? '').trim().slice(0, 128),
    chapterId: (input.chapterId ?? '').trim().slice(0, 128),
    topicId: input.topicId?.trim().slice(0, 128),
    pageNumber,
    snippet: input.snippet?.trim().slice(0, 400),
    subjectName: input.subjectName?.trim().slice(0, 128),
    chapterTitle: input.chapterTitle?.trim().slice(0, 160),
    referenceUrl: input.referenceUrl?.trim().slice(0, 400),
    createdAt: new Date().toISOString(),
    isExtendedStore: true,
  };

  state.extendedBookmarksByUid[uid] = [created, ...list];
  flushToDisk();
  return { bookmark: created, duplicatePrevented: false };
}

export function deleteExtendedBookmark(uid: string, bookmarkId: string): boolean {
  ensureLoaded();
  const list = state.extendedBookmarksByUid[uid] ?? [];
  const next = list.filter((b) => b.id !== bookmarkId);
  if (next.length === list.length) return false;
  state.extendedBookmarksByUid[uid] = next;
  flushToDisk();
  return true;
}

export function getAllExtendedHistoryEventsForAdminAggregates(): LearningActivityEvent[] {
  ensureLoaded();
  return Object.entries(state.historyByUid).flatMap(([uid, events]) => {
    const ext = getStudentExtension(uid);
    if (ext.privacySettings.learningActivityVisibility === 'private') {
      return [];
    }
    return events;
  });
}

function canUseFirestore(bearerToken?: string): bearerToken is string {
  return Boolean(bearerToken && getFirebaseConfig());
}

function buildExtensionCommitPayload(updated: StudentProfileExtensionRecord): Record<string, unknown> {
  return {
    uid: updated.uid,
    photoUrl: updated.photoUrl ?? null,
    photoRemoved: Boolean(updated.photoRemoved),
    username: updated.username ?? null,
    dateOfBirth: updated.dateOfBirth ?? null,
    academicSession: updated.academicSession ?? null,
    mediumOfEducation: updated.mediumOfEducation ?? null,
    targetExam: updated.targetExam ?? null,
    phoneNumber: updated.phoneNumber ?? null,
    selectedSubjectIds: updated.selectedSubjectIds,
    preferredLanguage: updated.preferredLanguage,
    privacySettings: updated.privacySettings,
    notificationPreferences: updated.notificationPreferences,
  };
}

export async function syncStudentProfileExtensionFromFirestore(
  uid: string,
  bearerToken?: string,
  options?: { force?: boolean }
): Promise<StudentProfileExtensionRecord> {
  ensureLoaded();
  if (!canUseFirestore(bearerToken)) {
    return getStudentExtension(uid);
  }
  const syncedAt = extSyncedAtByUid.get(uid) ?? 0;
  if (!options?.force && syncedAt > 0 && Date.now() - syncedAt < STUDENT_SYNC_TTL_MS) {
    recordCacheHit('student_extensions', 1);
    return getStudentExtension(uid);
  }

  return runSingleFlight(`stu_ext:${uid}`, async () => {
    try {
      const remote = await firestoreGetDocument<StudentProfileExtensionRecord>(
        'student_extensions',
        uid,
        bearerToken
      );
      extSyncedAtByUid.set(uid, Date.now());
      extExistsRemoteByUid.set(uid, Boolean(remote));
      if (remote) {
        const normalized = normalizeExtensionRecord(uid, remote);
        state.extensionsByUid[uid] = normalized;
        flushToDisk();
        return normalized;
      }
    } catch {
      // Fall back to local cache if Firestore read fails transiently
    }
    return getStudentExtension(uid);
  });
}

export async function updateStudentExtensionAsync(
  uid: string,
  patch: Parameters<typeof updateStudentExtension>[1],
  bearerToken?: string
): Promise<StudentProfileExtensionRecord> {
  ensureLoaded();
  let existsRemote = extExistsRemoteByUid.get(uid) ?? false;
  if (canUseFirestore(bearerToken)) {
    const syncedAt = extSyncedAtByUid.get(uid) ?? 0;
    const isSyncFresh = syncedAt > 0 && Date.now() - syncedAt < STUDENT_SYNC_TTL_MS && extExistsRemoteByUid.has(uid);
    if (!isSyncFresh) {
      try {
        const remote = await firestoreGetDocument<StudentProfileExtensionRecord>(
          'student_extensions',
          uid,
          bearerToken
        );
        extSyncedAtByUid.set(uid, Date.now());
        existsRemote = Boolean(remote);
        extExistsRemoteByUid.set(uid, existsRemote);
        if (remote) {
          state.extensionsByUid[uid] = normalizeExtensionRecord(uid, remote);
        }
      } catch {
        // Keep local cache if read fails
      }
    }
  }

  const prevPayloadJson =
    existsRemote && state.extensionsByUid[uid]
      ? JSON.stringify(buildExtensionCommitPayload(normalizeExtensionRecord(uid, state.extensionsByUid[uid])))
      : null;

  const updated = updateStudentExtension(uid, patch);
  if (!canUseFirestore(bearerToken)) {
    return updated;
  }

  const commitPayload = buildExtensionCommitPayload(updated);
  if (prevPayloadJson !== null && JSON.stringify(commitPayload) === prevPayloadJson) {
    recordSkippedWrite('student_extensions', 1);
    return updated;
  }

  try {
    await firestoreCommitDocument({
      collectionName: 'student_extensions',
      docId: uid,
      isCreate: !existsRemote,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: commitPayload,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('409') || msg.includes('ALREADY_EXISTS') || msg.includes('FAILED_PRECONDITION')) {
      await firestoreCommitDocument({
        collectionName: 'student_extensions',
        docId: uid,
        isCreate: existsRemote,
        includeUpdatedAtServerTime: true,
        bearerToken,
        data: commitPayload,
      });
    } else {
      throw err;
    }
  }

  extExistsRemoteByUid.set(uid, true);
  extSyncedAtByUid.set(uid, Date.now());
  return updated;
}

export async function listStudentHistoryEventsAsync(
  uid: string,
  bearerToken?: string,
  options?: { force?: boolean }
): Promise<LearningActivityEvent[]> {
  ensureLoaded();
  if (!canUseFirestore(bearerToken)) {
    return listStudentHistoryEvents(uid);
  }
  const syncedAt = historySyncedAtByUid.get(uid) ?? 0;
  if (!options?.force && syncedAt > 0 && Date.now() - syncedAt < STUDENT_SYNC_TTL_MS) {
    recordCacheHit('learning_history', Math.max(1, (state.historyByUid[uid] ?? []).length));
    return listStudentHistoryEvents(uid);
  }

  return runSingleFlight(`stu_hist:${uid}`, async () => {
    try {
      const remote = await firestoreListCollection<PersistedLearningEvent>(
        'learning_history',
        bearerToken,
        { where: { fieldPath: 'studentId', value: uid }, limit: 300 }
      );
      const byId = new Map<string, PersistedLearningEvent>();
      for (const ev of state.historyByUid[uid] ?? []) {
        byId.set(ev.id, ev);
      }
      for (const ev of remote) {
        if (ev && ev.id && ev.studentId === uid) {
          const existing = byId.get(ev.id);
          if (!existing || (ev.timestamp || '') >= (existing.timestamp || '')) {
            byId.set(ev.id, ev);
          }
        }
      }
      const merged = Array.from(byId.values())
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        .slice(0, 300);
      state.historyByUid[uid] = merged;
      historySyncedAtByUid.set(uid, Date.now());
      flushToDisk();
      return merged;
    } catch {
      return listStudentHistoryEvents(uid);
    }
  });
}

export async function recordStudentHistoryEventAsync(
  uid: string,
  input: Parameters<typeof recordStudentHistoryEvent>[1],
  bearerToken?: string
): Promise<LearningActivityEvent> {
  ensureLoaded();
  if (
    canUseFirestore(bearerToken) &&
    !historySyncedAtByUid.has(uid) &&
    (!state.historyByUid[uid] || state.historyByUid[uid].length === 0)
  ) {
    await listStudentHistoryEventsAsync(uid, bearerToken);
  }

  const prevList = state.historyByUid[uid] ?? [];
  const prevIds = new Set(prevList.map((e) => e.id));
  const nowIso =
    input.timestamp && !Number.isNaN(Date.parse(input.timestamp))
      ? input.timestamp
      : new Date().toISOString();
  const normalizedResourceId = input.resourceId.trim().slice(0, 160);
  const existingMatch = prevList.find(
    (item) =>
      item.resourceId === normalizedResourceId &&
      item.activityType === input.activityType &&
      item.mode === input.mode &&
      Math.abs(Date.parse(nowIso) - Date.parse(item.timestamp)) < 10 * 60 * 1000
  );

  // Skip Firestore writes for rapid no-op heartbeat checkpoints (< 45s with no new progress)
  const isRapidNoOpHeartbeat = Boolean(
    existingMatch &&
      Math.abs(Date.parse(nowIso) - Date.parse(existingMatch.timestamp)) < 45_000 &&
      (input.durationDeltaSeconds == null || input.durationDeltaSeconds <= 0) &&
      (input.durationSeconds == null || input.durationSeconds <= (existingMatch.durationSeconds ?? 0)) &&
      (input.progressPercent == null ||
        Math.max(0, Math.min(100, Math.round(input.progressPercent))) === existingMatch.progressPercent) &&
      (typeof input.audioPositionSeconds !== 'number' ||
        Math.max(0, Math.round(input.audioPositionSeconds)) === existingMatch.audioPositionSeconds) &&
      (typeof input.pageNumber !== 'number' ||
        Math.max(1, Math.round(input.pageNumber)) === existingMatch.pageNumber) &&
      Boolean(input.completed || existingMatch.completed) === Boolean(existingMatch.completed)
  );

  const event = recordStudentHistoryEvent(uid, input) as PersistedLearningEvent;
  if (!canUseFirestore(bearerToken)) {
    return event;
  }

  if (isRapidNoOpHeartbeat) {
    recordSkippedWrite('learning_history', 1);
    return event;
  }

  const isCreate = !prevIds.has(event.id);
  const existingCreatedAt = event.createdAt ?? existingMatch?.timestamp;

  const data: Record<string, unknown> = {
    id: event.id,
    studentId: uid,
    mode: event.mode,
    activityType: event.activityType,
    resourceId: event.resourceId,
    title: event.title,
    subjectId: event.subjectId ?? '',
    subjectName: event.subjectName ?? null,
    chapterId: event.chapterId ?? '',
    chapterTitle: event.chapterTitle ?? null,
    durationSeconds: event.durationSeconds ?? null,
    progressPercent: event.progressPercent ?? null,
    audioPositionSeconds: event.audioPositionSeconds ?? null,
    pageNumber: event.pageNumber ?? null,
    completed: Boolean(event.completed),
    timestamp: event.timestamp,
  };
  if (!isCreate && existingCreatedAt) {
    data.createdAt = existingCreatedAt;
  }

  try {
    await firestoreCommitDocument({
      collectionName: 'learning_history',
      docId: event.id,
      isCreate,
      includeCreatedAtServerTime: isCreate,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!isCreate && (msg.includes('404') || msg.includes('NOT_FOUND'))) {
      delete data.createdAt;
      await firestoreCommitDocument({
        collectionName: 'learning_history',
        docId: event.id,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken,
        data,
      });
    } else {
      throw err;
    }
  }

  if (isCreate && !event.createdAt) {
    event.createdAt = event.timestamp;
    flushToDisk();
  }

  return event;
}

export async function deleteStudentProfileDataAsync(
  uid: string,
  bearerToken?: string
): Promise<void> {
  ensureLoaded();
  delete state.extensionsByUid[uid];
  const historyList = state.historyByUid[uid] ?? [];
  delete state.historyByUid[uid];
  delete state.extendedBookmarksByUid[uid];
  extSyncedAtByUid.delete(uid);
  extExistsRemoteByUid.delete(uid);
  historySyncedAtByUid.delete(uid);
  flushToDisk();

  if (!canUseFirestore(bearerToken)) return;

  await firestoreDeleteDocument('student_extensions', uid, bearerToken).catch(() => undefined);
  const remoteHistory = await firestoreListCollection<LearningActivityEvent>(
    'learning_history',
    bearerToken,
    { where: { fieldPath: 'studentId', value: uid }, limit: 300 }
  ).catch(() => historyList);

  const idsToDelete = new Set<string>([
    ...historyList.map((e) => e.id),
    ...remoteHistory.map((e) => e.id),
  ]);
  await Promise.all(
    Array.from(idsToDelete).map((id) =>
      firestoreDeleteDocument('learning_history', id, bearerToken).catch(() => undefined)
    )
  );
}

export async function listAllExtendedHistoryEventsForAdminAsync(
  bearerToken?: string
): Promise<LearningActivityEvent[]> {
  ensureLoaded();
  if (!canUseFirestore(bearerToken)) {
    return getAllExtendedHistoryEventsForAdminAggregates();
  }
  try {
    const [remoteHistory, remoteExtensions] = await Promise.all([
      firestoreListCollection<LearningActivityEvent>('learning_history', bearerToken, {
        limit: 500,
      }),
      firestoreListCollection<StudentProfileExtensionRecord>('student_extensions', bearerToken, {
        limit: 500,
      }).catch(() => [] as StudentProfileExtensionRecord[]),
    ]);
    for (const ext of remoteExtensions) {
      if (ext?.uid) {
        state.extensionsByUid[ext.uid] = normalizeExtensionRecord(ext.uid, ext);
      }
    }
    const byId = new Map<string, LearningActivityEvent>();
    for (const ev of getAllExtendedHistoryEventsForAdminAggregates()) {
      byId.set(ev.id, ev);
    }
    for (const ev of remoteHistory) {
      if (!ev?.id || !ev?.studentId) continue;
      const ext = getStudentExtension(ev.studentId);
      if (ext.privacySettings.learningActivityVisibility === 'private') {
        byId.delete(ev.id);
        continue;
      }
      byId.set(ev.id, ev);
    }
    return Array.from(byId.values());
  } catch {
    return getAllExtendedHistoryEventsForAdminAggregates();
  }
}
