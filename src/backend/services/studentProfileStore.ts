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

export interface StudentProfileExtensionRecord {
  uid: string;
  photoUrl?: string | null;
  selectedSubjectIds: string[];
  preferredLanguage: PreferredStudyLanguage;
  privacySettings: StudentPrivacySettings;
  updatedAt: string;
}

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

export function __resetStudentProfileStoreForTests(customPath?: string) {
  activeStorePath = customPath ?? path.join(os.tmpdir(), `vidyasetu-student-test-${Date.now()}.json`);
  loaded = true;
  state.extensionsByUid = {};
  state.historyByUid = {};
  state.extendedBookmarksByUid = {};
}

export function getStudentExtension(uid: string): StudentProfileExtensionRecord {
  ensureLoaded();
  const existing = state.extensionsByUid[uid];
  if (!existing) {
    return {
      uid,
      photoUrl: null,
      selectedSubjectIds: [],
      preferredLanguage: 'en',
      privacySettings: { ...DEFAULT_STUDENT_PRIVACY_SETTINGS },
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    uid,
    photoUrl: existing.photoUrl ?? null,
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
    updatedAt: existing.updatedAt,
  };
}

export function updateStudentExtension(
  uid: string,
  patch: {
    photoUrl?: string | null;
    selectedSubjectIds?: string[];
    preferredLanguage?: PreferredStudyLanguage;
    privacySettings?: Partial<StudentPrivacySettings>;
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

  const nextPhotoUrl =
    patch.photoUrl !== undefined
      ? typeof patch.photoUrl === 'string' && /^https?:\/\//i.test(patch.photoUrl)
        ? patch.photoUrl.slice(0, 500)
        : null
      : current.photoUrl ?? null;

  const updated: StudentProfileExtensionRecord = {
    uid,
    photoUrl: nextPhotoUrl,
    selectedSubjectIds: nextSelectedSubjects,
    preferredLanguage: nextLang,
    privacySettings: nextPrivacy,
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
  return {
    ...base,
    photoUrl: ext.photoUrl || tokenPhotoUrl || null,
    selectedSubjectIds: ext.selectedSubjectIds,
    preferredLanguage: ext.preferredLanguage,
    privacySettings: ext.privacySettings,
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
  const clampedProgress =
    typeof input.progressPercent === 'number' && Number.isFinite(input.progressPercent)
      ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
      : null;

  // Update most recent matching in-progress session on same resource/type/mode within 10 minutes
  const latestSame = currentList[0];
  if (
    latestSame &&
    latestSame.resourceId === normalizedResourceId &&
    latestSame.activityType === input.activityType &&
    latestSame.mode === input.mode &&
    Math.abs(Date.parse(nowIso) - Date.parse(latestSame.timestamp)) < 10 * 60 * 1000
  ) {
    const updatedEvent: LearningActivityEvent = {
      ...latestSame,
      title: normalizedTitle || latestSame.title,
      subjectId: (input.subjectId ?? latestSame.subjectId).slice(0, 128),
      subjectName: input.subjectName?.slice(0, 128) ?? latestSame.subjectName,
      chapterId: (input.chapterId ?? latestSame.chapterId).slice(0, 128),
      chapterTitle: input.chapterTitle?.slice(0, 160) ?? latestSame.chapterTitle,
      durationSeconds:
        clampedDuration !== null
          ? Math.max(latestSame.durationSeconds ?? 0, clampedDuration)
          : latestSame.durationSeconds,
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
    state.historyByUid[uid] = [updatedEvent, ...currentList.slice(1)];
    flushToDisk();
    return updatedEvent;
  }

  const created: LearningActivityEvent = {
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
    durationSeconds: clampedDuration,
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
